const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    InteractionContextType,
    SlashCommandSubcommandBuilder
} = require('discord.js');
const db = require('../../utils/mysql');
const { formatError } = require('../../utils/messageStyle');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';

const DEFAULTS = {
    container: {
        newTitle: '## Nowy Konkurs!',
        prizeLine: '- <a:purplepresent:1449123585909067989> **Nagroda:** {{prize}}',
        hostLine: '- <a:purpleribbon:1449123587918139402> **Organizator:** <@{{hostId}}>',
        winnerLine: '- <:pixelheartpurple:1449123584462033037> **Wygrywa:** {{count}} {{label}}',
        endedLine: '- <:lavenderstar:1449099854411464756> Konkurs został zakończony',
        endsLine: '- <:lavenderstar:1449099854411464756> Kończy się <t:{{timestamp}}:R>',
        entriesLine: '- <:wifilovepurple:1449099851923984424> Uczestników: {{count}}',
        winnersLine: '\n\n- Zwycięzcy: {{winners}}',
        noWinnersLine: '\n\n- Brak zwycięzców.',
        joinButton: 'Dołącz do konkursu! ({{chance}}% szansa)',
        listButton: 'Lista Uczestników ({{count}})',
        manageButton: 'Zarządzaj',
        congratsTitle: '## Gratulacje!\n{{winners}}! Wygrałeś w konkursie o **{{prize}}**!',
        rerollCongratsTitle: '## Nowi zwycięzcy!\n{{winners}}! Wygrałeś w konkursie o **{{prize}}**!',
        creating: '## {{emojiYes}} Tworzenie konkursu\nTrwa tworzenie konkursu...',
        created: '## {{emojiYes}} Konkurs utworzony\nKonkurs został wysłany do kanału.',
        listHeader: '<:wifilovepurple:1449099851923984424> Aktywne konkursy na serwerze:\n\n',
        listEmpty: '- Brak aktywnych konkursów.',
        listLine: '• **{{prize}}** - Kończy <t:{{timestamp}}:R> (ID: `{{id}}`)\n',
        participantsHeader: '<:wifilovepurple:1449099851923984424> Lista uczestników:\n\n',
        participantsEmpty: 'Brak uczestników.',
        participantsLine: '{{index}}. {{userTag}}\n',
        participantsUnknownLine: '{{index}}. Nieznany użytkownik\n',
        manageTitle: '## <:purple:1449099850808430592> Zarządzanie konkursem\n**{{prize}}**\nID: `{{id}}`',
        endNowButton: 'Zakończ teraz',
        rerollButton: 'Reroll zwycięzców',
    },
    errors: {
        missingPrize: '## {{emojiNo}} Błąd\nPodaj nagrodę konkursu.',
        missingTime: '## {{emojiNo}} Błąd\nPodaj czas trwania konkursu.',
        missingWinners: '## {{emojiNo}} Błąd\nPodaj liczbę zwycięzców.',
        createFailed: '## {{emojiNo}} Wystąpił błąd\nNie udało się utworzyć konkursu. Spróbuj ponownie.',
        missingContest: '{{emojiNo}} Konkurs nie istnieje lub wygasł.',
        alreadyEnded: '{{emojiNo}} Konkurs już się zakończył.',
        joined: '{{emojiYes}} Dołączyłeś do konkursu **{{prize}}**!',
        ended: '{{emojiYes}} Konkurs zakończony!',
        rerolled: '{{emojiYes}} Zwycięzcy przerollowani!',
        generic: '{{emojiNo}} Wystąpił błąd w konkursie.',
    },
};

function createProgressBar(percentage, opts = {}) {
    const {
        length = 10,

        fill = "<:1381737064344584303:1449103756615487538>",
        empty = "<:1381737192094830745:1449103760637956187>",

        leftFilled = "<:1381737124537176094:1449103759182397625>",
        leftEmpty = "<:1381737212571418765:1449103762399564028>",
        rightFilled = "<:1381737308117663935:1449103757865521232>",
        rightEmpty = "<:1381737171525963827:1449103763833884784>",

        center = null,
        centerPercentage = null,
        centerFixedIndex = null
    } = opts;

    let filledCount = Math.round((percentage / 100) * length);
    if (filledCount > length) filledCount = length;

    const left = filledCount > 0 ? leftFilled : leftEmpty;

    const right = filledCount === length ? rightFilled : rightEmpty;

    let barArray = [
        ...Array(filledCount).fill(fill),
        ...Array(length - filledCount).fill(empty)
    ];

    if (center) {
        let idx;

        if (centerFixedIndex != null) {
            idx = Math.max(0, Math.min(centerFixedIndex, barArray.length));
        } else if (centerPercentage != null) {
            idx = Math.floor((centerPercentage / 100) * barArray.length);
        } else {
            idx = Math.floor(barArray.length / 2);
        }

        barArray.splice(idx, 0, center);
    }

    return `${left}${barArray.join("")}${right}`;
}

async function computeEntryCount(konkursId) {
    const row = await db.queryOne('SELECT COUNT(*) as count FROM konkurs_entries WHERE konkurs_id = ?', [konkursId]);
    return row?.count ?? 0;
}

function getKonkursMessages(bot) {
    return getCommandMessages(bot, 'konkurs', DEFAULTS);
}

function buildkonkursContainer(konkurs, entryCount, bot) {
    const messages = getKonkursMessages(bot);
    konkurs.ended = !!konkurs.ended;

    const accentHex = (bot?.config?.mainColor || '#7a2cff').replace(/^#/, '');
    const accent = parseInt(accentHex, 16);

    const container = new ContainerBuilder()
        .setAccentColor(accent)
        .addTextDisplayComponents(
            new TextDisplayBuilder()
                .setContent(messages.container.newTitle)
        )
        .addSeparatorComponents(new SeparatorBuilder());

    let info =
        formatMessageTree(messages.container.prizeLine, { prize: konkurs.prize }) +
        '\n' +
        formatMessageTree(messages.container.hostLine, { hostId: konkurs.host_id }) +
        '\n' +
        formatMessageTree(messages.container.winnerLine, {
            count: konkurs.winner_count,
            label: konkurs.winner_count === 1 ? 'osoba' : 'osób',
        });

    let winnerText = '';
    if (konkurs.ended) {
        const winners = JSON.parse(konkurs.winners || '[]');
        if (winners.length > 0) {
            winnerText = formatMessageTree(messages.container.winnersLine, {
                winners: winners.map(id => `<@${id}>`).join(', '),
            });
        } else {
            winnerText = messages.container.noWinnersLine;
        }
        info += `\n${messages.container.endedLine}`;
    } else {
        const now = Date.now();
        const ends = new Date(konkurs.ends_at).getTime();
        info += `\n${formatMessageTree(messages.container.endsLine, { timestamp: Math.floor(ends / 1000) })}`;
    }

    info += `\n${formatMessageTree(messages.container.entriesLine, { count: entryCount })}`;

    container.addTextDisplayComponents(
        new TextDisplayBuilder()
            .setContent(info + winnerText)
    );

    const winChance = entryCount > 0 ? Math.round((konkurs.winner_count / entryCount) * 100) : 100;
    const buttonLabel = formatMessageTree(messages.container.joinButton, { chance: winChance });

    const actionRow1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`konkurs:join:${konkurs.id}`)
            .setLabel(buttonLabel.length > 80 ? buttonLabel.substring(0, 77) + '...' : buttonLabel)
            .setStyle(ButtonStyle.Primary)
            .setEmoji('<:tiktokpurple:1449099856000843927>')
            .setDisabled(konkurs.ended)
    );

    const actionRow2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`konkurs:list:${konkurs.id}`)
            .setLabel(formatMessageTree(messages.container.listButton, { count: entryCount }))
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('<:wifilovepurple:1449099851923984424>')
    );

    actionRow2.addComponents(
        new ButtonBuilder()
            .setCustomId(`konkurs:manage:${konkurs.id}`)
            .setLabel(messages.container.manageButton)
            .setEmoji('<:purple:1449099850808430592>')
            .setStyle(ButtonStyle.Secondary)
    );

    container.addActionRowComponents(actionRow1, actionRow2);

    return container;
}

async function endkonkurs(konkursId, bot) {
    const messages = getKonkursMessages(bot);
    const konkurs = await db.queryOne('SELECT * FROM konkurss WHERE id = ?', [konkursId]);
    if (!konkurs || konkurs.ended) return;

    const entries = await db.query('SELECT user_id FROM konkurs_entries WHERE konkurs_id = ?', [konkursId]);
    const users = entries.map(e => e.user_id);
    let winners = [];
    if (users.length >= konkurs.winner_count) {
        const shuffled = users.sort(() => Math.random() - 0.5);
        winners = shuffled.slice(0, konkurs.winner_count);
    }

    await db.execute('UPDATE konkurss SET ended = 1, winners = ? WHERE id = ?', [JSON.stringify(winners), konkursId]);

    const updatedKonkurs = await db.queryOne('SELECT * FROM konkurss WHERE id = ?', [konkursId]);

    try {
        const channel = await bot.channels.fetch(updatedKonkurs.channel_id);
        const message = await channel.messages.fetch(updatedKonkurs.message_id);
        const entryCount = await computeEntryCount(konkursId);
        const container = buildkonkursContainer(updatedKonkurs, entryCount, bot);
        await message.edit({ flags: ['IsComponentsV2'], components: [container] });

        if (winners.length > 0) {
            const congratsContainer = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.container.congratsTitle, {
                            winners: winners.map(id => `<@${id}>`).join(', '),
                            prize: konkurs.prize,
                        }),
                    ),
                );
            await channel.send({ flags: ['IsComponentsV2'], components: [congratsContainer] });
        }
    } catch (e) {
        console.error('Error ending konkurs:', e);
    }
}

async function rerollkonkurs(konkursId, bot) {
    const messages = getKonkursMessages(bot);
    const konkurs = await db.queryOne('SELECT * FROM konkurss WHERE id = ?', [konkursId]);
    if (!konkurs || !konkurs.ended) return;

    const entries = await db.query('SELECT user_id FROM konkurs_entries WHERE konkurs_id = ?', [konkursId]);
    const currentWinners = JSON.parse(konkurs.winners || '[]');
    const users = entries.map(e => e.user_id).filter(id => !currentWinners.includes(id));
    let winners = [];
    if (users.length >= konkurs.winner_count) {
        const shuffled = users.sort(() => Math.random() - 0.5);
        winners = shuffled.slice(0, konkurs.winner_count);
    }

    await db.execute('UPDATE konkurss SET winners = ? WHERE id = ?', [JSON.stringify(winners), konkursId]);

    const updatedKonkurs = await db.queryOne('SELECT * FROM konkurss WHERE id = ?', [konkursId]);

    try {
        const channel = await bot.channels.fetch(updatedKonkurs.channel_id);
        const message = await channel.messages.fetch(updatedKonkurs.message_id);
        const entryCount = await computeEntryCount(konkursId);
        const container = buildkonkursContainer(updatedKonkurs, entryCount, bot);
        await message.edit({ flags: ['IsComponentsV2'], components: [container] });

        if (winners.length > 0) {
            const congratsContainer = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.container.rerollCongratsTitle, {
                            winners: winners.map(id => `<@${id}>`).join(', '),
                            prize: konkurs.prize,
                        }),
                    ),
                );
            await channel.send({ flags: ['IsComponentsV2'], components: [congratsContainer] });
        }
    } catch (e) {
        console.error('Error rerolling konkurs:', e);
    }
}

module.exports = {
    usage: '/ustaw konkurs akcja:"stwórz" nagroda:"Nagroda" czas:3600 zwycięzcy:1',
    examples: [
        '/ustaw konkurs akcja:"stwórz" nagroda:"PS5" czas:604800 zwycięzcy:2',
        '/ustaw konkurs akcja:"lista"'
    ],
    detailedDescription: 'Zarządzaj konkursami giveaway z przyciskami, automatycznym zakończeniem i rerollem zwycięzców.',
    data: new SlashCommandSubcommandBuilder()
        .setName('konkurs')
        .setDescription('Zarządzaj konkursami giveaway')
        .addStringOption(option =>
            option.setName('akcja')
                .setDescription('Akcja do wykonania')
                .setRequired(true)
                .addChoices(
                    { name: 'stwórz', value: 'stwórz' },
                    { name: 'lista', value: 'lista' }
                )
        )
        .addStringOption(option =>
            option.setName('nagroda')
                .setDescription('Nagroda konkursu (tylko dla stwórz)')
                .setRequired(false)
                .setMaxLength(256)
        )
        .addIntegerOption(option =>
            option.setName('czas')
                .setDescription('Czas trwania w sekundach (tylko dla stwórz)')
                .setRequired(false)
                .setMinValue(60)
                .setMaxValue(604800)
        )
        .addIntegerOption(option =>
            option.setName('zwycięzcy')
                .setDescription('Liczba zwycięzców (tylko dla stwórz)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(10)
        )
        .addRoleOption(option =>
            option.setName('rola')
                .setDescription('Wymagana rola do dołączenia (tylko dla stwórz)')
                .setRequired(false)
        )
        .addIntegerOption(option =>
            option.setName('wiek')
                .setDescription('Minimalny wiek konta w dniach (tylko dla stwórz)')
                .setRequired(false)
                .setMinValue(1)
        ),

    async run(interaction, bot) {
        const messages = getKonkursMessages(bot);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };
        const akcja = interaction.options.getString('akcja');

        if (akcja === 'stwórz') {
            const prize = interaction.options.getString('nagroda');
            if (!prize) {
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.missingPrize, emojiVars)));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [c], ephemeral: true });
            }
            const time = interaction.options.getInteger('czas');
            if (!time) {
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.missingTime, emojiVars)));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [c], ephemeral: true });
            }
            const winners = interaction.options.getInteger('zwycięzcy');
            if (!winners) {
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.missingWinners, emojiVars)));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [c], ephemeral: true });
            }
            const processingEmbed = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.infoColor || '#7a2cff').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder()
                        .setContent(formatMessageTree(messages.container.creating, emojiVars))
                );

            await interaction.reply({
                flags: ['IsComponentsV2'],
                components: [processingEmbed],
                ephemeral: true
            });

            const role = interaction.options.getRole('rola')?.id;
            const age = interaction.options.getInteger('wiek');
            const requirements = JSON.stringify({ role, age });

            const endsAtDate = new Date(Date.now() + time * 1000);
            const endsAt = endsAtDate.getFullYear() + '-' +
                String(endsAtDate.getMonth() + 1).padStart(2, '0') + '-' +
                String(endsAtDate.getDate()).padStart(2, '0') + ' ' +
                String(endsAtDate.getHours()).padStart(2, '0') + ':' +
                String(endsAtDate.getMinutes()).padStart(2, '0') + ':' +
                String(endsAtDate.getSeconds()).padStart(2, '0');

            try {
                const tempContainer = buildkonkursContainer({ id: 'temp', prize, host_id: interaction.user.id, winner_count: winners, ends_at: endsAt, created_at: new Date().toISOString(), ended: 0 }, 0, bot);

                const konkursMessage = await interaction.channel.send({
                    flags: ['IsComponentsV2'],
                    components: [tempContainer]
                });

                const id = konkursMessage.id;

                await db.execute(
                    `
                    INSERT INTO konkurss (id, guild_id, channel_id, message_id, host_id, prize, winner_count, ends_at, requirements)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                    [id, interaction.guild.id, interaction.channel.id, id, interaction.user.id, prize, winners, endsAt, requirements]
                );

                const realContainer = buildkonkursContainer({ id, prize, host_id: interaction.user.id, winner_count: winners, ends_at: endsAt, created_at: new Date().toISOString(), ended: 0 }, 0, bot);
                await konkursMessage.edit({ flags: ['IsComponentsV2'], components: [realContainer] });

                const successEmbed = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder()
                            .setContent(formatMessageTree(messages.container.created, emojiVars))
                    );

                await interaction.editReply({
                    flags: ['IsComponentsV2'],
                    components: [successEmbed]
                });

                setTimeout(async () => {
                    try {
                        await endkonkurs(id, bot);
                    } catch (error) {
                        console.error('Error auto-ending konkurs:', error);
                    }
                }, time * 1000);

            } catch (error) {
                bot.logger?.error?.('Błąd tworzenia konkursu:', error);
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder()
                            .setContent(formatMessageTree(messages.errors.createFailed, emojiVars))
                    );
                await interaction.editReply({ flags: ['IsComponentsV2'], components: [c] });
            }

        } else if (akcja === 'lista') {
            const konkurss = await db.query('SELECT id, prize, ends_at FROM konkurss WHERE guild_id = ? AND ended = 0 ORDER BY created_at DESC', [interaction.guild.id]);
            let text = messages.container.listHeader;
            if (konkurss.length === 0) {
                text += messages.container.listEmpty;
            } else {
                for (const g of konkurss) {
                    text += formatMessageTree(messages.container.listLine, {
                        prize: g.prize,
                        timestamp: Math.floor(new Date(g.ends_at).getTime() / 1000),
                        id: g.id,
                    });
                }
            }

            const container = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.infoColor || '#7a2cff').replace(/^#/, ''), 16))
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(text.trim()));

            await interaction.reply({ flags: ['IsComponentsV2'], components: [container], ephemeral: true });
        }
    },

    async handleComponentInteraction(interaction, bot) {
        if (!interaction?.customId?.startsWith('konkurs:')) return;
        const messages = getKonkursMessages(bot);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };
        try {
            const parts = interaction.customId.split(':');
            const action = parts[1];
            const id = parts[2];

            const konkurs = await db.queryOne('SELECT * FROM konkurss WHERE id = ?', [id]);
            if (!konkurs) {
                const err = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.missingContest, emojiVars)));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
            }
            konkurs.ended = !!konkurs.ended;

            const now = Date.now();
            const ends = new Date(konkurs.ends_at).getTime();
            if (now > ends && !konkurs.ended) {
                await endkonkurs(id, bot);
                const err = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.alreadyEnded, emojiVars)));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
            }

            if (action === 'join') {
                if (konkurs.ended) {
                    return interaction.reply({ content: formatError('Konkurs już się zakończył.'), ephemeral: true });
                }

                const req = JSON.parse(konkurs.requirements || '{}');
                if (req.role && !interaction.member.roles.cache.has(req.role)) {
                    return interaction.reply({ content: formatError('Nie spełniasz wymagań roli.'), ephemeral: true });
                }
                if (req.age) {
                    const accountAge = Date.now() - interaction.user.createdAt.getTime();
                    const requiredAge = req.age * 24 * 3600 * 1000;
                    if (accountAge < requiredAge) {
                        return interaction.reply({
                            content: formatError(`Konto musi mieć co najmniej ${req.age} dni.`),
                            ephemeral: true,
                        });
                    }
                }

                const existing = await db.queryOne('SELECT * FROM konkurs_entries WHERE konkurs_id = ? AND user_id = ?', [id, interaction.user.id]);
                if (existing) {
                    return interaction.reply({ content: formatError('Już dołączyłeś do konkursu.'), ephemeral: true });
                }

                await db.execute('INSERT INTO konkurs_entries (konkurs_id, user_id) VALUES (?, ?)', [id, interaction.user.id]);

                const entryCount = await computeEntryCount(id);
                const updatedContainer = buildkonkursContainer(konkurs, entryCount, bot);

                await interaction.update({ flags: ['IsComponentsV2'], components: [updatedContainer] });

                const confirm = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.joined, { ...emojiVars, prize: konkurs.prize })));
                await interaction.followUp({ flags: ['IsComponentsV2'], components: [confirm], ephemeral: true });

            } else if (action === 'list') {
                const entries = await db.query('SELECT user_id, entered_at FROM konkurs_entries WHERE konkurs_id = ? ORDER BY entered_at ASC', [id]);
                let text = messages.container.participantsHeader;
                if (entries.length === 0) {
                    text += messages.container.participantsEmpty;
                } else {
                    for (let i = 0; i < entries.length; i++) {
                        try {
                            const user = await bot.users.fetch(entries[i].user_id);
                            text += formatMessageTree(messages.container.participantsLine, { index: i + 1, userTag: user.tag });
                        } catch (e) {
                            text += formatMessageTree(messages.container.participantsUnknownLine, { index: i + 1 });
                        }
                    }
                }

                const container = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.infoColor || '#7a2cff').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text.trim()));
                return interaction.reply({ flags: ['IsComponentsV2'], components: [container], ephemeral: true });

            } else if (action === 'manage') {
                if (interaction.user.id !== konkurs.host_id) {
                    return interaction.reply({ content: formatError('Tylko host może zarządzać konkursem.'), ephemeral: true });
                }

                const manageContainer = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.container.manageTitle, { prize: konkurs.prize, id: konkurs.id })))
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addActionRowComponents(
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`konkurs:end:${id}`)
                                .setLabel(messages.container.endNowButton)
                                .setStyle(ButtonStyle.Danger)
                                .setDisabled(konkurs.ended),
                            new ButtonBuilder()
                                .setCustomId(`konkurs:reroll:${id}`)
                                .setLabel(messages.container.rerollButton)
                                .setStyle(ButtonStyle.Secondary)
                                .setDisabled(!konkurs.ended)
                        )
                    );

                return interaction.reply({ flags: ['IsComponentsV2'], components: [manageContainer], ephemeral: true });

            } else if (action === 'end') {
                if (interaction.user.id !== konkurs.host_id) return;
                if (konkurs.ended) return;

                await endkonkurs(id, bot);
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.ended, emojiVars)));
                await interaction.update({ flags: ['IsComponentsV2'], components: [c] });

            } else if (action === 'reroll') {
                if (interaction.user.id !== konkurs.host_id) return;
                if (!konkurs.ended) return;

                await rerollkonkurs(id, bot);
                const c = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.rerolled, emojiVars)));
                await interaction.update({ flags: ['IsComponentsV2'], components: [c] });
            }

        } catch (err) {
            bot.logger?.error?.('[konkurs] Error handling component', err);
            const e = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(formatMessageTree(messages.errors.generic, emojiVars)));
            try { await interaction.reply({ flags: ['IsComponentsV2'], components: [e], ephemeral: true }); } catch (e2) { try { await interaction.followUp({ flags: ['IsComponentsV2'], components: [e], ephemeral: true }); } catch {} }
        }
    }
};
