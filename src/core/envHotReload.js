const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

function parseEnvFile(envPath) {
    const raw = fs.readFileSync(envPath, 'utf8');
    return dotenv.parse(raw);
}

function applyParsedEnvToProcess(parsedEnv, previousManagedKeys) {
    const changedKeys = [];
    const removedKeys = [];
    const nextManagedKeys = new Set(Object.keys(parsedEnv));

    for (const key of previousManagedKeys) {
        if (!nextManagedKeys.has(key) && Object.prototype.hasOwnProperty.call(process.env, key)) {
            delete process.env[key];
            removedKeys.push(key);
        }
    }

    for (const [key, value] of Object.entries(parsedEnv)) {
        if (process.env[key] !== value) {
            process.env[key] = value;
            changedKeys.push(key);
        }
    }

    return {
        changedKeys,
        removedKeys,
        managedKeys: nextManagedKeys,
    };
}

function startEnvHotReload({
    envPath = path.resolve(process.cwd(), '.env'),
    intervalMs = 1000,
    onReload = () => {},
    onError = () => {},
} = {}) {
    let disposed = false;
    let reloadTimer = null;
    let managedKeys = new Set();

    try {
        if (fs.existsSync(envPath)) {
            managedKeys = new Set(Object.keys(parseEnvFile(envPath)));
        }
    } catch (error) {
        onError(error);
    }

    const performReload = () => {
        if (disposed) return;

        try {
            if (!fs.existsSync(envPath)) return;

            const parsedEnv = parseEnvFile(envPath);
            const { changedKeys, removedKeys, managedKeys: nextManagedKeys } = applyParsedEnvToProcess(
                parsedEnv,
                managedKeys,
            );

            managedKeys = nextManagedKeys;

            if (changedKeys.length === 0 && removedKeys.length === 0) {
                return;
            }

            onReload({
                envPath,
                changedKeys,
                removedKeys,
            });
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

    fs.watchFile(envPath, { interval: intervalMs }, (current, previous) => {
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
        fs.unwatchFile(envPath);
    };
}

module.exports = {
    startEnvHotReload,
};
