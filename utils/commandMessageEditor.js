const fs = require('fs');
const { readCommandMessages, DEFAULT_MESSAGES_PATH } = require('../src/core/commandMessagesHotReload');

function flattenCommandMessageStrings(source, prefix = '') {
    const entries = [];

    if (typeof source === 'string') {
        const root = prefix.split(/[.[]/, 1)[0] || '__shared';
        entries.push({
            path: prefix,
            command: root,
            value: source,
        });
        return entries;
    }

    if (Array.isArray(source)) {
        source.forEach((item, index) => {
            const nextPrefix = `${prefix}[${index}]`;
            entries.push(...flattenCommandMessageStrings(item, nextPrefix));
        });
        return entries;
    }

    if (!source || typeof source !== 'object') {
        return entries;
    }

    for (const [key, value] of Object.entries(source)) {
        const nextPrefix = prefix ? `${prefix}.${key}` : key;
        entries.push(...flattenCommandMessageStrings(value, nextPrefix));
    }

    return entries;
}

function tokenizePath(path) {
    const tokens = [];
    const matcher = /([^.[\]]+)|\[(\d+)\]/g;
    let match;

    while ((match = matcher.exec(String(path || '')))) {
        if (match[1] !== undefined) {
            tokens.push(match[1]);
        } else {
            tokens.push(Number(match[2]));
        }
    }

    return tokens;
}

function setCommandMessageValueAtPath(target, path, nextValue) {
    const tokens = tokenizePath(path);
    if (!tokens.length) {
        throw new Error('Brak poprawnej ścieżki do zapisu.');
    }

    let current = target;
    for (let index = 0; index < tokens.length - 1; index += 1) {
        const token = tokens[index];
        if (current == null || !(token in current)) {
            throw new Error(`Nie znaleziono ścieżki: ${path}`);
        }
        current = current[token];
    }

    const lastToken = tokens[tokens.length - 1];
    if (current == null || !(lastToken in current)) {
        throw new Error(`Nie znaleziono pola: ${path}`);
    }

    if (typeof current[lastToken] !== 'string') {
        throw new Error(`Pole ${path} nie jest tekstem.`);
    }

    current[lastToken] = String(nextValue ?? '');
    return target;
}

function writeCommandMessagesFile(nextMessages, filePath = DEFAULT_MESSAGES_PATH) {
    fs.writeFileSync(filePath, `${JSON.stringify(nextMessages, null, 2)}\n`, 'utf8');
}

function updateCommandMessageValue(path, value, filePath = DEFAULT_MESSAGES_PATH) {
    const messages = readCommandMessages(filePath);
    setCommandMessageValueAtPath(messages, path, value);
    writeCommandMessagesFile(messages, filePath);
    return messages;
}

module.exports = {
    flattenCommandMessageStrings,
    setCommandMessageValueAtPath,
    tokenizePath,
    updateCommandMessageValue,
    writeCommandMessagesFile,
};
