const instance = require('../config/instance');
const db = require('../utils/mysql');
const { reminderStart } = require("../handlers/bumpReminder")
const REVIEWS_CHANNEL_ID = instance.reviewsChannelId;
const REVIEW_MIN_LENGTH = 50;
const REVIEW_MAX_LENGTH = 1000;
const logsHandler = require('./logsHandler');

module.exports = {
    name: 'messageUpdate',
    once: false,
    async execute(oldMessage, newMessage, bot) {

        const activeBot = bot || newMessage?.client || oldMessage?.client || global.Ptaszunio;
        if (!oldMessage?.guild || !newMessage?.guild) return;
        if (oldMessage?.author?.bot || newMessage?.author?.bot) return;
        if (oldMessage?.content === newMessage?.content) return;
    
        logsHandler.execute({
            guildId: oldMessage.guild.id,
            type: 'message_edit',
            user: oldMessage.author,
            channel: oldMessage.channel,
            message: {
                id: oldMessage.id,
                old: oldMessage.content,
                new: newMessage.content
            }
        }, activeBot);

        if (newMessage.partial || newMessage.author.bot || newMessage.channel.id !== REVIEWS_CHANNEL_ID || oldMessage.content === newMessage.content) return;

        reminderStart(activeBot, newMessage)

        const reviewContent = newMessage.content.trim();

        if (reviewContent.length < REVIEW_MIN_LENGTH ||
            reviewContent.length > REVIEW_MAX_LENGTH ||
            newMessage.mentions.users.size > 0 ||
            newMessage.mentions.roles.size > 0 ||
            newMessage.mentions.everyone ||
            reviewContent.startsWith('/') ||
            reviewContent.includes('discord.gg')
        ) {
            try {
                const result = await db.prepare('DELETE FROM user_reviews WHERE messageId = ?').run(newMessage.id);
                if (result.affectedRows > 0) {
                    activeBot?.logger?.info?.(`[REVIEWS_EVENT] Usunięto zaktualizowaną recenzję, która nie spełnia kryteriów: ${newMessage.id}`);
                }
            } catch (error) {
                activeBot?.logger?.error?.(`[REVIEWS_EVENT] Błąd usuwania zmienionej recenzji ${newMessage.id}:`, error.stack);
            }
            return;
        }

        const userAvatarURL = newMessage.author.displayAvatarURL({ dynamic: true, size: 128 });
        const guildIconURL = newMessage.guild?.iconURL({ dynamic: true, size: 64 }) || null;

        try {
            await db.prepare(`
                UPDATE user_reviews
                SET userId = ?, userName = ?, userAvatarURL = ?, guildId = ?, guildName = ?, guildIconURL = ?, reviewContent = ?, timestamp = ?
                WHERE messageId = ?
            `).run(
                newMessage.author.id,
                newMessage.author.username,
                userAvatarURL,
                newMessage.guild?.id || null,
                newMessage.guild?.name || null,
                guildIconURL,
                reviewContent,
                newMessage.editedTimestamp || newMessage.createdTimestamp,
                newMessage.id
            );
            activeBot?.logger?.info?.(`[REVIEWS_EVENT] Zaktualizowano recenzję: ${newMessage.id} od ${newMessage.author.tag}`);
        } catch (error) {
            activeBot?.logger?.error?.(`[REVIEWS_EVENT] Błąd aktualizacji recenzji ${newMessage.id}:`, error.stack);
        }
    },
};
