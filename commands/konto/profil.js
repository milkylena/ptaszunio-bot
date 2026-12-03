const {
    SlashCommandSubcommandBuilder,
    ContainerBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
} = require('discord.js');
const db = require('../../utils/mysql');
const fs = require('fs/promises');
const path = require('path');

const { getUserBadges } = require('../../utils/badges');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_TROPHY = '<:partnerblue:1378688425401516082>';
const EMOJI_EXP_BAR_FULL = '<:milestoneBar_full_middle:1381737064344584303>';
const EMOJI_EXP_BAR_EMPTY = '<:milestoneBar_empty_middle:1381737192094830745>';
const EMOJI_INFO = '<:topggDotPurple:1381737706878537858>';

const logFilePath = path.join(__dirname, '../../logs/public_actions.log');

const DEFAULTS = {
    sections: {
        headerTitle: '## <:member:1486065144906645605> Profil użytkownika',
        headerUser: '<a:strzalkaniebienka:1486064312786092163> **Użytkownik:** {{userTag}}',
        headerSection: '<a:strzalkaniebienka:1486064312786092163> **Sekcja:** {{sectionName}}',
        error: 'Błąd',
        general: 'Ogólne Informacje',
        levelExp: 'Poziom i Doświadczenie',
        badges: 'Odznaki Użytkownika',
        avatar: 'Profilowe Użytkownika',
        avatarDownload: 'Pobieranie avatara',
    },
    menu: {
        placeholder: 'Wybierz sekcję profilu...',
        generalLabel: 'Ogólne Informacje',
        generalDescription: 'Podstawowe dane o użytkowniku.',
        levelExpLabel: 'Poziom & EXP',
        levelExpDescription: 'Statystyki poziomu i doświadczenia.',
        badgesLabel: 'Odznaki',
        badgesDescription: 'Odznaki posiadane przez użytkownika.',
        avatarLabel: 'Avatar',
        avatarDescription: 'Pobierz avatar użytkownika w różnych formatach i rozmiarach.',
        downloadButton: 'Pobierz',
        avatarFormatPlaceholder: 'Wybierz format i rozmiar avatara...',
    },
    body: {
        general:
            '### Dane podstawowe\n' +
            'Użytkownik: {{userMention}} (`{{userId}}`)\n' +
            'Typ konta: {{accountType}}\n' +
            'Konto utworzone: {{creationDate}}\n' +
            'Dołączył do serwera: {{joinDate}}',
        levelExp:
            '### Statystyki poziomu\n' +
            '<a:strzalkaniebienka:1486064312786092163> Poziom: `{{currentLevel}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> Całkowite EXP: `{{currentExp}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> Postęp: {{expProgressBar}}',
        badges: '### Publiczne odznaki\n{{badgeDisplay}}',
        avatar: 'Kliknij przycisk "Pobierz", aby wybrać format i rozmiar avatara.',
        avatarDownload:
            '[Kliknij tutaj, aby pobrać avatar w formacie {{format}} ({{size}}x{{size}})]({{avatarUrl}})\n\n' +
            'Uwaga: jeśli GIF nie zadziałał, avatar użytkownika nie jest animowany.',
    },
    text: {
        joinDateMissing: 'N/A',
        accountTypeUser: 'Użytkownik',
        accountTypeBot: 'Bot',
        noBadges: 'Brak odznak.',
        noBadgeDescription: 'Brak opisu.',
        unknownSection: 'Nieznana sekcja.',
        sectionLoadFailed: 'Wystąpił błąd podczas ładowania tej sekcji: {{errorMessage}}.',
        avatarPrepareFailed: 'Wystąpił błąd podczas przygotowywania opcji pobierania: {{errorMessage}}.',
        avatarDownloadFailed: 'Wystąpił błąd podczas próby pobrania avatara: {{errorMessage}}.',
        genericErrorTitle: '## Wystąpił błąd',
        genericErrorBody: 'Wystąpił błąd podczas wyświetlania profilu. Proszę spróbować ponownie później.',
    },
};

async function logAction(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] [PUBLIC_CMD] ${message}\n`;
    try {
        await fs.appendFile(logFilePath, logMessage);
    } catch (error) {
        console.error('Błąd podczas logowania publicznej akcji:', error);
    }
}

function getExpProgressBar(currentExp, currentLevel, botConfigLevels, barLength = 10) {
    const nextLevelDef = botConfigLevels.find((l) => l.level === currentLevel + 1);
    const expRequiredForNextLevel = nextLevelDef ? nextLevelDef.exp_required : null;

    if (expRequiredForNextLevel === null) {
        return `[${EMOJI_EXP_BAR_FULL.repeat(barLength)}] Maksymalny!!`;
    }

    const expRequiredForCurrentLevelStart = botConfigLevels.find((l) => l.level === currentLevel)?.exp_required || 0;
    const expToGainInThisLevelSegment = expRequiredForNextLevel - expRequiredForCurrentLevelStart;

    const expGainedInThisLevelSegment = currentExp - expRequiredForCurrentLevelStart;

    const progressInSegment =
        expToGainInThisLevelSegment > 0
            ? Math.min(Math.max(0, expGainedInThisLevelSegment / expToGainInThisLevelSegment), 1)
            : 1;

    const filledBlocks = Math.floor(progressInSegment * barLength);
    const emptyBlocks = barLength - filledBlocks;

    const progressBar = EMOJI_EXP_BAR_FULL.repeat(filledBlocks) + EMOJI_EXP_BAR_EMPTY.repeat(emptyBlocks);

    return `[${progressBar}] ${currentExp}/${expRequiredForNextLevel} EXP`;
}

function getAccentColor(bot) {
    return parseInt((bot.config.mainColor || '#904ebf').replace(/^#/, ''), 16);
}

function getErrorColor(bot) {
    return parseInt((bot.config.errorColor || '#ff000d').replace(/^#/, ''), 16);
}

function getAvatarLink(targetUser, options = {}) {
    return targetUser.displayAvatarURL({ dynamic: true, size: 512, ...options });
}

module.exports = {
    usage: '/konto profil [użytkownik]',
    examples: ['/konto profil', '/konto profil @Ptaszunio'],
    detailedDescription: 'Wyświetla profil użytkownika, jego statystyki i odznaki.',
    data: new SlashCommandSubcommandBuilder()
        .setName('profil')
        .setDescription('Wyświetla profil użytkownika wraz z jego odznakami i statystykami.')
        .addUserOption((option) =>
            option
                .setName('uzytkownik')
                .setDescription('Użytkownik, którego profil chcesz wyświetlić.')
                .setRequired(false),
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'profil', DEFAULTS);
        await interaction.deferReply({ ephemeral: false });

        const targetUser = interaction.options.getUser('uzytkownik') || interaction.user;
        const guild = interaction.guild;

        try {
            const member = await guild.members.fetch(targetUser.id).catch(() => null);
            const isBot = targetUser.bot;
            const joinDate = member ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : messages.text.joinDateMissing;
            const creationDate = `<t:${Math.floor(targetUser.createdTimestamp / 1000)}:D>`;

            const userLevelData = (await db.queryOne('SELECT level, exp FROM user_levels WHERE userId = ?', [
                targetUser.id,
            ])) || { level: 0, exp: 0 };
            const currentLevel = userLevelData.level;
            const currentExp = userLevelData.exp;

            const expProgressBar = getExpProgressBar(currentExp, currentLevel, bot.config.levels);

            const mainSelectMenu = new StringSelectMenuBuilder()
                .setCustomId('profile_main_select')
                .setPlaceholder(messages.menu.placeholder)
                .addOptions([
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.generalLabel)
                        .setDescription(messages.menu.generalDescription)
                        .setValue('general'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.levelExpLabel)
                        .setDescription(messages.menu.levelExpDescription)
                        .setValue('level_exp'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.badgesLabel)
                        .setDescription(messages.menu.badgesDescription)
                        .setValue('badges'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.avatarLabel)
                        .setDescription(messages.menu.avatarDescription)
                        .setValue('avatar'),
                ]);

            const downloadAvatarButton = new ButtonBuilder()
                .setCustomId('download_avatar_button')
                .setLabel(messages.menu.downloadButton)
                .setStyle(ButtonStyle.Primary);

            const avatarFormatSelectMenu = new StringSelectMenuBuilder()
                .setCustomId('avatar_format_select')
                .setPlaceholder(messages.menu.avatarFormatPlaceholder)
                .addOptions([
                    { label: 'PNG (128x128)', value: 'png_128' },
                    { label: 'PNG (256x256)', value: 'png_256' },
                    { label: 'PNG (512x512)', value: 'png_512' },
                    { label: 'PNG (1024x1024)', value: 'png_1024' },
                    { label: 'JPG (256x256)', value: 'jpg_256' },
                    { label: 'JPG (512x512)', value: 'jpg_512' },
                    { label: 'WebP (512x512)', value: 'webp_512' },
                    { label: 'GIF (dynamiczny, 256x256)', value: 'gif_256' },
                ]);

            const buildSingleContainerView = (sectionName, bodyContent, options = {}) => {
                const container = new ContainerBuilder()
                    .setAccentColor(options.isError ? getErrorColor(bot) : getAccentColor(bot))
                    .addSectionComponents(
                        new SectionBuilder()
                            .setThumbnailAccessory(
                                new ThumbnailBuilder().setURL(options.thumbnailUrl || getAvatarLink(targetUser, { size: 256 })),
                            )
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${messages.sections.headerTitle}\n` +
                                        `${formatMessageTree(messages.sections.headerUser, { userTag: targetUser.tag })}\n` +
                                        `${formatMessageTree(messages.sections.headerSection, { sectionName })}`,
                                ),
                            ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            StringSelectMenuBuilder.from(mainSelectMenu).setDisabled(Boolean(options.disableSelector)),
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent));

                if (options.showDownloadButton) {
                    container.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            ButtonBuilder.from(downloadAvatarButton).setDisabled(Boolean(options.disableAvatarButton)),
                        ),
                    );
                }

                if (options.showFormatSelector) {
                    container.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            StringSelectMenuBuilder.from(avatarFormatSelectMenu).setDisabled(Boolean(options.disableFormatSelector)),
                        ),
                    );
                }

                return container;
            };

            const buildErrorContainer = (message, disableSelector = false) =>
                buildSingleContainerView(messages.sections.error, message, { isError: true, disableSelector });

            const generateGeneralProfileContainer = (disableSelector = false) => {
                return buildSingleContainerView(
                    messages.sections.general,
                    formatMessageTree(messages.body.general, {
                        userMention: targetUser.toString(),
                        userId: targetUser.id,
                        accountType: isBot ? messages.text.accountTypeBot : messages.text.accountTypeUser,
                        creationDate,
                        joinDate,
                    }),
                    {
                        disableSelector,
                        thumbnailUrl: getAvatarLink(targetUser, { size: 256 }),
                    },
                );
            };

            const generateLevelExpContainer = (disableSelector = false) => {
                return buildSingleContainerView(
                    messages.sections.levelExp,
                    formatMessageTree(messages.body.levelExp, {
                        currentLevel,
                        currentExp,
                        expProgressBar,
                    }),
                    { disableSelector },
                );
            };

            const generateBadgesContainer = async (disableSelector = false) => {
                const badgeResult = await getUserBadges(targetUser.id);
                let badgeDisplay = messages.text.noBadges;

                if (badgeResult.success && badgeResult.badges.length > 0) {
                    const sortedBadges = badgeResult.badges
                        .filter((badge) => !badge.isSecret)
                        .sort((firstBadge, secondBadge) => secondBadge.tier - firstBadge.tier || firstBadge.name.localeCompare(secondBadge.name));

                    if (sortedBadges.length > 0) {
                        badgeDisplay = sortedBadges
                            .map((badge) => {
                                const tierStars = '⭐'.repeat(badge.tier);
                                return `${badge.emoji || '✨'} **${badge.name}** (${tierStars})\n${badge.description || messages.text.noBadgeDescription}`;
                            })
                            .join('\n\n');
                    }
                }

                return buildSingleContainerView(
                    messages.sections.badges,
                    formatMessageTree(messages.body.badges, { badgeDisplay }),
                    { disableSelector },
                );
            };

            const generateAvatarContainer = (options = {}) => {
                return buildSingleContainerView(
                    messages.sections.avatar,
                    messages.body.avatar,
                    {
                        disableSelector: options.disableSelector,
                        showDownloadButton: true,
                        disableAvatarButton: options.disableAvatarButton,
                        showFormatSelector: options.showFormatSelector,
                        disableFormatSelector: options.disableFormatSelector,
                        thumbnailUrl: getAvatarLink(targetUser, { size: 256 }),
                    },
                );
            };

            await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [generateGeneralProfileContainer()],
            });

            const collector = interaction.channel.createMessageComponentCollector({
                componentType: ComponentType.StringSelect,
                filter: (i) => i.customId === 'profile_main_select' && i.user.id === interaction.user.id,
                time: 180000,
            });

            collector.on('collect', async (i) => {
                try {
                    let containerToSend;
                    if (i.values[0] === 'general') {
                        containerToSend = generateGeneralProfileContainer();
                    } else if (i.values[0] === 'level_exp') {
                        containerToSend = generateLevelExpContainer();
                    } else if (i.values[0] === 'badges') {
                        containerToSend = await generateBadgesContainer();
                    } else if (i.values[0] === 'avatar') {
                        containerToSend = generateAvatarContainer();
                    } else {
                        containerToSend = buildErrorContainer(messages.text.unknownSection);
                    }
                    if (!containerToSend) {
                        containerToSend = generateGeneralProfileContainer();
                    }

                    await i.update({ flags: ['IsComponentsV2'], components: [containerToSend] });
                } catch (error) {
                    if (error.code === 10008) return;
                    console.error(
                        `Błąd podczas przetwarzania wyboru sekcji profilu (collect event) dla ${interaction.user.tag}:`,
                        error,
                    );
                    const errorContainer = buildErrorContainer(
                        formatMessageTree(messages.text.sectionLoadFailed, { errorMessage: error.message }),
                    );
                    await i.update({ flags: ['IsComponentsV2'], components: [errorContainer] }).catch((e) => {
                        if (e.code !== 10008) console.error('Failed to send error reply during collect:', e);
                    });
                }
            });

            collector.on('end', async (collected, reason) => {
                if (reason === 'time') {
                    try {
                        if (interaction.deferred || interaction.replied) {
                            const currentValue = collected.last()?.values?.[0] || 'general';
                            let disabledView;

                            switch (currentValue) {
                                case 'level_exp':
                                    disabledView = generateLevelExpContainer(true);
                                    break;
                                case 'badges':
                                    disabledView = await generateBadgesContainer(true);
                                    break;
                                case 'avatar':
                                    disabledView = generateAvatarContainer({ disableSelector: true, disableAvatarButton: true });
                                    break;
                                default:
                                    disabledView = generateGeneralProfileContainer(true);
                                    break;
                            }

                            await interaction.editReply({ flags: ['IsComponentsV2'], components: [disabledView] }).catch((e) => {
                                if (e.code === 10062) {
                                    console.warn(
                                        `Failed to edit reply after timeout for ${interaction.user.tag}: Interaction expired (10062).`,
                                    );
                                } else if (e.code === 10008) {
                                    return;
                                } else {
                                    console.error('Błąd podczas edycji odpowiedzi po timeoutcie:', e);
                                }
                            });
                        }
                    } catch (error) {
                        if (error.code === 10008) return;
                        console.error('Błąd podczas edycji odpowiedzi po timeoutcie (outer catch):', error);
                    }
                }
            });

            const buttonCollector = interaction.channel.createMessageComponentCollector({
                componentType: ComponentType.Button,
                filter: (i) => i.customId === 'download_avatar_button' && i.user.id === interaction.user.id,
                time: 170000,
            });

            buttonCollector.on('collect', async (i) => {
                try {
                    await i.update({
                        flags: ['IsComponentsV2'],
                        components: [
                            generateAvatarContainer({
                                showFormatSelector: true,
                            }),
                        ],
                    });
                } catch (error) {
                    if (error.code === 10008) return;
                    console.error(`Błąd podczas kliknięcia przycisku avatara dla ${interaction.user.tag}:`, error);
                    const errorContainer = buildErrorContainer(
                        formatMessageTree(messages.text.avatarPrepareFailed, { errorMessage: error.message }),
                    );
                    await i.reply({ flags: ['Ephemeral', 'IsComponentsV2'], components: [errorContainer] }).catch((e) => {
                        if (e.code !== 10008) console.error('Failed to send error reply for button click:', e);
                    });
                }
            });

            const formatCollector = interaction.channel.createMessageComponentCollector({
                componentType: ComponentType.StringSelect,
                filter: (i) => i.customId === 'avatar_format_select' && i.user.id === interaction.user.id,
                time: 160000,
            });

            formatCollector.on('collect', async (i) => {
                try {
                    const [format, sizeStr] = i.values[0].split('_');
                    const size = parseInt(sizeStr);

                    let avatarURL = targetUser.displayAvatarURL({
                        extension: format,
                        size: size,
                        dynamic: format === 'gif',
                    });

                    if (format === 'gif' && !targetUser.avatar?.startsWith('a_')) {
                        avatarURL = targetUser.displayAvatarURL({ extension: 'png', size: size });
                    }

                    const downloadContainer = buildSingleContainerView(
                        messages.sections.avatarDownload,
                        formatMessageTree(messages.body.avatarDownload, {
                            format: format.toUpperCase(),
                            size,
                            avatarUrl: avatarURL,
                        }),
                        {
                            showDownloadButton: true,
                            showFormatSelector: true,
                            thumbnailUrl: avatarURL,
                        },
                    );

                    await i.update({ flags: ['IsComponentsV2'], components: [downloadContainer] });
                } catch (error) {
                    if (error.code === 10008) return;
                    console.error(`Błąd podczas pobierania avatara dla ${interaction.user.tag}:`, error);
                    const errorContainer = buildErrorContainer(
                        formatMessageTree(messages.text.avatarDownloadFailed, { errorMessage: error.message }),
                    );
                    await i.update({ flags: ['IsComponentsV2'], components: [errorContainer] }).catch((e) => {
                        if (e.code !== 10008) console.error('Failed to send error reply for format select:', e);
                    });
                }
            });

            const handleSecondaryCollectorEnd = async (reason, collectorType) => {
                if (reason === 'time') {
                    try {
                        await interaction.editReply({ flags: ['IsComponentsV2'], components: [generateGeneralProfileContainer(true)] }).catch((e) => {
                            if (e.code === 10062) {
                                console.warn(
                                    `Failed to edit reply after timeout for ${interaction.user.tag} (${collectorType}): Interaction expired (10062).`,
                                );
                            } else {
                                console.error(`Błąd podczas edycji odpowiedzi po timeoutcie (${collectorType}):`, e);
                            }
                        });
                    } catch (error) {
                        console.error(
                            `Błąd podczas usuwania komponentów (${collectorType}) po timeoutcie (outer catch):`,
                            error,
                        );
                    }
                }
            };

            buttonCollector.on('end', (collected, reason) => handleSecondaryCollectorEnd(reason, 'buttonCollector'));
            formatCollector.on('end', (collected, reason) => handleSecondaryCollectorEnd(reason, 'formatCollector'));

            await logAction(
                `Wyświetlono profil użytkownika ${targetUser.tag} (${targetUser.id}) na serwerze ${guild.name} (${guild.id}).`,
            );
        } catch (error) {
            console.error('Błąd w komendzie /profil (general catch):', error);
            await logAction(
                `Błąd w komendzie /profil dla ${targetUser.tag} (${targetUser.id}) na serwerze ${guild.name} (${guild.id}): ${error.message}`,
            );
            const errorContainer = new ContainerBuilder()
                .setAccentColor(getErrorColor(bot))
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(messages.text.genericErrorTitle))
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(messages.text.genericErrorBody),
                );
            await interaction.editReply({ flags: ['IsComponentsV2'], components: [errorContainer] });
        }
    },
};
