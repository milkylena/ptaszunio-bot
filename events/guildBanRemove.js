const { PermissionsBitField, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SectionBuilder, MediaGalleryBuilder, ActionRowBuilder } = require('discord.js');
const { createCompV2OnSyntax } = require('../utils/compv2syntax');
const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const logsHandler = require('./logsHandler');

module.exports = {
    name: 'guildBanRemove',
    once: false,
    async execute(ban, bot) {
        if (!ban.guild) return;

        let executor = 'System';
        try {
            const audit = await ban.guild.fetchAuditLogs({ type: 23, limit: 1 });
            const entry = audit.entries.first();
            if (entry && entry.target.id === ban.user.id && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger.warn(`[BAN_REMOVE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: ban.guild.id,
            type: 'member_unban',
            user: ban.user,
            extra: { moderator: executor }
        }, bot);
    }
};
