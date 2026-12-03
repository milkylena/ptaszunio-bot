const {
    SlashCommandSubcommandBuilder,
    EmbedBuilder,
} = require('discord.js');
const { getCommandMessages, getSharedCommandMessages, formatMessageTree, deepMerge } = require('./commandMessages');
const { buildSupportRow } = require('./commandUi');
const { fetchNsfwImage } = require('./nsfwHub');

const DEFAULTS = {
    meta: {
        title: 'NSFW',
    },
    content: {
        footer: 'Tylko dla kanałów NSFW.',
    },
    errors: {
        generic: 'Nie udało się pobrać treści NSFW. Spróbuj ponownie za chwilę.',
    },
};

function createNsfwSubcommand({ name, description, type, title, color = '#e11d48', preferredTypes }) {
    return {
        nsfw: true,
        data: new SlashCommandSubcommandBuilder()
            .setName(name)
            .setDescription(description),
        async run(interaction, bot) {
            const sharedMessages = getSharedCommandMessages(bot, {});
            const nsfwSharedMessages = getCommandMessages(bot, 'nsfw-shared', DEFAULTS);
            const commandMessages = getCommandMessages(bot, `nsfw-${name}`, {});
            const messages = formatMessageTree(deepMerge(deepMerge(sharedMessages, nsfwSharedMessages), commandMessages));
            await interaction.deferReply();

            try {
                const { url } = await fetchNsfwImage(type, { preferredTypes });
                const embed = new EmbedBuilder()
                    .setColor(parseInt(color.replace(/^#/, ''), 16))
                    .setTitle(messages.meta?.title || title)
                    .setImage(url)
                    .setFooter({
                        text: formatMessageTree(messages.content.footer),
                    });

                await interaction.editReply({
                    embeds: [embed],
                    components: [buildSupportRow(bot)],
                });
            } catch (error) {
                console.error(`Błąd podczas wykonywania komendy /nsfw ${name}:`, error);
                await interaction.editReply({
                    content: formatMessageTree(messages.errors.generic),
                    embeds: [],
                    components: [],
                });
            }
        },
    };
}

module.exports = {
    createNsfwSubcommand,
};
