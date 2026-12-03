const { SlashCommandSubcommandBuilder, EmbedBuilder } = require('discord.js');
const db = require('../../utils/mysql');
const { getExpForNextLevel } = require('../../utils/levelSystem');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';

const DEFAULTS = {
    errors: {
        guildOnly: '❌ Ta komenda dziala tylko na serwerach!',
        noPermissions: '{{emojiNo}} **Tylko wlasciciel serwera moze uzyc tej komendy.**',
        botTarget: '{{emojiNo}} **Nie mozesz modyfikowac poziomu/XP bota.**',
        updateFailed: '❌ Wystapil blad podczas aktualizacji poziomu/XP. Sprobuj ponownie pozniej.',
    },
    success: {
        updated:
            '{{emojiYes}} **Zaktualizowano statystyki {{targetUser}}.**\n\n' +
            '**Poziom:** {{currentLevel}} -> {{nextLevel}} ({{signLevel}}{{diffLevel}})\n' +
            '**XP w poziomie:** {{currentExp}} -> {{nextExp}}\n' +
            '**Laczne XP:** {{currentTotalXp}} -> {{nextTotalXp}} ({{signXp}}{{diffXp}})',
    },
};

function toInt(value, fallback = 0) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function toLevelFromTotalXp(totalXp) {
    let safeTotalXp = Math.max(0, toInt(totalXp, 0));
    let level = 0;

    while (safeTotalXp >= getExpForNextLevel(level)) {
        safeTotalXp -= getExpForNextLevel(level);
        level += 1;
    }

    return { level, exp: safeTotalXp };
}

function toTotalXpFromLevel(level, exp) {
    const safeLevel = Math.max(0, toInt(level, 0));
    const safeExp = Math.max(0, toInt(exp, 0));

    let total = 0;
    for (let i = 0; i < safeLevel; i++) {
        total += getExpForNextLevel(i);
    }

    return total + safeExp;
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('poziom-xp')
        .setDescription('Dodaj lub odejmij poziom/XP wybranemu uzytkownikowi (wlasciciel serwera)')
        .addUserOption((option) =>
            option
                .setName('uzytkownik')
                .setDescription('Uzytkownik, ktoremu chcesz zmienic statystyki')
                .setRequired(true)
        )
        .addStringOption((option) =>
            option
                .setName('akcja')
                .setDescription('Czy dodac czy odjac wartosc')
                .setRequired(true)
                .addChoices(
                    { name: 'Dodaj', value: 'add' },
                    { name: 'Odejmij', value: 'remove' }
                )
        )
        .addStringOption((option) =>
            option
                .setName('typ')
                .setDescription('Co chcesz zmienic')
                .setRequired(true)
                .addChoices(
                    { name: 'Poziom', value: 'level' },
                    { name: 'XP', value: 'xp' }
                )
        )
        .addIntegerOption((option) =>
            option
                .setName('ilosc')
                .setDescription('O ile zmienic wartosc')
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(1000000)
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'poziom-xp', DEFAULTS);

        if (!interaction.guild) {
            return interaction.reply({
                content: messages.errors.guildOnly,
                ephemeral: true,
            });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            if (interaction.user.id !== interaction.guild.ownerId) {
                const noPermEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#ff000d')
                    .setDescription(formatMessageTree(messages.errors.noPermissions, { emojiNo: EMOJI_NO }));
                return interaction.editReply({ embeds: [noPermEmbed] });
            }

            const targetUser = interaction.options.getUser('uzytkownik', true);
            const action = interaction.options.getString('akcja', true);
            const type = interaction.options.getString('typ', true);
            const amount = interaction.options.getInteger('ilosc', true);

            if (targetUser.bot) {
                const botEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#ff000d')
                    .setDescription(formatMessageTree(messages.errors.botTarget, { emojiNo: EMOJI_NO }));
                return interaction.editReply({ embeds: [botEmbed] });
            }

            const guildId = interaction.guild.id;
            const row = await db.queryOne(
                'SELECT level, exp, total_xp, messages_count FROM guild_user_levels WHERE guildId = ? AND userId = ?',
                [guildId, targetUser.id]
            );

            const currentLevel = Math.max(0, toInt(row?.level, 0));
            const currentExp = Math.max(0, toInt(row?.exp, 0));
            const currentTotalXp = Math.max(0, toInt(row?.total_xp, 0));
            const currentMessages = Math.max(0, toInt(row?.messages_count, 0));

            let nextLevel = currentLevel;
            let nextExp = currentExp;
            let nextTotalXp = currentTotalXp;

            const signedAmount = action === 'add' ? amount : -amount;

            if (type === 'xp') {
                nextTotalXp = Math.max(0, currentTotalXp + signedAmount);
                const normalized = toLevelFromTotalXp(nextTotalXp);
                nextLevel = normalized.level;
                nextExp = normalized.exp;
            } else {
                nextLevel = Math.max(0, currentLevel + signedAmount);
                const maxExpForLevel = Math.max(0, getExpForNextLevel(nextLevel) - 1);
                nextExp = Math.min(Math.max(0, currentExp), maxExpForLevel);
                nextTotalXp = toTotalXpFromLevel(nextLevel, nextExp);
            }

            if (row) {
                await db.execute(
                    'UPDATE guild_user_levels SET level = ?, exp = ?, total_xp = ? WHERE guildId = ? AND userId = ?',
                    [nextLevel, nextExp, nextTotalXp, guildId, targetUser.id]
                );
            } else {
                await db.execute(
                    'INSERT INTO guild_user_levels (guildId, userId, level, exp, total_xp, messages_count, last_message_at) VALUES (?, ?, ?, ?, ?, ?, 0)',
                    [guildId, targetUser.id, nextLevel, nextExp, nextTotalXp, currentMessages]
                );
            }

            const diffLevel = nextLevel - currentLevel;
            const diffXp = nextTotalXp - currentTotalXp;
            const signLevel = diffLevel >= 0 ? '+' : '';
            const signXp = diffXp >= 0 ? '+' : '';

            const successEmbed = new EmbedBuilder()
                .setColor(bot.config.successColor || '#10b981')
                .setDescription(formatMessageTree(messages.success.updated, {
                    emojiYes: EMOJI_YES,
                    targetUser: targetUser.toString(),
                    currentLevel,
                    nextLevel,
                    signLevel,
                    diffLevel,
                    currentExp,
                    nextExp,
                    currentTotalXp: currentTotalXp.toLocaleString('pl-PL'),
                    nextTotalXp: nextTotalXp.toLocaleString('pl-PL'),
                    signXp,
                    diffXp: diffXp.toLocaleString('pl-PL'),
                }));

            return interaction.editReply({ embeds: [successEmbed] });
        } catch (error) {
            console.error('Blad w komendzie /ustaw poziom-xp:', error);
            return interaction.editReply({
                content: messages.errors.updateFailed,
            });
        }
    },
};
