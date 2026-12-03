const logsHandler = require('./logsHandler');

module.exports = {
    name: 'emojiDelete',
    once: false,
    async execute(emoji, bot) {
        if (!emoji.guild) return;

        let executor = null;

        try {
            const audit = await emoji.guild.fetchAuditLogs({ type: 62, limit: 1 });
            const entry = audit.entries.first();

            if (entry && entry.target.id === emoji.id && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger?.warn?.(`[EMOJI_DELETE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        logsHandler.execute({
            guildId: emoji.guild.id,
            type: 'emoji_delete',
            user: executor,
            extra: {
                emoji: emoji.toString(),
                id: emoji.id,
                url: emoji.url
            }
        }, bot);
    }
};
