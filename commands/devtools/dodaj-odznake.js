const { SlashCommandSubcommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { addBadge } = require('../../utils/badges');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const DEFAULTS = {
    embeds: {
        successTitle: '{{emojiYes}} Odznaka Dodana Pomyślnie!',
        errorTitle: '{{emojiNo}} Błąd Dodawania Odznaki',
    },
    fields: {
        badgeId: 'ID Odznaki',
        name: 'Nazwa',
        emoji: 'Emoji',
        emojiMissing: 'Brak',
        tier: 'Poziom',
        category: 'Kategoria',
        secret: 'Ukryta?',
        secretYes: 'Tak',
        secretNo: 'Nie',
        description: 'Opis',
        descriptionMissing: 'Brak',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('dodaj-odznake')
        .setDescription('Dodaje nową, rozbudowaną odznakę do systemu. [DEV]')
        .addStringOption((option) => option.setName('id').setDescription('Unikalne ID odznaki (np. bug_hunter, dev_hero).').setRequired(true))
        .addStringOption((option) => option.setName('nazwa').setDescription('Nazwa odznaki (np. Łowca Bugów, Bohater Dev).').setRequired(true))
        .addStringOption((option) => option.setName('opis').setDescription('Szczegółowy opis odznaki.').setRequired(false))
        .addStringOption((option) => option.setName('emoji').setDescription('Emoji reprezentujące odznakę (np. 🐛, 👑, ✨).').setRequired(false))
        .addIntegerOption((option) => option.setName('poziom').setDescription('Poziom prestiżu odznaki (1-5, 5=najwyższy).').setRequired(false).setMinValue(1).setMaxValue(5))
        .addStringOption((option) => option.setName('kategoria').setDescription('Kategoria odznaki (np. Wsparcie, Deweloper, Społeczność).').setRequired(false))
        .addBooleanOption((option) => option.setName('ukryta').setDescription('Czy odznaka jest ukryta do momentu jej zdobycia? (Domyślnie: False).').setRequired(false)),
    devOnly: true,
    async run(interaction, bot) {
        await interaction.deferReply({ ephemeral: true });
        const messages = getCommandMessages(bot, 'devtools-dodaj-odznake', DEFAULTS);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };

        const badgeId = interaction.options.getString('id');
        const name = interaction.options.getString('nazwa');
        const description = interaction.options.getString('opis');
        const emoji = interaction.options.getString('emoji');
        const tier = interaction.options.getInteger('poziom') || 1;
        const category = interaction.options.getString('kategoria') || 'Ogólna';
        const isSecret = interaction.options.getBoolean('ukryta') || false;

        const result = await addBadge(badgeId, name, description, emoji, tier, category, isSecret);

        const embed = new EmbedBuilder()
            .setColor(result.success ? bot.config.successColor || '#10B981' : bot.config.errorColor || '#FF000D')
            .setImage(bot.config.embedImage)
            .setTitle(
                result.success
                    ? formatMessageTree(messages.embeds.successTitle, emojiVars)
                    : formatMessageTree(messages.embeds.errorTitle, emojiVars),
            )
            .setDescription(result.message);

        if (result.success) {
            embed.addFields(
                { name: messages.fields.badgeId, value: `\`${badgeId}\``, inline: true },
                { name: messages.fields.name, value: name, inline: true },
                { name: messages.fields.emoji, value: emoji || messages.fields.emojiMissing, inline: true },
                { name: messages.fields.tier, value: `${'⭐'.repeat(tier)} (${tier})`, inline: true },
                { name: messages.fields.category, value: category, inline: true },
                {
                    name: messages.fields.secret,
                    value: isSecret ? messages.fields.secretYes : messages.fields.secretNo,
                    inline: true,
                },
                {
                    name: messages.fields.description,
                    value: description || messages.fields.descriptionMissing,
                    inline: false,
                }
            );
        }

        await interaction.editReply({ embeds: [embed] });
    },
};
