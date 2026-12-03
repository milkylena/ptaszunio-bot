const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const db = require('better-sqlite3')('./database.db');
const { logAction, notifyOwner, notifySupport } = require('../utils/notify');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

module.exports = {
    name: 'ad_management',
    async execute(interaction, bot) {
        const customId = interaction.customId;

        if (customId.startsWith('accept_ad_')) {
            await handleAcceptAd(interaction, bot);
        } else if (customId.startsWith('reject_ad_')) {
            await handleRejectAd(interaction, bot);
        } else if (customId.startsWith('generate_invite_')) {
            await handleGenerateInvite(interaction, bot);
        } else if (customId.startsWith('reject_modal_')) {
            await handleRejectModal(interaction, bot);
        }
    }
};

async function handleAcceptAd(interaction, bot) {
    await interaction.deferReply({ ephemeral: false });

    const parts = interaction.customId.split('_');
    const guildId = parts[2];
    const clientId = parts[3] === '' ? null : parts[3];

    if (!interaction.member.permissions.has('ManageGuild') && !interaction.member.roles.cache.has(bot.config.verifierRoleId)) {
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Brak Uprawnień`)
                .setDescription('Nie masz uprawnień do zarządzania reklamami!')
            ]
        });
    }

    let checkStatement;
    let deleteStatement;
    let category;

    if (clientId) {
        checkStatement = db.prepare('SELECT * FROM adsCheck_bot WHERE guildId = ? AND clientId = ?');
        deleteStatement = db.prepare('DELETE FROM adsCheck_bot WHERE guildId = ? AND clientId = ?');
        category = 'boty';
    } else {
        checkStatement = db.prepare('SELECT * FROM adsCheck WHERE guildId = ?');
        deleteStatement = db.prepare('DELETE FROM adsCheck WHERE guildId = ?');
        category = 'serwery';
    }

    const adDetails = checkStatement.get(guildId, clientId || undefined);
    if (!adDetails) {
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Reklama Nie Znaleziona`)
                .setDescription('Reklama oczekująca nie została znaleziona!')
            ]
        });
    }

    const guildData = db.prepare('SELECT invite FROM guilds WHERE guildId = ?').get(guildId);
    if (!guildData || !guildData.invite) {
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Brak Zaproszenia`)
                .setDescription('Serwer nie ma ustawionego zaproszenia! Użyj przycisku "Wygeneruj Zaproszenie" najpierw.')
            ]
        });
    }

    try {
        const invite = await bot.fetchInvite(guildData.invite);
        if (!invite || invite.guild.id !== guildId) {
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setTitle(`${EMOJI_NO} Nieprawidłowe Zaproszenie`)
                    .setDescription('Zaproszenie serwera jest nieprawidłowe lub wygasło! Użyj przycisku "Wygeneruj Zaproszenie".')
                ]
            });
        }
    } catch (error) {
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Błąd Zaproszenia`)
                .setDescription('Nie udało się zweryfikować zaproszenia! Użyj przycisku "Wygeneruj Zaproszenie".')
            ]
        });
    }

    try {
        const acceptCommand = require('../commands/zarządzaj-reklamą/przyjmij.js');
        const mockInteraction = {
            ...interaction,
            options: {
                getString: (name) => {
                    if (name === 'guildid') return guildId;
                    if (name === 'clientid') return clientId;
                    return null;
                }
            },
            editReply: interaction.editReply.bind(interaction)
        };

        await acceptCommand.run(mockInteraction, bot);

        const message = interaction.message;
        const disabledButtons = ActionRowBuilder.from(message.components[0]).setComponents(
            message.components[0].components.map(button =>
                ButtonBuilder.from(button).setDisabled(true)
            )
        );

        await message.edit({ components: [disabledButtons] });

    } catch (error) {
        console.error('Error accepting ad:', error);
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Błąd`)
                .setDescription('Wystąpił błąd podczas akceptacji reklamy!')
            ]
        });
    }
}

async function handleRejectAd(interaction, bot) {
    const parts = interaction.customId.split('_');
    const guildId = parts[2];
    const clientId = parts[3] === '' ? null : parts[3];

    if (!interaction.member.permissions.has('ManageGuild') && !interaction.member.roles.cache.has(bot.config.verifierRoleId)) {
        return interaction.reply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Brak Uprawnień`)
                .setDescription('Nie masz uprawnień do zarządzania reklamami!')
            ], ephemeral: false
        });
    }

    const modal = new ModalBuilder()
        .setCustomId(`reject_modal_${guildId}_${clientId || ''}`)
        .setTitle('Odrzuć Reklamę')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('reason')
                    .setLabel('Powód odrzucenia')
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(500)
                    .setPlaceholder('Wpisz powód odrzucenia reklamy...')
            )
        );

    await interaction.showModal(modal);
}

async function handleGenerateInvite(interaction, bot) {
    await interaction.deferReply({ ephemeral: false });

    const guildId = interaction.customId.split('_')[2];

    if (!interaction.member.permissions.has('ManageGuild') && !interaction.member.roles.cache.has(bot.config.verifierRoleId)) {
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Brak Uprawnień`)
                .setDescription('Nie masz uprawnień do generowania zaproszeń!')
            ]
        });
    }

    try {
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setTitle(`${EMOJI_NO} Serwer Nie Znaleziony`)
                    .setDescription('Nie można znaleźć serwera!')
                ]
            });
        }

        const botMember = guild.members.me || (await guild.members.fetch(bot.user.id));
        const inviteChannel = guild.systemChannel || guild.channels.cache.find((ch) =>
            ch.isTextBased() && ch.permissionsFor(botMember).has(['CreateInstantInvite', 'ViewChannel'])
        );

        if (!inviteChannel) {
            return interaction.editReply({
                embeds: [new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setTitle(`${EMOJI_NO} Brak Kanału`)
                    .setDescription('Nie znaleziono kanału do utworzenia zaproszenia!')
                ]
            });
        }

        const invite = await inviteChannel.createInvite({
            maxAge: 0,
            maxUses: 0,
            reason: 'Wygenerowane przez przycisk weryfikacji reklam',
        });

        db.prepare(`UPDATE guilds SET invite = ? WHERE guildId = ?`).run(`https://discord.gg/${invite.code}`, guildId);

        await interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.successColor || '#10B981')
                .setTitle(`${EMOJI_YES} Zaproszenie Wygenerowane`)
                .setDescription(`Pomyślnie wygenerowano zaproszenie dla serwera **${guild.name}**.`)
                .addFields(
                    { name: '🔗 Link', value: `[Kliknij tutaj](https://discord.gg/${invite.code})`, inline: true },
                    { name: '📌 Zapisano do DB', value: '`guilds.invite`', inline: true }
                )
            ]
        });

    } catch (error) {
        console.error('Error generating invite:', error);
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Błąd`)
                .setDescription('Nie udało się wygenerować zaproszenia!')
            ]
        });
    }
}

async function handleRejectModal(interaction, bot) {
    const parts = interaction.customId.split('_');
    const guildId = parts[2];
    const clientId = parts[3] === '' ? null : parts[3];
    const reason = interaction.fields.getTextInputValue('reason');

    await interaction.deferReply({ ephemeral: false });

    try {
        const rejectCommand = require('../commands/zarządzaj-reklamą/odrzuć.js');
        const mockInteraction = {
            ...interaction,
            options: {
                getString: (name) => {
                    if (name === 'guildid') return guildId;
                    if (name === 'clientid') return clientId;
                    if (name === 'powod') return reason;
                    return null;
                }
            },
            deferReply: async () => {},
            channel: interaction.channel || interaction.message?.channel || { id: interaction.message?.channelId || bot.config.adVerificationChannel },
            editReply: interaction.editReply.bind(interaction)
        };

        await rejectCommand.run(mockInteraction, bot);

        const message = interaction.message;
        const disabledButtons = ActionRowBuilder.from(message.components[0]).setComponents(
            message.components[0].components.map(button =>
                ButtonBuilder.from(button).setDisabled(true)
            )
        );

        await message.edit({ components: [disabledButtons] });

    } catch (error) {
        console.error('Error rejecting ad:', error);
        return interaction.editReply({
            embeds: [new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(`${EMOJI_NO} Błąd`)
                .setDescription('Wystąpił błąd podczas odrzucania reklamy!')
            ]
        });
    }
}
