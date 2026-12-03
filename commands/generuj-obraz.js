const instance = require('../config/instance');
const crypto = require('crypto');
const { SlashCommandBuilder, EmbedBuilder, InteractionContextType } = require('discord.js');
const db = require('../utils/mysql');

const IMAGE_MODELS = {
    rsnlabs: 'cyfrowa ilustracja wysokiej jakości',
    flux: 'nowoczesna ilustracja w modelu flux',
    anime: 'anime style, detailed anime illustration',
    disney: 'disney pixar style, cinematic lighting',
    cartoon: 'cartoon style, clean outlines',
    photography: 'realistic photography, detailed lighting',
    icon: 'minimal icon design, centered composition',
};

function createEmbed(bot, { color, author, description, image = null, footer = null }) {
    const embed = new EmbedBuilder()
        .setColor(color || bot.config.mainColor || '#904ebf')
        .setDescription(String(description || '').trim() || 'Brak treści.');

    if (author?.name) {
        const authorData = { name: author.name };
        if (author.iconURL) authorData.iconURL = author.iconURL;
        if (author.url) authorData.url = author.url;
        embed.setAuthor(authorData);
    }

    if (footer?.text) {
        embed.setFooter(footer);
    }

    if (image) {
        embed.setImage(image);
    }

    return embed;
}

function createSuccessEmbed(bot, description, imageUrl, footerText) {
    return createEmbed(bot, {
        color: bot.config.mainColor,
        author: {
            name: 'Generowanie obrazu',
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description,
        image: imageUrl,
        footer: footerText ? { text: footerText } : null,
    });
}

function createErrorEmbed(bot, description) {
    return createEmbed(bot, {
        color: bot.config.errorColor,
        author: {
            name: 'Wystąpił błąd',
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description,
    });
}

async function guildHasPremium(guildId) {
    if (!guildId) return false;
    const row = await db.queryOne(
        'SELECT guildId FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
        [guildId, Date.now()],
    );
    return Boolean(row?.guildId);
}

const cooldowns = new Map();

function checkCooldown(key, ms) {
    const now = Date.now();
    const until = cooldowns.get(key) || 0;
    if (until > now) {
        return Math.ceil((until - now) / 1000);
    }

    cooldowns.set(key, now + ms);
    return 0;
}

function buildImageUrl(prompt, model) {
    const styleHint = IMAGE_MODELS[model] || IMAGE_MODELS.flux;
    const fullPrompt = `${prompt}, ${styleHint}`;
    const params = new URLSearchParams({
        width: '1024',
        height: '1024',
        model: 'flux',
        nologo: 'true',
        enhance: 'true',
        seed: String(crypto.randomInt(1, 2 ** 31 - 1)),
    });

    return `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}?${params.toString()}`;
}

module.exports = {
    usage: '/generuj-obraz',
    examples: ['/generuj-obraz prompt: cyberpunk city model: anime'],
    detailedDescription: 'Generuje obraz na serwerach z aktywnym premium.',
    data: new SlashCommandBuilder()
        .setName('generuj-obraz')
        .setDescription('Generuje obraz na podstawie promptu. Dostępne tylko na serwerach premium.')
        .setContexts(InteractionContextType.Guild)
        .setDMPermission(false)
        .addStringOption((option) =>
            option.setName('prompt').setDescription('Opis obrazu do wygenerowania.').setRequired(true).setMaxLength(1000),
        )
        .addStringOption((option) =>
            option
                .setName('model')
                .setDescription('Wybierz styl generowania obrazu.')
                .setRequired(true)
                .addChoices(
                    { name: 'Rsn Labs', value: 'rsnlabs' },
                    { name: 'Flux', value: 'flux' },
                    { name: 'Anime', value: 'anime' },
                    { name: 'Disney', value: 'disney' },
                    { name: 'Cartoon', value: 'cartoon' },
                    { name: 'Photography', value: 'photography' },
                    { name: 'Icon', value: 'icon' },
                ),
        ),
    premium: true,
    async run(interaction, bot) {
        if (!interaction.guildId) {
            return interaction.reply({
                embeds: [createErrorEmbed(bot, 'Ta komenda działa tylko na serwerach.')],
                ephemeral: true,
            });
        }

        const hasPremium = await guildHasPremium(interaction.guildId);
        if (!hasPremium) {
            return interaction.reply({
                embeds: [createErrorEmbed(bot, 'Ta funkcja wymaga aktywnego statusu Premium na tym serwerze.')],
                ephemeral: true,
            });
        }

        const cooldownSeconds = checkCooldown(`generuj-obraz:${interaction.user.id}`, 2 * 60 * 1000);
        if (cooldownSeconds > 0) {
            return interaction.reply({
                embeds: [createErrorEmbed(bot, `Poczekaj jeszcze ${cooldownSeconds}s przed kolejnym generowaniem obrazu.`)],
                ephemeral: true,
            });
        }

        await interaction.deferReply();

        const prompt = interaction.options.getString('prompt', true).trim();
        const model = interaction.options.getString('model', true);

        try {
            const imageUrl = buildImageUrl(prompt, model);
            const embed = createSuccessEmbed(
                bot,
                `Wygenerowano obraz dla promptu:\n> ${prompt}`,
                imageUrl,
            );

            await interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error('[generuj-obraz] Błąd:', error);
            await interaction.editReply({
                embeds: [createErrorEmbed(bot, 'Wystąpił błąd podczas generowania obrazu. Spróbuj ponownie później.')],
            });
        }
    },
};
