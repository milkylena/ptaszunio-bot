const { ChannelType } = require('discord.js');

async function updatePartnershipStatsVoiceChannel(bot, guildId) {
    try {
        const guildSettings = await bot.db
            .prepare('SELECT partnerships_stats_voice_channel, partnerships_stats_voice_format FROM guilds WHERE guildId = ?')
            .get(guildId);

        if (!guildSettings?.partnerships_stats_voice_channel) {
            return;
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) return;

        const voiceChannel = guild.channels.cache.get(guildSettings.partnerships_stats_voice_channel);
        if (!voiceChannel || voiceChannel.type !== 2) {
            return;
        }

        const totalResult = await bot.db
            .prepare('SELECT COUNT(*) as count FROM partnerships WHERE guildId = ?')
            .get(guildId);
        const totalPartnerships = totalResult?.count || 0;

        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        const todayTimestamp = Math.floor(today.getTime() / 1000);

        const todayResult = await bot.db
            .prepare('SELECT COUNT(*) as count FROM partnerships WHERE guildId = ? AND timestamp >= ?')
            .get(guildId, todayTimestamp);
        const todayPartnerships = todayResult?.count || 0;

        const format = guildSettings.partnerships_stats_voice_format || '👥 Partnerstwa: {{total}} (dzisiaj: {{today}})';
        const newName = format
            .replace(/\{\{total\}\}/g, totalPartnerships)
            .replace(/\{\{today\}\}/g, todayPartnerships);

        const truncatedName = newName.substring(0, 100);
        
        if (voiceChannel.name !== truncatedName) {
            await voiceChannel.setName(truncatedName);
            console.log(`[PARTNERSHIPS] Updated voice channel name for guild ${guildId}: "${truncatedName}"`);
        }
    } catch (error) {
        console.error(`[PARTNERSHIPS] Error updating stats voice channel for guild ${guildId}:`, error);
    }
}

module.exports = { updatePartnershipStatsVoiceChannel };
