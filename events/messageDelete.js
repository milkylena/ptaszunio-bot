const instance = require('../config/instance');
const db = require('../utils/mysql');
const logsHandler = require('./logsHandler');
const REVIEWS_CHANNEL_ID = instance.reviewsChannelId;

module.exports = {
    name: 'messageDelete',
    once: false,
    async execute(message, bot) {
        if (!message.guild || !message.author) return;

        let executor = null;
        try {
            const audit = await message.guild.fetchAuditLogs({ type: 72, limit: 1 });
            const entry = audit.entries.first();
            if (entry && entry.target?.id === message.author.id && Date.now() - entry.createdTimestamp < 5000)
                executor = entry.executor;
        } catch (err) {
            bot.logger?.warn?.(`[MESSAGE_DELETE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: message.guild.id,
            type: 'message_delete',
            user: message.author,
            channel: message.channel,
            message: {
                id: message.id,
                content: message.content || null,
                attachments: Array.from(message.attachments.values()).map(a => a.url),
                embeds: message.embeds || [],
                components: message.components || []
            },
            extra: { moderator: executor }
        }, bot);

        if (message.partial || message.channel.id !== REVIEWS_CHANNEL_ID) return;
        try {
            const result = await db.prepare('DELETE FROM user_reviews WHERE messageId = ?').run(message.id);
            if (result.affectedRows > 0) {
                bot.logger?.info?.(`[REVIEWS_EVENT] Usunięto recenzję z bazy danych: ${message.id} (${message.author.tag})`);
            }
        } catch (error) {
            bot.logger?.error?.(`[REVIEWS_EVENT] Błąd usuwania recenzji ${message.id}:`, error);
        }
    },
};
