const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'channelCreate',
    once: false,
    async execute(channel, bot) {
        if (!channel.guild) return;

        let executor = null;

        try {
            const audit = await channel.guild.fetchAuditLogs({ type: 10, limit: 1 });
            const entry = audit.entries.first();

            if (entry && entry.target.id === channel.id && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger?.warn?.(`[CHANNEL_CREATE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: channel.guild.id,
            type: 'channel_create',
            user: executor,
            channel
        }, bot);

        try {
            await antiRaid.handleChannelCreate(channel, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleChannelCreate: ${err.message}`);
        }
    }
};
