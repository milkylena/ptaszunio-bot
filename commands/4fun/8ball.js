const {
    SlashCommandSubcommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { getAccentColor, getErrorColor, buildSupportRow, getSharedUiMessages } = require('../../utils/commandUi');

const DEFAULTS = {
    responses: {
        positive: [
            'Zdecydowanie tak.',
            'To jest pewne.',
            'Bez wątpienia.',
            'Tak, absolutnie.',
            'Możesz na to liczyć.',
            'Tak.',
            'Wszystko na to wskazuje.',
            'Tak, tak, tak.',
            'Wydaje się to prawdopodobne.',
        ],
        negative: [
            'Nie jest to takie pewne.',
            'Moja odpowiedź brzmi: nie.',
            'Moje źródła mówią: nie.',
            'Nie liczy na to.',
            'Bardzo wątpliwe.',
            'Nie.',
            'Absolutnie nie.',
        ],
        neutral: [
            'Nie potrafię teraz przewidzieć.',
            'Zapytaj później.',
            'Lepiej nie mówić Ci teraz.',
            'Skoncentruj się i zapytaj ponownie.',
        ],
    },
    container: {
        title: '## <:vip:1486065113990434846> Ptaszunio - 8Ball\n<a:strzalkaniebienka:1486064312786092163> **Sekcja:** {{sectionName}}',
        sectionName: 'Losowanie odpowiedzi',
        body: '### Twoje pytanie\n`{{question}}`\n\n### Odpowiedź kuli\n`{{answer}}`\n\n-# Odpowiedzi 8Ball są losowe i mają charakter zabawowy.',
    },
    errors: {
        generic: 'Wystąpił błąd podczas próby użycia Magicznej Kuli 8. Spróbuj ponownie później.',
    },
};

function buildContainer(bot, titleContent, bodyContent) {
    const container = new ContainerBuilder()
        .setAccentColor(getAccentColor(bot))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(titleContent))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(buildSupportRow(bot));

    if (bot.config.embedImage) {
        container.addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(bot.config.embedImage)));
    }

    return container;
}

function buildErrorContainer(bot, message) {
    return new ContainerBuilder()
        .setAccentColor(getErrorColor(bot))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(getSharedUiMessages(bot).titles.genericError))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(message));
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('8ball')
        .setDescription('Zadaj magicznej kuli pytanie, a ona udzieli Ci odpowiedzi!')
        .addStringOption((option) =>
            option.setName('pytanie').setDescription('Pytanie, na które chcesz uzyskać odpowiedź.').setRequired(true),
        ),
    async run(interaction, bot) {
        const messages = getCommandMessages(bot, '8ball', DEFAULTS);
        try {
            await interaction.deferReply();

            const question = interaction.options.getString('pytanie', true);
            const categories = ['positive', 'negative', 'neutral'];
            const randomCategory = categories[Math.floor(Math.random() * categories.length)];
            const responses = messages.responses[randomCategory];
            const randomResponse = responses[Math.floor(Math.random() * responses.length)];
            const containerTexts = formatMessageTree(messages.container, {
                sectionName: messages.container.sectionName,
                question,
                answer: randomResponse,
            });

            const responseContainer = buildContainer(
                bot,
                containerTexts.title,
                containerTexts.body,
            );

            await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [responseContainer],
            });
        } catch (error) {
            console.error('Błąd podczas wykonywania komendy /8ball:', error);

            const errorContainer = buildErrorContainer(
                bot,
                messages?.errors?.generic || DEFAULTS.errors.generic,
            );

            await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
            });
        }
    },
};
