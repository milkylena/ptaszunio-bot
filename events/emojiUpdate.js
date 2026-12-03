const logsHandler = require('./logsHandler');

module.exports = {
    name: 'emojiUpdate',
    once: false,
    async execute(oldEmoji, newEmoji, bot) {
        if (!newEmoji.guild) return;

        let executor = null;

        try {
            const audit = await newEmoji.guild.fetchAuditLogs({ type: 61, limit: 1 });
            const entry = audit.entries.first();

            if (entry && entry.target.id === newEmoji.id && Date.now() - entry.createdTimestamp < 5000) {
                executor = entry.executor;
            }
        } catch (err) {
            bot.logger?.warn?.(`[EMOJI_UPDATE] Nie udało się pobrać moderatora: ${err.message}`);
        }

        const changes = [];
        if (oldEmoji.name !== newEmoji.name) changes.push(`Nazwa: "${oldEmoji.name}" → "${newEmoji.name}"`);
        if (oldEmoji.animated !== newEmoji.animated) changes.push(`Animacja: ${oldEmoji.animated} → ${newEmoji.animated}`);

        logsHandler.execute({
            guildId: newEmoji.guild.id,
            type: 'emoji_update',
            user: executor,
            extra: {
                emoji: newEmoji.toString(),
                id: newEmoji.id,
                url: newEmoji.url,
                changes
            }
        }, bot);
    }
};
