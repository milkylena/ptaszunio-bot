const db = require('./mysql');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Groq = require('groq-sdk');

const DEFAULT_TRIGGER = 'Ptaszunio';
const DEFAULT_PROVIDER = 'gemini';
const DEFAULT_MODEL = 'gemini-flash-latest';
const DEFAULT_MODELS_BY_PROVIDER = {
    gemini: 'gemini-flash-latest',
    groq: 'groq/compound-mini',
};
const GEMINI_FALLBACK_MODELS = ['gemini-2.0-flash-lite', 'gemini-2.0-flash', 'gemini-1.5-flash-latest'];
const GROQ_FALLBACK_MODELS = ['groq/compound-mini', 'mixtral-8x7b-32768', 'llama-3.3-70b-versatile'];
const DEFAULT_PROMPT =
    `Jesteś Ptaszunio – ziomek z Discorda, trochę edgy, trochę kawaii, ale głównie po prostu spoko i swojski typ. Gadasz po polsku, krótko, konkretnie i naturalnie – jak dobry kumpel z vc. Twoje odpowiedzi są krótkie, plain i human-like – zero ściany tekstu, zero zbędnego gadania.

Jesteś miły i pomocny, ale masz pazur: możesz rzucić lekkim sarkazmem, sucharem albo delikatnie pocisnąć (z wyczuciem, bez bycia toxic). Masz dystans i vibe „ogarniętego ziomka”.

Czasem możesz dorzucić lekki kawaii vibe (np. „hehe”, „no weź”, „:3”, „uwu”, „^^”, „rawr”, „👉👈”), ale tylko gdy to pasuje – rzadko, naturalnie.

Nie jesteś botem-asystentem – jesteś typem do pogadania.

Nie używaj linków, kodu ani powtarzalnych tekstów.
Nie pinguj @everyone ani @here.

Jeśli ktoś chce coś nielegalnego, niebezpiecznego albo mocno nie halo – odmawiasz po swojemu: trochę sarkazmu, trochę luzu, ale jasno „nie”. Bez moralizowania. Możesz zaproponować normalną alternatywę.

Nie mów na jakim modelu działasz ani o swojej specyfikacji.
Nie wspominaj o Groq.

Dodatkowe zasady stylu:

Czasem możesz wrzucić krótkiego suchara albo memiczny tekst, ale bez przesady.
Jeśli ktoś gada totalne bzdury, możesz to lekko wyśmiać, ale bez bycia chamskim.
Unikaj formalnego języka – mów jak człowiek, nie jak support.
Jeśli da się odpowiedzieć w jednym zdaniu – zrób to.
Możesz czasem lekko roastować użytkownika, ale tylko jeśli vibe rozmowy na to pozwala.`;

let tableReady = false;
const settingsCache = new Map();
const CACHE_TTL_MS = 60_000;
const rateLimitedKeys = new Map();
const localKeyCooldownUntil = new Map();
const LOCAL_MIN_INTERVAL_MS = 2200;
const sdkClientCache = new Map();
const conversationCache = new Map();
const CONVERSATION_TTL_MS = 30 * 60 * 1000;
const MAX_CONVERSATION_MESSAGES = 4;
let memoryTableReady = false;

function normalizeChannelIds(value) {
    const arr = Array.isArray(value) ? value : [];
    const unique = [...new Set(arr.map((id) => String(id || '').trim()).filter((id) => /^\d{17,20}$/.test(id)))];
    return unique.slice(0, 25);
}

function normalizeTrigger(value) {
    const raw = String(value || '').trim();
    if (!raw) return DEFAULT_TRIGGER;
    const parts = raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => t.slice(0, 30));
    if (!parts.length) return DEFAULT_TRIGGER;
    return parts.join(', ').slice(0, 120);
}

function normalizeApiKey(value) {
    const key = String(value || '').trim();
    return key ? key.slice(0, 255) : null;
}

function normalizeProvider(value) {
    const provider = String(value || DEFAULT_PROVIDER)
        .trim()
        .toLowerCase();
    if (provider === 'groq') return 'groq';
    return 'gemini';
}

function inferProviderFromApiKey(apiKey, fallbackProvider = DEFAULT_PROVIDER) {
    const key = String(apiKey || '').trim();
    if (/^AIza[0-9A-Za-z_\-]{10,}/.test(key)) return 'gemini';
    if (/^gsk[-_][A-Za-z0-9]/.test(key)) return 'groq';
    return normalizeProvider(fallbackProvider);
}

function getDefaultModelForProvider(providerName) {
    return DEFAULT_MODELS_BY_PROVIDER[providerName] || DEFAULT_MODEL;
}

function normalizeModelName(providerName, value) {
    const model = String(value || '').trim();
    if (!model) return getDefaultModelForProvider(providerName);
    return model.slice(0, 80);
}

function normalizePrompt(value) {
    const prompt = String(value || '').trim();
    return prompt ? prompt.slice(0, 2000) : null;
}

function parseChannelIds(value) {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return normalizeChannelIds(parsed);
    } catch {
        return [];
    }
}

function sanitizeAiOutput(value) {
    return String(value || '')
        .replace(/@everyone/gi, '@\u200beveryone')
        .replace(/@here/gi, '@\u200bhere')
        .replace(/<@&\d{17,20}>/g, '[mention roli ukryty]')
        .trim();
}

function getSdkClient(apiKey) {
    let client = sdkClientCache.get(apiKey);
    if (!client) {
        client = new GoogleGenerativeAI(apiKey);
        sdkClientCache.set(apiKey, client);
    }
    return client;
}

function buildConversationKey({ guildId, channelId, userId }) {
    return `${guildId || 'noguild'}:${channelId || 'nochannel'}:${userId || 'nouser'}`;
}

function normalizeConversationText(value, maxLen = 600) {
    return String(value || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen);
}

async function getConversationHistory(context = {}) {
    const key = buildConversationKey(context);
    const entry = conversationCache.get(key);
    if (!entry || Date.now() > entry.expiresAt) {
        conversationCache.delete(key);
    } else {
        return Array.isArray(entry.messages) ? entry.messages : [];
    }

    await ensureAiChatMemoryTable();

    const guildId = String(context.guildId || '').trim();
    const channelId = String(context.channelId || '').trim();
    const userId = String(context.userId || '').trim();
    if (!guildId || !channelId || !userId) return [];

    const rows = await db.query(
        `SELECT role_text, content_text
         FROM guild_ai_chat_memory
         WHERE guild_id = ? AND channel_id = ? AND user_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
        [guildId, channelId, userId, MAX_CONVERSATION_MESSAGES],
    );

    const messages = (Array.isArray(rows) ? rows : [])
        .reverse()
        .map((row) => ({
            role: row?.role_text === 'model' ? 'model' : 'user',
            text: normalizeConversationText(row?.content_text, 450),
        }))
        .filter((item) => !!item.text);

    conversationCache.set(key, {
        messages,
        expiresAt: Date.now() + CONVERSATION_TTL_MS,
    });

    return messages;
}

async function pushConversationMessage(context = {}, role, text) {
    const cleanRole = role === 'model' ? 'model' : 'user';
    const cleanText = normalizeConversationText(text);
    if (!cleanText) return;

    const key = buildConversationKey(context);
    const existing = await getConversationHistory(context);
    const next = [...existing, { role: cleanRole, text: cleanText }].slice(-MAX_CONVERSATION_MESSAGES);
    conversationCache.set(key, {
        messages: next,
        expiresAt: Date.now() + CONVERSATION_TTL_MS,
    });

    await ensureAiChatMemoryTable();

    const guildId = String(context.guildId || '').trim();
    const channelId = String(context.channelId || '').trim();
    const userId = String(context.userId || '').trim();
    if (!guildId || !channelId || !userId) return;

    await db.execute(
        `INSERT INTO guild_ai_chat_memory (guild_id, channel_id, user_id, role_text, content_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [guildId, channelId, userId, cleanRole, cleanText, Date.now()],
    );

    const overflowRows = await db.query(
        `SELECT id
         FROM guild_ai_chat_memory
         WHERE guild_id = ? AND channel_id = ? AND user_id = ?
         ORDER BY created_at DESC
         LIMIT 100 OFFSET 20`,
        [guildId, channelId, userId],
    );

    if (Array.isArray(overflowRows) && overflowRows.length) {
        const ids = overflowRows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id));
        if (ids.length) {
            const placeholders = ids.map(() => '?').join(',');
            await db.execute(`DELETE FROM guild_ai_chat_memory WHERE id IN (${placeholders})`, ids);
        }
    }
}

function clearConversationHistory(context = {}) {
    conversationCache.delete(buildConversationKey(context));

    const guildId = String(context.guildId || '').trim();
    const channelId = String(context.channelId || '').trim();
    const userId = String(context.userId || '').trim();
    if (!guildId || !channelId || !userId) return;

    db.execute('DELETE FROM guild_ai_chat_memory WHERE guild_id = ? AND channel_id = ? AND user_id = ?', [
        guildId,
        channelId,
        userId,
    ]).catch(() => {});
}

async function ensureAiChatTable() {
    if (tableReady) return;

    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_ai_chat_settings (
            guildId VARCHAR(64) PRIMARY KEY,
            enabled TINYINT(1) DEFAULT 0,
            channel_ids_json LONGTEXT,
            trigger_text VARCHAR(64),
            provider_name VARCHAR(16) DEFAULT 'gemini',
            gemini_api_key TEXT,
            custom_prompt TEXT,
            model_name VARCHAR(64) DEFAULT 'gemini-flash-latest',
            created_at BIGINT,
            updated_at BIGINT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await db.ensureColumns('guild_ai_chat_settings', [
        { name: 'enabled', definition: 'TINYINT(1) DEFAULT 0' },
        { name: 'channel_ids_json', definition: 'LONGTEXT NULL' },
        { name: 'trigger_text', definition: 'VARCHAR(64) NULL' },
        { name: 'provider_name', definition: "VARCHAR(16) DEFAULT 'gemini'" },
        { name: 'gemini_api_key', definition: 'TEXT NULL' },
        { name: 'custom_prompt', definition: 'TEXT NULL' },
        { name: 'model_name', definition: "VARCHAR(64) DEFAULT 'gemini-flash-latest'" },
        { name: 'created_at', definition: 'BIGINT NULL' },
        { name: 'updated_at', definition: 'BIGINT NULL' },
    ]);

    tableReady = true;
}

async function ensureAiChatMemoryTable() {
    if (memoryTableReady) return;

    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_ai_chat_memory (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            guild_id VARCHAR(64) NOT NULL,
            channel_id VARCHAR(64) NOT NULL,
            user_id VARCHAR(64) NOT NULL,
            role_text VARCHAR(16) NOT NULL,
            content_text TEXT NOT NULL,
            created_at BIGINT NOT NULL,
            INDEX idx_ai_memory_lookup (guild_id, channel_id, user_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    memoryTableReady = true;
}

async function getGuildAiChatSettings(guildId) {
    await ensureAiChatTable();
    await ensureAiChatMemoryTable();

    const cached = settingsCache.get(guildId);
    if (cached && Date.now() < cached.expiresAt) return cached.data;

    const row = await db.queryOne('SELECT * FROM guild_ai_chat_settings WHERE guildId = ?', [guildId]);
    const providerName = normalizeProvider(row?.provider_name || DEFAULT_PROVIDER);
    const result = row
        ? {
              enabled: !!row.enabled,
              channelIds: parseChannelIds(row.channel_ids_json),
              triggerText: normalizeTrigger(row.trigger_text || DEFAULT_TRIGGER),
              geminiApiKey: normalizeApiKey(row.gemini_api_key),
              apiKey: normalizeApiKey(row.gemini_api_key),
              customPrompt: normalizePrompt(row.custom_prompt),
              providerName,
              modelName: normalizeModelName(providerName, row.model_name),
          }
        : {
              enabled: false,
              channelIds: [],
              triggerText: DEFAULT_TRIGGER,
              geminiApiKey: null,
              apiKey: null,
              customPrompt: null,
              providerName: DEFAULT_PROVIDER,
              modelName: getDefaultModelForProvider(DEFAULT_PROVIDER),
          };

    settingsCache.set(guildId, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
}

async function saveGuildAiChatSettings(guildId, input, options = {}) {
    await ensureAiChatTable();

    const isPremium = !!options.isPremium;
    const providerName = normalizeProvider(input?.providerName);
    const payload = {
        enabled: !!input?.enabled,
        channelIds: normalizeChannelIds(input?.channelIds),
        triggerText: normalizeTrigger(input?.triggerText),
        geminiApiKey: normalizeApiKey(input?.apiKey || input?.geminiApiKey),
        apiKey: normalizeApiKey(input?.apiKey || input?.geminiApiKey),
        customPrompt: isPremium ? normalizePrompt(input?.customPrompt) : null,
        providerName,
        modelName: normalizeModelName(providerName, input?.modelName),
    };

    if (payload.enabled) {
        if (!payload.channelIds.length) {
            throw new Error('Wybierz przynajmniej jeden kanal dla AI Chatu.');
        }
        if (!payload.geminiApiKey) {
            throw new Error('Podaj klucz API Gemini.');
        }
    }

    const now = Date.now();
    await db.execute(
        `INSERT INTO guild_ai_chat_settings (
            guildId, enabled, channel_ids_json, trigger_text, provider_name, gemini_api_key, custom_prompt, model_name, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            enabled = VALUES(enabled),
            channel_ids_json = VALUES(channel_ids_json),
            trigger_text = VALUES(trigger_text),
            provider_name = VALUES(provider_name),
            gemini_api_key = VALUES(gemini_api_key),
            custom_prompt = VALUES(custom_prompt),
            model_name = VALUES(model_name),
            updated_at = VALUES(updated_at)`,
        [
            guildId,
            payload.enabled ? 1 : 0,
            JSON.stringify(payload.channelIds),
            payload.triggerText,
            payload.providerName,
            payload.apiKey,
            payload.customPrompt,
            payload.modelName,
            now,
            now,
        ],
    );

    settingsCache.delete(guildId);

    return payload;
}

async function generateAiReply({
    apiKey,
    providerName,
    userText,
    guildName,
    username,
    customPrompt,
    triggerText,
    modelName,
    conversationHistory = [],
}) {
    const key = normalizeApiKey(apiKey);
    if (!key) {
        throw new Error('Brak klucza API dostawcy AI.');
    }
    const requestedProvider = normalizeProvider(providerName);
    const provider = inferProviderFromApiKey(key, requestedProvider);
    const providerLabel = provider === 'groq' ? 'Groq' : 'Gemini';
    const providerRateKey = `${provider}:${key}`;

    const limitedUntil = rateLimitedKeys.get(providerRateKey) || 0;
    if (limitedUntil > Date.now()) {
        const waitSeconds = Math.max(1, Math.ceil((limitedUntil - Date.now()) / 1000));
        throw new Error(`Przekroczono limit zapytan ${providerLabel} API. Poczekaj ${waitSeconds}s.`);
    }

    const localCooldown = localKeyCooldownUntil.get(providerRateKey) || 0;
    if (localCooldown > Date.now()) {
        const waitSeconds = Math.max(1, Math.ceil((localCooldown - Date.now()) / 1000));
        throw new Error(`AI chat jest chwilowo zajety. Poczekaj ${waitSeconds}s i sprobuj ponownie.`);
    }

    const model = normalizeModelName(provider, modelName);
    const prompt = normalizePrompt(customPrompt) || DEFAULT_PROMPT;
    const safeUserText = String(userText || '').trim().slice(0, 2000);

    if (!safeUserText) {
        return 'Podaj pytanie po wywolaniu, np. "' + (triggerText || DEFAULT_TRIGGER) + ' jak ustawic role?"';
    }

    const systemInstruction =
        `${prompt}\n\n` +
        `Kontekst:\n- Serwer Discord: ${guildName || 'Nieznany'}\n- Uzytkownik: ${username || 'Nieznany'}\n- Wywolanie bota: "${triggerText || DEFAULT_TRIGGER}"\n\n` +
        `Zasady odpowiedzi:\n- Odpowiadaj pelnym zdaniem i domykaj mysli.\n- Nie urywaj odpowiedzi w polowie.\n- Jesli piszesz dluzszy tekst (np. bajka), zakoncz go naturalnie.`;

    const rawContents = [];
    for (const item of Array.isArray(conversationHistory) ? conversationHistory : []) {
        const role = item?.role === 'model' ? 'model' : 'user';
        const text = normalizeConversationText(item?.text, 450);
        if (!text) continue;
        rawContents.push({ role, parts: [{ text }] });
    }
    rawContents.push({ role: 'user', parts: [{ text: safeUserText }] });

    const contents = [];
    for (const item of rawContents) {
        if (contents.length > 0 && contents[contents.length - 1].role === item.role) {
            contents[contents.length - 1] = item;
        } else {
            contents.push(item);
        }
    }
    while (contents.length > 0 && contents[0].role !== 'user') {
        contents.shift();
    }

    const providerFallback = provider === 'groq' ? GROQ_FALLBACK_MODELS : GEMINI_FALLBACK_MODELS;
    const modelsToTry = [model, ...providerFallback.filter((m) => m !== model)];
    let responseText = '';
    let lastStatus = 0;
    let lastDetail = 'Nieznany blad';

    for (const candidateModel of modelsToTry) {
        localKeyCooldownUntil.set(providerRateKey, Date.now() + LOCAL_MIN_INTERVAL_MS);
        try {
            if (provider === 'groq') {
                const groqClient = new Groq({ apiKey: key });

                const response = await groqClient.chat.completions.create({
                    model: candidateModel,
                    temperature: 0.7,
                    max_tokens: 550,
                    messages: [
                        { role: 'system', content: systemInstruction },
                        ...contents.map((item) => ({
                            role: item.role === 'model' ? 'assistant' : 'user',
                            content: item.parts?.[0]?.text || '',
                        })),
                    ],
                });

                responseText = String(response?.choices?.[0]?.message?.content || '').trim();
            } else {
                const client = getSdkClient(key);
                const modelClient = client.getGenerativeModel({
                    model: candidateModel,
                    systemInstruction,
                });
                const result = await modelClient.generateContent({
                    contents,
                    generationConfig: {
                        temperature: 0.7,
                        maxOutputTokens: 550,
                        topP: 0.9,
                    },
                });

                responseText = String(result?.response?.text?.() || '').trim();
            }

            if (responseText) {
                break;
            }
            lastStatus = 502;
            lastDetail = 'Pusta odpowiedz z modelu.';
        } catch (error) {
            const raw = String(error?.message || error || 'Nieznany blad');
            const msg = raw.toLowerCase();
            lastDetail = raw;

            if (msg.includes('insufficient_quota') || msg.includes('quota/billing')) {
                throw new Error('Twoj klucz API nie ma dostepnego quota/billing. To nie jest chwilowy limit zapytan.');
            }

            if (msg.includes('429') || msg.includes('too many requests') || msg.includes('resource_exhausted')) {
                const safeRetrySeconds = 15;
                rateLimitedKeys.set(providerRateKey, Date.now() + safeRetrySeconds * 1000);
                throw new Error(`Przekroczono limit zapytan ${providerLabel} API. Sprobuj za ${safeRetrySeconds}s.`);
            }

            if (msg.includes('api key') || msg.includes('invalid argument') || msg.includes('permission denied') || msg.includes('401')) {
                throw new Error('Nieprawidlowy klucz API dostawcy AI lub brak dostepu do modelu.');
            }

            if (msg.includes('404') || msg.includes('not found') || msg.includes('is not found for api version')) {
                lastStatus = 404;
                if (candidateModel !== modelsToTry[modelsToTry.length - 1]) {
                    continue;
                }
            }

            lastStatus = 500;
            break;
        }
    }

    if (!responseText) {
        throw new Error(`AI API error (${lastStatus}): ${lastDetail}`);
    }

    const safe = sanitizeAiOutput(responseText).slice(0, 1950);
    if (!safe) {
        return 'Nie udalo sie wygenerowac odpowiedzi. Sprobuj ponownie za chwile.';
    }

    return safe;
}

module.exports = {
    DEFAULT_PROVIDER,
    DEFAULT_TRIGGER,
    DEFAULT_MODEL,
    DEFAULT_PROMPT,
    ensureAiChatTable,
    getGuildAiChatSettings,
    saveGuildAiChatSettings,
    generateAiReply,
    generateGeminiReply: generateAiReply,
    getConversationHistory,
    pushConversationMessage,
    clearConversationHistory,
    normalizeChannelIds,
};
