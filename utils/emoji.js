function normalizeEmojiKey(key) {
    return String(key || '')
        .trim()
        .replace(/^EMOJI_/i, '')
        .replace(/[\s-]+/g, '_')
        .toLowerCase();
}

function toEnvEmojiKey(key) {
    return `EMOJI_${normalizeEmojiKey(key).toUpperCase()}`;
}

function getConfig(source) {
    if (!source || typeof source !== 'object') return null;
    if (source.config && typeof source.config === 'object') return source.config;
    if (source.client?.config && typeof source.client.config === 'object') return source.client.config;
    return source;
}

function getEmoji(source, key, fallback = '') {
    const normalizedKey = normalizeEmojiKey(key);
    const envKey = toEnvEmojiKey(normalizedKey);
    const config = getConfig(source);

    if (config?.emoji && typeof config.emoji[normalizedKey] === 'string' && config.emoji[normalizedKey]) {
        return config.emoji[normalizedKey];
    }

    if (config && typeof config[envKey] === 'string' && config[envKey]) {
        return config[envKey];
    }

    if (typeof process.env[envKey] === 'string' && process.env[envKey]) {
        return process.env[envKey];
    }

    return fallback;
}

function createEmojiProxy(source, fallbacks = {}) {
    return new Proxy(
        {},
        {
            get(_, property) {
                if (typeof property !== 'string') return undefined;
                return getEmoji(source, property, fallbacks[property] || '');
            },
        },
    );
}

function createLiveEmoji(source, key, fallback = '') {
    return {
        toString() {
            return getEmoji(source, key, fallback);
        },
        valueOf() {
            return getEmoji(source, key, fallback);
        },
        [Symbol.toPrimitive]() {
            return getEmoji(source, key, fallback);
        },
    };
}

module.exports = {
    getEmoji,
    createEmojiProxy,
    createLiveEmoji,
    normalizeEmojiKey,
    toEnvEmojiKey,
};
