const { SlashCommandSubcommandGroupBuilder, EmbedBuilder, Colors } = require('discord.js');
const db = require('../../utils/mysql');
const fs = require('fs/promises');
const path = require('path');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const logFilePath = path.join(__dirname, '../../logs/premium_changes.log');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const DEFAULTS = {
    notifyOwner: {
        nadano: {
            title: 'Status Premium Nadany!',
            description:
                'Status premium dla Twojego serwera **{{guildName}}** został **nadany**{{durationText}}!',
        },
        usunięto: {
            title: 'Status Premium Usunięty!',
            description: 'Status premium dla Twojego serwera **{{guildName}}** został **usunięty**!',
        },
        wygasło: {
            title: 'Status Premium Wygasł!',
            description:
                'Status premium dla Twojego serwera **{{guildName}}** **wygasł**. Aby przedłużyć, odwiedź naszą stronę!',
        },
        default: {
            title: 'Aktualizacja Statusu Premium',
            description: 'Aktualizacja statusu premium dla serwera **{{guildName}}**: {{action}}.',
        }
    },
    embeds: {
        noPermissionsTitle: '{{emojiNo}} Brak Uprawnień',
        noPermissionsDescription:
            '**Nie masz uprawnień do użycia tej komendy!** Jest ona dostępna tylko dla właścicieli bota.',
        invalidGuildIdTitle: '{{emojiNo}} Nieprawidłowe ID Serwera',
        invalidGuildIdDescription:
            '**Podane ID serwera (`{{guildId}}`) jest nieprawidłowe!** ID serwera musi być numeryczne i składać się z 17-19 cyfr.',
        guildNotFoundTitle: '{{emojiNo}} Serwer Nie Znaleziony',
        guildNotFoundDescription:
            '**Nie znaleziono serwera o ID `{{guildId}}`!** Upewnij się, że bot jest na tym serwerze i ID jest prawidłowe.',
        alreadyPermanentTitle: '{{emojiNo}} Serwer Już Ma Permanentne Premium',
        alreadyPermanentDescription:
            '**Serwer **`{{guildName}}`** (`{{guildId}}`) już posiada permanentny status premium!**',
        grantSuccessTitle: '{{emojiYes}} Status Premium Nadany!',
        grantSuccessDescription:
            '**Status premium został pomyślnie nadany serwerowi **`{{guildName}}`** (`{{guildId}}`) na {{durationText}}!**',
        removeMissingTitle: '{{emojiNo}} Serwer Nie Posiada Premium',
        removeMissingDescription:
            '**Serwer **`{{guildName}}`** (`{{guildId}}`) nie posiada aktywnego statusu premium!**',
        removeSuccessTitle: '{{emojiYes}} Status Premium Usunięty!',
        removeSuccessDescription:
            '**Status premium został pomyślnie usunięty z serwera **`{{guildName}}`** (`{{guildId}}`)!**',
        errorTitle: '{{emojiNo}} Wystąpił Błąd',
        errorDescription:
            '**Wystąpił błąd podczas przetwarzania żądania statusu premium.** Proszę spróbować ponownie później. Kod błędu: `{{errorMessage}}`',
    }
};

async function logAction(message, bot) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] ${message}\n`;

    try {
        await fs.appendFile(logFilePath, logMessage);
        if (bot.config.logChannelId) {
            const logChannel = bot.channels.cache.get(bot.config.logChannelId);
            if (logChannel) {
                await logChannel.send({ content: `\`\`\`log\n${logMessage.trim()}\n\`\`\`` });
            }
        }
    } catch (error) {
        console.error('Błąd podczas logowania:', error);
    }
}

async function notifyOwner(guild, action, bot, details = {}) {
    if (!guild || !guild.ownerId) return;
    const messages = getCommandMessages(bot, 'devtools-premium', DEFAULTS);

    const owner = await guild.members.fetch(guild.ownerId).catch(async (err) => {
        await logAction(`Nie udało się pobrać właściciela serwera ${guild.name} (${guild.id}): ${err.message}`, bot);
        return null;
    });

    if (!owner) {
        await logAction(`Nie powiadomiono właściciela serwera ${guild.name} (${guild.id}): Właściciel nie znaleziony lub niedostępny.`, bot);
        return;
    }

    let embedColor, emoji, titleText, descriptionText;
    const durationText = details.duration ? ` na ${details.duration}` : ' na zawsze';

    switch (action) {
        case 'nadano':
            embedColor = Colors.Gold;
            titleText = messages.notifyOwner.nadano.title;
            descriptionText = formatMessageTree(messages.notifyOwner.nadano.description, {
                guildName: guild.name,
                durationText,
            });
            break;
        case 'usunięto':
            embedColor = Colors.Red;
            titleText = messages.notifyOwner.usunięto.title;
            descriptionText = formatMessageTree(messages.notifyOwner.usunięto.description, {
                guildName: guild.name,
            });
            break;
        case 'wygasło':
            embedColor = Colors.Orange;
            titleText = messages.notifyOwner.wygasło.title;
            descriptionText = formatMessageTree(messages.notifyOwner.wygasło.description, {
                guildName: guild.name,
            });
            break;
        default:
            embedColor = Colors.Blue;
            titleText = messages.notifyOwner.default.title;
            descriptionText = formatMessageTree(messages.notifyOwner.default.description, {
                guildName: guild.name,
                action,
            });
    }

    const embed = new EmbedBuilder()
        .setTitle(`${titleText}`)
        .setColor(embedColor)
        .setDescription(descriptionText)
        .setThumbnail(guild.iconURL({ dynamic: true }) || bot.user.displayAvatarURL());

    try {
        await owner.send({ embeds: [embed] });
        await logAction(`Powiadomiono właściciela ${owner.user.tag} serwera ${guild.name} (${guild.id}) o ${action} premium.`, bot);
    } catch (error) {
        await logAction(`Nie udało się wysłać DM do właściciela ${owner.user.tag} serwera ${guild.name} (${guild.id}): ${error.message}`, bot);
    }
}

module.exports = {
    data: new SlashCommandSubcommandGroupBuilder()
        .setName('premium')
        .setDescription('Zarządzanie statusem premium dla serwerów. [DEV]')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('nadaj')
                .setDescription('Nadaje status premium serwerowi.')
                .addStringOption((option) => option.setName('id').setDescription('ID serwera, któremu chcesz nadać premium.').setRequired(true))
                .addIntegerOption((option) =>
                    option
                        .setName('dni')
                        .setDescription('Liczba dni ważności premium (0 dla permanentnego).')
                        .setMinValue(0)
                )
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('usun')
                .setDescription('Usuwa status premium z serwera.')
                .addStringOption((option) => option.setName('id').setDescription('ID serwera, któremu chcesz usunąć premium.').setRequired(true))
        ),
    devOnly: true,
    async run(interaction, bot) {
        await interaction.deferReply();
        const messages = getCommandMessages(bot, 'devtools-premium', DEFAULTS);

        if (!bot.config.owners?.includes(interaction.user.id)) {
            const embed = new EmbedBuilder()
                .setColor(Colors.Red)
                .setTitle(formatMessageTree(messages.embeds.noPermissionsTitle))
                .setImage(bot.config.embedImage)
                .setDescription(formatMessageTree(messages.embeds.noPermissionsDescription));
            return interaction.editReply({ embeds: [embed] });
        }

        const subcommand = interaction.options.getSubcommand();
        const guildId = interaction.options.getString('id');

        if (!/^\d{17,19}$/.test(guildId)) {
            const embed = new EmbedBuilder()
                .setColor(Colors.Red)
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.invalidGuildIdTitle))
                .setDescription(formatMessageTree(messages.embeds.invalidGuildIdDescription, { guildId }));
            return interaction.editReply({ embeds: [embed] });
        }

        let guild;
        try {
            guild = await bot.guilds.fetch(guildId);
        } catch (error) {
            const embed = new EmbedBuilder()
                .setColor(Colors.Red)
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.guildNotFoundTitle))
                .setDescription(formatMessageTree(messages.embeds.guildNotFoundDescription, { guildId }));
            return interaction.editReply({ embeds: [embed] });
        }

        try {
            if (subcommand === 'nadaj') {
                const days = interaction.options.getInteger('dni') ?? 0;
                const expiresAt = days > 0 ? Date.now() + days * 24 * 60 * 60 * 1000 : null;

                const existing = await db.queryOne('SELECT expiresAt FROM premium WHERE guildId = ?', [guildId]);
                if (existing && (!existing.expiresAt || existing.expiresAt === 0)) {
                    const embed = new EmbedBuilder()
                        .setColor(Colors.Red)
                        .setImage(bot.config.embedImage)
                        .setTitle(formatMessageTree(messages.embeds.alreadyPermanentTitle))
                        .setDescription(
                            formatMessageTree(messages.embeds.alreadyPermanentDescription, {
                                guildName: guild.name,
                                guildId,
                            }),
                        );
                    return interaction.editReply({ embeds: [embed] });
                }

                await db.execute(
                    'INSERT INTO premium (guildId, premium, expiresAt) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE premium = VALUES(premium), expiresAt = VALUES(expiresAt)',
                    [guildId, 'true', expiresAt]
                );
                await logAction(`Niedział premium serwerowi ${guild.name} (${guildId}) przez ${interaction.user.tag} na ${days > 0 ? `${days} dni` : 'permanentnie'}.`, bot);
                await notifyOwner(guild, 'nadano', bot, { duration: days > 0 ? `${days} dni` : null });

                const embed = new EmbedBuilder()
                    .setTitle(formatMessageTree(messages.embeds.grantSuccessTitle))
                    .setColor(Colors.Gold)
                    .setImage(bot.config.embedImage)
                    .setDescription(
                        formatMessageTree(messages.embeds.grantSuccessDescription, {
                            guildName: guild.name,
                            guildId,
                            durationText: days > 0 ? `${days} dni` : 'permanentnie',
                        }),
                    )
                    .setThumbnail(guild.iconURL({ dynamic: true }) || bot.user.displayAvatarURL());
                await interaction.editReply({ embeds: [embed] });
            } else if (subcommand === 'usun') {
                const existing = await db.queryOne('SELECT 1 FROM premium WHERE guildId = ?', [guildId]);
                if (!existing) {
                    const embed = new EmbedBuilder()
                        .setColor(Colors.Red)
                        .setImage(bot.config.embedImage)
                        .setTitle(formatMessageTree(messages.embeds.removeMissingTitle))
                        .setDescription(
                            formatMessageTree(messages.embeds.removeMissingDescription, {
                                guildName: guild.name,
                                guildId,
                            }),
                        );
                    return interaction.editReply({ embeds: [embed] });
                }

                await db.execute('DELETE FROM premium WHERE guildId = ?', [guildId]);
                await logAction(`Usunięto premium z serwera ${guild.name} (${guildId}) przez ${interaction.user.tag}.`, bot);
                await notifyOwner(guild, 'usunięto', bot);

                const embed = new EmbedBuilder()
                    .setTitle(formatMessageTree(messages.embeds.removeSuccessTitle))
                    .setColor(Colors.Red)
                    .setImage(bot.config.embedImage)
                    .setDescription(
                        formatMessageTree(messages.embeds.removeSuccessDescription, {
                            guildName: guild.name,
                            guildId,
                        }),
                    )
                    .setThumbnail(guild.iconURL({ dynamic: true }) || bot.user.displayAvatarURL());
                await interaction.editReply({ embeds: [embed] });
            }
        } catch (error) {
            console.error('Błąd operacji bazy danych (premium):', error);
            await logAction(`Błąd bazy danych dla serwera ${guild.name} (${guildId}) podczas zarządzania premium: ${error.message}`, bot);
            const embed = new EmbedBuilder()
                .setColor(Colors.Red)
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.errorTitle))
                .setDescription(
                    formatMessageTree(messages.embeds.errorDescription, {
                        errorMessage: error.message.slice(0, 100),
                    }),
                );
            await interaction.editReply({ embeds: [embed] });
        }
    }
}
