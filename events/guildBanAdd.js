const { PermissionsBitField, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SectionBuilder, MediaGalleryBuilder, ActionRowBuilder } = require('discord.js');
const { createCompV2OnSyntax } = require('../utils/compv2syntax');
const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const logsHandler = require('./logsHandler');
const antiRaid = require('../utils/antiRaid');

module.exports = {
    name: 'guildBanAdd',
    once: false,
    async execute(ban, bot) {
        if (!ban.guild) return;

        let executor = 'System';
        try {
            const auditLogs = await ban.guild.fetchAuditLogs({ type: 22, limit: 1 });
            const entry = auditLogs.entries.first();
            if (entry && entry.target.id === ban.user.id) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[BAN_LOG] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: ban.guild.id,
            type: 'member_ban',
            user: ban.user,
            message: null,
            extra: {
                reason: ban.reason || 'Nie podano',
                moderator: executor
            }
        }, bot);

        try {
            await antiRaid.handleBan(ban, bot, executor);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleBan: ${err.message}`);
        }
    }
};
