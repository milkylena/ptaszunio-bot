const instance = require('../../config/instance');
const BaseActivityHandler = require('./base');
const { ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const Groq = require('groq-sdk');

const AI_ENDPOINT = `${instance.aiGenerateUrl}`;
const AI_MODEL = 'qwen2.5:3b';
const GROQ_MODEL = 'groq/compound-mini';

const AI_PROMPT = [
    'Jesteś kreatywnym asystentem społeczności.',
    'Wymyśl krótkie dokończenie pytania po polsku, które zaczyna się od: "Czy osoba poniżej".',
    'Zwróć TYLKO dokończenie, bez prefixu "Czy osoba poniżej".',
    'Tematy mają być życiowe i codzienne (relacje, pasje, nawyki, styl życia, charakter).',
    'Unikaj moderacji, Discorda, serwerów, ról, uprawnień, botów.',
    'Zasady:',
    '- max 70 znaków.',
    '- bez emoji, bez cudzysłowów, bez numeracji.',
    '- bez polityki, religii i tematów NSFW.',
    '- bez newsów, dat i dni tygodnia.',
    '- poprawny, naturalny polski.',
    'Zwróć wyłącznie dokończenie, bez znaku zapytania.',
].join('\n');

const FALLBACKS = [
    'często daje ludziom drugą szansę',
    'zawsze mówi prawdę',
    'jest bardziej nocnym markiem',
    'ma dobre poczucie humoru',
    'potrafi dochować tajemnicy',
    'zawsze pomaga innym',
    'łatwo się stresuje',
    'woli spokojne wieczory niż imprezy',
    'ma dobrą pamięć do twarzy',
    'często spóźnia się na spotkania',
    'umie słuchać innych',
    'jest bardziej introwertyczna niż ekstrawertyczna',
];

class PersonBelowHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.tablesReady = false;
    }

    getQuickSeed() {
        return FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
    }

    async getUniqueSeedForModal(channelId) {
        await this.ensureTables();
        const pool = [...FALLBACKS];
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        for (const seed of pool) {
            const question = `Czy osoba poniżej ${seed}?`;
            const used = await this.isRecentlyUsed(channelId, question);
            if (!used) return seed;
        }
        return this.getQuickSeed();
    }

    async handleMessage() {
        return false;
    }

    async handleReaction() {
        return false;
    }

    async checkPersonBelow(force = false) {
        const now = new Date();
        const today = getWarsawDateKey(now);
        const weekday = getWarsawDayIndex(now);

        await this.ensureTables();

        const channels = await this.db.prepare(`
            SELECT ac.*
            FROM activity_channels ac
            WHERE ac.activityType = 'person_below'
        `).all();

        const list = Array.isArray(channels) ? channels : [];
        if (!Array.isArray(channels)) {
            await this.log('warn', 'PersonBelow: niepoprawny wynik zapytania activity_channels');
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
                            [channelData.channelId, 'person_below'],
                        );
                        await this.log(
                            'warn',
                            `PersonBelow: usunięto nieistniejący kanał ${channelData.channelId} (guildId=${channelData.guildId || 'n/a'})`,
                        );
                        continue;
                    }
                    throw err;
                }
                if (!channel) continue;

                const settings = safeParseSettings(channelData?.settings);
                if (!isDayAllowed(settings?.days, weekday)) continue;

                const lastPost = await this.db.prepare(`
                    SELECT lastPostAt FROM person_below_cooldown
                    WHERE channelId = ? AND DATE(lastPostAt) = ?
                `).get(channelData.channelId, today);
                if (lastPost && !force) continue;

                const seedText = await this.generateUniqueSeed(channelData.channelId);
                await this.postPersonBelow(channel, seedText, channelData);

                const mysqlNow = formatMysqlDateTime(now);
                await this.db.prepare(`
                    REPLACE INTO person_below_cooldown (channelId, lastPostAt)
                    VALUES (?, ?)
                `).run(channelData.channelId, mysqlNow);

                await this.log('info', `Opublikowano Czy osoba poniżej w kanale ${channel.name}.`);
            } catch (error) {
                await this.log('error', `Błąd podczas publikowania Czy osoba poniżej w kanale ${channelData.channelId}: ${error.message}`);
            }
        }
    }

    async postPersonBelow(channel, seedText, channelData) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('pl-PL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Europe/Warsaw',
        });
        const settings = safeParseSettings(channelData?.settings);
        const mentionText = getRoleMention(settings?.roleId);
        const container = this.createContainer(seedText, dateStr, mentionText);
        const buttons = this.createButtons(null);

        if (channel.type === ChannelType.GuildForum) {
            const thread = await channel.threads.create({
                name: `Czy osoba poniżej – ${dateStr}`,
                message: {
                    flags: ['IsComponentsV2'],
                    components: [container, ...buttons],
                },
            });
            const starter = await thread.fetchStarterMessage().catch(() => null);
            if (starter) {
                await this.storePost(starter, channelData, seedText);
                const updatedButtons = this.createButtons(starter.id);
                await starter.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
            }
        } else {
            const msg = await channel.send({
                flags: ['IsComponentsV2'],
                components: [container, ...buttons],
            });
            await this.storePost(msg, channelData, seedText);
            const updatedButtons = this.createButtons(msg.id);
            await msg.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
        }

        try {
            await this.markUsed(channelData.channelId, `Czy osoba poniżej ${seedText}?`);
        } catch {}
    }

    createContainer(seedText, dateStr, mentionText = '') {
        const accent = parseInt((this.bot?.config?.mainColor || '#904EBF').replace(/^#/, ''), 16);
        const arrow = '<a:strzalkaniebienka:1486064312786092163>';
        const content = [
            `${arrow} **Czy osoba poniżej ${seedText}?**`,
            mentionText ? `${arrow} **Ping:** ${mentionText}` : null,
            `${arrow} **Odpowiedz Tak lub Nie, potem dopisz własne pytanie.**`,
        ].filter(Boolean).join('\n');

        return new ContainerBuilder()
            .setAccentColor(accent)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## Czy osoba poniżej — ${dateStr}`),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    }

    createButtons(messageId, disabled = false) {
        const safeId = messageId || 'pending';
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`person_below:vote:${safeId}:yes`)
                .setLabel('Tak')
                .setStyle(ButtonStyle.Success)
                .setDisabled(disabled),
            new ButtonBuilder()
                .setCustomId(`person_below:vote:${safeId}:no`)
                .setLabel('Nie')
                .setStyle(ButtonStyle.Danger)
                .setDisabled(disabled),
        );
        return [row];
    }

    async ensureTables() {
        if (this.tablesReady) return;
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS person_below_cooldown (
                channelId VARCHAR(64) PRIMARY KEY,
                lastPostAt DATETIME DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS person_below_posts (
                message_id VARCHAR(64) PRIMARY KEY,
                channel_id VARCHAR(64) NOT NULL,
                guild_id VARCHAR(64) NOT NULL,
                seed_text VARCHAR(160) NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                author_id VARCHAR(64) NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        try {
            await this.db.execute(`ALTER TABLE person_below_posts ADD COLUMN author_id VARCHAR(64) NULL`);
        } catch {}
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS person_below_votes (
                message_id VARCHAR(64) NOT NULL,
                user_id VARCHAR(64) NOT NULL,
                vote_value VARCHAR(8) NOT NULL,
                voted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (message_id, user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS person_below_recent (
                channel_id VARCHAR(64) NOT NULL,
                question_norm VARCHAR(200) NOT NULL,
                used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (channel_id, question_norm)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        this.tablesReady = true;
    }

    async storePost(message, channelData, seedText) {
        await this.ensureTables();
        if (!message?.id) return;
        const mysqlNow = formatMysqlDateTime(new Date());
        await this.db.prepare(`
            REPLACE INTO person_below_posts (message_id, channel_id, guild_id, seed_text, created_at, author_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            message.id,
            message.channel?.id || channelData.channelId,
            message.guild?.id || channelData.guildId || '',
            seedText,
            mysqlNow,
            null,
        );
    }

    async generateSeed() {
        const fallback = FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
        try {
            const groqKey = (process.env.GROQ_API_KEY || '').trim();
            let raw = '';

            if (groqKey) {
                const groqClient = new Groq({ apiKey: groqKey });
                const response = await groqClient.chat.completions.create({
                    model: GROQ_MODEL,
                    temperature: 0.7,
                    max_tokens: 60,
                    messages: [
                        { role: 'system', content: 'Jesteś pomocnym asystentem.' },
                        { role: 'user', content: AI_PROMPT },
                    ],
                });
                raw = String(response?.choices?.[0]?.message?.content || '').trim();
            }

            if (!raw) {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 12000);
                const res = await fetch(AI_ENDPOINT, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: AI_MODEL,
                        prompt: AI_PROMPT,
                        stream: false,
                    }),
                    signal: controller.signal,
                });
                clearTimeout(timeout);
                if (!res.ok) return fallback;
                const data = await res.json();
                raw = (data && data.response ? String(data.response) : '').trim();
            }

            const cleaned = normalizeText(raw);
            if (!isSeedValid(cleaned)) return fallback;
            return cleaned;
        } catch {
            return fallback;
        }
    }

    async generateUniqueSeed(channelId) {
        const fallback = this.getQuickSeed();
        for (let i = 0; i < 6; i++) {
            const seed = await this.generateSeed();
            if (!(await this.isRecentlyUsed(channelId, `Czy osoba poniżej ${seed}?`))) {
                return seed;
            }
        }
        return fallback;
    }

    async isRecentlyUsed(channelId, question) {
        const norm = normalizeQuestion(question);
        const row = await this.db
            .prepare(
                `SELECT question_norm FROM person_below_recent
                 WHERE channel_id = ?
                   AND question_norm = ?
                   AND used_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                 LIMIT 1`,
            )
            .get(channelId, norm);
        return !!row;
    }

    async markUsed(channelId, question) {
        const norm = normalizeQuestion(question);
        await this.db
            .prepare(
                `REPLACE INTO person_below_recent (channel_id, question_norm, used_at)
                 VALUES (?, ?, CURRENT_TIMESTAMP)`,
            )
            .run(channelId, norm);
    }

    buildModal(interaction, defaultText, messageId, voteValue) {
        const modal = new ModalBuilder()
            .setCustomId(`person_below:modal:${messageId || interaction.message?.id || 'unknown'}:${voteValue || 'yes'}`)
            .setTitle('Nowe pytanie Tak/Nie');

        const input = new TextInputBuilder()
            .setCustomId('person_below_text')
            .setLabel('Pytanie do użytkownika poniżej')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(120)
            .setValue(defaultText || 'Czy osoba poniżej ');

        const row = new ActionRowBuilder().addComponents(input);
        modal.addComponents(row);
        return modal;
    }
}

module.exports = PersonBelowHandler;

function normalizeText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim().replace(/\?+$/, '');
}

function normalizeQuestion(text) {
    return normalizeText(text).toLowerCase();
}

function isSeedValid(text) {
    if (!text || text.length < 6) return false;
    if (text.length > 80) return false;
    if (/[•\n]/.test(text)) return false;
    if (/http|https|www\./i.test(text)) return false;
    if (/[\/]/.test(text)) return false;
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
