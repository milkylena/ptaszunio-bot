const { SlashCommandSubcommandBuilder } = require('discord.js');
const { buildCanvasUrl, getUserAvatar, sendErrorReply, sendImageReply } = require('../../utils/funImageCards.js');
const { getCommandMessages } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        generic: 'Nie udało się wygenerować okrągłego avataru.',
    },
};

function getTargetUser(interaction) {
    return interaction.options.getUser('osoba') || interaction.user;
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('okragly')
        .setDescription('Przycina avatar do koła.')
        .addUserOption((option) => option.setName('osoba').setDescription('Osoba, której avatar chcesz przerobić')),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'okragly', DEFAULTS);
        await interaction.deferReply();

        try {
            const user = getTargetUser(interaction);
            const imageUrl = buildCanvasUrl('circle', { avatar: getUserAvatar(user) });

            return sendImageReply(interaction, bot, {
                imageUrl,
                fileName: 'okragly',
            });
        } catch (error) {
            console.error('Błąd podczas generowania okrągłego avataru:', error);
            return sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
