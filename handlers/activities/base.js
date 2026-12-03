const { EmbedBuilder } = require('discord.js');

class BaseActivityHandler {
    constructor(bot) {
        this.bot = bot;
        this.db = bot.db;
    }

    async handleMessage(message, activityData) {
        throw new Error('handleMessage must be implemented by subclass');
    }

    getActivityData(channelId) {
        return this.db.prepare('SELECT * FROM activity_channels WHERE channelId = ?').get(channelId);
    }

    createEmbed(options = {}) {
        const embed = new EmbedBuilder()
            .setColor(options.color || this.bot.config.mainColor || '#904EBF')
            .setTimestamp();

        if (options.title) embed.setTitle(options.title);
        if (options.description) embed.setDescription(options.description);
        if (options.fields) embed.addFields(options.fields);
        if (options.footer) embed.setFooter(options.footer);
        if (options.image) embed.setImage(options.image);
        if (this.bot.config.embedImage && !options.noDefaultImage) embed.setImage(this.bot.config.embedImage);

        return embed;
    }

    async log(level, message) {
        if (this.bot.logger) {
            await this.bot.logger[level](`[AKTYWNOŚĆ] ${message}`);
        } else {
            console.log(`[${level.toUpperCase()}] [AKTYWNOŚĆ] ${message}`);
        }
    }
}

module.exports = BaseActivityHandler;
