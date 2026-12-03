const {
    SlashCommandSubcommandBuilder,
    EmbedBuilder,
} = require('discord.js');
const { fetchWetgifImageBySlug, getAllWetgifCategories } = require('../../../utils/nsfwHub');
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
        description: 'Losowy gif NSFW z dowolnej kategorii WetGIF.',
        options: {
            category: 'Slug kategorii, np. anal, blowjob, milf, creampie, gangbang',
        },
    },
    meta: {
        title: 'NSFW • WetGIF • {{slug}}',
    },
    errors: {
        invalidCategory: 'Nie znam kategorii WetGIF `{{slug}}`.\nUzyj `/nsfw wetgif lista`, zeby podejrzec przyklady slugow.',
        generic: 'Nie udalo sie pobrac gifa z WetGIF dla tej kategorii.',
    },
};

const staticMessages = formatMessageTree(getStaticCommandMessages('nsfw-wetgif-random', DEFAULTS));

module.exports = {
    nsfw: true,
    data: new SlashCommandSubcommandBuilder()
        .setName('random')
        .setDescription(staticMessages.slash.description)
        .addStringOption((option) =>
            option
                .setName('kategoria')
                .setDescription(staticMessages.slash.options.category)
                .setRequired(true),
        ),
    async run(interaction, bot) {
        await interaction.deferReply();

        const slug = interaction.options.getString('kategoria', true).trim().toLowerCase();
        const sharedMessages = getSharedCommandMessages(bot, {});
        const nsfwSharedMessages = getCommandMessages(bot, 'nsfw-shared', DEFAULTS);
        const commandMessages = getCommandMessages(bot, 'nsfw-wetgif-random', {});
        const messages = formatMessageTree(
            deepMerge(deepMerge(sharedMessages, nsfwSharedMessages), commandMessages),
            { slug },
        );

        try {
            const categories = await getAllWetgifCategories();
            const exists = categories.some((category) => category.slug === slug);

            if (!exists) {
                await interaction.editReply({
                    content: messages.errors.invalidCategory,
                    components: [],
                });
                return;
            }

            const { url } = await fetchWetgifImageBySlug(slug);
            const embed = new EmbedBuilder()
                .setColor(0xe11d48)
                .setTitle(messages.meta?.title || `NSFW • WetGIF • ${slug}`)
                .setImage(url)
                .setFooter({ text: formatMessageTree(messages.content?.footer) });

            await interaction.editReply({
                embeds: [embed],
                components: [buildSupportRow(bot)],
            });
        } catch (error) {
            console.error(`Blad podczas wykonywania /nsfw wetgif random (${slug}):`, error);
            await interaction.editReply({
                content: messages.errors.generic,
                embeds: [],
                components: [],
            });
        }
    },
};
