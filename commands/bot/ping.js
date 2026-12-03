const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SlashCommandSubcommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    StringSelectMenuBuilder,
} = require('discord.js');
const db = require('../../utils/mysql');
const { createLiveEmoji } = require('../../utils/emoji');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_INFO = createLiveEmoji(process.env, 'INFO_BLUE', '<:information:1486065140880248903>');
const EMOJI_OK = createLiveEmoji(process.env, 'YES', '<a:check_yes:1376280971141447882>');
const EMOJI_NO = createLiveEmoji(process.env, 'NO', '<a:No:1376280947669864479>');
const EMOJI_LOADING = createLiveEmoji(process.env, 'LOADING', '<a:loading:1088346989160321044>');
const EMOJI_ARROW = createLiveEmoji(process.env, 'ARROW', '<a:strzalkaniebienka:1486064312786092163>');

const DEFAULTS = {
    buttons: {
        refresh: 'Odśwież',
        refreshExpired: 'Odśwież (wygasło)',
    },
    container: {
        title: '## {{infoEmoji}} Ptaszunio - Ping\n<a:strzalkaniebienka:1486064312786092163> Sprawdzenie opóźnień bota i bazy danych.',
        body: '<a:strzalkaniebienka:1486064312786092163> **Opóźnienie bota:** `{{wsPing}}ms`\n<a:strzalkaniebienka:1486064312786092163> **Opóźnienie bazy danych:** `{{dbPing}}ms`\n\n',
        errorTitle: '## {{noEmoji}} Błąd\n{{message}}',
    },
    errors: {
        dbUnavailable: 'Baza danych nie jest dostępna. Skontaktuj się z administratorem.',
        dbCheckFailed: 'Wystąpił błąd podczas sprawdzania pingu bazy danych: {{details}}.',
        refreshFailed: 'Wystąpił błąd podczas odświeżania: {{details}}.',
        generic: 'Wystąpił błąd podczas sprawdzania opóźnień: {{details}}.',
    },
};

module.exports = {
    usage: '/bot ping',
    examples: ['/bot ping'],
    detailedDescription: 'Sprawdza opóźnienie bota oraz bazy danych.',
    data: new SlashCommandSubcommandBuilder()
        .setName('ping')
        .setDescription('Sprawdź opóźnienie bota i bazy danych!'),
    devOnly: false,
    async run(interaction, client) {
        await interaction.deferReply();
        const messages = getCommandMessages(client, 'ping', DEFAULTS);
        const commonVars = {
            infoEmoji: EMOJI_INFO,
            noEmoji: EMOJI_NO,
        };

        const baseColor = parseInt((client.config.mainColor || '#904ebf').replace(/^#/, ''), 16);

        const buildPingContainer = (wsPing, dbPing, isRefreshDisabled = false) => {
            const refreshRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`ping_reload_${interaction.user.id}`)
                    .setStyle(ButtonStyle.Secondary)
                    .setLabel(isRefreshDisabled ? messages.buttons.refreshExpired : messages.buttons.refresh)
                    .setEmoji(String(EMOJI_LOADING))
                    .setDisabled(isRefreshDisabled),
            );

            const title = formatMessageTree(messages.container.title, commonVars);
            const body = formatMessageTree(messages.container.body, { ...commonVars, wsPing, dbPing });

            return new ContainerBuilder()
                .setAccentColor(baseColor)
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(title))
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(body))
                .addSeparatorComponents(new SeparatorBuilder())
                .addActionRowComponents(refreshRow);
        };

        const buildErrorContainer = (message) =>
            new ContainerBuilder()
                .setAccentColor(parseInt((client.config.errorColor || '#ff000d').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.container.errorTitle, { ...commonVars, message }),
                    ),
                );

        const sendPingResponse = async (int, isInitial = true) => {
            const wsPing = client.ws.ping;
            let dbPing = -1;

            if (!db) {
                client.logger.error('[Ping SQLite] Baza danych nie została zainicjalizowana.');
                return {
                    components: [buildErrorContainer(messages.errors.dbUnavailable)],
                };
            }

            const dbPingStart = Date.now();

            try {
                await db.queryOne('SELECT 1');
                dbPing = Date.now() - dbPingStart;
            } catch (dbErr) {
                client.logger.error('[Ping SQLite] Błąd podczas pomiaru pingu bazy danych:', {
                    message: dbErr.message,
                    stack: dbErr.stack,
                });
                return {
                    components: [
                        buildErrorContainer(
                            formatMessageTree(messages.errors.dbCheckFailed, {
                                details: dbErr.message.substring(0, 100),
                            }),
                        ),
                    ],
                };
            }

            const pingContainer = buildPingContainer(wsPing, dbPing, false);

            if (isInitial) {
                return await int.editReply({
                    flags: ['IsComponentsV2'],
                    components: [pingContainer],
                    fetchReply: true,
                });
            }

            return await int.update({
                flags: ['IsComponentsV2'],
                components: [pingContainer],
            });
        };

        try {
            const response = await sendPingResponse(interaction, true);

            if (!response || !response.createMessageComponentCollector) {
                if (response?.components) {
                    await interaction.editReply({ flags: ['IsComponentsV2'], components: response.components });
                }
                return;
            }

            const message = response;

            const collector = message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 60000,
                filter: (i) => i.customId.startsWith('ping_reload_') && i.user.id === interaction.user.id,
            });

            collector.on('collect', async (i) => {
                try {
                    const updateResponse = await sendPingResponse(i, false);
                    if (!updateResponse || !updateResponse.components) {
                        return;
                    }
                } catch (err) {
                    client.logger.error('[PingButton] Błąd podczas odświeżania przez przycisk:', {
                        message: err.message,
                        stack: err.stack,
                    });
                    const errorContainer = buildErrorContainer(
                        formatMessageTree(messages.errors.refreshFailed, {
                            details: err.message.substring(0, 100),
                        }),
                    );
                    await i.update({ flags: ['IsComponentsV2'], components: [errorContainer] });
                }
            });

            collector.on('end', async () => {
                if (message.editable && message.components.length > 0) {
                    const wsPing = client.ws.ping;
                    let dbPing = -1;
                    try {
                        const dbPingStart = Date.now();
                        await db.queryOne('SELECT 1');
                        dbPing = Date.now() - dbPingStart;
                    } catch {
                    }

                    const disabledContainer = buildPingContainer(wsPing, dbPing, true);
                    await message.edit({ flags: ['IsComponentsV2'], components: [disabledContainer] }).catch((e) => {
                        client.logger.warn(`Nie można edytować wiadomości ping po zakończeniu kolektora: ${e.message}`);
                    });
                }
            });
        } catch (err) {
            client.logger.error('[Ping] Błąd w komendzie ping:', {
                message: err.message,
                stack: err.stack,
            });
            const errorContainer = buildErrorContainer(
                formatMessageTree(messages.errors.generic, {
                    details: err.message.substring(0, 100),
                }),
            );
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ flags: ['Ephemeral', 'IsComponentsV2'], components: [errorContainer] });
            } else {
                await interaction.reply({ flags: ['Ephemeral', 'IsComponentsV2'], components: [errorContainer] });
            }
        }
    },
};
