const BaseActivityHandler = require('./base');

class CountingHandler extends BaseActivityHandler {
    async handleMessage(message, activityData) {
        if (message.author.bot) return false;

        const state = await this.db.prepare('SELECT * FROM counting_state WHERE channelId = ?').get(message.channel.id);
        if (!state) {
            await this.db.prepare(`
                INSERT INTO counting_state (channelId, currentNumber, lastUserId, resetCount)
                VALUES (?, 0, NULL, 0)
            `).run(message.channel.id);
            return false;
        }

        const content = message.content.trim();
        const number = parseInt(content);

        if (isNaN(number) || content !== number.toString()) {
            try {
                await message.delete();
                await this.log('warn', `Usunięto nieprawidłową wiadomość w kanale liczenia: "${content}" od ${message.author.tag} w ${message.guild.name}`);
            } catch (error) {
                await this.log('error', `Nie udało się usunąć wiadomości w kanale liczenia: ${error.message}`);
            }
            return true;
        }

        const expectedNumber = state.currentNumber + 1;

        if (number === expectedNumber) {
            if (state.lastUserId === message.author.id) {
                try {
                    await message.delete();
                    await this.log('warn', `Usunięto wiadomość - ta sama osoba liczyła dwa razy: ${message.author.tag} w ${message.guild.name}`);
                } catch (error) {
                    await this.log('error', `Nie udało się usunąć wiadomości (ta sama osoba): ${error.message}`);
                }
                return true;
            }

            await this.db.prepare(`
                UPDATE counting_state
                SET currentNumber = ?, lastUserId = ?, lastMessageId = ?
                WHERE channelId = ?
            `).run(number, message.author.id, message.id, message.channel.id);

            try {
                await message.react('<:pixelheartpurple:1449123584462033037>');
            } catch (error) {
            }

            await this.log('info', `Poprawna liczba ${number} od ${message.author.tag} w kanale ${message.channel.name} (${message.guild.name})`);
            return true;

        } else {
            try {
                await message.delete();

                const infoMessage = await message.channel.send({
                    embeds: [this.createEmbed({
                        color: this.bot.config.errorColor || '#FF0000',
                        title: '<:purple:1449099850808430592> Błędna liczba!',
                        description: `Oczekiwano: **${expectedNumber}**\nOtrzymano: **${number}**\nLiczenie zostało zresetowane do **${state.currentNumber}**.`,
                        footer: { text: 'Wiadomość zostanie usunięta za 5 sekund' }
                    })]
                });

                setTimeout(() => {
                    infoMessage.delete().catch(() => {});
                }, 5000);

                await this.log('warn', `Błędna liczba ${number} (oczekiwano ${expectedNumber}) od ${message.author.tag} w ${message.guild.name}`);
            } catch (error) {
                await this.log('error', `Nie udało się obsłużyć błędnej liczby: ${error.message}`);
            }
            return true;
        }
    }

    async resetCounting(channelId, userId) {
        await this.db.prepare(`
            UPDATE counting_state
            SET currentNumber = 0, lastUserId = NULL, lastMessageId = NULL, resetCount = resetCount + 1
            WHERE channelId = ?
        `).run(channelId);

        await this.log('info', `Liczenie zresetowane w kanale ${channelId} przez użytkownika ${userId}`);
    }

    async getStats(channelId) {
        const state = await this.db.prepare('SELECT * FROM counting_state WHERE channelId = ?').get(channelId);
        return state || { currentNumber: 0, resetCount: 0 };
    }
}

module.exports = CountingHandler;
