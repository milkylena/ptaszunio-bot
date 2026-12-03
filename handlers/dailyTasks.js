const cron = require('node-cron');

module.exports = {
    name: 'dailyTasks',
    async init(bot) {
        cron.schedule('0 0 * * *', async () => {
            bot.logger?.debug?.('[DAILY_TASK] Uruchamianie aktualizacji kanalow partnerstw...');
            
            try {
                const guildsWithPartnershipChannel = await bot.db
                    .prepare(`
                        SELECT guildId, partnerships_stats_voice_channel, partnerships_stats_voice_format
                        FROM guilds
                        WHERE partnerships_stats_voice_channel IS NOT NULL
                    `)
                    .all();

                for (const guildRecord of guildsWithPartnershipChannel) {
                    try {
                        const { updatePartnershipStatsVoiceChannel } = require('../utils/partnershipStats');
                        await updatePartnershipStatsVoiceChannel(bot, guildRecord.guildId);
                        bot.logger?.debug?.(`[DAILY_TASK] Zaktualizowano kanal partnerstw dla gildii ${guildRecord.guildId}`);
                    } catch (error) {
                        bot.logger?.error?.(`[DAILY_TASK] Blad aktualizacji kanalu partnerstw dla gildii ${guildRecord.guildId}:`, error);
                    }
                }

                bot.logger?.debug?.('[DAILY_TASK] Zakonczono aktualizacje kanalow partnerstw');
            } catch (error) {
                bot.logger?.error?.('[DAILY_TASK] Blad podczas wykonywania daily task:', error);
            }
        }, {
            timezone: "Europe/Warsaw"
        });

        bot.logger?.debug?.('[DAILY_TASKS] Zaplanowano daily tasks na 00:00 Europe/Warsaw');
    }
};
