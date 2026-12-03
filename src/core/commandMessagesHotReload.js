const fs = require('fs');
const path = require('path');

const DEFAULT_MESSAGES_PATH = path.resolve(process.cwd(), 'config', 'command-messages.json');
const DEFAULT_EMOJIS_PATH = path.resolve(process.cwd(), 'config', 'command-emojis.json');

function readJsonObject(filePath, fileLabel) {
    if (!fs.existsSync(filePath)) {
        return {};
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Plik ${fileLabel} musi zawierać obiekt JSON.`);
    }

    return parsed;
}

function readCommandMessages(filePath = DEFAULT_MESSAGES_PATH) {
    return readJsonObject(filePath, 'command-messages.json');
}

function readCommandEmojis(filePath = DEFAULT_EMOJIS_PATH) {
    return readJsonObject(filePath, 'command-emojis.json');
}

function startJsonHotReload({
    filePath,
    readFile,
    intervalMs = 1000,
    onReload = () => {},
    onError = () => {},
} = {}) {
    let disposed = false;
    let reloadTimer = null;

    const performReload = () => {
        if (disposed) return;

        try {
            const data = readFile(filePath);
            onReload({ filePath, data });
        } catch (error) {
            onError(error);
        }
    };

    const scheduleReload = () => {
        if (disposed) return;
        if (reloadTimer) clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
            reloadTimer = null;
            performReload();
        }, 250);
    };

    try {
        performReload();
    } catch (error) {
        onError(error);
    }

    fs.watchFile(filePath, { interval: intervalMs }, (current, previous) => {
        if (disposed) return;
        if (current.mtimeMs === previous.mtimeMs) return;
        scheduleReload();
    });

    return () => {
        disposed = true;
        if (reloadTimer) {
            clearTimeout(reloadTimer);
            reloadTimer = null;
        }
        fs.unwatchFile(filePath);
    };
}

function startCommandMessagesHotReload({
    filePath = DEFAULT_MESSAGES_PATH,
    intervalMs = 1000,
    onReload = () => {},
    onError = () => {},
} = {}) {
    return startJsonHotReload({
        filePath,
        readFile: readCommandMessages,
        intervalMs,
        onReload: ({ filePath: reloadedFilePath, data }) => {
            onReload({ filePath: reloadedFilePath, messages: data });
        },
        onError,
    });
}

function startCommandEmojisHotReload({
    filePath = DEFAULT_EMOJIS_PATH,
    intervalMs = 1000,
    onReload = () => {},
    onError = () => {},
} = {}) {
    return startJsonHotReload({
        filePath,
        readFile: readCommandEmojis,
        intervalMs,
        onReload: ({ filePath: reloadedFilePath, data }) => {
            onReload({ filePath: reloadedFilePath, emojis: data });
        },
        onError,
    });
}

module.exports = {
    DEFAULT_EMOJIS_PATH,
    DEFAULT_MESSAGES_PATH,
    readCommandEmojis,
    readCommandMessages,
    startCommandEmojisHotReload,
    startCommandMessagesHotReload,
};
