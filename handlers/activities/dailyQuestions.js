const instance = require('../../config/instance');
const BaseActivityHandler = require('./base');
const { ChannelType, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder } = require('discord.js');

const QUESTIONS = [
    "Jaki jest twój ulubiony kolor i dlaczego?",
    "Opowiedz o swoim najlepszym wspomnieniu z dzieciństwa.",
    "Jakie jest twoje ulubione danie i jak je przyrządzasz?",
    "Gdybyś mógł podróżować w czasie, dokąd byś się udał?",
    "Jaki jest twój ulubiony film i dlaczego?",
    "Opisz swoje marzenie o idealnym dniu.",
    "Jakie hobby sprawia ci najwięcej radości?",
    "Gdybyś mógł mieć jakąkolwiek supermoc, jaką byś wybrał?",
    "Jaki jest twój ulubiony cytat lub powiedzenie?",
    "Opowiedz o osobie, która najbardziej cię inspirowała.",
    "Jakie jest twoje ulubione miejsce na ziemi?",
    "Gdybyś mógł zmienić jedną rzecz na świecie, co by to było?",
    "Jaki jest twój ulubiony sposób spędzania wolnego czasu?",
    "Opisz swój idealny urlop.",
    "Jakie umiejętności chciałbyś się nauczyć?",
    "Jaki jest twój ulubiony gatunek muzyki?",
    "Opowiedz o książce, która zmieniła twoje życie.",
    "Jakie jest twoje ulubione zwierzę i dlaczego?",
    "Gdybyś mógł spotkać dowolną historyczną postać, kogo byś wybrał?",
    "Jaki jest twój ulubiony sport do oglądania lub uprawiania?"
];

const AI_ENDPOINT = `${instance.aiGenerateUrl}`;
const AI_MODEL = 'qwen2.5:3b';
const Groq = require('groq-sdk');
const GROQ_MODEL = 'groq/compound-mini';
const AI_PROMPT = [
    'Jesteś kreatywnym moderatorem Discorda.',
    'Wymyśl JEDNO krótkie, angażujące pytanie dnia po polsku dla społeczności.',
    'Zasady:',
    '- 1 zdanie.',
    '- maks 120 znaków.',
    '- bez numeracji, bez wypunktowań.',
    '- bez cudzysłowów i bez emoji.',
    '- bez polityki, religii i tematów NSFW.',
    '- bez wiadomości z dnia, newsów, dat i konkretnych dni tygodnia.',
    '- bez egzotycznych lub zmyślonych słów.',
    '- neutralne i przyjazne.',
    '- bez wulgaryzmów, bez slashy typu "chciałbyś/zrobiłbyś".',
    '- poprawna gramatyka i naturalny polski.',
    'Zwróć wyłącznie treść pytania zakończoną znakiem "?".',
].join('\n');

class DailyQuestionsHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.questions = QUESTIONS;
        this.tablesReady = false;
    }

    async handleMessage(message, activityData) {
        return false;
    }

    async checkDailyQuestions(force = false) {
        const now = new Date();
        const today = getWarsawDateKey(now);
        const weekday = getWarsawDayIndex(now);

        await this.ensureTables();

        const channels = await this.db.prepare(`
            SELECT ac.*
            FROM activity_channels ac
            WHERE ac.activityType = 'daily_questions'
        `).all();

        const list = Array.isArray(channels) ? channels : [];
        if (!Array.isArray(channels)) {
            await this.log('warn', 'Daily questions: niepoprawny wynik zapytania activity_channels');
        }
        if (force) {
            await this.log('info', `Daily questions (force): znaleziono ${list.length} kanałów`);
        } else if (list.length === 0) {
            await this.log('warn', 'Daily questions: brak kanałów w activity_channels');
        }

        for (const channelData of list) {
            try {
                if (channelData?.guildId && !this.bot.guilds.cache.has(channelData.guildId)) {
                    if (force) {
                        await this.log('info', `Daily questions (force): pomijam kanał ${channelData.channelId} (guildId=${channelData.guildId}) - guild poza shardem/cache`);
                    }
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
                            [channelData.channelId, 'daily_questions'],
                        );
                        await this.log(
                            'warn',
                            `Daily questions: usunięto nieistniejący kanał ${channelData.channelId} (guildId=${channelData.guildId || 'n/a'})`,
                        );
                        continue;
                    }
                    throw err;
                }
                if (!channel) continue;
                if (force) {
                    await this.log('info', `Daily questions (force): kanał ${channel.name || 'n/a'} (${channel.id}), type=${channel.type}`);
                }

                const uniqueKey = `${channelData.channelId}:${today}`;
                const lastPost = await this.db.prepare(`
                    SELECT usedAt FROM daily_questions_used
                    WHERE questionId = ?
                `).get(uniqueKey);

                if (lastPost && !force) continue;
                if (lastPost && force) {
                    await this.log('info', `Daily questions (force): pomijam cooldown dla ${channel.id}`);
                }

                const settings = safeParseSettings(channelData?.settings);
                if (!isDayAllowed(settings?.days, weekday)) {
                    if (force) {
                        await this.log('info', `Daily questions (force): dzień niedozwolony dla ${channel.id}`);
                    }
                    continue;
                }

                const question = await this.generateQuestion(channelData, channel);

                if (force) {
                    await this.log('info', `Daily questions (force): wysyłam do ${channel.id}`);
                }
                await this.postDailyQuestion(channel, question, channelData);

                const mysqlNow = formatMysqlDateTime(now);
                await this.db.prepare(`
                    REPLACE INTO daily_questions_used (questionId, usedAt)
                    VALUES (?, ?)
                `).run(uniqueKey, mysqlNow);
                await this.markQuestionUsed(channel.id, question);

                await this.log('info', `Opublikowano pytanie dnia w kanale ${channel.name} (${channel.id}): "${question}"`);

            } catch (error) {
                await this.log('error', `Błąd podczas publikowania pytania dnia w kanale ${channelData.channelId}: ${error.message}`);
            }
        }
    }

    async postDailyQuestion(channel, question, channelData) {
        const now = new Date();
        const dateStr = now.toLocaleDateString('pl-PL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Europe/Warsaw',
        });
        const settings = safeParseSettings(channelData?.settings);
        const mentionText = getRoleMention(settings?.roleId);
        const container = this.createQuestionContainer(question, dateStr, mentionText);

        if (channel.type === ChannelType.GuildForum) {
            const thread = await channel.threads.create({
                name: `Pytanie dnia – ${dateStr}`,
                message: {
                    flags: ['IsComponentsV2'],
                    components: [container],
                },
            });

            try {
                await thread.pin();
            } catch (error) {
            }

        } else {
            await channel.send({
                flags: ['IsComponentsV2'],
                components: [container],
            });
        }
    }

    getQuestion(id) {
        return this.questions[id] || null;
    }

    getTestQuestion() {
        return this.questions[Math.floor(Math.random() * this.questions.length)];
    }

    getStats() {
        const usedCount = this.db.prepare('SELECT COUNT(*) as count FROM daily_questions_used').get().count;
        return {
            totalQuestions: this.questions.length,
            usedQuestions: usedCount,
            availableQuestions: this.questions.length - usedCount
        };
    }

    async generateQuestion(channelData, channel) {
        const fallback = await this.getUnusedFallbackQuestion(channelData?.channelId);
        try {
            const todayKey = getWarsawDateKey(new Date());
            const channelId = channelData?.channelId || '';
            const guildId = channel?.guild?.id || '';

            for (let attempt = 0; attempt < 6; attempt++) {
                const seed = `${todayKey}:${channelId}:${guildId}:attempt-${attempt}`;
                const prompt = `${AI_PROMPT}\n\nKontekst:\n- Serwer: ${channel?.guild?.name || 'Nieznany'}\n- Seed: ${seed}`;
                const candidate = await this.requestQuestionFromAi(prompt);
                if (!candidate) continue;
                if (await this.hasQuestionBeenUsed(channelId, candidate)) continue;
                return candidate;
            }

            return fallback;
        } catch {
            return fallback;
        }
    }

    async requestQuestionFromAi(prompt) {
        const groqKey = (process.env.GROQ_API_KEY || '').trim();
        let raw = '';

        if (groqKey) {
            const groqClient = new Groq({ apiKey: groqKey });
            const response = await groqClient.chat.completions.create({
                model: GROQ_MODEL,
                temperature: 0.9,
                max_tokens: 120,
                messages: [
                    { role: 'system', content: 'Jesteś pomocnym asystentem.' },
                    { role: 'user', content: prompt },
                ],
            });
            raw = String(response?.choices?.[0]?.message?.content || '').trim();
            if (raw) {
                await this.log('info', `Daily questions: Groq OK (${GROQ_MODEL})`);
            } else {
                await this.log('warn', `Daily questions: Groq empty response (${GROQ_MODEL})`);
            }
        } else {
            await this.log('warn', 'Daily questions: brak GROQ_API_KEY');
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
            await this.log('info', `Daily questions: fallback lokalne AI (${AI_MODEL})`);
        }

        const singleLine = raw.split('\n').find(Boolean) || '';
        const cleaned = singleLine.replace(/^["'„”]+|["'„”]+$/g, '').trim();
        const normalized = normalizeQuestion(cleaned);
        return isQuestionValid(normalized) ? normalized : '';
    }

    async ensureTables() {
        if (this.tablesReady) return;
        await this.db.execute(`
            CREATE TABLE IF NOT EXISTS daily_questions_used_history (
                channel_id VARCHAR(64) NOT NULL,
                question_norm VARCHAR(200) NOT NULL,
                used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (channel_id, question_norm)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        this.tablesReady = true;
    }

    async hasQuestionBeenUsed(channelId, question) {
        const norm = normalizeQuestionKey(question);
        const row = await this.db.prepare(`
            SELECT question_norm
            FROM daily_questions_used_history
            WHERE channel_id = ?
              AND question_norm = ?
            LIMIT 1
        `).get(channelId, norm);
        return !!row;
    }

    async markQuestionUsed(channelId, question) {
        const norm = normalizeQuestionKey(question);
        await this.db.prepare(`
            REPLACE INTO daily_questions_used_history (channel_id, question_norm, used_at)
            VALUES (?, ?, ?)
        `).run(channelId, norm, formatMysqlDateTime(new Date()));
    }

    async getUnusedFallbackQuestion(channelId) {
        const entries = [...this.questions];
        shuffle(entries);

        for (const question of entries) {
            if (!(await this.hasQuestionBeenUsed(channelId, question))) {
                return normalizeQuestion(question);
            }
        }

        return normalizeQuestion(entries[0] || this.questions[0] || 'Jak minął Ci dzień?');
    }

    createQuestionContainer(question, dateStr, mentionText = '') {
        const accent = parseInt((this.bot?.config?.mainColor || '#904EBF').replace(/^#/, ''), 16);
        const arrow = '<a:strzalkaniebienka:1486064312786092163>';
        const content = [
            `${arrow} **Pytanie:** ${question}`,
            mentionText ? `${arrow} **Ping:** ${mentionText}` : null,
            `${arrow} **Jak odpowiedzieć?** Napisz swoją odpowiedź poniżej.`,
        ].join('\n');

        return new ContainerBuilder()
            .setAccentColor(accent)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## ❓ Pytanie dnia — ${dateStr}`),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    }
}

module.exports = DailyQuestionsHandler;

function normalizeQuestion(text) {
    if (!text) return '';
    let out = String(text).replace(/\s+/g, ' ').trim();
    out = out.replace(/[“”]/g, '"').replace(/[„”]/g, '"');
    out = out.replace(/\s*\/\s*/g, ' lub ');
    out = out.replace(/\s+\?/g, '?').replace(/\?+$/, '?');
    if (!out.endsWith('?')) out = `${out}?`;
    return out;
}

function normalizeQuestionKey(text) {
    return normalizeQuestion(text).toLowerCase();
}

function isQuestionValid(text) {
    if (!text || text.length < 8) return false;
    if (text.length > 120) return false;
    if (!/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(text)) return false;
    if (/[•\n]/.test(text)) return false;
    if (/http|https|www\./i.test(text)) return false;
    if (/[\/]/.test(text)) return false;
    if (/\b(dzisiaj|dzisiaj|dziś|wczoraj|jutro|news|wiadomości|wiadomosci)\b/i.test(text)) return false;
    if (/\b(poniedziałek|wtorek|środa|czwartek|piątek|sobota|niedziela)\b/i.test(text)) return false;
    if (/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(text)) return false;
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
