const { SlashCommandSubcommandBuilder } = require('discord.js');
const { sendErrorReply, sendImageReply } = require('../../utils/funImageCards.js');
const { getCommandMessages } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        missingImage: 'Nie udało się pobrać mema. Spróbuj ponownie.',
        generic: 'Wystąpił błąd podczas pobierania mema. Spróbuj ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder().setName('meme').setDescription('Wysyła losowego mema.'),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'meme', DEFAULTS);
        await interaction.deferReply();

        try {
            const response = await fetch('https://meme-api.com/gimme');
            const meme = await response.json();

            if (!meme?.url) {
                return sendErrorReply(interaction, bot, messages.errors.missingImage);
            }

            return sendImageReply(interaction, bot, {
                imageUrl: meme.url,
                fileName: 'meme',
            });
        } catch (error) {
            console.error('Błąd podczas pobierania mema:', error);
            return sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
