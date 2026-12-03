const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'channelDelete',
    once: false,
    async execute(channel, bot) {
        if (!channel.guild) return;

        let executor = 'System';
        try {
            const audit = await channel.guild.fetchAuditLogs({ type: 12, limit: 1 });
            const entry = audit.entries.first();
            if (entry && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[CHANNEL_DELETE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: channel.guild.id,
            type: 'channel_delete',
            user: executor,
            channel
        }, bot);

        try {
            await antiRaid.handleChannelDelete(channel, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleChannelDelete: ${err.message}`);
        }
    }
};
