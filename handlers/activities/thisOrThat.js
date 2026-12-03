const instance = require('../../config/instance');
const BaseActivityHandler = require('./base');
const { ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const Groq = require('groq-sdk');

const AI_ENDPOINT = `${instance.aiGenerateUrl}`;
const AI_MODEL = 'qwen2.5:3b';
const GROQ_MODEL = 'groq/compound-mini';

const AI_PROMPT = [
    'Jesteś kreatywnym moderatorem Discorda.',
    'Wymyśl JEDNO pytanie typu "Co wolisz?" po polsku.',
    'Zwróć DOKŁADNIE dwie krótkie opcje, rozdzielone znakiem " | ".',
    'Zasady:',
    '- każda opcja max 4 słowa.',
    '- bez numeracji, bez wypunktowań, bez emoji.',
    '- bez polityki, religii i tematów NSFW.',
    '- bez newsów, dat i dni tygodnia.',
    '- bez slashy typu "pies/kot".',
    '- unikaj oklepanych par typu kawa/herbata, lato/zima, film/serial, dzień/noc.',
    '- stawiaj na różnorodne, codzienne tematy: jedzenie, hobby, styl życia, rozrywka, szkoła, internet, podróże.',
    '- nie powtarzaj motywu napojów ani jedzenia, jeśli ostatnie przykłady też ich dotyczyły.',
    '- poprawny, naturalny polski.',
    'Zwróć wyłącznie dwie opcje, nic więcej.',
].join('\n');

const FALLBACKS = [
    ['Plaża', 'Góry'],
    ['Poranek bez budzika', 'Drzemka w dzień'],
    ['Książka', 'Komiks'],
    ['Słodkie', 'Słone'],
    ['Muzyka', 'Podcast'],
    ['Wschód słońca', 'Zachód słońca'],
    ['Rower', 'Rolki'],
    ['Planszówki', 'Gry online'],
    ['Miasto', 'Wieś'],
    ['Deszcz', 'Śnieg'],
    ['Pizza', 'Burger'],
    ['YouTube', 'Netflix'],
    ['SMS', 'Notatka głosowa'],
    ['Kino', 'Domowy seans'],
    ['Pies', 'Kot'],
    ['Sok pomarańczowy', 'Lemoniada'],
    ['Spontaniczny wyjazd', 'Dokładny plan'],
    ['Komedia', 'Thriller'],
    ['Wcześnie wstać', 'Długo spać'],
    ['Zakupy online', 'Zakupy stacjonarne'],
    ['Tatry', 'Bałtyk'],
    ['Siłownia', 'Spacer'],
    ['Wieczór z ludźmi', 'Wieczór solo'],
    ['Memy', 'TikToki'],
    ['Pisanie ręczne', 'Pisanie na klawiaturze'],
    ['Sushi', 'Tacos'],
    ['Klocki LEGO', 'Puzzle'],
    ['Wakacje aktywne', 'Wakacje all inclusive'],
    ['Telefon', 'Laptop'],
    ['Basen', 'Jezioro'],
    ['Wyjazd w ciemno', 'Plan miesiąc wcześniej'],
    ['Domówka', 'Wieczór na mieście'],
    ['Analogowy zegarek', 'Smartwatch'],
];

const DISALLOWED_OPTION_PATTERNS = [
    /\bkaw(a|e|ą|y)?\b/i,
    /\bherbat(a|e|ą|y)?\b/i,
    /\bkawa z mlekiem\b/i,
    /\bzielon(a|ej)? herbata\b/i,
];

const RECENT_PAIR_LIMIT = 12;

class ThisOrThatHandler extends BaseActivityHandler {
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

    async checkThisOrThat(force = false) {
        const now = new Date();
        const today = getWarsawDateKey(now);
        const weekday = getWarsawDayIndex(now);

        await this.ensureTables();

        const channels = await this.db.prepare(`
            SELECT ac.*
            FROM activity_channels ac
            WHERE ac.activityType = 'this_or_that'
        `).all();

        const list = Array.isArray(channels) ? channels : [];
        if (!Array.isArray(channels)) {
            await this.log('warn', 'ThisOrThat: niepoprawny wynik zapytania activity_channels');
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
                            [channelData.channelId, 'this_or_that'],
                        );
                        await this.log(
                            'warn',
                            `ThisOrThat: usunięto nieistniejący kanał ${channelData.channelId} (guildId=${channelData.guildId || 'n/a'})`,
                        );
                        continue;
                    }
                    throw err;
                }
                if (!channel) continue;

                const lastPost = await this.db.prepare(`
                    SELECT lastPollAt FROM this_or_that_cooldown
                    WHERE channelId = ? AND DATE(lastPollAt) = ?
                `).get(channelData.channelId, today);

                if (lastPost && !force) continue;

                const settings = safeParseSettings(channelData?.settings);
                if (!isDayAllowed(settings?.days, weekday)) continue;

                const [left, right] = await this.generateOptions(channelData, channel);
                await this.postThisOrThat(channel, left, right, channelData);
                await this.markPairUsed(channelData.channelId, left, right);

                const mysqlNow = formatMysqlDateTime(now);
                await this.db.prepare(`
                    REPLACE INTO this_or_that_cooldown (channelId, lastPollAt)
                    VALUES (?, ?)
                `).run(channelData.channelId, mysqlNow);

                await this.log('info', `Opublikowano Co wolisz? w kanale ${channel.name}: "${left}" vs "${right}"`);
            } catch (error) {
                await this.log('error', `Błąd podczas publikowania Co wolisz? w kanale ${channelData.channelId}: ${error.message}`);
            }
        }
    }

    async postThisOrThat(channel, left, right, channelData) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('pl-PL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Europe/Warsaw',
        });
        const settings = safeParseSettings(channelData?.settings);
        const mentionText = getRoleMention(settings?.roleId);
        const container = this.createPollContainer(left, right, dateStr, mentionText);
        const components = this.createVoteButtons(null, left, right);

        if (channel.type === ChannelType.GuildForum) {
            const thread = await channel.threads.create({
                name: `Co wolisz? – ${dateStr}`,
                message: {
                    flags: ['IsComponentsV2'],
                    components: [container, ...components],
                },
            });
            const starter = await thread.fetchStarterMessage().catch(() => null);
            if (starter) {
                await this.storePoll(starter, channelData, left, right);
                const updatedButtons = this.createVoteButtons(starter.id, left, right);
                await starter.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
            }
        } else {
            const msg = await channel.send({
                flags: ['IsComponentsV2'],
                components: [container, ...components],
            });
            await this.storePoll(msg, channelData, left, right);
            const updatedButtons = this.createVoteButtons(msg.id, left, right);
            await msg.edit({ flags: ['IsComponentsV2'], components: [container, ...updatedButtons] }).catch(() => {});
        }
    }

    async generateOptions(channelData, channel) {
        const fallback = await this.getUnusedFallback(channelData?.channelId);
        try {
            const todayKey = getWarsawDateKey(new Date());
            const seed = `${todayKey}:${channelData?.channelId || ''}:${channel?.guild?.id || ''}`;
            const recentPairs = await this.getRecentPairs(channelData?.channelId);
            const recentPairsText = recentPairs.length
                ? recentPairs.map(([left, right]) => `- ${left} | ${right}`).join('\n')
                : '- brak';
            const prompt = [
                AI_PROMPT,
                '',
                'Kontekst:',
                `- Serwer: ${channel?.guild?.name || 'Nieznany'}`,
                `- Seed: ${seed}`,
                '- Ostatnio użyte pary, których nie wolno powtarzać ani robić bardzo podobnych:',
                recentPairsText,
            ].join('\n');

            for (let attempt = 0; attempt < 4; attempt += 1) {
                const raw = await this.fetchGeneratedOptions(prompt);
                const [left, right] = parseOptions(raw);
                if (!isOptionValid(left) || !isOptionValid(right)) {
                    continue;
                }
                if (isOverusedTopic(left, right)) {
                    continue;
                }
                if (isTooSimilarPair(left, right)) {
                    continue;
                }
                if (isTooSimilarToRecent(left, right, recentPairs)) {
                    continue;
                }
                if (await this.hasPairBeenUsed(channelData?.channelId, left, right)) {
                    continue;
                }
                return [left, right];
            }

            return fallback;
        } catch {
            return fallback;
        }
    }

    async fetchGeneratedOptions(prompt) {
        const groqKey = (process.env.GROQ_API_KEY || '').trim();

        if (groqKey) {
            try {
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
                const raw = String(response?.choices?.[0]?.message?.content || '').trim();
                if (raw) {
                    await this.log('info', `ThisOrThat: Groq OK (${GROQ_MODEL})`);
                    return raw;
                }
                await this.log('warn', `ThisOrThat: Groq empty response (${GROQ_MODEL})`);
            } catch (error) {
                await this.log('warn', `ThisOrThat: Groq error (${GROQ_MODEL}): ${error?.message || error}`);
            }
        } else {
            await this.log('warn', 'ThisOrThat: brak GROQ_API_KEY');
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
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
            if (!res.ok) return '';
            const data = await res.json();
            const raw = (data && data.response ? String(data.response) : '').trim();
            if (raw) {
                await this.log('info', `ThisOrThat: fallback lokalne AI (${AI_MODEL})`);
            }
            return raw;
        } finally {
            clearTimeout(timeout);
        }
    }

    createPollContainer(left, right, dateStr, mentionText = '') {
        const accent = parseInt((this.bot?.config?.mainColor || '#904EBF').replace(/^#/, ''), 16);
        const arrow = '<a:strzalkaniebienka:1486064312786092163>';
        const content = [
            `${arrow} **${left}**`,
            `${arrow} **${right}**`,
            mentionText ? `${arrow} **Ping:** ${mentionText}` : null,
            `${arrow} **Głosuj przyciskiem poniżej.**`,
        ].filter(Boolean).join('\n');

        return new ContainerBuilder()
            .setAccentColor(accent)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## 🤔 Co wolisz? — ${dateStr}`),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    }

    createVoteButtons(messageId, left, right, voteStats = { total: 0, a: 0, b: 0 }) {
        const total = voteStats.total || 0;
        const pctA = total > 0 ? Math.round((voteStats.a / total) * 100) : 0;
        const pctB = total > 0 ? Math.round((voteStats.b / total) * 100) : 0;
        const safeId = messageId || 'pending';
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`this_or_that:vote:${safeId}:0`)
                .setLabel(`${left} (${pctA}%)`)
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`this_or_that:vote:${safeId}:1`)
                .setLabel(`${right} (${pctB}%)`)
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`this_or_that:voters:${safeId}`)
                .setLabel('Lista głosów')
                .setStyle(ButtonStyle.Secondary),
        );
        return [row];
    }

    async ensureTables() {
        if (this.tablesReady) return;
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS this_or_that_posts (
                message_id VARCHAR(64) PRIMARY KEY,
                channel_id VARCHAR(64) NOT NULL,
                guild_id VARCHAR(64) NOT NULL,
                option_a VARCHAR(120) NOT NULL,
                option_b VARCHAR(120) NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS this_or_that_votes (
                message_id VARCHAR(64) NOT NULL,
                user_id VARCHAR(64) NOT NULL,
                option_index INT NOT NULL,
                voted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (message_id, user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS this_or_that_used_history (
                channel_id VARCHAR(64) NOT NULL,
                pair_norm VARCHAR(255) NOT NULL,
                used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (channel_id, pair_norm)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        this.tablesReady = true;
    }

    async hasPairBeenUsed(channelId, left, right) {
        const channel = String(channelId || '').trim();
        if (!channel) return false;
        const pairNorm = normalizePairKey(left, right);
        const row = await this.db.prepare(`
            SELECT pair_norm
            FROM this_or_that_used_history
            WHERE channel_id = ?
              AND pair_norm = ?
            LIMIT 1
        `).get(channel, pairNorm);
        return !!row;
    }

    async markPairUsed(channelId, left, right) {
        const channel = String(channelId || '').trim();
        if (!channel) return;
        const pairNorm = normalizePairKey(left, right);
        await this.db.prepare(`
            REPLACE INTO this_or_that_used_history (channel_id, pair_norm, used_at)
            VALUES (?, ?, ?)
        `).run(channel, pairNorm, formatMysqlDateTime(new Date()));
    }

    async getRecentPairs(channelId, limit = RECENT_PAIR_LIMIT) {
        const channel = String(channelId || '').trim();
        if (!channel) return [];

        const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(50, Math.floor(limit))) : RECENT_PAIR_LIMIT;
        const rows = await this.db.prepare(`
            SELECT option_a, option_b
            FROM this_or_that_posts
            WHERE channel_id = ?
            ORDER BY created_at DESC
            LIMIT ${safeLimit}
        `).all(channel);

        return Array.isArray(rows)
            ? rows
                .map((row) => [normalizeOption(row?.option_a), normalizeOption(row?.option_b)])
                .filter(([left, right]) => left && right)
            : [];
    }

    async getUnusedFallback(channelId) {
        const entries = [...FALLBACKS];
        shuffle(entries);

        for (const [left, right] of entries) {
            if (!(await this.hasPairBeenUsed(channelId, left, right))) {
                return [left, right];
            }
        }

        return entries[0] || FALLBACKS[0] || ['Kawa', 'Herbata'];
    }

    async storePoll(message, channelData, left, right) {
        await this.ensureTables();
        if (!message?.id) return;
        const mysqlNow = formatMysqlDateTime(new Date());
        await this.db.prepare(`
            REPLACE INTO this_or_that_posts (message_id, channel_id, guild_id, option_a, option_b, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            message.id,
            message.channel?.id || channelData.channelId,
            message.guild?.id || channelData.guildId || '',
            left,
            right,
            mysqlNow,
        );
    }
}

module.exports = ThisOrThatHandler;

function parseOptions(raw) {
    const line = String(raw || '').split('\n').find(Boolean) || '';
    const cleaned = line.replace(/^["'„”]+|["'„”]+$/g, '').trim();
    const parts = cleaned.split('|').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return [normalizeOption(parts[0]), normalizeOption(parts[1])];
    const alt = cleaned.split(' vs ').map((p) => p.trim()).filter(Boolean);
    if (alt.length >= 2) return [normalizeOption(alt[0]), normalizeOption(alt[1])];
    return [normalizeOption(cleaned), ''];
}

function normalizeOption(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function isOptionValid(text) {
    if (!text || text.length < 2) return false;
    if (text.length > 40) return false;
    if (/[•\n]/.test(text)) return false;
    if (/http|https|www\./i.test(text)) return false;
    if (/[\/]/.test(text)) return false;
    return true;
}

function isOverusedTopic(left, right) {
    const values = [left, right].map((value) => String(value || '').trim()).filter(Boolean);
    return values.some((value) => DISALLOWED_OPTION_PATTERNS.some((pattern) => pattern.test(value)));
}

function isTooSimilarPair(left, right) {
    const leftTokens = tokenizeOption(left);
    const rightTokens = tokenizeOption(right);
    if (leftTokens.length === 0 || rightTokens.length === 0) return true;
    if (leftTokens.join(' ') === rightTokens.join(' ')) return true;
    const sharedTokens = leftTokens.filter((token) => rightTokens.includes(token));
    return sharedTokens.length > 0;
}

function isTooSimilarToRecent(left, right, recentPairs) {
    const currentTokens = new Set([...tokenizeOption(left), ...tokenizeOption(right)]);
    if (currentTokens.size === 0) return true;

    return recentPairs.some(([recentLeft, recentRight]) => {
        const recentTokens = new Set([...tokenizeOption(recentLeft), ...tokenizeOption(recentRight)]);
        let overlap = 0;
        for (const token of currentTokens) {
            if (recentTokens.has(token)) overlap += 1;
        }
        return overlap >= 2;
    });
}

function tokenizeOption(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token && token.length > 2);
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

function normalizePairKey(left, right) {
    const normalized = [left, right]
        .map((value) =>
            String(value || '')
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/\s+/g, ' ')
                .trim(),
        )
        .filter(Boolean)
        .sort();

    return normalized.join(' | ').slice(0, 255);
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}
