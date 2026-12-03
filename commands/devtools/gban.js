const {
    SlashCommandSubcommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
} = require('discord.js');
const db = require('../../utils/mysql');
const fs = require('fs/promises');
const path = require('path');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const {
    createIncidentNotificationWorkflow,
    createServiceBanRecords,
    notifyUserAboutServiceBan,
    leaveGuildsOwnedByUser,
} = require('../../utils/gbanRateLimiter');

const logFilePath = path.join(__dirname, '../../logs/gban_actions.log');

const ICON_SUCCESS =
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';
const ICON_ERROR =
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f6e1.png';
const ICON_WARNING =
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';
const ICON_INFO =
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';

const BANS_PER_PAGE = 10;

const DEFAULTS = {
    defaults: {
        noReason: 'Nie podano powodu.',
        errorAuthor: 'Wystąpił Błąd!',
        criticalErrorAuthor: 'Krytyczny Błąd!',
        listTitle: 'Lista Globalnych Banów',
        infoTitle: 'Status Globalnego Bana',
        processingTitle: 'Przetwarzanie żądania...',
        notifyOwnersTitle: 'Incydent Rozesłany',
        serviceOnlyTitle: 'Ban Usługi Nadany',
        unbanMissingTitle: 'Operacja Niemożliwa',
        unbanSuccessTitle: 'Globalny Ban Usunięty',
        pageLabel: 'Strona',
        activeBansLabel: 'Aktywne globalne bany',
    },
    resolveUser: {
        tagNotFound: 'Nie znaleziono użytkownika o podanym znaczniku w cache bota.',
        tagSearchFailed: 'Błąd podczas wyszukiwania użytkownika po znaczniku.',
        usernameNotFound: 'Nie znaleziono użytkownika o podanej nazwie w cache bota. Użyj pełnego znacznika lub ID.',
        usernameSearchFailed: 'Błąd podczas wyszukiwania użytkownika po nazwie.',
        invalidFormat: 'Nieprawidłowy format użytkownika. Użyj ID, znacznika (username#0000) lub mention (@user).',
    },
    list: {
        empty: '**Brak aktywnych globalnych banów.**',
        description: '**{{activeBansLabel}}:** {{totalCount}}\n**{{pageLabel}}:** {{page}}/{{totalPages}}',
        fieldName: '#{{position}} {{userTag}}',
        fieldValue:
            '**ID:** `{{userId}}`\n' +
            '**Powód:** {{reason}}\n' +
            '**Data:** {{timestamp}} ({{relativeTime}})',
        noReason: 'Brak powodu',
        buttonDenied: '❌ Tylko osoba, która wywołała komendę może używać przycisków.',
    },
    errors: {
        noPermissions:
            '**Nie masz uprawnień do użycia tej komendy!** Tylko właściciele bota mogą zarządzać globalnymi banami.',
        infoMissingUser:
            '**Podaj użytkownika aby sprawdzić informacje o ban.**\nMożesz użyć: ID, znacznika (user#0000) lub mention (@user).',
        actionMissingUser:
            '**Podaj użytkownika aby {{actionLabel}} globalny ban.**\nMożesz użyć: ID, znacznika (user#0000) lub mention (@user).',
        userLookupFailed:
            '**Nie można znaleźć użytkownika:** {{userInput}}\n\n**Błąd:** {{errorMessage}}\n\nUżyj: ID, znacznika (user#0000) lub mention (@user).',
        selfAction: '**Nie możesz zastosować tej akcji na sobie!**',
        botAction: '**Nie możesz zbanować bota!**',
        criticalBan: '**Krytyczny błąd podczas banu:** `{{errorMessage}}`',
        unbanDbFailed: '**Wystąpił błąd podczas usuwania bana z bazy danych.**',
        unknownUserFormat: 'Nieprawidłowy format użytkownika',
    },
    info: {
        description: '**Użytkownik:** {{userTag}}\n**ID:** `{{userId}}`',
        fields: {
            status: 'Status',
            bannedStatus: '**ZABLOKOWANY**',
            unbannedStatus: '**ODBLOKOWANY**',
            clearStatus: '**NIEZABLOKOWANY**',
            banDate: 'Data bana',
            unbanDate: 'Data unbana',
            elapsed: 'Minęło',
            banReason: 'Powód bana',
            unbanReason: 'Powód unbana',
            bannedBy: 'Nadany przez',
            unbannedBy: 'Zdjęty przez',
            info: 'Informacja',
            notBannedInfo: 'Użytkownik nie ma aktywnego globalnego bana.',
            noReason: 'Brak powodu',
        },
    },
    processing: {
        description: '**Przetwarzanie {{actionLabel}} dla {{userTag}}...**',
    },
    notifyOwners: {
        fields: {
            user: '<a:strzalkaniebienka:1486064312786092163> Użytkownik',
            moderator: '<a:strzalkaniebienka:1486064312786092163> Moderator',
            date: '<a:strzalkaniebienka:1486064312786092163> Data',
            description: '<a:strzalkaniebienka:1486064312786092163> Opis incydentu',
            notificationScope: '<a:strzalkaniebienka:1486064312786092163> Zakres powiadomień',
            linkedAccounts: '<a:strzalkaniebienka:1486064312786092163> Konta powiązane / współdziałające',
            deliveryIssues: '<a:strzalkaniebienka:1486064312786092163> Problemy z doręczeniem',
        },
        values: {
            notificationScope:
                '**Właściciele powiadomieni:** `{{sent}}`\n**Nieudane DM:** `{{failed}}`\n**Pominięte serwery:** `{{skipped}}`',
            linkedAccountLine: '• <@{{id}}> (`{{id}}`)',
            deliveryIssueLine: '• {{guildName}}: {{error}}',
            moreIssues: '\n... i {{count}} więcej',
        },
    },
    serviceOnly: {
        fields: {
            primaryUser: '<a:strzalkaniebienka:1486064312786092163> Użytkownik główny',
            moderator: '<a:strzalkaniebienka:1486064312786092163> Moderator',
            date: '<a:strzalkaniebienka:1486064312786092163> Data',
            reason: '<a:strzalkaniebienka:1486064312786092163> Powód',
            leftGuilds: '<a:strzalkaniebienka:1486064312786092163> Wyjście z serwerów ownera',
        },
        values: {
            leftGuilds: '**Opuszczone serwery:** `{{leftCount}}`\n**Błędy opuszczania:** `{{failedCount}}`',
        },
    },
    unban: {
        missingActiveBan: 'Użytkownik {{userTag}} **nie jest aktualnie globalnie zbanowany.**',
        successDescription: 'Pomyślnie usunięto globalny ban użytkownikowi **{{userTag}}**.',
        fields: {
            user: 'Użytkownik',
            moderator: 'Moderator',
            date: 'Data',
            reason: 'Powód zdjęcia',
        },
        footer: 'GBan System • Ptaszunio',
    },
};

function getGbanMessages(bot) {
    return getCommandMessages(bot, 'devtools-gban', DEFAULTS);
}

function isValidUserId(id) {
    return /^\d{17,20}$/.test(id);
}

function extractUserId(input) {
    if (isValidUserId(input)) {
        return input;
    }

    const mentionMatch = input.match(/<@!?(\d{17,20})>/);
    if (mentionMatch) {
        return mentionMatch[1];
    }

    if (input.includes('#')) {
        const [username, discriminator] = input.split('#');
        if (discriminator && discriminator.length === 4 && !isNaN(discriminator)) {
            return null;
        }
    }

    return null;
}

async function resolveUser(interaction, input, bot) {
    const messages = getGbanMessages(bot);
    const findUserAcrossShardCaches = async (mode, valueA, valueB = null) => {
        if (typeof bot.shard?.broadcastEval !== 'function') {
            return null;
        }

        try {
            const results = await bot.shard.broadcastEval(
                (client, context) => {
                    if (context.mode === 'tag') {
                        const found = client.users.cache.find(
                            (user) => user.username === context.valueA && user.discriminator === context.valueB,
                        );
                        if (!found) return null;
                        return {
                            id: found.id,
                            username: found.username,
                            discriminator: found.discriminator,
                        };
                    }

                    if (context.mode === 'username') {
                        const found = client.users.cache.find((user) => user.username === context.valueA);
                        if (!found) return null;
                        return {
                            id: found.id,
                            username: found.username,
                            discriminator: found.discriminator,
                        };
                    }

                    return null;
                },
                { context: { mode, valueA, valueB } },
            );

            return results.find(Boolean) || null;
        } catch {
            return null;
        }
    };

    const userId = extractUserId(input);

    if (userId && isValidUserId(userId)) {
        try {
            const user = await bot.users.fetch(userId);
            return { user, userId, userTag: `${user.username}#${user.discriminator}` };
        } catch (error) {
            console.warn(`[GBAN] Nie udało się pobrać użytkownika o ID ${userId}:`, error.message);
            return { user: null, userId, userTag: `ID: ${userId}` };
        }
    }

    if (input.includes('#')) {
        const [username, discriminator] = input.split('#');
        if (discriminator && discriminator.length === 4) {
            try {
                const foundUser = bot.users.cache.find(
                    (u) => u.username === username && u.discriminator === discriminator,
                );

                if (foundUser) {
                    return {
                        user: foundUser,
                        userId: foundUser.id,
                        userTag: `${foundUser.username}#${foundUser.discriminator}`,
                    };
                }

                const foundOnOtherShard = await findUserAcrossShardCaches('tag', username, discriminator);
                if (foundOnOtherShard) {
                    return {
                        user: null,
                        userId: foundOnOtherShard.id,
                        userTag: `${foundOnOtherShard.username}#${foundOnOtherShard.discriminator}`,
                    };
                }

                return {
                    user: null,
                    userId: null,
                    userTag: input,
                    error: messages.resolveUser.tagNotFound,
                };
            } catch (error) {
                return {
                    user: null,
                    userId: null,
                    userTag: input,
                    error: messages.resolveUser.tagSearchFailed,
                };
            }
        }
    }

    if (!input.includes('#') && !isValidUserId(input)) {
        try {
            const foundUser = bot.users.cache.find((u) => u.username === input);

            if (foundUser) {
                return {
                    user: foundUser,
                    userId: foundUser.id,
                    userTag: `${foundUser.username}#${foundUser.discriminator}`,
                };
            }

            const foundOnOtherShard = await findUserAcrossShardCaches('username', input);
            if (foundOnOtherShard) {
                return {
                    user: null,
                    userId: foundOnOtherShard.id,
                    userTag: `${foundOnOtherShard.username}#${foundOnOtherShard.discriminator}`,
                };
            }

            return {
                user: null,
                userId: null,
                userTag: input,
                error: messages.resolveUser.usernameNotFound,
            };
        } catch (error) {
            return {
                user: null,
                userId: null,
                userTag: input,
                error: messages.resolveUser.usernameSearchFailed,
            };
        }
    }

    return {
        user: null,
        userId: null,
        userTag: input,
        error: messages.resolveUser.invalidFormat,
    };
}

async function logGbanAction(actionMessage, botInstance) {
    const timestamp = new Date().toLocaleString('pl-PL', {
        timeZone: 'Europe/Warsaw',
    });
    const logEntry = `[${timestamp}] [GBAN] ${actionMessage}\n`;
    try {
        await fs.appendFile(logFilePath, logEntry);
        if (botInstance.config?.logChannelId) {
            const logChannel = botInstance.channels.cache.get(botInstance.config.logChannelId);
            if (logChannel?.isTextBased()) {
                await logChannel
                    .send({
                        content: `\`\`\`log\n${logEntry.slice(0, 1950)}\n\`\`\``,
                    })
                    .catch(console.error);
            }
        }
    } catch (error) {
        console.error('Błąd podczas logowania akcji gban:', error);
    }
}

function formatTimestamp(timestamp) {
    return `<t:${Math.floor(timestamp / 1000)}:F>`;
}

function formatRelativeTime(timestamp) {
    return `<t:${Math.floor(timestamp / 1000)}:R>`;
}

function parseRelatedUsersInput(input) {
    if (!input) return [];

    return [...new Set(
        input
            .split(',')
            .map((item) => extractUserId(item.trim()) || item.trim())
            .filter((item) => isValidUserId(item)),
    )];
}

function createPaginationButtons(page, totalPages) {
    const row = new ActionRowBuilder();

    row.addComponents(
        new ButtonBuilder()
            .setCustomId('first')
            .setLabel('⏮️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === 1),
        new ButtonBuilder()
            .setCustomId('prev')
            .setLabel('◀️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === 1),
        new ButtonBuilder()
            .setCustomId('page')
            .setLabel(`${page}/${totalPages}`)
            .setStyle(ButtonStyle.Primary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId('next')
            .setLabel('▶️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === totalPages),
        new ButtonBuilder()
            .setCustomId('last')
            .setLabel('⏭️')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === totalPages),
    );

    return row;
}

async function getBansPage(page = 1) {
    const offset = (page - 1) * BANS_PER_PAGE;
    const bans = await db.query(
        `
        SELECT userId, reason, bannedBy, timestamp, unbanReason, unbannedBy, unbanTimestamp 
        FROM bans 
        WHERE banned = 1 
        ORDER BY timestamp DESC 
        LIMIT ? OFFSET ?
    `,
        [BANS_PER_PAGE, offset],
    );

    const totalCount = (await db.queryOne('SELECT COUNT(*) as count FROM bans WHERE banned = 1'))?.count || 0;
    const totalPages = Math.ceil(totalCount / BANS_PER_PAGE);

    return { bans, totalCount, totalPages };
}

async function handleGbanList(interaction, bot) {
    const messages = getGbanMessages(bot);
    const { bans, totalCount, totalPages } = await getBansPage(1);

    if (bans.length === 0) {
        const embed = new EmbedBuilder()
            .setColor(bot.config.infoColor || '#3B82F6')
            .setAuthor({ name: messages.defaults.listTitle, iconURL: ICON_INFO })
            .setDescription(formatMessageTree(messages.list.empty))
            .setTimestamp();
        return interaction.editReply({ embeds: [embed] });
    }

    const embed = new EmbedBuilder()
        .setColor(bot.config.mainColor || '#904ebf')
        .setAuthor({ name: messages.defaults.listTitle, iconURL: ICON_INFO })
        .setDescription(formatMessageTree(messages.list.description, {
            activeBansLabel: messages.defaults.activeBansLabel,
            totalCount,
            pageLabel: messages.defaults.pageLabel,
            page: 1,
            totalPages,
        }))
        .setTimestamp();

    for (const ban of bans) {
        let userTag = `ID: ${ban.userId}`;
        try {
            const user = await bot.users.fetch(ban.userId).catch(() => null);
            if (user) {
                userTag = `${user.username}`;
            }
        } catch (error) {
        }

        const position = bans.indexOf(ban) + 1;
        embed.addFields({
            name: formatMessageTree(messages.list.fieldName, { position, userTag }),
            value: formatMessageTree(messages.list.fieldValue, {
                userId: ban.userId,
                reason: ban.reason || messages.list.noReason,
                timestamp: formatTimestamp(ban.timestamp),
                relativeTime: formatRelativeTime(ban.timestamp),
            }),
            inline: false,
        });
    }

    if (totalPages > 1) {
        const row = createPaginationButtons(1, totalPages);
        const response = await interaction.editReply({
            embeds: [embed],
            components: [row],
        });

        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300000,
        });

        let currentPage = 1;

        collector.on('collect', async (i) => {
            if (i.user.id !== interaction.user.id) {
                return i.reply({
                    content: formatMessageTree(messages.list.buttonDenied),
                    ephemeral: true,
                });
            }

            await i.deferUpdate();

            switch (i.customId) {
                case 'first':
                    currentPage = 1;
                    break;
                case 'prev':
                    currentPage = Math.max(1, currentPage - 1);
                    break;
                case 'next':
                    currentPage = Math.min(totalPages, currentPage + 1);
                    break;
                case 'last':
                    currentPage = totalPages;
                    break;
            }

            const { bans: newBans } = await getBansPage(currentPage);
            const newEmbed = EmbedBuilder.from(embed)
                .setDescription(formatMessageTree(messages.list.description, {
                    activeBansLabel: messages.defaults.activeBansLabel,
                    totalCount,
                    pageLabel: messages.defaults.pageLabel,
                    page: currentPage,
                    totalPages,
                }))
                .setFields([]);

            for (const ban of newBans) {
                let userTag = `ID: ${ban.userId}`;
                try {
                    const user = await bot.users.fetch(ban.userId).catch(() => null);
                    if (user) {
                        userTag = `${user.username}#${user.discriminator}`;
                    }
                } catch (error) {
                }

                const position = (currentPage - 1) * BANS_PER_PAGE + newBans.indexOf(ban) + 1;
                newEmbed.addFields({
                    name: formatMessageTree(messages.list.fieldName, { position, userTag }),
                    value: formatMessageTree(messages.list.fieldValue, {
                        userId: ban.userId,
                        reason: ban.reason || messages.list.noReason,
                        timestamp: formatTimestamp(ban.timestamp),
                        relativeTime: formatRelativeTime(ban.timestamp),
                    }),
                    inline: false,
                });
            }

            const newRow = createPaginationButtons(currentPage, totalPages);
            await i.editReply({ embeds: [newEmbed], components: [newRow] });
        });

        collector.on('end', async () => {
            try {
                const disabledRow = new ActionRowBuilder().addComponents(
                    ...row.components.map((component) => ButtonBuilder.from(component).setDisabled(true)),
                );
                await response.edit({ components: [disabledRow] });
            } catch (error) {
            }
        });
    } else {
        await interaction.editReply({ embeds: [embed] });
    }
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('gban')
        .setDescription('Zarządzanie globalnymi banami w systemie Ptaszunio. [DEV]')
        .addStringOption((option) =>
            option
                .setName('akcja')
                .setDescription('Wybierz akcję do wykonania.')
                .setRequired(true)
                .addChoices(
                    { name: '🔨 Nadaj Global Ban', value: 'ban' },
                    { name: '🔓 Usuń Global Ban', value: 'unban' },
                    { name: '📋 Lista Banów', value: 'list' },
                    { name: 'ℹ️ Informacje o Ban', value: 'info' },
                ),
        )
        .addStringOption((option) =>
            option
                .setName('uzytkownik')
                .setDescription('ID, znacznik (user#0000) lub mention użytkownika (@user)')
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('powod')
                .setDescription('Powód nadania/usunięcia globalnego bana (wymagane dla ban/unban).')
                .setRequired(false)
                .setMaxLength(500),
        )
        .addStringOption((option) =>
            option
                .setName('powiazane_konta')
                .setDescription('ID kont powiązanych lub współdziałających, rozdzielone przecinkami.')
                .setRequired(false)
                .setMaxLength(1000),
        )
        .addStringOption((option) =>
            option
                .setName('tryb')
                .setDescription('Wybierz, czy zbanować w usłudze Ptaszunio czy tylko rozesłać incydent do ownerów.')
                .setRequired(false)
                .addChoices(
                    { name: 'Ban tylko w usłudze Ptaszunio', value: 'service_only' },
                    { name: 'Wyślij incydent do właścicieli serwerów', value: 'notify_owners' },
                ),
        )
        .addIntegerOption((option) =>
            option
                .setName('strona')
                .setDescription('Numer strony do wyświetlenia (tylko dla list).')
                .setRequired(false)
                .setMinValue(1),
        ),

    async run(interaction, bot) {
        const messages = getGbanMessages(bot);
        await interaction.deferReply({ ephemeral: false });

        const action = interaction.options.getString('akcja');
        const userInput = interaction.options.getString('uzytkownik');
        const reason = interaction.options.getString('powod') || messages.defaults.noReason;
        const relatedUsersInput = interaction.options.getString('powiazane_konta');
        const mode = interaction.options.getString('tryb') || 'service_only';
        const page = interaction.options.getInteger('strona') || 1;

        if (!bot.config?.owners?.includes(interaction.user.id)) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#EF4444')
                .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                .setDescription(formatMessageTree(messages.errors.noPermissions));
            await logGbanAction(
                `Użytkownik ${interaction.user.tag} (${interaction.user.id}) próbował użyć /gban bez uprawnień właściciela.`,
                bot,
            );
            return interaction.editReply({ embeds: [embed] });
        }

        if (action === 'list') {
            return handleGbanList(interaction, bot);
        }

        if (action === 'info') {
            if (!userInput) {
                const embed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#EF4444')
                    .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                    .setDescription(formatMessageTree(messages.errors.infoMissingUser));
                return interaction.editReply({ embeds: [embed] });
            }

            const userData = await resolveUser(interaction, userInput, bot);

            if (userData.error || !userData.userId) {
                const embed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#EF4444')
                    .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                    .setDescription(formatMessageTree(messages.errors.userLookupFailed, {
                        userInput,
                        errorMessage: userData.error || messages.errors.unknownUserFormat,
                    }));
                return interaction.editReply({ embeds: [embed] });
            }

            const banInfo = await db.queryOne('SELECT * FROM bans WHERE userId = ?', [userData.userId]);
            const embed = new EmbedBuilder()
                .setColor(bot.config.infoColor || '#3B82F6')
                .setAuthor({ name: messages.defaults.infoTitle, iconURL: ICON_INFO })
                .setDescription(formatMessageTree(messages.info.description, {
                    userTag: userData.userTag,
                    userId: userData.userId,
                }));

            if (banInfo?.banned === 1) {
                embed.addFields(
                    { name: messages.info.fields.status, value: messages.info.fields.bannedStatus, inline: true },
                    { name: messages.info.fields.banDate, value: formatTimestamp(banInfo.timestamp), inline: true },
                    { name: messages.info.fields.elapsed, value: formatRelativeTime(banInfo.timestamp), inline: true },
                    { name: messages.info.fields.banReason, value: banInfo.reason || messages.info.fields.noReason, inline: false },
                    { name: messages.info.fields.bannedBy, value: `<@${banInfo.bannedBy}>`, inline: true },
                );
            } else if (banInfo?.banned === 0) {
                embed.addFields(
                    { name: messages.info.fields.status, value: messages.info.fields.unbannedStatus, inline: true },
                    { name: messages.info.fields.unbanDate, value: formatTimestamp(banInfo.unbanTimestamp), inline: true },
                    { name: messages.info.fields.elapsed, value: formatRelativeTime(banInfo.unbanTimestamp), inline: true },
                    { name: messages.info.fields.unbanReason, value: banInfo.unbanReason || messages.info.fields.noReason, inline: false },
                    { name: messages.info.fields.unbannedBy, value: `<@${banInfo.unbannedBy}>`, inline: true },
                );
            } else {
                embed.addFields(
                    { name: messages.info.fields.status, value: messages.info.fields.clearStatus, inline: true },
                    { name: messages.info.fields.info, value: messages.info.fields.notBannedInfo, inline: false },
                );
            }

            return interaction.editReply({ embeds: [embed] });
        }

        if (!userInput) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#EF4444')
                .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                .setDescription(formatMessageTree(messages.errors.actionMissingUser, {
                    actionLabel: action === 'ban' ? 'nałożyć' : 'zdjąć',
                }));
            return interaction.editReply({ embeds: [embed] });
        }

        const userData = await resolveUser(interaction, userInput, bot);

        if (userData.error || !userData.userId) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#EF4444')
                .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                .setDescription(formatMessageTree(messages.errors.userLookupFailed, {
                    userInput,
                    errorMessage: userData.error || messages.errors.unknownUserFormat,
                }));
            return interaction.editReply({ embeds: [embed] });
        }

        if (userData.userId === interaction.user.id) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#EF4444')
                .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                .setDescription(formatMessageTree(messages.errors.selfAction));
            return interaction.editReply({ embeds: [embed] });
        }

        if (userData.userId === bot.user.id) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#EF4444')
                .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                .setDescription(formatMessageTree(messages.errors.botAction));
            return interaction.editReply({ embeds: [embed] });
        }

        const processingEmbed = new EmbedBuilder()
            .setColor(bot.config.mainColor || '#904ebf')
            .setAuthor({ name: messages.defaults.processingTitle, iconURL: ICON_INFO })
            .setDescription(formatMessageTree(messages.processing.description, {
                actionLabel:
                    action === 'ban'
                        ? mode === 'notify_owners'
                            ? 'zgłoszenia incydentu'
                            : 'bana usługi'
                        : 'unbana',
                userTag: userData.userTag,
            }));
        await interaction.editReply({ embeds: [processingEmbed] });

        if (action === 'ban') {
            const relatedUserIds = parseRelatedUsersInput(relatedUsersInput).filter((id) => id !== userData.userId);

            try {
                if (mode === 'notify_owners') {
                    const workflowResult = await createIncidentNotificationWorkflow({
                        bot,
                        primaryUserId: userData.userId,
                        primaryUserTag: userData.userTag,
                        relatedUserIds,
                        reason,
                        requestedBy: interaction.user,
                    });

                    const successEmbed = new EmbedBuilder()
                        .setColor(bot.config.mainColor || '#10B981')
                        .setAuthor({ name: messages.defaults.notifyOwnersTitle, iconURL: ICON_SUCCESS })
                        .addFields(
                            { name: messages.notifyOwners.fields.user, value: `${userData.userTag}\n\`${userData.userId}\``, inline: false },
                            { name: messages.notifyOwners.fields.moderator, value: `<@${interaction.user.id}>`, inline: false },
                            { name: messages.notifyOwners.fields.date, value: formatTimestamp(Date.now()), inline: false },
                            { name: messages.notifyOwners.fields.description, value: reason.slice(0, 1000) },
                            {
                                name: messages.notifyOwners.fields.notificationScope,
                                value: formatMessageTree(messages.notifyOwners.values.notificationScope, {
                                    sent: workflowResult.stats.sent,
                                    failed: workflowResult.stats.failed,
                                    skipped: workflowResult.stats.skipped,
                                }),
                                inline: false,
                            },
                        )
                        .setImage(bot.config.embedImage || null)

                    if (relatedUserIds.length > 0) {
                        successEmbed.addFields({
                            name: messages.notifyOwners.fields.linkedAccounts,
                            value: relatedUserIds
                                .slice(0, 10)
                                .map((id) => formatMessageTree(messages.notifyOwners.values.linkedAccountLine, { id }))
                                .join('\n'),
                            inline: false,
                        });
                    }

                    if (workflowResult.failedGuilds.length > 0) {
                        const failedSummary = workflowResult.failedGuilds
                            .slice(0, 5)
                            .map((f) => formatMessageTree(messages.notifyOwners.values.deliveryIssueLine, {
                                guildName: f.guildName,
                                error: f.error,
                            }))
                            .join('\n');

                        successEmbed.addFields({
                            name: messages.notifyOwners.fields.deliveryIssues,
                            value:
                                failedSummary +
                                (workflowResult.failedGuilds.length > 5
                                    ? formatMessageTree(messages.notifyOwners.values.moreIssues, {
                                        count: workflowResult.failedGuilds.length - 5,
                                    })
                                    : ''),
                            inline: false,
                        });
                    }

                    if (bot.config.embedImage) {
                        successEmbed.setImage(bot.config.embedImage);
                    }

                    await interaction.editReply({ embeds: [successEmbed] });
                    await logGbanAction(
                        `INCYDENT ROZESŁANY dla ${userData.userTag} (ID: ${userData.userId}) przez ${interaction.user.tag}. Opis: ${reason}. Powiązane konta: ${relatedUserIds.length}. Powiadomiono ownerów: ${workflowResult.stats.sent}, nieudane: ${workflowResult.stats.failed}.`,
                        bot,
                    );
                } else {
                    const targetUserIds = [userData.userId, ...relatedUserIds];
                    const saveResult = await createServiceBanRecords({
                        bot,
                        targetUserIds,
                        reason,
                        requestedBy: interaction.user,
                        scopeLabel: 'manual-command',
                    });

                    const dmResult = await notifyUserAboutServiceBan({
                        bot,
                        userId: userData.userId,
                        reason,
                        requestedBy: interaction.user,
                    });

                    const leaveResult = await leaveGuildsOwnedByUser({
                        bot,
                        userId: userData.userId,
                        reason,
                    });

                    const successEmbed = new EmbedBuilder()
                        .setColor(bot.config.mainColor || '#10B981')
                        .setAuthor({ name: messages.defaults.serviceOnlyTitle, iconURL: ICON_SUCCESS })
                        .addFields(
                            { name: messages.serviceOnly.fields.primaryUser, value: `${userData.userTag}\n\`${userData.userId}\``, inline: false },
                            { name: messages.serviceOnly.fields.moderator, value: `<@${interaction.user.id}>`, inline: false },
                            { name: messages.serviceOnly.fields.date, value: formatTimestamp(Date.now()), inline: false },
                            { name: messages.serviceOnly.fields.reason, value: reason.slice(0, 1000), inline: false },
                            {
                                name: messages.serviceOnly.fields.leftGuilds,
                                value: formatMessageTree(messages.serviceOnly.values.leftGuilds, {
                                    leftCount: leaveResult.leftCount,
                                    failedCount: leaveResult.failedCount,
                                }),
                                inline: false,
                            },
                        )
                        .setImage(bot.config.embedImage || null);

                    await interaction.editReply({ embeds: [successEmbed] });
                    await logGbanAction(
                        `BAN USŁUGI NADANY dla ${userData.userTag} (ID: ${userData.userId}) przez ${interaction.user.tag}. Powiązane konta: ${relatedUserIds.length}. Dodane wpisy: ${saveResult.savedUserIds.length}, pominięte: ${saveResult.skippedUserIds.length}. DM: ${dmResult.success ? 'OK' : 'FAIL'}. Opuśzczone serwery ownera: ${leaveResult.leftCount}, błędy: ${leaveResult.failedCount}.`,
                        bot,
                    );
                }
            } catch (error) {
                console.error('[GBAN] Krytyczny błąd podczas wykonywania banu:', error);
                const errorEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#EF4444')
                    .setAuthor({ name: messages.defaults.criticalErrorAuthor, iconURL: ICON_ERROR })
                    .setDescription(formatMessageTree(messages.errors.criticalBan, {
                        errorMessage: error.message,
                    }));
                await interaction.editReply({ embeds: [errorEmbed] });
                await logGbanAction(`KRYTYCZNY BŁĄD GBAN: ${error.message}`, bot);
            }
        } else if (action === 'unban') {
            const banToRemove = await db.queryOne('SELECT * FROM bans WHERE userId = ? AND banned = 1', [
                userData.userId,
            ]);
            if (!banToRemove) {
                const embed = new EmbedBuilder()
                    .setColor(bot.config.warningColor || '#f59e0b')
                    .setAuthor({ name: messages.defaults.unbanMissingTitle, iconURL: ICON_WARNING })
                    .setDescription(formatMessageTree(messages.unban.missingActiveBan, {
                        userTag: userData.userTag,
                    }));
                return interaction.editReply({ embeds: [embed] });
            }

            try {
                await db.execute(
                    'UPDATE bans SET banned = 0, unbanReason = ?, unbannedBy = ?, unbanTimestamp = ? WHERE userId = ?',
                    [reason, interaction.user.id, Date.now(), userData.userId],
                );

                const successEmbed = new EmbedBuilder()
                    .setColor(bot.config.mainColor || '#10B981')
                    .setAuthor({ name: messages.defaults.unbanSuccessTitle, iconURL: ICON_SUCCESS })
                    .setDescription(formatMessageTree(messages.unban.successDescription, {
                        userTag: userData.userTag,
                    }))
                    .addFields(
                        { name: messages.unban.fields.user, value: `${userData.userTag}\n\`${userData.userId}\``, inline: true },
                        { name: messages.unban.fields.moderator, value: `<@${interaction.user.id}>`, inline: true },
                        { name: messages.unban.fields.date, value: formatTimestamp(Date.now()), inline: true },
                        { name: messages.unban.fields.reason, value: reason.slice(0, 1000) },
                    )
                    .setTimestamp()
                    .setFooter({ text: messages.unban.footer, iconURL: bot.user.displayAvatarURL() });

                if (bot.config.embedImage) {
                    successEmbed.setImage(bot.config.embedImage);
                }

                await interaction.editReply({ embeds: [successEmbed] });
                await logGbanAction(
                    `Usunięto globalny ban dla ${userData.userTag} (ID: ${userData.userId}) przez ${interaction.user.tag}. Powód: ${reason}`,
                    bot,
                );
            } catch (dbError) {
                console.error('[GBAN] Błąd usuwania bana z bazy:', dbError);
                const errorEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#EF4444')
                    .setAuthor({ name: messages.defaults.errorAuthor, iconURL: ICON_ERROR })
                    .setDescription(formatMessageTree(messages.errors.unbanDbFailed));
                await interaction.editReply({ embeds: [errorEmbed] });
                await logGbanAction(
                    `BŁĄD USUWANIA bana dla ${userData.userTag} (ID: ${userData.userId}) przez ${interaction.user.tag}: ${dbError.message}`,
                    bot,
                );
            }
        }
    },
};
