const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const logsHandler = require('./logsHandler');

module.exports = {
    name: 'roleUpdate',
    once: false,
    async execute(oldRole, newRole, bot) {
        if (!newRole.guild) return;

        const changes = [];
        if (oldRole.name !== newRole.name) changes.push(`Nazwa: "${oldRole.name}" → "${newRole.name}"`);
        if (oldRole.color !== newRole.color) changes.push(`Kolor: ${oldRole.hexColor} → ${newRole.hexColor}`);
        if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) changes.push('Zmieniono uprawnienia');
        if (changes.length === 0) return;

        let executor = 'System';
        try {
            const audit = await newRole.guild.fetchAuditLogs({ type: 31, limit: 1 });
            const entry = audit.entries.first();
            if (entry && entry.target.id === newRole.id && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[ROLE_UPDATE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: newRole.guild.id,
            type: 'role_update',
            user: executor,
            extra: { 
                role: newRole,
                changes
            }
        }, bot);
    }
};
