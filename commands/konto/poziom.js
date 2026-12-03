const { SlashCommandSubcommandBuilder, AttachmentBuilder } = require('discord.js');
const db = require('../../utils/mysql');
const { getGuildLevelSettings, getExpForNextLevel, renderLevelCardBuffer } = require('../../utils/levelSystem');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const DEFAULTS = {
    errors: {
        guildOnly: '> <:erm:1496123755578134528> **・** `Ta komenda dziala tylko na serwerach!`',
        systemDisabled: '> <:erm:1496123755578134528> **・** `System leveli nie jest włączony na tym serwerze!`',
        noLevelSelf: 'Nie masz jeszcze zadnego poziomu na tym serwerze.',
        noLevelOther: '{{username}} nie ma jeszcze zadnego poziomu na tym serwerze.',
        renderFailed: '> <:erm:1496123755578134528> **・** `Wystąpił błąd podczas generowania karty rankingowej.`',
    },
};

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('poziom')
        .setDescription('Sprawdz swoj poziom i ranking na tym serwerze')
        .addUserOption((option) =>
            option
                .setName('uzytkownik')
                .setDescription('Uzytkownik, ktorego ranking chcesz sprawdzic (domyslnie Ty)')
                .setRequired(false),
        ),

    async run(interaction) {
        const messages = formatMessageTree(getCommandMessages(interaction.client || global.Ptaszunio, 'poziom', DEFAULTS));
        if (!interaction.guild) {
            return interaction.reply({
                content: messages.errors.guildOnly,
                ephemeral: true,
            });
        }

        await interaction.deferReply();

        try {
            const optionUser =
                interaction.options.getUser('uzytkownik') ||
                interaction.options.getUser('użytkownik') ||
                interaction.options?.data?.find((opt) => opt?.user)?.user ||
                null;

            const targetUser = optionUser || interaction.user;
            const guildId = interaction.guild.id;
            const levelSettings = await getGuildLevelSettings(guildId);

            if (!levelSettings.enabled) {
                return interaction.editReply({
                    content: messages.errors.systemDisabled,
                });
            }

            const userData = await db.queryOne(
                'SELECT level, exp, total_xp, messages_count FROM guild_user_levels WHERE guildId = ? AND userId = ?',
                [guildId, targetUser.id],
            );

            if (!userData) {
                return interaction.editReply({
                    content:
                        targetUser.id === interaction.user.id
                            ? messages.errors.noLevelSelf
                            : formatMessageTree(messages.errors.noLevelOther, { username: targetUser.username }),
                });
            }

            const rankResult = await db.queryOne(
                `SELECT COUNT(*) + 1 AS user_rank
                 FROM guild_user_levels
                 WHERE guildId = ? AND (
                     level > ? OR
                     (level = ? AND exp > ?)
                 )`,
                [guildId, userData.level, userData.level, userData.exp],
            );

            const rank = Number.parseInt(rankResult?.user_rank, 10) || 1;
            const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
            const imageBuffer = await renderLevelCardBuffer({
                avatarUrl: targetMember?.displayAvatarURL({ extension: 'png', size: 256 }) || targetUser.displayAvatarURL({ extension: 'png', size: 256 }),
                username: targetUser.username,
                subtitle: targetUser.username.toLowerCase(),
                userStatus: targetMember?.presence?.status || 'offline',
                level: Number.parseInt(userData.level, 10) || 0,
                currentXp: Number.parseInt(userData.exp, 10) || 0,
                requiredXp: getExpForNextLevel(Number.parseInt(userData.level, 10) || 0),
                rank,
                backgroundUrl: levelSettings.image_background_url,
                overlayColor: levelSettings.image_overlay_color,
                overlayOpacity: levelSettings.image_overlay_opacity,
                textColor: levelSettings.image_text_color,
                accentColor: levelSettings.image_accent_color,
                progressColor: levelSettings.image_progress_color,
            });

            const attachment = new AttachmentBuilder(imageBuffer, {
                name: `rank-${targetUser.id}.png`,
            });

            await interaction.editReply({ files: [attachment] });
        } catch (error) {
            console.error('Blad w komendzie /rank:', error);
            await interaction.editReply({
                content: messages.errors.renderFailed,
            });
        }
    },
};
