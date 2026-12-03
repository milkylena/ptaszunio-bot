const {
    SlashCommandSubcommandBuilder,
} = require('discord.js');
const { getCommandMessages } = require('../../utils/commandMessages');
const { sendErrorReply, sendImageReply } = require('../../utils/funImageCards');

const DEFAULTS = {
    errors: {
        missingImage: 'Nie udało się znaleźć kotka. Spróbuj ponownie.',
        generic: 'Wystąpił błąd podczas próby pobrania kotka. Spróbuj ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder().setName('kotek').setDescription('Wysyła słodkiego kotka.'),

    devOnly: false,
    userInstall: true,
    async run(interaction, bot) {
        await interaction.deferReply();
        const messages = getCommandMessages(bot, 'kotek', DEFAULTS);

        try {
            const response = await fetch('https://api.thecatapi.com/v1/images/search');
            if (!response.ok) {
                throw new Error(`TheCatAPI zwrocilo status ${response.status}`);
            }

            const payload = await response.json();
            const cat = Array.isArray(payload) ? payload[0] : payload;

            if (!cat?.url) {
                return sendErrorReply(interaction, bot, messages.errors.missingImage);
            }

            await sendImageReply(interaction, bot, {
                imageUrl: cat.url,
                fileName: 'kotek',
            });
        } catch (error) {
            console.error('Błąd podczas pobierania obrazka kotka:', error);
            await sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
