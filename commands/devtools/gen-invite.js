const { SlashCommandSubcommandBuilder, EmbedBuilder, PermissionsBitField } = require('discord.js');
const db = require('../../utils/mysql');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const DEFAULTS = {
    embeds: {
        noPermissionsTitle: '{{emojiNo}} Brak Uprawnień',
        noPermissionsDescription: '**Nie masz uprawnień do użycia tej komendy!**',
        guildNotFoundTitle: '{{emojiNo}} Nie znaleziono serwera',
        guildNotFoundDescription: 'Nie mogę znaleźć serwera o ID `{{guildId}}` w moim cache.',
        successTitle: '{{emojiYes}} Zaproszenie Wygenerowane',
        successDescription: 'Pomyślnie wygenerowano zaproszenie dla serwera **{{guildName}}**.',
        errorTitle: '{{emojiNo}} Błąd',
        errorDescription: 'Nie udało się wygenerować zaproszenia.\nKod błędu: `{{errorMessage}}`',
        inviteField: '🔗 Link',
        dbField: '📌 Zapisano do DB',
        dbValue: '`guilds.invite`',
        footer: 'Guild ID: {{guildId}}',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('gen-invite')
        .setDescription('Generuje zaproszenie do podanego serwera i zapisuje je do DB. [DEV]')
        .addStringOption((opt) => opt.setName('guildid').setDescription('ID serwera, dla którego chcesz wygenerować zaproszenie').setRequired(true)),

    async run(interaction, bot) {
        await interaction.deferReply({ ephemeral: true });
        const messages = getCommandMessages(bot, 'devtools-gen-invite', DEFAULTS);
        const emojiVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };

        const guildId = interaction.options.getString('guildid');

        if (!bot.config.owners?.includes(interaction.user.id)) {
            const embed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setImage(bot.config.embedImage)
                .setTitle(formatMessageTree(messages.embeds.noPermissionsTitle, emojiVars))
                .setDescription(formatMessageTree(messages.embeds.noPermissionsDescription, emojiVars));
            return interaction.editReply({ embeds: [embed] });
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            return interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(bot.config.errorColor || '#FF000D')
                        .setTitle(formatMessageTree(messages.embeds.guildNotFoundTitle, emojiVars))
                        .setDescription(
                            formatMessageTree(messages.embeds.guildNotFoundDescription, { guildId }),
                        ),
                ],
            });
        }

        try {
            const botMember = guild.members.me || (await guild.members.fetch(bot.user.id));
            const inviteChannel = guild.systemChannel || guild.channels.cache.find((ch) => ch.isTextBased() && ch.permissionsFor(botMember).has([PermissionsBitField.Flags.CreateInstantInvite, PermissionsBitField.Flags.ViewChannel]));

            if (!inviteChannel) {
                throw new Error('Brak kanału, na którym mogę stworzyć zaproszenie.');
            }

            const invite = await inviteChannel.createInvite({
                maxAge: 0,
                maxUses: 0,
                reason: 'Wygenerowane przez komendę /gen-invite',
            });

            const inviteUrl = `https://discord.gg/${invite.code}`;
            await db.execute('UPDATE guilds SET invite = ? WHERE guildId = ?', [inviteUrl, guildId]);

            const embed = new EmbedBuilder()
                .setColor(bot.config.mainColor || '#10B981')
                .setTitle(formatMessageTree(messages.embeds.successTitle, emojiVars))
                .setDescription(
                    formatMessageTree(messages.embeds.successDescription, {
                        guildName: guild.name,
                        inviteCode: invite.code,
                        inviteUrl,
                    }),
                )
                .setImage(bot.config.embedImage)

            await interaction.editReply({ embeds: [embed] });
        } catch (err) {
            console.error(`[gen-invite] Błąd:`, err);
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(bot.config.errorColor || '#FF000D')
                        .setTitle(formatMessageTree(messages.embeds.errorTitle, emojiVars))
                        .setDescription(
                            formatMessageTree(messages.embeds.errorDescription, {
                                errorMessage: err.message,
                            }),
                        ),
                ],
            });
        }
    },
};
