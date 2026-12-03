class CooldownManager {
    constructor() {
        this.cooldowns = new Map();
        this.defaultCooldowns = {
            global: 1000,
            user: 3000,
            guild: 5000,
        };
    }

    checkCooldown(commandName, userId, guildId = null, customCooldowns = {}) {
        const now = Date.now();
        const key = `${commandName}_${userId}`;

        const globalCooldown = customCooldowns.global || this.defaultCooldowns.global;
        if (this.isOnCooldown('global', now, globalCooldown)) {
            return {
                onCooldown: true,
                type: 'global',
                remaining: this.getRemainingTime('global', now, globalCooldown)
            };
        }

        const userCooldown = customCooldowns.user || this.defaultCooldowns.user;
        if (this.isOnCooldown(key, now, userCooldown)) {
            return {
                onCooldown: true,
                type: 'user',
                remaining: this.getRemainingTime(key, now, userCooldown)
            };
        }

        if (guildId) {
            const guildKey = `${commandName}_guild_${guildId}`;
            const guildCooldown = customCooldowns.guild || this.defaultCooldowns.guild;
            if (this.isOnCooldown(guildKey, now, guildCooldown)) {
                return {
                    onCooldown: true,
                    type: 'guild',
                    remaining: this.getRemainingTime(guildKey, now, guildCooldown)
                };
            }
        }

        return { onCooldown: false };
    }

    applyCooldown(commandName, userId, guildId = null, customCooldowns = {}) {
        const now = Date.now();

        this.cooldowns.set('global', now);

        const userKey = `${commandName}_${userId}`;
        const userCooldown = customCooldowns.user || this.defaultCooldowns.user;
        this.cooldowns.set(userKey, now);

        if (guildId) {
            const guildKey = `${commandName}_guild_${guildId}`;
            const guildCooldown = customCooldowns.guild || this.defaultCooldowns.guild;
            this.cooldowns.set(guildKey, now);
        }
    }

    isOnCooldown(key, now, cooldownTime) {
        const lastUsed = this.cooldowns.get(key);
        return lastUsed && (now - lastUsed) < cooldownTime;
    }

    getRemainingTime(key, now, cooldownTime) {
        const lastUsed = this.cooldowns.get(key);
        if (!lastUsed) return 0;

        const elapsed = now - lastUsed;
        return Math.max(0, cooldownTime - elapsed);
    }

    clearAllCooldowns() {
        this.cooldowns.clear();
    }

    clearUserCooldown(commandName, userId) {
        const key = `${commandName}_${userId}`;
        this.cooldowns.delete(key);
    }

    getStats() {
        return {
            activeCooldowns: this.cooldowns.size,
            cooldowns: Array.from(this.cooldowns.entries()).map(([key, timestamp]) => ({
                key,
                timestamp,
                age: Date.now() - timestamp
            }))
        };
    }

    cleanup() {
        const now = Date.now();
        const maxAge = 5 * 60 * 1000;

        for (const [key, timestamp] of this.cooldowns.entries()) {
            if (now - timestamp > maxAge) {
                this.cooldowns.delete(key);
            }
        }
    }
}

module.exports = CooldownManager;
