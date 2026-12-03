const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'roleCreate',
    once: false,
    async execute(role, bot) {
        if (!role.guild) return;

        let executor = 'System';
        try {
            const audit = await role.guild.fetchAuditLogs({ type: 30, limit: 1 });
            const entry = audit.entries.first();
            if (entry && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[ROLE_CREATE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: role.guild.id,
            type: 'role_create',
            user: executor,
            extra: { role }
        }, bot);

        try {
            await antiRaid.handleRoleCreate(role, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleRoleCreate: ${err.message}`);
        }
    }
};
