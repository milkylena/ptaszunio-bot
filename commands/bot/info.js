const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SlashCommandSubcommandBuilder,
    version,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ActionRowBuilder,
    ComponentType,
} = require('discord.js');
const os = require('os');
const moment = require('moment');
const { calculateGuildShardId, collectShardStats, getTotalShardCount } = require('../../utils/sharding');
const { createLiveEmoji } = require('../../utils/emoji');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const instance = require('../../config/instance');

function buildTeamList() {
    const team = instance.team;
    if (!team.length) {
        return '-# Zespół nie został skonfigurowany (zmienna TEAM_MEMBERS).';
    }
    return team.map((member) => `${EMOJI_ARROW} <@${member.userId}> • ${member.role}`).join('\n');
}
require('moment-duration-format');

const EMOJI_INFO = createLiveEmoji(process.env, 'INFO_BLUE', '<:information:1486065140880248903>');
const EMOJI_OK = createLiveEmoji(process.env, 'YES', '<a:check_yes:1376280971141447882>');
const EMOJI_LINK = createLiveEmoji(process.env, 'LINK', '<:topggDotPurple:1381737706878537858>');
const EMOJI_GEAR = createLiveEmoji(process.env, 'GEAR', '<:shield:1486065112426221618>');
const EMOJI_TEAM = createLiveEmoji(process.env, 'TEAM', '<a:niebienkicheck:1486061970548457693>');
const EMOJI_ARROW = createLiveEmoji(process.env, 'ARROW', '<a:strzalkaniebienka:1486064312786092163>');

const DEFAULTS = {
    menu: {
        placeholder: 'Wybierz sekcję informacji...',
        generalLabel: 'Ogólne',
        generalDescription: 'Podstawowe informacje o bocie.',
        teamLabel: 'Team',
        teamDescription: 'Zespół zarządzający projektem.',
        statsLabel: 'Statystyki',
        statsDescription: 'Statystyki działania bota.',
        linksLabel: 'Linki',
        linksDescription: 'Linki do dodania bota, supportu i strony WWW.',
        technologyLabel: 'Technologia',
        technologyDescription: 'Szczegóły dotyczące technologii bota (Node.js, OS, RAM).',
    },
    sections: {
        title: '## {{emojiInfo}} Ptaszunio - Bot Info',
        profile: '{{emojiArrow}} **Profil bota:** {{botName}}',
        section: '{{emojiArrow}} **Sekcja:** {{sectionName}}',
        general: 'Ogólne informacje',
        team: 'Team',
        stats: 'Statystyki',
        links: 'Przydatne linki',
        technology: 'Technologia',
    },
    views: {
        general:
            '<:arrow:1486065122639216720> Ptaszunio to polski bot do reklamowania serwerów, moderacji i zabawy, z panelem WWW do konfiguracji. Rozwija się wraz z propozycjami społeczności.\n\n' +
            '{{emojiArrow}} Użyj selektora powyżej, aby przejść do innych sekcji.\n\n' +
            '-# Dziękujemy za sprawdzenie informacji!',
        team: '## Zespół\n{{teamList}}',
        stats:
            '## Statystyki działania\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Serwery:** `{{guilds}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Użytkownicy:** `{{users}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Kanały:** `{{channels}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Shard (ten serwer):** `#{{shardId}}/{{shardCount}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Uptime:** `{{uptime}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Ping API:** `{{ping}}`',
        links:
            '## Przydatne Linki\n' +
            '<a:strzalkaniebienka:1486064312786092163> [Dodaj Bota]({{inviteUrl}})\n' +
            '<a:strzalkaniebienka:1486064312786092163> [Serwer Wsparcia]({{site.support}})\n' +
            '<a:strzalkaniebienka:1486064312786092163> [Strona WWW]({{site.site}})\n\n' +
            '-# Dzięki za zainteresowanie projektem!',
        technology:
            '## {{emojiGear}} Technologia\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Node.js:** `{{nodeJsVersion}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Discord.js:** `{{discordJsVersion}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **OS:** `{{platform}} ({{arch}})`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **CPU:** `{{cpuCores}} rdzeni`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **Shard (ten serwer):** `#{{shardId}}/{{shardCount}}`\n' +
            '<a:strzalkaniebienka:1486064312786092163> **RAM używane:** `{{usedMemory}} GB`\n\n' +
            '-# Zasilane z pasji i Node.js',
    },
    errors: {
        unknownSection: '## Błąd\nNieznana sekcja.',
        sectionLoadFailed: '## Wystąpił błąd\nWystąpił błąd podczas ładowania tej sekcji: {{errorMessage}}.',
        initFailed: '## Wystąpił błąd\nWystąpił błąd podczas przygotowywania informacji o bocie. Spróbuj ponownie później.',
    },
};

module.exports = {
    usage: '/bot info',
    examples: ['/bot info'],
    detailedDescription: 'Wyświetla informacje o bocie, jego statystyki i status.',
    data: new SlashCommandSubcommandBuilder().setName('info').setDescription('Wyświetla informacje o bocie.'),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'bot-info', DEFAULTS);
        try {

            await interaction.deferReply();

            const systemInfo = {
                platform: os.platform(),
                arch: os.arch(),
                cpuCores: os.cpus().length,
                totalMemory: (os.totalmem() / 1024 / 1024 / 1024).toFixed(2),
                freeMemory: (os.freemem() / 1024 / 1024 / 1024).toFixed(2),
            };
            const usedMemory = (systemInfo.totalMemory - systemInfo.freeMemory).toFixed(2);

            const uptime = moment.duration(bot.uptime).format('D [dni], H [godz.], m [min], s [sek]');

            const shardCount = getTotalShardCount(bot);
            const guildShardId = interaction.guildId ? calculateGuildShardId(interaction.guildId, shardCount) : null;
            const shardStats = await collectShardStats(bot);

            const botStats = {
                guilds: shardStats.guildCount,
                users: shardStats.userCount,
                channels: shardStats.channelCount,
                ping: `${shardStats.averagePing}ms`,
                discordJsVersion: `v${version}`,
                nodeJsVersion: process.version,
                shardId:
                    guildShardId ??
                    interaction.guild?.shardId ??
                    bot.ws?.shards?.first()?.id ??
                    (Array.isArray(bot.shard?.ids) && bot.shard.ids.length > 0 ? bot.shard.ids[0] : 0),
                shardCount,
            };

            const baseColor = parseInt((bot.config.mainColor || '#904ebf').replace(/^#/, ''), 16);

            const selectMenu = new StringSelectMenuBuilder()
                .setCustomId('bot_info_select')
                .setPlaceholder(messages.menu.placeholder)
                .addOptions([
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.generalLabel)
                        .setDescription(messages.menu.generalDescription)
                        .setValue('general'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.teamLabel)
                        .setDescription(messages.menu.teamDescription)
                        .setValue('team'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.statsLabel)
                        .setDescription(messages.menu.statsDescription)
                        .setValue('stats'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.linksLabel)
                        .setDescription(messages.menu.linksDescription)
                        .setValue('links'),
                    new StringSelectMenuOptionBuilder()
                        .setLabel(messages.menu.technologyLabel)
                        .setDescription(messages.menu.technologyDescription)
                        .setValue('technology'),
                ]);

            const actionRow = new ActionRowBuilder().addComponents(selectMenu);

            const buildSingleContainerView = (sectionName, bodyContent, isSelectorDisabled = false) =>
                new ContainerBuilder()
                    .setAccentColor(baseColor)
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `${formatMessageTree(messages.sections.title, { emojiInfo: EMOJI_INFO })}\n` +
                                `${formatMessageTree(messages.sections.profile, {
                                    emojiArrow: EMOJI_ARROW,
                                    botName: bot.user.username,
                                })}\n` +
                                `${formatMessageTree(messages.sections.section, {
                                    emojiArrow: EMOJI_ARROW,
                                    sectionName,
                                })}`,
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            StringSelectMenuBuilder.from(selectMenu).setDisabled(isSelectorDisabled),
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyContent));

            const generateGeneralView = () =>
                buildSingleContainerView(
                    messages.sections.general,
                    formatMessageTree(messages.views.general, { emojiArrow: EMOJI_ARROW }),
                );

            const generateTeamView = () =>
                buildSingleContainerView(
                    messages.sections.team,
                    formatMessageTree(messages.views.team, { emojiArrow: EMOJI_ARROW, teamList: buildTeamList() }),
                );

            const generateStatsView = () =>
                buildSingleContainerView(
                    messages.sections.stats,
                    formatMessageTree(messages.views.stats, {
                        guilds: botStats.guilds,
                        users: botStats.users,
                        channels: botStats.channels,
                        shardId: botStats.shardId,
                        shardCount: botStats.shardCount,
                        uptime,
                        ping: botStats.ping,
                    }),
                );

            const generateLinksView = () =>
                buildSingleContainerView(
                    messages.sections.links,
                    formatMessageTree(messages.views.links, {
                        inviteUrl: `https://discord.com/oauth2/authorize?client_id=${bot.user.id}&permissions=8&scope=bot%20applications.commands`,
                    }),
                );

            const generateTechnologyView = () =>
                buildSingleContainerView(
                    messages.sections.technology,
                    formatMessageTree(messages.views.technology, {
                        emojiGear: EMOJI_GEAR,
                        nodeJsVersion: botStats.nodeJsVersion,
                        discordJsVersion: botStats.discordJsVersion,
                        platform: systemInfo.platform,
                        arch: systemInfo.arch,
                        cpuCores: systemInfo.cpuCores,
                        shardId: botStats.shardId,
                        shardCount: botStats.shardCount,
                        usedMemory,
                    }),
                );

            await interaction.editReply({ flags: ['IsComponentsV2'], components: [generateGeneralView()] });

            const collector = interaction.channel.createMessageComponentCollector({
                componentType: ComponentType.StringSelect,
                filter: (i) => i.customId === 'bot_info_select' && i.user.id === interaction.user.id,
                time: 120000,
            });

            collector.on('collect', async (i) => {
                try {
                    let componentsToSend;
                    switch (i.values[0]) {
                        case 'general':
                            componentsToSend = [generateGeneralView()];
                            break;
                        case 'team':
                            componentsToSend = [generateTeamView()];
                            break;
                        case 'stats':
                            componentsToSend = [generateStatsView()];
                            break;
                        case 'links':
                            componentsToSend = [generateLinksView()];
                            break;
                        case 'technology':
                            componentsToSend = [generateTechnologyView()];
                            break;
                        default:
                            componentsToSend = [
                                new ContainerBuilder()
                                    .setAccentColor(0xed4245)
                                    .addTextDisplayComponents(
                                        new TextDisplayBuilder().setContent(messages.errors.unknownSection),
                                    ),
                            ];
                            break;
                    }
                    await i.update({ flags: ['IsComponentsV2'], components: componentsToSend });
                } catch (error) {
                    console.error(
                        `Błąd podczas przetwarzania wyboru sekcji bota (collect event) dla ${interaction.user.tag}:`,
                        error,
                    );
                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(0xed4245)
                        .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                formatMessageTree(messages.errors.sectionLoadFailed, {
                                    errorMessage: error.message,
                                }),
                            ),
                        );
                    await i
                        .update({ flags: ['IsComponentsV2'], components: [errorContainer] })
                        .catch((e) => console.error('Failed to send error reply during collect:', e));
                }
            });

            collector.on('end', async (collected, reason) => {
                if (reason === 'time') {
                    try {
                        if (interaction.deferred || interaction.replied) {
                            const currentValue = collected.last()?.values?.[0] || 'general';
                            let disabledView;
                            switch (currentValue) {
                                case 'team':
                                    disabledView = buildSingleContainerView(
                                        messages.sections.team,
                                        formatMessageTree(messages.views.team, { emojiArrow: EMOJI_ARROW, teamList: buildTeamList() }),
                                        true,
                                    );
                                    break;
                                case 'stats':
                                    disabledView = buildSingleContainerView(
                                        messages.sections.stats,
                                        formatMessageTree(messages.views.stats, {
                                            guilds: botStats.guilds,
                                            users: botStats.users,
                                            channels: botStats.channels,
                                            shardId: botStats.shardId,
                                            shardCount: botStats.shardCount,
                                            uptime,
                                            ping: botStats.ping,
                                        }),
                                        true,
                                    );
                                    break;
                                case 'links':
                                    disabledView = buildSingleContainerView(
                                        messages.sections.links,
                                        formatMessageTree(messages.views.links, {
                                            inviteUrl: `https://discord.com/oauth2/authorize?client_id=${bot.user.id}&permissions=8&scope=bot%20applications.commands`,
                                        }),
                                        true,
                                    );
                                    break;
                                case 'technology':
                                    disabledView = buildSingleContainerView(
                                        messages.sections.technology,
                                        formatMessageTree(messages.views.technology, {
                                            emojiGear: EMOJI_GEAR,
                                            nodeJsVersion: botStats.nodeJsVersion,
                                            discordJsVersion: botStats.discordJsVersion,
                                            platform: systemInfo.platform,
                                            arch: systemInfo.arch,
                                            cpuCores: systemInfo.cpuCores,
                                            shardId: botStats.shardId,
                                            shardCount: botStats.shardCount,
                                            usedMemory,
                                        }),
                                        true,
                                    );
                                    break;
                                default:
                                    disabledView = buildSingleContainerView(
                                        messages.sections.general,
                                        formatMessageTree(messages.views.general, { emojiArrow: EMOJI_ARROW }),
                                        true,
                                    );
                                    break;
                            }

                            await interaction.editReply({ flags: ['IsComponentsV2'], components: [disabledView] }).catch((e) => {
                                if (e.code === 10062) {
                                    console.warn(
                                        `Failed to edit reply after timeout for ${interaction.user.tag}: Interaction expired (10062).`,
                                    );
                                } else {
                                    console.error('Błąd podczas edycji odpowiedzi po timeoutcie:', e);
                                }
                            });
                        }
                    } catch (error) {
                        console.error('Błąd podczas edycji odpowiedzi po timeoutcie (outer catch):', error);
                    }
                }
            });
        } catch (error) {
            console.error('Błąd w komendzie /bot (initial setup):', error);
            const errorContainer = new ContainerBuilder()
                .setAccentColor(0xed4245)
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(messages.errors.initFailed),
                );

            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ flags: ['IsComponentsV2'], components: [errorContainer] });
            } else {
                await interaction.reply({ flags: ['Ephemeral', 'IsComponentsV2'], components: [errorContainer] });
            }
        }
    },
};
