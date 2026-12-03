const { SlashCommandSubcommandBuilder } = require('discord.js');
const { getAllWetgifCategories } = require('../../../utils/nsfwHub');
const { buildSupportRow } = require('../../../utils/commandUi');
const {
    getCommandMessages,
    getSharedCommandMessages,
    getStaticCommandMessages,
    formatMessageTree,
    deepMerge,
} = require('../../../utils/commandMessages');

const DEFAULTS = {
    slash: {
        description: 'Pokazuje przyklady slugow kategorii z WetGIF.',
    },
    content: {
        intro: 'Przykladowe slugi WetGIF do `/nsfw wetgif random`:',
        outro: 'Pelna lista kategorii jest na `https://wetgif.com/`.',
    },
    errors: {
        generic: 'Nie udalo sie pobrac listy kategorii WetGIF.',
    },
};

const staticMessages = formatMessageTree(getStaticCommandMessages('nsfw-wetgif-lista', DEFAULTS));

module.exports = {
    nsfw: true,
    data: new SlashCommandSubcommandBuilder()
        .setName('lista')
        .setDescription(staticMessages.slash.description),
    async run(interaction, bot) {
        await interaction.deferReply();
        const sharedMessages = getSharedCommandMessages(bot, {});
        const nsfwSharedMessages = getCommandMessages(bot, 'nsfw-shared', DEFAULTS);
        const commandMessages = getCommandMessages(bot, 'nsfw-wetgif-lista', {});
        const messages = formatMessageTree(deepMerge(deepMerge(sharedMessages, nsfwSharedMessages), commandMessages));

        try {
            const categories = await getAllWetgifCategories();
            const slugs = categories
                .map((category) => category.slug)
                .filter((slug) => !/(?:-(?:de|fr|pl|pt-br|es|sv|ru|it|cs|ja|ar))$/.test(slug))
                .filter((slug) => !['gif', 'photo', 'photo-2', 'video', 'popular'].includes(slug))
                .slice(0, 120);

            await interaction.editReply({
                content: [
                    messages.content.intro,
                    '```',
                    slugs.join(', '),
                    '```',
                    messages.content.outro,
                ].join('\n'),
                components: [buildSupportRow(bot)],
            });
        } catch (error) {
            console.error('Blad podczas wykonywania /nsfw wetgif lista:', error);
            await interaction.editReply({
                content: messages.errors.generic,
                components: [],
            });
        }
    },
};
