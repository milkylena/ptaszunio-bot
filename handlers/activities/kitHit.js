const instance = require('../../config/instance');
const BaseActivityHandler = require('./base');
const { ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const Groq = require('groq-sdk');

const AI_ENDPOINT = `${instance.aiGenerateUrl}`;
const AI_MODEL = 'qwen2.5:3b';
const GROQ_MODEL = 'groq/compound-mini';

const AI_PROMPT = [
    'Jesteś kreatywnym asystentem społeczności.',
    'Wymyśl JEDNO krótkie hasło do zabawy w formacie: "<temat> hit czy kit".',
    'Zasady:',
    '- max 6 słów łącznie.',
    '- bez emoji, bez cudzysłowów, bez numeracji.',
    '- bez polityki, religii i tematów NSFW.',
    '- bez newsów, dat i dni tygodnia.',
    '- temat ma być z życia: jedzenie, zwyczaje, hobby, święta, moda, muzyka, szkoła.',
    '- ma być proste i zrozumiałe.',
    'Zwróć wyłącznie hasło w tym formacie.',
].join('\n');

const FALLBACKS = [
    'Wielkanoc hit czy kit',
    'Ananas na pizzy hit czy kit',
    'Spanie w skarpetach hit czy kit',
    'Kawa z lodem hit czy kit',
    'Burgery na śniadanie hit czy kit',
    'Muzyka do nauki hit czy kit',
    'Dżem na pizzy hit czy kit',
    'Ketchup do makaronu hit czy kit',
];

class KitHitHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.tablesReady = false;
    }

    async handleMessage() {
        return false;
    }

    async handleReaction() {
        return false;
    }

    async checkKitHit(force = false) {
        const now = new Date();
        const today = getWarsawDateKey(now);
        const weekday = getWarsawDayIndex(now);

        await this.ensureTables();

        const channels = await this.db.prepare(`
            SELECT ac.*
            FROM activity_channels ac
            WHERE ac.activityType = 'kit_hit'
        `).all();

        const list = Array.isArray(channels) ? channels : [];
        if (!Array.isArray(channels)) {
            await this.log('warn', 'KitHit: niepoprawny wynik zapytania activity_channels');
        }

        for (const channelData of list) {
            try {
                if (channelData?.guildId && !this.bot.guilds.cache.has(channelData.guildId)) {
                    continue;
                }
                let channel = null;
                try {
                    channel = await this.bot.channels.fetch(channelData.channelId);
                } catch (err) {
                    const msg = String(err?.message || '');
                    const code = err?.code;
                    if (code === 10003 || /unknown channel/i.test(msg)) {
                        await this.db.execute(
                            'DELETE FROM activity_channels WHERE channelId = ? AND activityType = ?',
                            [channelData.channelId, 'kit_hit'],
                        );
                        await this.log(
                            'warn',
                            `KitHit: usunięto nieistniejący kanał ${channelData.channelId} (guildId=${channelData.guildId || 'n/a'})`,
                        );
                        continue;
                    }
                    throw err;
                }
                if (!channel) continue;

                const settings = safeParseSettings(channelData?.settings);
                if (!isDayAllowed(settings?.days, weekday)) continue;

                const lastPost = await this.db.prepare(`
                    SELECT lastPollAt FROM kit_hit_cooldown
                    WHERE channelId = ? AND DATE(lastPollAt) = ?
                `).get(channelData.channelId, today);

                if (lastPost && !force) continue;

                const topic = await this.generateTopic(channelData, channel);
                await this.postKitHit(channel, topic, channelData);

                const mysqlNow = formatMysqlDateTime(now);
                await this.db.prepare(`
                    REPLACE INTO kit_hit_cooldown (channelId, lastPollAt)
                    VALUES (?, ?)
                `).run(channelData.channelId, mysqlNow);
                await this.markTopicUsed(channel.id, topic);

                await this.log('info', `Opublikowano Kit/Hit w kanale ${channel.name}: "${topic}"`);
            } catch (error) {
                await this.log('error', `Błąd podczas publikowania Kit/Hit w kanale ${channelData.channelId}: ${error.message}`);
            }
        }
    }

    async postKitHit(channel, topic, channelData) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('pl-PL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Europe/Warsaw',
        });
        const settings = safeParseSettings(channelData?.settings);
        const mentionText = getRoleMention(settings?.roleId);
        const container = this.createPollContainer(topic, dateStr, mentionText);
        const buttons = this.createVoteButtons(null, topic);

        if (channel.type === ChannelType.GuildForum) {
            const thread = await channel.threads.create({
                name: `Kit czy Hit – ${dateStr}`,
                message: {
                    flags: ['IsComponentsV2'],
                    components: [container, ...buttons],
                },
            });
            const starter = await thread.fetchStarterMessage().catch(() => null);
            if (starter) {
                await this.storePoll(starter, channelData, topic);
                const updatedButtons = this.createVoteButtons(starter.id, topic);
                await starter.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
            }
        } else {
            const msg = await channel.send({
                flags: ['IsComponentsV2'],
                components: [container, ...buttons],
            });
            await this.storePoll(msg, channelData, topic);
            const updatedButtons = this.createVoteButtons(msg.id, topic);
            await msg.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
        }
    }

    async generateTopic(channelData, channel) {
        const fallback = await this.getUnusedFallbackTopic(channelData?.channelId);
        try {
            const todayKey = getWarsawDateKey(new Date());
            const channelId = channelData?.channelId || '';
            const guildId = channel?.guild?.id || '';

            for (let attempt = 0; attempt < 6; attempt++) {
                const seed = `${todayKey}:${channelId}:${guildId}:attempt-${attempt}`;
                const prompt = `${AI_PROMPT}\n\nKontekst:\n- Serwer: ${channel?.guild?.name || 'Nieznany'}\n- Seed: ${seed}`;
                const candidate = await this.requestTopicFromAi(prompt);
                if (!candidate) continue;
                if (await this.hasTopicBeenUsed(channelId, candidate)) continue;
                return candidate;
            }

            return fallback;
        } catch {
            return fallback;
        }
    }

    async requestTopicFromAi(prompt) {
        const groqKey = (process.env.GROQ_API_KEY || '').trim();
        let raw = '';

        if (groqKey) {
            const groqClient = new Groq({ apiKey: groqKey });
            const response = await groqClient.chat.completions.create({
                model: GROQ_MODEL,
                temperature: 0.9,
                max_tokens: 80,
                messages: [
                    { role: 'system', content: 'Jesteś pomocnym asystentem.' },
                    { role: 'user', content: prompt },
                ],
            });
            raw = String(response?.choices?.[0]?.message?.content || '').trim();
            if (!raw) {
                await this.log('warn', `KitHit: Groq empty response (${GROQ_MODEL})`);
            } else {
                await this.log('info', `KitHit: Groq OK (${GROQ_MODEL})`);
            }
        } else {
            await this.log('warn', 'KitHit: brak GROQ_API_KEY');
        }

        if (!raw) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 12000);
            const res = await fetch(AI_ENDPOINT, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: AI_MODEL,
                    prompt,
                    stream: false,
                }),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (!res.ok) return '';
            const data = await res.json();
            raw = (data && data.response ? String(data.response) : '').trim();
            await this.log('info', `KitHit: fallback lokalne AI (${AI_MODEL})`);
        }

        const cleaned = normalizeText(raw);
        return isTopicValid(cleaned) ? cleaned : '';
    }

    createPollContainer(topic, dateStr, mentionText = '') {
        const accent = parseInt((this.bot?.config?.mainColor || '#904EBF').replace(/^#/, ''), 16);
        const arrow = '<a:strzalkaniebienka:1486064312786092163>';
        const content = [
            `${arrow} **Temat:** ${topic}`,
            mentionText ? `${arrow} **Ping:** ${mentionText}` : null,
            `${arrow} **Głosuj przyciskiem poniżej.**`,
        ].filter(Boolean).join('\n');

        return new ContainerBuilder()
            .setAccentColor(accent)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## Kit czy Hit — ${dateStr}`),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    }

    createVoteButtons(messageId, topic, stats = { total: 0, kit: 0, hit: 0 }) {
        const total = stats.total || 0;
        const pctKit = total > 0 ? Math.round((stats.kit / total) * 100) : 0;
        const pctHit = total > 0 ? Math.round((stats.hit / total) * 100) : 0;
        const safeId = messageId || 'pending';
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`kit_hit:vote:${safeId}:0`)
                .setLabel(`Kit (${pctKit}%)`)
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`kit_hit:vote:${safeId}:1`)
                .setLabel(`Hit (${pctHit}%)`)
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`kit_hit:voters:${safeId}`)
                .setLabel('Lista głosów')
                .setStyle(ButtonStyle.Secondary),
        );
        return [row];
    }

    async ensureTables() {
        if (this.tablesReady) return;
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS kit_hit_cooldown (
                channelId VARCHAR(64) PRIMARY KEY,
                lastPollAt DATETIME DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS kit_hit_posts (
                message_id VARCHAR(64) PRIMARY KEY,
                channel_id VARCHAR(64) NOT NULL,
                guild_id VARCHAR(64) NOT NULL,
                topic VARCHAR(160) NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS kit_hit_votes (
                message_id VARCHAR(64) NOT NULL,
                user_id VARCHAR(64) NOT NULL,
                option_index INT NOT NULL,
                voted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (message_id, user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS kit_hit_used_history (
                channel_id VARCHAR(64) NOT NULL,
                topic_norm VARCHAR(200) NOT NULL,
                used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (channel_id, topic_norm)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        this.tablesReady = true;
    }

    async storePoll(message, channelData, topic) {
        await this.ensureTables();
        if (!message?.id) return;
        const mysqlNow = formatMysqlDateTime(new Date());
        await this.db.prepare(`
            REPLACE INTO kit_hit_posts (message_id, channel_id, guild_id, topic, created_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(
            message.id,
            message.channel?.id || channelData.channelId,
            message.guild?.id || channelData.guildId || '',
            topic,
            mysqlNow,
        );
    }

    async hasTopicBeenUsed(channelId, topic) {
        const norm = normalizeTopicKey(topic);
        const row = await this.db.prepare(`
            SELECT topic_norm
            FROM kit_hit_used_history
            WHERE channel_id = ?
              AND topic_norm = ?
            LIMIT 1
        `).get(channelId, norm);
        return !!row;
    }

    async markTopicUsed(channelId, topic) {
        const norm = normalizeTopicKey(topic);
        await this.db.prepare(`
            REPLACE INTO kit_hit_used_history (channel_id, topic_norm, used_at)
            VALUES (?, ?, ?)
        `).run(channelId, norm, formatMysqlDateTime(new Date()));
    }

    async getUnusedFallbackTopic(channelId) {
        const entries = [...FALLBACKS];
        shuffle(entries);

        for (const topic of entries) {
            if (!(await this.hasTopicBeenUsed(channelId, topic))) {
                return normalizeText(topic);
            }
        }

        return normalizeText(entries[0] || FALLBACKS[0] || 'Kawa hit czy kit');
    }
}

module.exports = KitHitHandler;

function normalizeText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function normalizeTopicKey(text) {
    return normalizeText(text).toLowerCase();
}

function isTopicValid(text) {
    if (!text || text.length < 3) return false;
    if (text.length > 120) return false;
    if (/[•\n]/.test(text)) return false;
    if (/http|https|www\./i.test(text)) return false;
    if (/[\/]/.test(text)) return false;
    if (/\b(dzisiaj|dziś|wczoraj|jutro|news|wiadomości|wiadomosci)\b/i.test(text)) return false;
    return true;
}

function getWarsawDateKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Warsaw',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
}

function formatMysqlDateTime(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Warsaw',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

function safeParseSettings(value) {
    if (!value) return {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function getRoleMention(roleId) {
    const id = String(roleId || '').trim();
    if (!/^\d{17,20}$/.test(id)) return '';
    return `<@&${id}>`;
}

function getWarsawDayIndex(date = new Date()) {
    const local = new Date(date.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
    return local.getDay();
}

function isDayAllowed(days, weekday) {
    if (!Array.isArray(days) || days.length === 0) return true;
    return days.map((d) => parseInt(String(d), 10)).includes(weekday);
}

function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}
