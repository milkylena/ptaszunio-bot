const { SlashCommandSubcommandBuilder } = require('discord.js');
const { buildCanvasUrl, getUserAvatar, sendErrorReply, sendImageReply } = require('../../utils/funImageCards.js');
const { getCommandMessages } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        generic: 'Nie udało się wygenerować tweeta. Spróbuj ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('tweet')
        .setDescription('Tworzy fałszywy tweet z Twoim tekstem.')
        .addStringOption((option) =>
            option.setName('tekst').setDescription('Treść tweeta').setRequired(true).setMaxLength(280),
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'tweet', DEFAULTS);
        await interaction.deferReply();

        try {
            const text = interaction.options.getString('tekst', true);
            const imageUrl = buildCanvasUrl('tweet', {
                avatar: getUserAvatar(interaction.user),
                displayname: interaction.member?.displayName || interaction.user.displayName || interaction.user.username,
                username: interaction.user.username,
                comment: text,
            });

            return sendImageReply(interaction, bot, {
                imageUrl,
                fileName: 'tweet',
            });
        } catch (error) {
            console.error('Błąd podczas generowania tweeta:', error);
            return sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
