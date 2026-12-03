const instance = require('../../config/instance');
const {
    SlashCommandSubcommandBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SectionBuilder,
    ThumbnailBuilder,
} = require('discord.js');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { getAccentColor, getErrorColor, getSharedUiMessages } = require('../../utils/commandUi');

const EMOJI_TROPHY = '<:partnerblue:1378688425401516082>';

const fs = require('fs/promises');
const path = require('path');
const logFilePath = path.join(__dirname, '../../logs/public_actions.log');

async function logAction(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] [PUBLIC_CMD] ${message}\n`;
    try {
        await fs.appendFile(logFilePath, logMessage);
    } catch (error) {
        console.error('Błąd podczas logowania publicznej akcji:', error);
    }
}

const DEFAULTS = {
    link: {
        url: `${instance.siteUrl}/odznaki`,
        buttonLabel: 'Otwórz listę odznak',
    },
    container: {
        header: '## <:booster:1486065120646922422>  Lista Odznak\n<a:strzalkaniebienka:1486064312786092163> **Użytkownik:** {{userTag}}\n<a:strzalkaniebienka:1486064312786092163> **Sekcja:** Przegląd odznak',
        body: 'Lista odznak została przeniesiona na stronę WWW, aby nie spamować czatu długą wiadomością.\n\n[Przejdź do listy odznak]({{badgesUrl}})',
    },
    errors: {
        generic: 'Wystąpił błąd podczas wyświetlania listy odznak. Proszę spróbować ponownie później.',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('lista')
        .setDescription('Wyświetla listę wszystkich dostępnych odznak w systemie.'),

    async run(interaction, bot) {
        await interaction.deferReply({ ephemeral: false });
        const messages = getCommandMessages(bot, 'odznaki-lista', DEFAULTS);

        try {
            const badgesUrl = messages.link.url;
            const containerTexts = formatMessageTree(messages.container, {
                userTag: interaction.user.tag,
                badgesUrl,
            });

            const linkRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(messages.link.buttonLabel).setURL(badgesUrl),
            );

            const container = new ContainerBuilder()
                .setAccentColor(getAccentColor(bot))
                .addSectionComponents(
                    new SectionBuilder()
                        .setThumbnailAccessory(
                            new ThumbnailBuilder().setURL(interaction.user.displayAvatarURL({ dynamic: true, size: 256 })),
                        )
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(containerTexts.header),
                        ),
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(containerTexts.body))
                .addSeparatorComponents(new SeparatorBuilder())
                .addActionRowComponents(linkRow);

            if (bot.config.embedImage) {
                container.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                );
            }

            await interaction.editReply({ flags: ['IsComponentsV2'], components: [container] });

            await logAction(
                `Wyświetlono link do listy odznak dla ${interaction.user.tag} na serwerze ${interaction.guild.name} (${interaction.guild.id}).`,
            );
        } catch (error) {
            console.error('Błąd w komendzie /odznaki-lista:', error);
            await logAction(
                `Błąd w komendzie /odznaki-lista dla ${interaction.user.tag} na serwerze ${interaction.guild.name} (${interaction.guild.id}): ${error.message}`,
            );

            const errorContainer = new ContainerBuilder()
                .setAccentColor(getErrorColor(bot))
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(getSharedUiMessages(bot).titles.genericError))
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(messages.errors.generic));

            await interaction.editReply({ flags: ['IsComponentsV2'], components: [errorContainer] });
        }
    },
};
