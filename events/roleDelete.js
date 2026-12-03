const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'roleDelete',
    once: false,
    async execute(role, bot) {
        if (!role.guild) return;

        let executor = 'System';
        try {
            const audit = await role.guild.fetchAuditLogs({ type: 32, limit: 1 });
            const entry = audit.entries.first();
            if (entry && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[ROLE_DELETE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: role.guild.id,
            type: 'role_delete',
            user: executor,
            extra: { role }
        }, bot);

        try {
            await antiRaid.handleRoleDelete(role, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleRoleDelete: ${err.message}`);
        }
    }
};
