const instance = require('../../config/instance');
const {
    SlashCommandSubcommandBuilder,
    PermissionsBitField,
    MessageFlags,
    ContainerBuilder,
    TextDisplayBuilder,
    MediaGalleryBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ComponentType,
} = require('discord.js');
const { v4: uuidv4 } = require('uuid');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const DASHBOARD_URL = `${instance.siteUrl}/dashboard`;
const SUPPORT_URL = `${instance.supportUrl}`;
const DEFAULT_ALERT_BADGE = 'Ważna informacja';
const DEFAULT_ALERT_TITLE = 'Komunikat od zespołu Ptaszunio';

const DEFAULTS = {
    defaults: {
        badge: 'Ważna informacja',
        title: 'Komunikat od zespołu Ptaszunio',
        dashboardLabel: 'Dashboard',
        supportLabel: 'Support',
    },
    texts: {
        authorMeta: 'od zespołu Ptaszunio • {{date}}',
        previewTitle: '**Podgląd wysyłki**',
        previewRecipients: '• odbiorcy: {{count}} właścicieli',
        previewColor: '• kolor: `{{color}}`',
        previewChannel: '• kanał: DM',
        previewWarnings: '**Uwagi**\n• {{warnings}}',
        noPermissions: '{{emojiNo}} Nie masz uprawnień do użycia tej komendy.',
        invalidHexWarning:
            'Podany kolor nie jest poprawnym formatem HEX (np. #FF0000). Użyto domyślnego koloru.',
        modalTitle: 'Przygotuj alert',
        modalAlertTitle: 'Tytuł alertu',
        modalAlertContent: 'Treść alertu',
        timeoutContent: '{{emojiNo}} Czas na wprowadzenie treści minął lub wystąpił błąd.',
        confirmTimeout: '{{emojiNo}} Czas na potwierdzenie minął. Wysłanie alertu anulowane.',
        cancelled: '{{emojiNo}} Wysłanie alertu zostało anulowane.',
        sendingTitle: 'Alert w trakcie wysyłki',
        sendingDescription:
            'Rozpoczęto wysyłanie wiadomości do {{count}} właścicieli.\nRaport pojawi się tutaj po zakończeniu operacji.',
        noRecipientsTitle: 'Nie znaleziono odbiorców',
        noRecipientsDescription:
            'Nie udało się znaleźć żadnych właścicieli serwerów do powiadomienia. Bot może nie być na żadnym serwerze albo wystąpił błąd podczas pobierania danych.',
        summaryTitle: 'Raport z wysyłki alertu',
        summaryDescription:
            'Wysyłka alertu została zakończona.\n\n• wysłano pomyślnie: **{{sentCount}}**\n• nie dostarczono: **{{failedCount}}**\n• kanał: **DM**',
        summaryFailures: '\n\n**Nieudane dostarczenia**\n• {{failedOwners}}',
        confirmButton: 'Wyślij alert',
        cancelButton: 'Anuluj wysyłkę',
    },
};

async function collectUniqueOwnerIds(bot) {
    const ownerIds = new Set();

    if (typeof bot.shard?.broadcastEval === 'function') {
        const ownerIdChunks = await bot.shard
            .broadcastEval((client) => Array.from(new Set(client.guilds.cache.map((guild) => guild.ownerId).filter(Boolean))))
            .catch(() => []);

        for (const chunk of ownerIdChunks) {
            for (const ownerId of chunk || []) {
                ownerIds.add(ownerId);
            }
        }

        return ownerIds;
    }

    for (const guild of bot.guilds.cache.values()) {
        if (guild.ownerId) {
            ownerIds.add(guild.ownerId);
        }
    }

    return ownerIds;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function addOptionalMedia(container, imageUrl) {
    if (!imageUrl) return container;
    container.addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(imageUrl)));
    return container;
}

function formatDateMeta() {
    return new Date().toLocaleDateString('pl-PL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: process.env.LOG_TIMEZONE || process.env.TZ || 'Europe/Warsaw',
    });
}

function buildAlertPreviewContainer({ color, title, content, warnings = [], recipients = 0, imageUrl, messages }) {
    const container = new ContainerBuilder()
        .setAccentColor(parseInt(color.replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# ${messages.defaults.badge}\n` +
                    `## ${title}\n` +
                    `${formatMessageTree(messages.texts.authorMeta, { date: formatDateMeta() })}\n\n` +
                    `${content}`,
            ),
        )
        .addSeparatorComponents()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `${messages.texts.previewTitle}\n` +
                    `${formatMessageTree(messages.texts.previewRecipients, { count: recipients })}\n` +
                    `${formatMessageTree(messages.texts.previewColor, { color })}\n` +
                    `${messages.texts.previewChannel}` +
                    (warnings.length
                        ? `\n\n${formatMessageTree(messages.texts.previewWarnings, {
                              warnings: warnings.join('\n• '),
                          })}`
                        : ''),
            ),
        );

    return addOptionalMedia(container, imageUrl);
}

function buildAlertDmContainer({ color, title, content, imageUrl, messages }) {
    const container = new ContainerBuilder()
        .setAccentColor(parseInt(color.replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# ${messages.defaults.badge}\n` +
                    `## ${title}\n` +
                    `${formatMessageTree(messages.texts.authorMeta, { date: formatDateMeta() })}\n\n` +
                    `${content}`,
            ),
        )
        .addSeparatorComponents()
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setLabel(messages.defaults.dashboardLabel).setStyle(ButtonStyle.Link).setURL(DASHBOARD_URL),
                new ButtonBuilder().setLabel(messages.defaults.supportLabel).setStyle(ButtonStyle.Link).setURL(SUPPORT_URL),
            ),
        );

    return addOptionalMedia(container, imageUrl);
}

function buildStatusContainer({ color, title, description, imageUrl }) {
    const container = new ContainerBuilder()
        .setAccentColor(parseInt(color.replace(/^#/, ''), 16))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\n${description}`));

    return addOptionalMedia(container, imageUrl);
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('alert')
        .setDescription('Wysyła ważną wiadomość do wszystkich właścicieli serwerów używających bota. [DEV]')
        .addStringOption((option) =>
            option
                .setName('kolor')
                .setDescription('Kolor wiadomości w formacie HEX (np. #FF0000). Domyślnie używa bot.config.mainColor.')
                .setRequired(false),
        ),
    devOnly: true,
    async run(interaction, bot, db, config) {
        const effectiveConfig = bot.config;
        const messages = getCommandMessages(bot, 'devtools-alert', DEFAULTS);

        if (!effectiveConfig.owners || !effectiveConfig.owners.includes(interaction.user.id)) {
            const errorContainer = new ContainerBuilder()
                .setAccentColor(parseInt((effectiveConfig.errorColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.texts.noPermissions, { emojiNo: effectiveConfig.emoji.no || '❌' }),
                    ),
                );
            if (effectiveConfig.embedImage) {
                errorContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(effectiveConfig.embedImage)),
                );
            }
            return interaction.reply({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
                ephemeral: true,
            });
        }

        let alertWarnings = [];
        let alertColor = interaction.options.getString('kolor') || effectiveConfig.mainColor || '#904ebf';
        if (!/^#[0-9A-Fa-f]{6}$/.test(alertColor)) {
            alertWarnings.push(messages.texts.invalidHexWarning);
            alertColor = effectiveConfig.mainColor || '#904ebf';
        }

        const alertId = uuidv4();
        const modal = new ModalBuilder()
            .setCustomId(`alert_content_${alertId}`)
            .setTitle(formatMessageTree(messages.texts.modalTitle))
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('alert_title')
                        .setLabel(messages.texts.modalAlertTitle)
                        .setStyle(TextInputStyle.Short)
                        .setMinLength(4)
                        .setMaxLength(80)
                        .setRequired(false)
                        .setPlaceholder(messages.defaults.title),
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('alert_content')
                        .setLabel(messages.texts.modalAlertContent)
                        .setStyle(TextInputStyle.Paragraph)
                        .setMinLength(10)
                        .setMaxLength(1500)
                        .setRequired(true),
                ),
            );

        await interaction.showModal(modal);

        let modalInteraction;
        try {
            modalInteraction = await interaction.awaitModalSubmit({
                filter: (i) => i.customId === `alert_content_${alertId}` && i.user.id === interaction.user.id,
                time: 5 * 60 * 1000,
            });
        } catch (error) {
            const errorContainer = new ContainerBuilder()
                .setAccentColor(parseInt((effectiveConfig.errorColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.texts.timeoutContent, { emojiNo: effectiveConfig.emoji.no || '❌' }),
                    ),
                );
            if (effectiveConfig.embedImage) {
                errorContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(effectiveConfig.embedImage)),
                );
            }
            return interaction.followUp({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
                ephemeral: true,
            });
        }

        const ownerIds = await collectUniqueOwnerIds(bot);
        const alertContent = modalInteraction.fields.getTextInputValue('alert_content');
        const alertTitle = modalInteraction.fields.getTextInputValue('alert_title')?.trim() || messages.defaults.title;

        const previewContainer = buildAlertPreviewContainer({
            color: alertColor,
            title: alertTitle,
            content: alertContent,
            warnings: alertWarnings,
            recipients: ownerIds.size,
            imageUrl: effectiveConfig.embedImage,
            messages,
        });
        const previewRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`confirm_alert_${alertId}`)
                .setLabel(messages.texts.confirmButton)
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`cancel_alert_${alertId}`)
                .setLabel(messages.texts.cancelButton)
                .setStyle(ButtonStyle.Danger),
        );
        previewContainer.addActionRowComponents(previewRow);

        await modalInteraction.reply({
            flags: ['IsComponentsV2'],
            components: [previewContainer],
            ephemeral: true,
        });

        let confirmInteraction;
        try {
            confirmInteraction = await modalInteraction.channel.awaitMessageComponent({
                filter: (i) =>
                    (i.customId === `confirm_alert_${alertId}` || i.customId === `cancel_alert_${alertId}`) &&
                    i.user.id === interaction.user.id,
                componentType: ComponentType.Button,
                time: 60 * 1000,
            });
        } catch (error) {
            const errorContainer = new ContainerBuilder()
                .setAccentColor(parseInt((effectiveConfig.errorColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.texts.confirmTimeout, { emojiNo: effectiveConfig.emoji.no || '❌' }),
                    ),
                );
            if (effectiveConfig.embedImage) {
                errorContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(effectiveConfig.embedImage)),
                );
            }
            return modalInteraction.followUp({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
                ephemeral: true,
            });
        }

        if (confirmInteraction.customId === `cancel_alert_${alertId}`) {
            const cancelContainer = new ContainerBuilder()
                .setAccentColor(parseInt((effectiveConfig.errorColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.texts.cancelled, { emojiNo: effectiveConfig.emoji.no || '❌' }),
                    ),
                );
            if (effectiveConfig.embedImage) {
                cancelContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(effectiveConfig.embedImage)),
                );
            }
            return confirmInteraction.update({
                flags: ['IsComponentsV2'],
                components: [cancelContainer],
                ephemeral: true,
            });
        }

        const startContainer = buildStatusContainer({
            color: effectiveConfig.mainColor || '#904ebf',
            title: formatMessageTree(messages.texts.sendingTitle),
            description: formatMessageTree(messages.texts.sendingDescription, { count: ownerIds.size }),
            imageUrl: effectiveConfig.embedImage,
        });
        await confirmInteraction.update({
            flags: ['IsComponentsV2'],
            components: [startContainer],
            ephemeral: true,
        });

        if (ownerIds.size === 0) {
            const errorContainer = buildStatusContainer({
                color: effectiveConfig.errorColor || '#FF000D',
                title: formatMessageTree(messages.texts.noRecipientsTitle),
                description: formatMessageTree(messages.texts.noRecipientsDescription),
                imageUrl: effectiveConfig.embedImage,
            });
            return confirmInteraction.followUp({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
                ephemeral: true,
            });
        }

        console.log(`[ALERT] Przygotowano do wysłania alertu do ${ownerIds.size} unikalnych właścicieli.`);

        let sentCount = 0;
        let failedCount = 0;
        const failedOwners = [];

        const alertContainer = buildAlertDmContainer({
            color: alertColor,
            title: alertTitle,
            content: alertContent,
            imageUrl: effectiveConfig.embedImage,
            messages,
        });

        for (const ownerId of ownerIds) {
            let retries = 3;
            let success = false;
            while (retries > 0 && !success) {
                try {
                    const owner = await bot.users.fetch(ownerId);
                    if (owner) {
                        await owner.send({ flags: ['IsComponentsV2'], components: [alertContainer] });
                        sentCount++;
                        console.log(`[ALERT] Wysłano alert do ${owner.tag} (${owner.id})`);
                        success = true;
                    } else {
                        failedCount++;
                        failedOwners.push(ownerId + ' (nie udało się pobrać użytkownika)');
                        console.warn(
                            `[ALERT] Nie udało się pobrać obiektu użytkownika dla właściciela o ID: ${ownerId}`,
                        );
                        break;
                    }
                } catch (error) {
                    if (error.code === 429) {
                        console.warn(
                            `[ALERT] Rate limit dla właściciela ${ownerId}, próba ${4 - retries}/3, czekam 5 sekund...`,
                        );
                        await delay(5000);
                        retries--;
                    } else {
                        failedCount++;
                        failedOwners.push(ownerId + ` (błąd: ${error.message.slice(0, 50)}...)`);
                        console.error(`[ALERT] Nie udało się wysłać DM do właściciela ${ownerId}:`, error.message);
                        break;
                    }
                }
                if (success) {
                    await delay(1000);
                }
            }
            if (!success && retries === 0) {
                console.error(`[ALERT] Wyczerpano próby wysyłki do właściciela ${ownerId} z powodu rate limit.`);
            }
        }

        let summaryMessage =
            formatMessageTree(messages.texts.summaryDescription, {
                sentCount,
                failedCount,
            });
        if (failedCount > 0) {
            summaryMessage += formatMessageTree(messages.texts.summaryFailures, {
                failedOwners: failedOwners.join('\n• '),
            });
        }

        const summaryContainer = buildStatusContainer({
            color: effectiveConfig.successColor || '#10B981',
            title: formatMessageTree(messages.texts.summaryTitle),
            description: summaryMessage,
            imageUrl: effectiveConfig.embedImage,
        });

        await confirmInteraction.followUp({
            flags: ['IsComponentsV2'],
            components: [summaryContainer],
            ephemeral: true,
        });
    },
};
