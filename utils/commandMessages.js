const staticCommandMessages = require('../config/command-messages.json');
const instance = require('../config/instance');

function expandSiteTokens(value) {
    if (typeof value === 'string') {
        return value.includes('{{') ? value.replace(/{{\s*site\.([a-zA-Z]+)\s*}}/g, (match, key) => {
            const resolved = instance.links[key];
            return resolved === undefined ? match : resolved;
        }) : value;
    }
    if (Array.isArray(value)) {
        return value.map(expandSiteTokens);
    }
    if (isPlainObject(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expandSiteTokens(item)]));
    }
    return value;
}

function isPlainObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
}

function getPathValue(source, path) {
    if (!path || !source) {
        return undefined;
    }

    return String(path)
        .split('.')
        .reduce((current, segment) => {
            if (current === undefined || current === null) {
                return undefined;
            }

            return current[segment];
        }, source);
}

function deepMerge(baseValue, overrideValue) {
    if (Array.isArray(baseValue)) {
        return Array.isArray(overrideValue) ? overrideValue.slice() : baseValue.slice();
    }

    if (isPlainObject(baseValue)) {
        const result = { ...baseValue };
        const source = isPlainObject(overrideValue) ? overrideValue : {};

        for (const [key, value] of Object.entries(source)) {
            result[key] = key in result ? deepMerge(result[key], value) : value;
        }

        return result;
    }

    return overrideValue === undefined ? baseValue : overrideValue;
}

function formatTemplate(template, variables = {}, depth = 0) {
    return String(template ?? '').replace(/{{\s*([^}]+?)\s*}}/g, (_, key) => {
        const bot = global.Ptaszunio;
        const sharedTemplateContext = {
            emoji: bot?.commandMessageEmojis || {},
            emojis: bot?.commandMessageEmojis || {},
            shared: bot?.commandMessages?.__shared || {},
            site: instance.links,
        };
        const value = getPathValue(variables, key) ?? getPathValue(sharedTemplateContext, key);
        if (value === undefined || value === null) {
            return '';
        }

        if (typeof value === 'string' && depth < 5 && value.includes('{{')) {
            return formatTemplate(value, variables, depth + 1);
        }

        return String(value);
    });
}

function formatMessageTree(value, variables = {}) {
    if (typeof value === 'string') {
        return formatTemplate(value, variables);
    }

    if (Array.isArray(value)) {
        return value.map((item) => formatMessageTree(item, variables));
    }

    if (isPlainObject(value)) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, formatMessageTree(item, variables)]),
        );
    }

    return value;
}

function getCommandMessages(bot, commandName, defaults = {}) {
    const source = bot?.commandMessages?.[commandName];
    return expandSiteTokens(deepMerge(defaults, isPlainObject(source) ? source : {}));
}

function getSharedCommandMessages(bot, defaults = {}) {
    return getCommandMessages(bot, '__shared', defaults);
}

function getStaticCommandMessages(commandName, defaults = {}) {
    const source = staticCommandMessages?.[commandName];
    return expandSiteTokens(deepMerge(defaults, isPlainObject(source) ? source : {}));
}

module.exports = {
    deepMerge,
    expandSiteTokens,
    formatTemplate,
    formatMessageTree,
    getCommandMessages,
    getStaticCommandMessages,
    getSharedCommandMessages,
    getPathValue,
};
