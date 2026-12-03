const BaseActivityHandler = require('./base');
const { ChannelType } = require('discord.js');

const FALLBACK_FACTS = [
    'Pierwsza wersja Minecrafta została stworzona w zaledwie 6 dni!',
    'W Minecrafcie jest ponad 200 różnych biome\'ów.',
    'Największa struktura zbudowana w Minecrafcie ma ponad 2 miliardy bloków.',
    'W Minecrafcie można znaleźć ukryte świątynie i lochy.',
    'Pierwszy mob dodany do gry to Creeper.',
    'Minecraft ma swoją własną walutę - Minecoin.',
    'W Minecrafcie można podróżować między wymiarami.',
    'Pierwsza mapa Minecrafta miała rozmiar 128x128 bloków.',
    'Minecraft został stworzony przez Markus Perssona (Notch).',
    'W Minecrafcie jest 34 różne rodzaje drewna.'
];

class FactOfDayHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.checkFactOfDay();
    }

    async handleMessage(message, activityData) {
        return false;
    }

    async checkFactOfDay() {
        const now = new Date();
        const today = now.toISOString().split('T')[0];

        const channels = this.db.prepare(`
            SELECT ac.*, fod.usedAt
            FROM activity_channels ac
            LEFT JOIN fact_of_day_used fod ON fod.channelId = ac.channelId AND fod.date = ?
            WHERE ac.activityType = 'fact_of_day'
        `).all(today);

        for (const channelData of channels) {
            try {
                const channel = await this.bot.channels.fetch(channelData.channelId);
                if (!channel) continue;

                const lastPost = this.db.prepare(`
                    SELECT usedAt FROM fact_of_day_used WHERE channelId = ? AND date = ?
                `).get(channelData.channelId, today);

                if (lastPost) continue;

                const fact = await this.getFact();

                const embed = this.createEmbed({
                    title: `🧠 Fakt dnia – ${now.toLocaleDateString('pl-PL')}`,
                    description: fact,
                    color: this.bot.config.mainColor || '#904EBF',
                    footer: { text: 'Fakt dnia • Kliknij 🧠 jeśli się czegoś nowego dowiedziałeś!' }
                });

                let sentMessage;
                if (channel.type === ChannelType.GuildForum) {
                    const thread = await channel.threads.create({
                        name: `🧠 Fakt dnia – ${now.toLocaleDateString('pl-PL')}`,
                        message: { embeds: [embed] }
                    });
                    sentMessage = thread;
                } else {
                    sentMessage = await channel.send({ embeds: [embed] });
                }

                await sentMessage.react('🧠');

                this.db.prepare(`
                    INSERT OR REPLACE INTO fact_of_day_used (channelId, date, usedAt)
                    VALUES (?, ?, ?)
                `).run(channelData.channelId, today, now.toISOString());

                await this.log('info', `Opublikowano fakt dnia w kanale ${channel.name}: "${fact}"`);

            } catch (error) {
                await this.log('error', `Błąd podczas publikowania faktu dnia w kanale ${channelData.channelId}: ${error.message}`);
            }
        }
    }

    async getFact() {
        try {
            const response = await fetch('https://uselessfacts.jsph.pl/random.json?language=en');
            if (response.ok) {
                const data = await response.json();
                if (data.text) {
                    return data.text;
                }
            }
        } catch (error) {
            await this.log('warn', `API dla faktów nie działa, używam fallback: ${error.message}`);
        }

        const randomFact = FALLBACK_FACTS[Math.floor(Math.random() * FALLBACK_FACTS.length)];
        return randomFact;
    }

    getFactByIndex(index) {
        return FALLBACK_FACTS[index] || null;
    }

    getTestFact() {
        return FALLBACK_FACTS[Math.floor(Math.random() * FALLBACK_FACTS.length)];
    }

    getStats() {
        const usedCount = this.db.prepare('SELECT COUNT(*) as count FROM fact_of_day_used').get().count;
        return {
            totalFacts: FALLBACK_FACTS.length,
            usedFacts: usedCount,
            availableFacts: FALLBACK_FACTS.length - usedCount
        };
    }

    async forceStart(channelId) {
        const today = new Date().toISOString().split('T')[0];
        this.db.prepare('DELETE FROM fact_of_day_used WHERE channelId = ? AND date = ?').run(channelId, today);
        return await this.checkFactOfDay();
    }
}

module.exports = FactOfDayHandler;
