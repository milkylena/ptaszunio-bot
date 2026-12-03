const { SlashCommandSubcommandBuilder } = require('discord.js');
const { buildCanvasUrl, getUserAvatar, sendErrorReply, sendImageReply } = require('../../utils/funImageCards.js');
const { getCommandMessages } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        generic: 'Nie udało się wygenerować komentarza YouTube. Spróbuj ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('ytkomentarz')
        .setDescription('Tworzy fałszywy komentarz YouTube.')
        .addStringOption((option) =>
            option.setName('tekst').setDescription('Treść komentarza').setRequired(true).setMaxLength(300),
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'ytkomentarz', DEFAULTS);
        await interaction.deferReply();

        try {
            const text = interaction.options.getString('tekst', true);
            const imageUrl = buildCanvasUrl('youtube-comment', {
                avatar: getUserAvatar(interaction.user),
                displayname: interaction.member?.displayName || interaction.user.displayName || interaction.user.username,
                username: interaction.user.username,
                comment: text,
            });

            return sendImageReply(interaction, bot, {
                imageUrl,
                fileName: 'ytkomentarz',
            });
        } catch (error) {
            console.error('Błąd podczas generowania komentarza YouTube:', error);
            return sendErrorReply(interaction, bot, messages.errors.generic);
        }
    },
};
