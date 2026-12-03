const { SlashCommandSubcommandBuilder, EmbedBuilder, PermissionsBitField } = require('discord.js');
const db = require('../../utils/mysql');
const fs = require('fs/promises');
const path = require('path');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const DEFAULTS = {
    embeds: {
        noPermissionsTitle: '{{emojiNo}} Brak Uprawnień',
        noPermissionsDescription:
            '**Nie masz uprawnień do użycia tej komendy!** Jest ona dostępna tylko dla właścicieli bota.',
        invalidIdTitle: '{{emojiNo}} Nieprawidłowe ID',
        invalidIdDescription:
            '**Podane ID serwera/bota jest nieprawidłowe!** Musi być numeryczne (17-19 cyfr).',
        invalidClientIdTitle: '{{emojiNo}} Brak/Nieprawidłowe Client ID Bota',
        invalidClientIdDescription:
            'Dla reklam botów musisz podać prawidłowe **Client ID bota** (17-19 cyfr).',
        invalidTypeTitle: '{{emojiNo}} Nieprawidłowy Typ',
        invalidTypeDescription: 'Nieprawidłowy typ reklamy. Wybierz `serwer` lub `bot`.',
        notFoundTitle: '{{emojiWarn}} Reklama Nie Znaleziona',
        notFoundDescription:
            '**Nie znaleziono aktywnej reklamy {{adType}} o ID `{{targetId}}` (lub Client ID `{{clientId}}`) do zresetowania głosów.** Upewnij się, że ID jest poprawne i reklama istnieje w bazie.',
        successTitle: '{{emojiYes}} Głosy Zresetowane!',
        successDescription:
            '**Pomyślnie zresetowano głosy dla reklamy {{adType}} **`{{itemName}}`** (`{{itemGuildId}}`) do `0`!**',
        errorTitle: '{{emojiNo}} Wystąpił Błąd',
        errorDescription:
            'Wystąpił błąd podczas resetowania głosów dla reklamy. Proszę spróbować ponownie później. Kod błędu: `{{errorMessage}}`',
    },
    fields: {
        adType: 'Typ Reklamy',
        serverId: 'ID Serwera',
        botClientId: 'Client ID Bota',
        name: 'Nazwa',
    },
};

const logFilePathAdmin = path.join(__dirname, '../../logs/admin_actions.log');

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('reset-glosy')
        .setDescription('Resetuje liczbę głosów dla reklamy serwera lub bota. [DEV]')
        .addStringOption((option) => option.setName('typ').setDescription('Typ reklamy (serwer, bot).').setRequired(true).addChoices({ name: 'Serwer', value: 'serwer' }, { name: 'Bot', value: 'bot' }))
        .addStringOption((option) => option.setName('id').setDescription('ID serwera/bota, którego głosy zresetować.').setRequired(true))
        .addStringOption((option) => option.setName('client_id').setDescription('Client ID bota (wymagane, jeśli typ to bot).').setRequired(false)),
    async run(interaction, bot) {
        await interaction.deferReply();
        const messages = getCommandMessages(bot, 'devtools-reset-glosy', DEFAULTS);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES, emojiWarn: EMOJI_WARN };

        if (!bot.config.owners?.includes(interaction.user.id)) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.noPermissionsTitle, emojiVars))
                .setDescription(formatMessageTree(messages.embeds.noPermissionsDescription, emojiVars));
            return interaction.editReply({ embeds: [embed] });
        }

        async function logAdminAction(actionMessage, botInstance) {
            const timestamp = new Date().toISOString();
            const logEntry = `[${timestamp}] [ADMIN_CMD] ${actionMessage}\n`;
            try {
                await fs.appendFile(logFilePathAdmin, logEntry);
                if (bot.config.logChannelId && botInstance) {
                    const logChannel = botInstance.channels.cache.get(bot.config.logChannelId);
                    if (logChannel && logChannel.isTextBased()) {
                        await logChannel.send({ content: `\`\`\`log\n${logEntry.slice(0, 1950)}\n\`\`\`` }).catch(console.error);
                    }
                }
            } catch (e) {
                console.error('Błąd podczas logowania akcji administratora:', e);
            }
            console.log(logEntry.trim());
        }

        const adType = interaction.options.getString('typ');
        const targetId = interaction.options.getString('id');
        const clientId = interaction.options.getString('client_id');

        if (!/^\d{17,19}$/.test(targetId)) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.invalidIdTitle, emojiVars))
                .setDescription(formatMessageTree(messages.embeds.invalidIdDescription, emojiVars));
            return interaction.editReply({ embeds: [embed] });
        }
        if (adType === 'bot' && (!clientId || !/^\d{17,19}$/.test(clientId))) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.invalidClientIdTitle, emojiVars))
                .setDescription(formatMessageTree(messages.embeds.invalidClientIdDescription, emojiVars));
            return interaction.editReply({ embeds: [embed] });
        }

        let tableName;
        let query;
        let params;
        let itemName = 'Nieznany';
        let itemGuildId = targetId;

        if (adType === 'serwer') {
            tableName = 'ads';
            query = 'UPDATE ads SET total_votes = 0 WHERE id = ?';
            params = [targetId];

            const guild = await bot.guilds.fetch(targetId).catch(() => null);
            itemName = guild ? guild.name : `Usunięty Serwer (ID: ${targetId})`;
        } else if (adType === 'bot') {
            tableName = 'ads_bot';
            query = 'UPDATE ads_bot SET total_votes = 0 WHERE clientId = ?';
            params = [clientId];
            itemGuildId = clientId;

            const user = await bot.users.fetch(clientId).catch(() => null);
            itemName = user ? user.username : `Usunięty Bot (ID: ${clientId})`;
        } else {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.invalidTypeTitle, emojiVars))
                .setDescription(formatMessageTree(messages.embeds.invalidTypeDescription, emojiVars));
            return interaction.editReply({ embeds: [embed] });
        }

        try {
            const result = await db.execute(query, params);

            if ((result?.affectedRows || 0) === 0) {
                const embed = new EmbedBuilder()
                    .setColor(bot.config.warningColor || '#F59E0B')
                    .setImage(bot.config.embedImage)
                    .setTitle(formatMessageTree(messages.embeds.notFoundTitle, emojiVars))
                    .setDescription(
                        formatMessageTree(messages.embeds.notFoundDescription, {
                            adType,
                            targetId,
                            clientId: clientId || 'brak',
                        }),
                    );
                return interaction.editReply({ embeds: [embed] });
            }

            const embed = new EmbedBuilder()
                .setColor(bot.config.successColor || '#10B981')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.successTitle, emojiVars))
                .setDescription(
                    formatMessageTree(messages.embeds.successDescription, {
                        adType,
                        itemName,
                        itemGuildId,
                    }),
                )
                .addFields(
                    {
                        name: messages.fields.adType,
                        value: adType.charAt(0).toUpperCase() + adType.slice(1),
                        inline: true,
                    },
                    {
                        name: adType === 'serwer' ? messages.fields.serverId : messages.fields.botClientId,
                        value: itemGuildId,
                        inline: true,
                    },
                    { name: messages.fields.name, value: itemName, inline: true }
                );

            await interaction.editReply({ embeds: [embed] });
            await logAdminAction(`Zresetowano głosy dla reklamy ${adType} ${itemName} (${itemGuildId}) przez ${interaction.user.tag}.`, bot);
        } catch (error) {
            console.error('Błąd podczas resetowania głosów:', error);
            await logAdminAction(`Błąd podczas resetowania głosów dla reklamy ${adType} ${targetId} przez ${interaction.user.tag}: ${error.message}`, bot);
            const errorEmbed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.errorTitle, emojiVars))
                .setDescription(
                    formatMessageTree(messages.embeds.errorDescription, {
                        errorMessage: error.message.slice(0, 100),
                    }),
                );
            await interaction.editReply({ embeds: [errorEmbed] });
        }
    },
};
