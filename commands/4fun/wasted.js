const { SlashCommandSubcommandBuilder } = require('discord.js');
const { buildCanvasUrl, getUserAvatar, sendErrorReply, sendImageReply } = require('../../utils/funImageCards.js');
const { getCommandMessages } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        generic: 'Nie udało się wygenerować efektu Wasted.',
    },
};

function getTargetUser(interaction) {
    return interaction.options.getUser('osoba') || interaction.user;
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('wasted')
        .setDescription('Nakłada efekt GTA Wasted.')
        .addUserOption((option) => option.setName('osoba').setDescription('Osoba, której avatar chcesz przerobić')),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'wasted', DEFAULTS);
        await interaction.deferReply();

        try {
            const user = getTargetUser(interaction);
            const imageUrl = buildCanvasUrl('wasted', { avatar: getUserAvatar(user) });

            return sendImageReply(interaction, bot, {
                imageUrl,
                fileName: 'wasted',
            });
        } catch (error) {
            console.error('Błąd podczas generowania efektu wasted:', error);
            return sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
