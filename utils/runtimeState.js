const DEFAULT_REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const DEFAULT_REDIS_CONNECT_TIMEOUT_MS = parseInt(process.env.REDIS_CONNECT_TIMEOUT_MS || '1500', 10);

const RUNTIME_STATE_KEYS = {
    botRuntime: 'runtime:bot',
    shardStats: 'runtime:shard-stats',
    guildSummary: (guildId) => `runtime:guild:${guildId}:summary`,
    userSummary: (userId) => `runtime:user:${userId}:summary`,
};

function maskRedisUrl(redisUrl) {
    if (!redisUrl) return redisUrl;

    try {
        const parsed = new URL(redisUrl);
        if (parsed.password) parsed.password = '***';
        return parsed.toString();
    } catch {
        return redisUrl.replace(/:(.*?)@/, ':***@');
    }
}

class RuntimeState {
    constructor() {
        this.enabled = process.env.RUNTIME_STATE_ENABLED !== 'false';
        this.redisUrl = DEFAULT_REDIS_URL;
        this.client = null;
        this.connectPromise = null;
        this.moduleMissingLogged = false;
        this.connectionErrorLogged = false;
        this.connectionTimeoutMs = DEFAULT_REDIS_CONNECT_TIMEOUT_MS;
        this.lastStatus = {
            enabled: this.enabled,
            connected: false,
            mode: 'fallback',
            lastAttemptAt: null,
            lastConnectedAt: null,
            lastError: null,
            redisUrl: maskRedisUrl(this.redisUrl),
            timeoutMs: this.connectionTimeoutMs,
        };
    }

    loadRedisModule() {
        try {
            return require('redis');
        } catch (error) {
            if (!this.moduleMissingLogged) {
                this.moduleMissingLogged = true;
                console.warn('[RUNTIME_STATE] Pakiet "redis" nie jest dostepny. Fallback do lokalnego stanu.', {
                    message: error.message,
                });
            }

            return null;
        }
    }

    async ensureClient() {
        if (!this.enabled) return false;
        if (this.client?.isOpen) return true;
        if (this.connectPromise) return this.connectPromise;

        const redis = this.loadRedisModule();
        if (!redis?.createClient) {
            return false;
        }

        this.connectPromise = (async () => {
            this.lastStatus.lastAttemptAt = new Date().toISOString();
            try {
                const client = redis.createClient({
                    url: this.redisUrl,
                    socket: {
                        connectTimeout: this.connectionTimeoutMs,
                        reconnectStrategy: () => false,
                    },
                });
                client.on('error', (error) => {
                    this.lastStatus.lastError = error.message;
                    this.lastStatus.connected = false;
                    this.lastStatus.mode = 'fallback';
                    if (!this.connectionErrorLogged) {
                        this.connectionErrorLogged = true;
                        console.error('[RUNTIME_STATE] Blad klienta Redis:', error.message);
                    }
                });

                await Promise.race([
                    client.connect(),
                    new Promise((_, reject) => {
                        setTimeout(() => {
                            reject(new Error(`Redis connect timeout after ${this.connectionTimeoutMs}ms`));
                        }, this.connectionTimeoutMs);
                    }),
                ]);
                this.client = client;
                this.connectionErrorLogged = false;
                this.lastStatus.connected = true;
                this.lastStatus.mode = 'redis';
                this.lastStatus.lastConnectedAt = new Date().toISOString();
                this.lastStatus.lastError = null;
                console.log('[RUNTIME_STATE] Redis connected');
                return true;
            } catch (error) {
                if (!this.connectionErrorLogged) {
                    this.connectionErrorLogged = true;
                    console.error('[RUNTIME_STATE] Nie udalo sie polaczyc z Redis:', error.message);
                }

                this.lastStatus.connected = false;
                this.lastStatus.mode = 'fallback';
                this.lastStatus.lastError = error.message;
                try {
                    await this.client?.disconnect?.();
                } catch {}
                this.client = null;
                return false;
            } finally {
                this.connectPromise = null;
            }
        })();

        return this.connectPromise;
    }

    async getJson(key) {
        if (!(await this.ensureClient())) {
            return null;
        }

        try {
            const value = await this.client.get(key);
            return value ? JSON.parse(value) : null;
        } catch (error) {
            console.error('[RUNTIME_STATE] Blad odczytu klucza:', { key, message: error.message });
            return null;
        }
    }

    async setJson(key, value, options = {}) {
        if (!(await this.ensureClient())) {
            return false;
        }

        const payload = JSON.stringify(value);
        const ttlSeconds = Number.isFinite(options.ttlSeconds) ? options.ttlSeconds : null;

        try {
            if (ttlSeconds && ttlSeconds > 0) {
                await this.client.set(key, payload, { EX: ttlSeconds });
            } else {
                await this.client.set(key, payload);
            }

            return true;
        } catch (error) {
            console.error('[RUNTIME_STATE] Blad zapisu klucza:', { key, message: error.message });
            return false;
        }
    }

    async close() {
        if (!this.client) return;

        try {
            await this.client.quit();
        } catch {}

        this.client = null;
    }

    getStatus() {
        return {
            ...this.lastStatus,
            connected: Boolean(this.client?.isOpen) || this.lastStatus.connected,
            mode: this.client?.isOpen ? 'redis' : this.lastStatus.mode,
            redisUrl: maskRedisUrl(this.redisUrl),
        };
    }
}

let runtimeStateSingleton = null;

function getRuntimeState() {
    if (!runtimeStateSingleton) {
        runtimeStateSingleton = new RuntimeState();
    }

    return runtimeStateSingleton;
}

module.exports = {
    RuntimeState,
    RUNTIME_STATE_KEYS,
    getRuntimeState,
};
