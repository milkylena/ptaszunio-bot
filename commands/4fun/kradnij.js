const instance = require('../../config/instance');
const {
    SlashCommandSubcommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    PermissionsBitField,
} = require('discord.js');
const axios = require('axios');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { buildSupportRow, getSharedUiMessages } = require('../../utils/commandUi');

const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_NO = '<a:No:1376280947669864479>';

const DEFAULTS = {
    container: {
        title: '## <:vip:1486065113990434846> Ptaszunio - Kradnij\n<a:strzalkaniebienka:1486064312786092163> **Sekcja:** {{sectionName}}',
        successSectionName: 'Dodawanie emoji',
        successBody: '{{emojiYes}} Pomyślnie dodano emoji {{emojiMention}} o nazwie **{{name}}**.\n\n### Szczegóły emoji\nID: `{{emojiId}}`\nDodane przez: <@{{userId}}>',
    },
    errors: {
        noPermissions: '{{emojiNo}} Nie masz uprawnień do zarządzania emoji.',
        invalidEmoji: '{{emojiNo}} Podane emoji jest nieprawidłowe. Użyj niestandardowego emoji, np. <:nazwa:123456789012345678>.',
        defaultEmoji: '{{emojiNo}} Nie możesz dodawać domyślnych emoji. Użyj niestandardowego emoji z innego serwera.',
        createFailed: '{{emojiNo}} Nie udało się dodać emoji. Możliwe przyczyny: limit emoji na serwerze, nieprawidłowa nazwa lub błąd serwera.',
        generic: '{{emojiNo}} Wystąpił krytyczny błąd podczas wykonywania komendy. Spróbuj ponownie później.',
    },
};

function stripHeading(text) {
    return String(text || '')
        .replace(/^#+\s*/u, '')
        .trim();
}

function createEmbed(bot, color, { title = '', description = '', image = null, thumbnail = null, author = null }) {
    const embed = new EmbedBuilder().setColor(color || bot.config.mainColor || '#904ebf');

    const safeTitle = stripHeading(title);
    if (safeTitle) {
        embed.setTitle(safeTitle);
    }

    embed.setDescription(String(description || '').trim() || 'Brak treści.');

    if (image) embed.setImage(image);
    if (thumbnail) embed.setThumbnail(thumbnail);

    if (author?.name) {
        const authorData = { name: author.name };
        if (author.iconURL) authorData.iconURL = author.iconURL;
        if (author.url) authorData.url = author.url;
        embed.setAuthor(authorData);
    }

    return embed;
}

function buildSuccessEmbed(bot, titleContent, bodyContent) {
    return createEmbed(bot, bot.config.mainColor, {
        author: {
            name: stripHeading(titleContent),
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description: bodyContent,
        image: bot.config.embedImage || null,
    });
}

function buildErrorEmbed(bot, message) {
    return createEmbed(bot, bot.config.errorColor, {
        author: {
            name: stripHeading(getSharedUiMessages(bot).titles.genericError),
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description: message,
    });
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('kradnij')
        .setDescription('Dodaje wybrane emoji do serwera!')
        .addStringOption((option) =>
            option
                .setName('emoji')
                .setDescription('Podaj emoji do dodania (np. <:nazwa:123456789012345678>).')
                .setRequired(true),
        )
        .addStringOption((option) =>
            option.setName('nazwa').setDescription('Nazwa dla nowego emoji na serwerze.').setRequired(true),
        ),
    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'kradnij', DEFAULTS);
        const vars = { emojiYes: EMOJI_YES, emojiNo: EMOJI_NO };
        try {
            await interaction.deferReply();

            if (!interaction.member.permissions.has(PermissionsBitField.Flags.ManageEmojisAndStickers)) {
                const errorEmbed = buildErrorEmbed(
                    bot,
                    formatMessageTree(messages.errors.noPermissions, vars),
                );
                return await interaction.editReply({
                    embeds: [errorEmbed],
                    ephemeral: true,
                });
            }

            let emoji = interaction.options.getString('emoji')?.trim();
            const name = interaction.options.getString('nazwa');

            if (emoji.startsWith('<') && emoji.endsWith('>')) {
                const idMatch = emoji.match(/\d{15,}/);
                if (!idMatch) {
                    const errorEmbed = buildErrorEmbed(
                        bot,
                        formatMessageTree(messages.errors.invalidEmoji, vars),
                    );
                    return await interaction.editReply({
                        embeds: [errorEmbed],
                        ephemeral: true,
                    });
                }

                const id = idMatch[0];
                const type = await axios
                    .get(`https://cdn.discordapp.com/emojis/${id}.gif`)
                    .then(() => 'gif')
                    .catch(() => 'png');

                emoji = `https://cdn.discordapp.com/emojis/${id}.${type}?quality=lossless`;
            } else {
                const errorEmbed = buildErrorEmbed(
                    bot,
                    formatMessageTree(messages.errors.defaultEmoji, vars),
                );
                return await interaction.editReply({
                    embeds: [errorEmbed],
                    ephemeral: true,
                });
            }

            try {
                const newEmoji = await interaction.guild.emojis.create({
                    attachment: emoji,
                    name: name,
                });

                const successBody = formatMessageTree(messages.container.successBody, {
                    ...vars,
                    emojiMention: newEmoji.toString(),
                    name,
                    emojiId: newEmoji.id,
                    userId: interaction.user.id,
                });
                const successEmbed = buildSuccessEmbed(
                    bot,
                    formatMessageTree(messages.container.title, {
                        sectionName: messages.container.successSectionName,
                    }),
                    successBody,
                );

                await interaction.editReply({
                    embeds: [successEmbed],
                    components: [buildSupportRow(bot)],
                });
            } catch (error) {
                console.error(`[Kradnij] Błąd podczas dodawania emoji:`, error);
                const errorEmbed = buildErrorEmbed(
                    bot,
                    formatMessageTree(messages.errors.createFailed, vars),
                );
                await interaction.editReply({
                    embeds: [errorEmbed],
                    ephemeral: true,
                });
            }
        } catch (error) {
            console.error(`[Kradnij] Krytyczny błąd:`, error);
            const errorEmbed = buildErrorEmbed(
                bot,
                formatMessageTree(messages.errors.generic, vars),
            );
            await interaction.editReply({
                embeds: [errorEmbed],
                ephemeral: true,
            });
        }
    },
};
