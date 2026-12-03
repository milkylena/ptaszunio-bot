const BaseActivityHandler = require('./base');

class LastLetterHandler extends BaseActivityHandler {
    async handleMessage(message, activityData) {
        if (message.author.bot) return false;

        const state = await this.db.prepare('SELECT * FROM last_letter_state WHERE channelId = ?').get(message.channel.id);
        if (!state) {
            await this.db.prepare(`
                INSERT INTO last_letter_state (channelId, lastWord, lastUserId)
                VALUES (?, NULL, NULL)
            `).run(message.channel.id);
            return false;
        }

        const content = message.content.trim().toLowerCase();
        if (!/^[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]+$/.test(content) || content.length < 2) {
            try {
                await message.delete();
                await this.log('warn', `Usunięto nieprawidłowe słowo w kanale ostatniej litery: "${message.content}" od ${message.author.tag}`);
            } catch (error) {
                await this.log('error', `Nie udało się usunąć wiadomości: ${error.message}`);
            }
            return true;
        }

        if (state.lastWord) {
            const lastLetter = state.lastWord[state.lastWord.length - 1];
            if (content[0] !== lastLetter) {
                try {
                    await message.delete();
                    const infoMessage = await message.channel.send({
                        embeds: [this.createEmbed({
                            color: this.bot.config.errorColor || '#FF0000',
                            title: '<:purple:1449099850808430592> Błędna litera!',
                            description: `Słowo "${message.content}" nie zaczyna się na **${lastLetter.toUpperCase()}** (końcówka poprzedniego słowa: "${state.lastWord}").\nZabawa została zresetowana.`,
                            footer: { text: 'Wiadomość zostanie usunięta za 5 sekund' }
                        })]
                    });
                    setTimeout(() => infoMessage.delete().catch(() => {}), 5000);

                    await this.db.prepare(`
                        UPDATE last_letter_state
                        SET lastWord = NULL, lastUserId = NULL
                        WHERE channelId = ?
                    `).run(message.channel.id);
                    await this.log('warn', `Błędne słowo "${message.content}" (oczekiwano ${lastLetter}) od ${message.author.tag}`);
                } catch (error) {
                    await this.log('error', `Nie udało się obsłużyć błędnego słowa: ${error.message}`);
                }
                return true;
            }
        }

        if (state.lastUserId === message.author.id) {
            try {
                await message.delete();
                await this.log('warn', `Usunięto słowo - ta sama osoba dwa razy: ${message.author.tag}`);
            } catch (error) {
                await this.log('error', `Nie udało się usunąć wiadomości (ta sama osoba): ${error.message}`);
            }
            return true;
        }

        await this.db.prepare(`
            UPDATE last_letter_state
            SET lastWord = ?, lastUserId = ?
            WHERE channelId = ?
        `).run(content, message.author.id, message.channel.id);

        try {
            await message.react('<:pixelheartpurple:1449123584462033037>');
        } catch (error) {
        }

        await this.log('info', `Poprawne słowo "${content}" od ${message.author.tag} w kanale ${message.channel.name}`);
        return true;
    }

    async resetLastLetter(channelId, userId) {
        await this.db.prepare(`
            UPDATE last_letter_state
            SET lastWord = NULL, lastUserId = NULL
            WHERE channelId = ?
        `).run(channelId);
        await this.log('info', `Zabawa ostatniej litery zresetowana w kanale ${channelId} przez ${userId}`);
    }

    async getStats(channelId) {
        const state = await this.db.prepare('SELECT * FROM last_letter_state WHERE channelId = ?').get(channelId);
        return state || { lastWord: null, lastUserId: null };
    }
}

module.exports = LastLetterHandler;
