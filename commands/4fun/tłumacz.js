const {
    SlashCommandSubcommandBuilder,
    ButtonStyle,
    ButtonBuilder,
    ActionRowBuilder,
    SeparatorBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
} = require('discord.js');
const translate = require('@iamtraction/google-translate');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { getAccentColor, getErrorColor, buildSupportRow, getSharedUiMessages } = require('../../utils/commandUi');

const DEFAULTS = {
    container: {
        title: '## <:vip:1486065113990434846> Ptaszunio - Tłumacz\n<a:strzalkaniebienka:1486064312786092163> **Sekcja:** {{sectionName}}',
        sectionName: 'Tłumaczenie tekstu',
        body: '### Oryginalny tekst\n{{sourceText}}\n\n### Przetłumaczony tekst\n{{translatedText}}\n\n### Język docelowy\n{{languageCode}}',
    },
    errors: {
        generic: 'Wystąpił błąd podczas tłumaczenia tekstu: {{errorMessage}}. Spróbuj ponownie później.',
    },
};

function buildContainer(bot, titleContent, bodyContent) {
    const container = new ContainerBuilder()
        .setAccentColor(getAccentColor(bot))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(titleContent))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent))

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
        .setName('tłumacz')
        .setDescription('Tłumacz: Przetłumacz tekst na wybrany język.')
        .addStringOption((option) =>
            option.setName('tekst').setDescription('Tekst do przetłumaczenia').setRequired(true),
        )
        .addStringOption((option) =>
            option
                .setName('język')
                .setDescription('Język docelowy')
                .setRequired(true)
                .addChoices(
                    { name: 'Polski', value: 'pl' },
                    { name: 'Angielski', value: 'en' },
                    { name: 'Niemiecki', value: 'de' },
                    { name: 'Francuski', value: 'fr' },
                    { name: 'Hiszpański', value: 'es' },
                    { name: 'Włoski', value: 'it' },
                    { name: 'Rosyjski', value: 'ru' },
                    { name: 'Chiński (uproszczony)', value: 'zh-CN' },
                    { name: 'Japoński', value: 'ja' },
                    { name: 'Koreański', value: 'ko' },
                    { name: 'Arabski', value: 'ar' },
                    { name: 'Hindi', value: 'hi' },
                    { name: 'Turecki', value: 'tr' },
                    { name: 'Perski (Farsi)', value: 'fa' },
                    { name: 'Portugalski', value: 'pt' },
                    { name: 'Holenderski', value: 'nl' },
                    { name: 'Szwedzki', value: 'sv' },
                    { name: 'Ukraiński', value: 'uk' },
                    { name: 'Czeski', value: 'cs' },
                    { name: 'Węgierski', value: 'hu' },
                ),
        ),
    async run(interaction, bot) {
        try {
            await interaction.deferReply();
            const messages = getCommandMessages(bot, 'tłumacz', DEFAULTS);

            const text = interaction.options.getString('tekst', true);
            const language = interaction.options.getString('język', true);
            const translated = await translate(text, { to: language });
            const texts = formatMessageTree(messages.container, {
                sectionName: messages.container.sectionName,
                sourceText: text,
                translatedText: translated.text,
                languageCode: language.toUpperCase(),
            });

            const tłumacz = buildContainer(
                bot,
                texts.title,
                texts.body,
            );

            await interaction.editReply({ flags: ['IsComponentsV2'], components: [tłumacz] });
        } catch (error) {
            console.error('[Tłumacz] Błąd podczas tłumaczenia:', error);
            const errorContainer = buildErrorContainer(
                bot,
                formatMessageTree(DEFAULTS.errors.generic, {
                    errorMessage: error.message || 'Nieznany błąd',
                }),
            );
            await interaction.editReply({ flags: ['IsComponentsV2'], components: [errorContainer] });
        }
    },
};
