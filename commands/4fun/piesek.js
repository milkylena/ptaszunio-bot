const {
    SlashCommandSubcommandBuilder,
} = require('discord.js');
const { getCommandMessages } = require('../../utils/commandMessages');
const { sendErrorReply, sendImageReply } = require('../../utils/funImageCards');

const DEFAULTS = {
    errors: {
        missingImage: 'Nie udało się znaleźć odpowiedniego obrazka pieska. Spróbuj ponownie.',
        generic: 'Wystąpił błąd podczas próby pobrania pieska. Spróbuj ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder().setName('piesek').setDescription('Wysyła słodkiego pieska.'),

    async run(interaction, bot) {
        await interaction.deferReply();
        const messages = getCommandMessages(bot, 'piesek', DEFAULTS);

        try {
            const response = await fetch('https://random.dog/woof.json');
            if (!response.ok) {
                throw new Error(`RandomDog zwrocilo status ${response.status}`);
            }

            const dog = await response.json();

            if (!dog || !dog.url || !/\.(jpeg|jpg|gif|png)$/i.test(dog.url)) {
                return sendErrorReply(interaction, bot, messages.errors.missingImage);
            }

            await sendImageReply(interaction, bot, {
                imageUrl: dog.url,
                fileName: 'piesek',
            });
        } catch (error) {
            console.error('Błąd podczas pobierania obrazka pieska:', error);
            await sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
