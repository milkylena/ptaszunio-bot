class RealtimeClient {
    constructor(options = {}) {
        this.userId = options.userId;
        this.guildId = options.guildId;
        this.autoConnect = options.autoConnect !== false;
        this.namespace = options.namespace || '/dashboard';
        this.socket = null;
        this.listeners = new Map();
        this.isConnected = false;

        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = options.maxReconnectAttempts || 5;

        if (this.autoConnect && this.userId) {
            this.connect();
        }
    }

    connect() {
        if (!window.io) {
            console.error('[REALTIME] Socket.io library not loaded. Add: <script src="/socket.io/socket.io.js"></script>');
            return;
        }

        try {
            this.socket = window.io(this.namespace, {
                auth: {
                    userId: this.userId,
                    guildId: this.guildId
                },
                reconnection: true,
                reconnectionDelay: 1000,
                reconnectionAttempts: this.maxReconnectAttempts
            });

            this.setupListeners();
            console.log('[REALTIME] Connecting to socket...');
        } catch (error) {
            console.error('[REALTIME] Connection error:', error);
        }
    }

    setupListeners() {
        if (!this.socket) return;

        this.socket.on('connect', () => {
            this.isConnected = true;
            this.reconnectAttempts = 0;
            console.log('[REALTIME] Connected to server');
            this.emit('connected', { timestamp: new Date().toISOString() });
        });

        this.socket.on('connection:success', (data) => {
            console.log('[REALTIME] Connection success:', data);
            this.emit('auth:success', data);
        });

        this.socket.on('disconnect', () => {
            this.isConnected = false;
            console.log('[REALTIME] Disconnected from server');
            this.emit('disconnected', { timestamp: new Date().toISOString() });
        });

        this.socket.on('error', (error) => {
            console.error('[REALTIME] Socket error:', error);
            this.emit('error', error);
        });

        this.socket.on('reconnect_attempt', () => {
            this.reconnectAttempts++;
            console.log(`[REALTIME] Reconnect attempt ${this.reconnectAttempts}`);
        });

        this.socket.onAny((eventName, ...args) => {
            if (!['connect', 'disconnect', 'connection:success', 'error'].includes(eventName)) {
                this.emit(eventName, args[0]);
            }
        });
    }

    on(event, callback) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(callback);
        return this;
    }

    once(event, callback) {
        const wrapper = (...args) => {
            callback(...args);
            this.off(event, wrapper);
        };
        return this.on(event, wrapper);
    }

    off(event, callback) {
        if (!this.listeners.has(event)) return this;
        
        const callbacks = this.listeners.get(event);
        const index = callbacks.indexOf(callback);
        if (index > -1) {
            callbacks.splice(index, 1);
        }
        return this;
    }

    emit(event, data) {
        if (!this.listeners.has(event)) return;
        
        const callbacks = this.listeners.get(event);
        callbacks.forEach(cb => {
            try {
                cb(data);
            } catch (error) {
                console.error(`[REALTIME] Error in listener for "${event}":`, error);
            }
        });
    }

    send(event, data = {}) {
        if (!this.socket || !this.isConnected) {
            console.warn(`[REALTIME] Cannot send event "${event}" - not connected`);
            return;
        }
        this.socket.emit(event, data);
        return this;
    }

    request(event, data = {}) {
        return new Promise((resolve, reject) => {
            if (!this.socket || !this.isConnected) {
                reject(new Error('Not connected'));
                return;
            }

            const timeout = setTimeout(() => {
                reject(new Error(`Timeout waiting for "${event}" response`));
            }, 5000);

            this.socket.emit(event, data, (response) => {
                clearTimeout(timeout);
                resolve(response);
            });
        });
    }

    async getGuildStats() {
        try {
            return await this.request('guild:stats:request');
        } catch (error) {
            console.error('[REALTIME] Error getting guild stats:', error);
            return null;
        }
    }

    async getGuildMembers() {
        try {
            return await this.request('guild:members:request');
        } catch (error) {
            console.error('[REALTIME] Error getting guild members:', error);
            return null;
        }
    }

    async getGuildConfig() {
        try {
            return await this.request('guild:config:request');
        } catch (error) {
            console.error('[REALTIME] Error getting guild config:', error);
            return null;
        }
    }

    async updateSettings(setting, value) {
        try {
            await this.request('settings:update', {
                guildId: this.guildId,
                setting,
                value
            });
            return true;
        } catch (error) {
            console.error('[REALTIME] Error updating settings:', error);
            return false;
        }
    }

    disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
            this.isConnected = false;
        }
    }

    getStatus() {
        return {
            isConnected: this.isConnected,
            userId: this.userId,
            guildId: this.guildId,
            reconnectAttempts: this.reconnectAttempts
        };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = RealtimeClient;
}
