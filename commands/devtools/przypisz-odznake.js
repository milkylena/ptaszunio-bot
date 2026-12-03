const { SlashCommandSubcommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { assignBadge, getBadge } = require('../../utils/badges');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const DEFAULTS = {
    embeds: {
        badgeNotFoundTitle: '{{emojiNo}} Błąd',
        badgeNotFoundDescription:
            'Odznaka o ID `{{badgeId}}` nie istnieje w systemie. Użyj `/dodaj-odznake` aby ją utworzyć.',
        successTitle: '{{emojiYes}} Odznaka Przyznana Użytkownikowi!',
        errorTitle: '{{emojiNo}} Błąd Przyznawania Odznaki',
        successDescription:
            'Odznaka **{{badgeName}}** (ID: `{{badgeId}}`) została pomyślnie przypisana użytkownikowi {{userMention}}.',
    },
    fields: {
        user: 'Użytkownik',
        badge: 'Odznaka',
        assignedBy: 'Przyznana przez',
        badgeTier: 'Poziom Odznaki',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('przypisz-odznake')
        .setDescription('Przypisuje odznakę użytkownikowi. [DEV]')
        .addUserOption((option) => option.setName('uzytkownik').setDescription('Użytkownik, któremu przypisać odznakę.').setRequired(true))
        .addStringOption((option) => option.setName('id').setDescription('ID odznaki do przypisania.').setRequired(true)),
    devOnly: true,
    async run(interaction, bot) {
        await interaction.deferReply({ ephemeral: true });
        const messages = getCommandMessages(bot, 'devtools-przypisz-odznake', DEFAULTS);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };

        const user = interaction.options.getUser('uzytkownik');
        const badgeId = interaction.options.getString('id');

        const badgeInfoResult = await getBadge(badgeId);
        if (!badgeInfoResult.success || !badgeInfoResult.badge) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(formatMessageTree(messages.embeds.badgeNotFoundTitle, emojiVars))
                .setImage(bot.config.embedImage)
                .setDescription(
                    formatMessageTree(messages.embeds.badgeNotFoundDescription, { badgeId }),
                );
            return interaction.editReply({ embeds: [embed] });
        }

        const result = await assignBadge(user.id, badgeId, interaction.user.id, Date.now());

        const embed = new EmbedBuilder()
            .setColor(result.success ? bot.config.successColor || '#10B981' : bot.config.errorColor || '#FF000D')
            .setImage(bot.config.embedImage)
            .setTitle(
                result.success
                    ? formatMessageTree(messages.embeds.successTitle, emojiVars)
                    : formatMessageTree(messages.embeds.errorTitle, emojiVars),
            )
            .setDescription(
                result.success
                    ? formatMessageTree(messages.embeds.successDescription, {
                          badgeName: badgeInfoResult.badge.name,
                          badgeId,
                          userMention: user.toString(),
                      })
                    : result.message,
            )
            .addFields(
                { name: messages.fields.user, value: `${user.tag} (${user.id})`, inline: true },
                { name: messages.fields.badge, value: `${badgeInfoResult.badge.name} (\`${badgeId}\`)`, inline: true },
                { name: messages.fields.assignedBy, value: `${interaction.user.tag} (${interaction.user.id})`, inline: false },

                {
                    name: messages.fields.badgeTier,
                    value: `${'⭐'.repeat(badgeInfoResult.badge.tier)} (${badgeInfoResult.badge.tier})`,
                    inline: true,
                }
            );

        if (badgeInfoResult.badge.imageUrl) embed.setThumbnail(badgeInfoResult.badge.imageUrl);

        await interaction.editReply({ embeds: [embed] });
    },
};
