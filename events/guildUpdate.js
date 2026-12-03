const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'guildUpdate',
    once: false,
    async execute(oldGuild, newGuild, bot) {
        const changes = [];

        if (oldGuild.name !== newGuild.name)
            changes.push(`Nazwa: "${oldGuild.name}" → "${newGuild.name}"`);
        if (oldGuild.icon !== newGuild.icon)
            changes.push('Zmieniono ikonę serwera');
        if (oldGuild.verificationLevel !== newGuild.verificationLevel)
            changes.push(`Poziom weryfikacji: ${oldGuild.verificationLevel} → ${newGuild.verificationLevel}`);
        if (oldGuild.afkChannelId !== newGuild.afkChannelId)
            changes.push('Zmieniono kanał AFK');
        if (oldGuild.systemChannelId !== newGuild.systemChannelId)
            changes.push('Zmieniono kanał systemowy');

        if (changes.length === 0) return;

        let executor = null;
        try {
            const audit = await newGuild.fetchAuditLogs({ type: 1, limit: 1 });
            const entry = audit.entries.first();
            if (entry && Date.now() - entry.createdTimestamp < 5000)
                executor = entry.executor;
        } catch (err) {
            bot.logger.warn(`[GUILD_UPDATE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: newGuild.id,
            type: 'guild_update',
            user: executor,
            extra: {
                guild: newGuild,
                changes
            }
        }, bot);

        try {
            await antiRaid.handleGuildUpdate(oldGuild, newGuild, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleGuildUpdate: ${err.message}`);
        }
    }
};
