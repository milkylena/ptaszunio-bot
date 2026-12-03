const BaseActivityHandler = require('./base');

class PhotoChannelHandler extends BaseActivityHandler {
    async handleMessage(message, activityData) {
        if (message.author.bot) return false;

        const hasImages = message.attachments.some(attachment =>
            attachment.contentType && attachment.contentType.startsWith('image/')
        );

        const hasEmbeds = message.embeds.some(embed =>
            embed.type === 'image' || embed.type === 'gifv'
        );

        if (!hasImages && !hasEmbeds) {
            try {
                await message.delete();

                const warningMessage = await message.channel.send({
                    content: `${message.author}`,
                    embeds: [this.createEmbed({
                        color: this.bot.config.warningColor || '#FFFF00',
                        title: '📸 Tylko zdjęcia!',
                        description: 'Ten kanał jest przeznaczony **wyłącznie na zdjęcia i GIF-y**.\n\nInne wiadomości są automatycznie usuwane.',
                        footer: { text: 'Wiadomość zostanie usunięta za 10 sekund' }
                    })]
                });

                setTimeout(() => {
                    warningMessage.delete().catch(() => {});
                }, 10000);

                await this.log('warn', `Usunięto wiadomość bez zdjęcia od ${message.author.tag} w kanale ${message.channel.name} (${message.guild.name})`);
            } catch (error) {
                await this.log('error', `Nie udało się usunąć wiadomości bez zdjęcia: ${error.message}`);
            }
            return true;
        }

        try {
            await message.react('👍');
            await message.react('➖');
            await message.react('👎');

            const threadName = `Komentarze do zdjęcia`;
            const thread = await message.startThread({
                name: threadName,
                reason: 'Automatyczne tworzenie wątku komentarzy do zdjęcia'
            });

            await thread.send({
                embeds: [this.createEmbed({
                    title: '🧵 Wątek komentarzy',
                    description: 'Tutaj możesz komentować to zdjęcie!\n\n💡 **Wskazówki:**\n• Bądź miły i respektuj innych\n• Nie spamuj\n• Dziel się konstruktywnymi opiniami',
                    footer: { text: 'Komentarze tylko w tym wątku' }
                })]
            });

            await this.log('info', `Dodano reakcje i wątek komentarzy do zdjęcia od ${message.author.tag} w kanale ${message.channel.name} (${message.guild.name})`);

        } catch (error) {
            await this.log('error', `Błąd podczas dodawania reakcji/wątku do zdjęcia: ${error.message}`);
        }

        return true;
    }

    getStats(channelId) {
        return {
            channelId,
            type: 'photo_channel'
        };
    }
}

module.exports = PhotoChannelHandler;
