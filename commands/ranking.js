const {
    SlashCommandBuilder,
    AttachmentBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');
const { createCanvas, loadImage } = require('canvas');
const db = require('../utils/mysql');
const { getGuildLevelSettings } = require('../utils/levelSystem');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');

const CATEGORY_DEFAULTS = {
    exp: {
        title: 'Ranking EXP',
        subtitle: 'Najwyzsze poziomy i doswiadczenie',
        metricLabel: 'EXP',
        accent: '#8b5cf6',
        fetch: async (limit) => {
            const rows = await db.query(
                `SELECT userId, level, exp
                 FROM user_levels
                 ORDER BY level DESC, exp DESC
                 LIMIT ?`,
                [limit],
            );

            return (rows || []).map((row) => ({
                userId: String(row.userId),
                level: Number(row.level || 0),
                value: Number(row.exp || 0),
                secondary: `Poziom ${Number(row.level || 0)}`,
                metric: `${Number(row.exp || 0).toLocaleString('pl-PL')} EXP`,
            }));
        },
    },
    partnerships: {
        title: 'Ranking Partnerstw',
        subtitle: 'Najaktywniejsi realizatorzy partnerstw',
        metricLabel: 'partnerstw',
        accent: '#22c55e',
        fetch: async (limit) => {
            const rows = await db.query(
                `SELECT userId, COUNT(*) AS totalCount, MAX(timestamp) AS lastTimestamp
                 FROM partnerships
                 GROUP BY userId
                 ORDER BY totalCount DESC, lastTimestamp DESC
                 LIMIT ?`,
                [limit],
            );

            return (rows || []).map((row) => ({
                userId: String(row.userId),
                value: Number(row.totalCount || 0),
                secondary: 'Partnerstwa',
                metric: `${Number(row.totalCount || 0).toLocaleString('pl-PL')} partnerstw`,
            }));
        },
    },
    voters: {
        title: 'Ranking Glosujacych',
        subtitle: 'Uzytkownicy z najwieksza liczba oddanych glosow',
        metricLabel: 'glosow',
        accent: '#f59e0b',
        fetch: async (limit) => {
            const rows = await db.query(
                `SELECT user_id AS userId, COUNT(*) AS totalCount, MAX(voted_at) AS lastTimestamp
                 FROM user_votes
                 GROUP BY userId
                 ORDER BY totalCount DESC, lastTimestamp DESC
                 LIMIT ?`,
                [limit],
            );

            return (rows || []).map((row) => ({
                userId: String(row.userId),
                value: Number(row.totalCount || 0),
                secondary: 'Glosowania',
                metric: `${Number(row.totalCount || 0).toLocaleString('pl-PL')} glosow`,
            }));
        },
    },
    badges: {
        title: 'Ranking Odznak',
        subtitle: 'Najwieksi kolekcjonerzy odznak',
        metricLabel: 'odznak',
        accent: '#06b6d4',
        fetch: async (limit) => {
            const rows = await db.query(
                `SELECT userId, COUNT(DISTINCT badgeId) AS totalCount
                 FROM user_badges
                 GROUP BY userId
                 ORDER BY totalCount DESC
                 LIMIT ?`,
                [limit],
            );

            return (rows || []).map((row) => ({
                userId: String(row.userId),
                value: Number(row.totalCount || 0),
                secondary: 'Odznaki',
                metric: `${Number(row.totalCount || 0).toLocaleString('pl-PL')} unikalnych odznak`,
            }));
        },
    },
};

const DEFAULTS = {
    categories: CATEGORY_DEFAULTS,
    buttons: {
        exp: 'EXP',
        partnerships: 'Partnerstwa',
        voters: 'Glosujacy',
        badges: 'Odznaki',
        guildLevels: 'Levele serwera',
    },
    messages: {
        noData: 'Brak danych do wyswietlenia w tym rankingu.',
        error: 'Wystapil blad podczas generowania rankingu.',
    },
    guildLevels: {
        title: 'Ranking Leveli Serwera',
        subtitle: 'Top poziomow z {{guildName}}',
        metricLabel: 'XP',
        accent: '#4ade80',
    },
};

function clamp(num, min, max) {
    return Math.max(min, Math.min(max, num));
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
    const r = clamp(radius, 0, Math.min(width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function createFont(size, weight = 700) {
    return `${weight} ${size}px Arial`;
}

function truncate(text, maxLength) {
    const value = String(text || '');
    return value.length > maxLength ? `${value.slice(0, maxLength - 1)}...` : value;
}

function sanitizeUsername(username) {
    const normalized = String(username || '')
        .normalize('NFKC')
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
        .trim();

    return normalized || 'uzytkownik';
}

async function resolveUsers(bot, entries) {
    return Promise.all(
        entries.map(async (entry) => {
            try {
                const user = await bot.users.fetch(entry.userId);
                return {
                    ...entry,
                    displayName: sanitizeUsername(user.username || `uzytkownik_${entry.userId}`),
                    avatarUrl: user.displayAvatarURL({ extension: 'png', size: 256 }),
                };
            } catch {
                return {
                    ...entry,
                    displayName: `Nieznany ${entry.userId}`,
                    avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
                };
            }
        }),
    );
}

async function renderRankingCard(bot, categoryKey, entries, categoryConfig = CATEGORY_DEFAULTS) {
    const category = categoryConfig[categoryKey] || categoryConfig.exp;
    const data = await resolveUsers(bot, entries);

    const width = 1280;
    const height = 840;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const bgGradient = ctx.createLinearGradient(0, 0, width, height);
    bgGradient.addColorStop(0, '#090b12');
    bgGradient.addColorStop(0.45, '#111628');
    bgGradient.addColorStop(1, '#090b12');
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = 0.35;
    const orbGradient = ctx.createRadialGradient(250, 140, 20, 250, 140, 280);
    orbGradient.addColorStop(0, category.accent);
    orbGradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orbGradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.18;
    const orbGradientTwo = ctx.createRadialGradient(1070, 90, 20, 1070, 90, 240);
    orbGradientTwo.addColorStop(0, '#60a5fa');
    orbGradientTwo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orbGradientTwo;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let y = 0; y < height; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.font = createFont(50, 800);
    ctx.textAlign = 'left';
    ctx.fillText('PTASZUNIO', 42, 76);

    ctx.font = createFont(24, 600);
    ctx.fillStyle = 'rgba(255,255,255,0.74)';
    ctx.fillText(category.subtitle, 42, 118);

    const badgeText = category.title.toUpperCase();
    ctx.font = createFont(24, 800);
    const badgeWidth = Math.ceil(ctx.measureText(badgeText).width + 34);
    drawRoundedRect(ctx, width - badgeWidth - 42, 34, badgeWidth, 44, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, width - badgeWidth / 2 - 42, 63);

    const startY = 154;
    const rowHeight = 56;
    const rowGap = 12;
    const leftPad = 42;
    const rowWidth = width - leftPad * 2;

    for (let i = 0; i < Math.min(10, data.length); i += 1) {
        const entry = data[i];
        const y = startY + i * (rowHeight + rowGap);

        drawRoundedRect(ctx, leftPad, y, rowWidth, rowHeight, 14);
        ctx.fillStyle = i === 0 ? 'rgba(139,92,246,0.24)' : 'rgba(255,255,255,0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.stroke();

        drawRoundedRect(ctx, leftPad + 10, y + 8, 58, rowHeight - 16, 10);
        ctx.fillStyle =
            i === 0 ? 'rgba(250,204,21,0.92)' : i === 1 ? 'rgba(226,232,240,0.9)' : i === 2 ? 'rgba(251,146,60,0.88)' : 'rgba(255,255,255,0.14)';
        ctx.fill();

        ctx.fillStyle = i < 3 ? '#111827' : '#ffffff';
        ctx.font = createFont(22, 800);
        ctx.textAlign = 'center';
        ctx.fillText(String(i + 1).padStart(2, '0'), leftPad + 39, y + 36);

        try {
            const avatar = await loadImage(entry.avatarUrl);
            ctx.save();
            ctx.beginPath();
            ctx.arc(leftPad + 104, y + 28, 18, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(avatar, leftPad + 86, y + 10, 36, 36);
            ctx.restore();
        } catch {
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            ctx.beginPath();
            ctx.arc(leftPad + 104, y + 28, 18, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = createFont(20, 700);
        ctx.fillText(truncate(`@${entry.displayName}`, 32), leftPad + 136, y + 28);

        ctx.font = createFont(17, 600);
        ctx.fillStyle = 'rgba(255,255,255,0.62)';
        ctx.fillText(entry.secondary || category.metricLabel, leftPad + 136, y + 48);

        ctx.textAlign = 'right';
        ctx.font = createFont(18, 800);
        ctx.fillStyle = category.accent;
        ctx.fillText(entry.metric, width - leftPad - 16, y + 35);
    }

    return canvas.toBuffer('image/png');
}

async function fetchGuildLevelsEntries(guildId, limit = 10) {
    const rows = await db.query(
        `SELECT userId, level, exp, total_xp
         FROM guild_user_levels
         WHERE guildId = ?
         ORDER BY total_xp DESC, level DESC, exp DESC
         LIMIT ?`,
        [guildId, limit],
    );

    return (rows || []).map((row) => ({
        userId: String(row.userId),
        level: Number(row.level || 0),
        value: Number(row.total_xp || 0),
        secondary: `Poziom ${Number(row.level || 0)}`,
        metric: `${Number(row.total_xp || 0).toLocaleString('pl-PL')} XP`,
    }));
}

function getCategoryMeta(categoryKey, guildName = '') {
    return getCategoryMetaWithConfig(categoryKey, guildName, DEFAULTS);
}

function getCategoryMetaWithConfig(categoryKey, guildName = '', messages = DEFAULTS) {
    if (categoryKey === 'guild_levels') {
        const safeGuildName = truncate(guildName || 'tego serwera', 28);
        return {
            title: messages.guildLevels.title,
            subtitle: formatMessageTree(messages.guildLevels.subtitle, { guildName: safeGuildName }),
            metricLabel: messages.guildLevels.metricLabel,
            accent: messages.guildLevels.accent,
        };
    }

    return messages.categories[categoryKey] || messages.categories.exp;
}

function buildButtons(activeCategory, messages, options = {}) {
    const { includeGuildLevels = false } = options;
    const row = new ActionRowBuilder();
    const buttons = [
        ['exp', messages.buttons.exp],
        ['partnerships', messages.buttons.partnerships],
        ['voters', messages.buttons.voters],
        ['badges', messages.buttons.badges],
    ];
    if (includeGuildLevels) {
        buttons.push(['guild_levels', messages.buttons.guildLevels]);
    }

    buttons.forEach(([key, label]) => {
        row.addComponents(
            new ButtonBuilder()
                .setCustomId(`ranking:${key}`)
                .setLabel(label)
                .setStyle(key === activeCategory ? ButtonStyle.Primary : ButtonStyle.Secondary)
                .setDisabled(key === activeCategory),
        );
    });

    return row;
}

async function fetchCategoryEntries(categoryKey, limit = 10, context = {}) {
    if (categoryKey === 'guild_levels') {
        if (!context.guildId) return [];
        return fetchGuildLevelsEntries(context.guildId, limit);
    }

    const category = CATEGORY_DEFAULTS[categoryKey] || CATEGORY_DEFAULTS.exp;
    return category.fetch(limit);
}

module.exports = {
    usage: '/ranking [kategoria]',
    examples: ['/ranking', '/ranking kategoria:partnerstwa'],
    detailedDescription: 'Pokazuje globalny ranking Ptaszunio jako obrazek canvas z mozliwoscia przelaczania kategorii.',
    data: new SlashCommandBuilder()
        .setName('ranking')
        .setDescription('Pokazuje globalny ranking Ptaszunio w formie obrazka.')
        .addStringOption((option) =>
            option
                .setName('kategoria')
                .setDescription('Ktory ranking chcesz otworzyc')
                .setRequired(false)
                .addChoices(
                    { name: 'EXP', value: 'exp' },
                    { name: 'Partnerstwa', value: 'partnerships' },
                    { name: 'Glosujacy', value: 'voters' },
                    { name: 'Odznaki', value: 'badges' },
                ),
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'ranking', DEFAULTS);
        const initialCategory = interaction.options.getString('kategoria') || 'exp';
        await interaction.deferReply();

        try {
            const guildId = interaction.guild?.id || null;
            const guildLevelSettings = guildId ? await getGuildLevelSettings(guildId) : null;
            const includeGuildLevels = !!guildLevelSettings?.enabled;
            const safeInitialCategory = initialCategory === 'guild_levels' && !includeGuildLevels ? 'exp' : initialCategory;
            const fetchContext = {
                guildId,
                guildName: interaction.guild?.name || '',
            };

            const initialEntries = await fetchCategoryEntries(safeInitialCategory, 10, fetchContext);
            if (!initialEntries.length) {
                return interaction.editReply({
                    content: messages.messages.noData,
                });
            }

            if (safeInitialCategory === 'guild_levels') {
                messages.categories.guild_levels = getCategoryMetaWithConfig('guild_levels', fetchContext.guildName, messages);
            }

            const initialBuffer = await renderRankingCard(interaction.client, safeInitialCategory, initialEntries, messages.categories);
            const initialAttachment = new AttachmentBuilder(initialBuffer, {
                name: `ranking-${safeInitialCategory}.png`,
            });

            let currentCategory = safeInitialCategory;
            let currentRow = buildButtons(currentCategory, messages, { includeGuildLevels });

            await interaction.editReply({
                files: [initialAttachment],
                components: [currentRow],
            });

            const message = await interaction.fetchReply();
            const collector = message.createMessageComponentCollector({
                filter: (componentInteraction) =>
                    componentInteraction.user.id === interaction.user.id &&
                    componentInteraction.customId.startsWith('ranking:'),
                time: 60_000,
            });

            collector.on('collect', async (componentInteraction) => {
                const nextCategory = componentInteraction.customId.split(':')[1] || 'exp';
                await componentInteraction.deferUpdate();
                const safeNextCategory = nextCategory === 'guild_levels' && !includeGuildLevels ? 'exp' : nextCategory;
                if (safeNextCategory === 'guild_levels') {
                    messages.categories.guild_levels = getCategoryMetaWithConfig('guild_levels', fetchContext.guildName, messages);
                }

                const entries = await fetchCategoryEntries(safeNextCategory, 10, fetchContext);
                if (!entries.length) {
                    currentCategory = safeNextCategory;
                    currentRow = buildButtons(currentCategory, messages, { includeGuildLevels });
                    await interaction.editReply({
                        content: messages.messages.noData,
                        components: [currentRow],
                        files: [],
                    });
                    return;
                }

                const buffer = await renderRankingCard(interaction.client, safeNextCategory, entries, messages.categories);
                currentCategory = safeNextCategory;
                currentRow = buildButtons(currentCategory, messages, { includeGuildLevels });

                await interaction.editReply({
                    content: null,
                    files: [new AttachmentBuilder(buffer, { name: `ranking-${safeNextCategory}.png` })],
                    components: [currentRow],
                });
            });

            collector.on('end', async () => {
                try {
                    currentRow.components.forEach((button) => button.setDisabled(true));
                    await interaction.editReply({ components: [currentRow] });
                } catch {}
            });
        } catch (error) {
            console.error('Blad w komendzie /ranking:', error);
            await interaction.editReply({
                content: messages.messages.error,
            });
        }
    },
};
