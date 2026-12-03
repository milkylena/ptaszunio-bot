const instance = require('../config/instance');
const { GuildMember, ContainerBuilder, ChannelType, OverwriteType, ButtonStyle } = require('discord.js');
const builders = require('@discordjs/builders');
const { createCompV2OnSyntax } = require('../utils/compv2syntax');
const { request } = require('undici');
const db = require('../utils/mysql');

async function fetchGuildSnapshot(bot, guildId) {
    if (!guildId) return null;

    const localGuild = bot.guilds.cache.get(guildId);
    if (localGuild) {
        return {
            id: localGuild.id,
            name: localGuild.name,
            memberCount: localGuild.memberCount || 0,
            premiumSubscriptionCount: localGuild.premiumSubscriptionCount || 0,
            icon: localGuild.iconURL() || null,
            createdAt: localGuild.createdAt || null,
        };
    }

    if (typeof bot.shard?.broadcastEval !== 'function') {
        return null;
    }

    try {
        const results = await bot.shard.broadcastEval(
            (client, context) => {
                const guild = client.guilds.cache.get(context.guildId);
                if (!guild) return null;

                return {
                    id: guild.id,
                    name: guild.name,
                    memberCount: guild.memberCount || 0,
                    premiumSubscriptionCount: guild.premiumSubscriptionCount || 0,
                    icon: guild.iconURL() || null,
                    createdAt: guild.createdAt ? guild.createdAt.toISOString() : null,
                };
            },
            { context: { guildId } },
        );

        const snapshot = Array.isArray(results) ? results.find(Boolean) : null;
        if (!snapshot) return null;

        return {
            ...snapshot,
            createdAt: snapshot.createdAt ? new Date(snapshot.createdAt) : null,
        };
    } catch {
        return null;
    }
}

const botGuildCountCache = new Map();
const BOT_GUILD_COUNT_CACHE_TTL = 5 * 60 * 1000;

module.exports = {
    async run(interaction, bot, ...args) {
        const type = args[0];
        const id = args[1];
        bot.logger.info(`[REKLAMY] Ktoś użył przycisku typu: ${type} o id: ${id}`);
        let container;
        if (type === 'server') {
            const ad = await db.queryOne(
                'SELECT ads.*, premium.guildId IS NOT NULL AS is_premium FROM ads LEFT JOIN premium ON ads.id = premium.guildId WHERE ads.id = ?',
                [id],
            );
            if (!ad) return interaction.reply({ content: 'Nie znaleziono reklamy serwera.', flags: ['Ephemeral'] });
            const guild = await fetchGuildSnapshot(bot, ad.id);
            const guildData = await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [ad.id]);
            if (!guild && !guildData)
                return interaction.reply({ content: 'Nie znaleziono serwera na liście bota.', flags: ['Ephemeral'] });

            const guildName = guild?.name || guildData?.name || ad.name || ad.id;
            const guildMembers = guild?.memberCount || guildData?.memberCount || 0;
            const guildBoosts = guild?.premiumSubscriptionCount || guildData?.premiumSubscriptionCount || 0;
            const guildIcon = guild?.icon || guildData?.icon || interaction.client.user.displayAvatarURL();
            const premiumStatus = !!ad.is_premium;
            const content = premiumStatus
                ? (ad.content || '')
                      .replace(/{servername}/g, guildName)
                      .replace(/{members}/g, String(guildMembers))
                      .replace(/{boosts}/g, String(guildBoosts))
                      .replace(/{premium}/g, '⭐')
                : ad.content;
            const link = ad.customLink || (guildData && guildData.invite) || '';
            container = new ContainerBuilder()
                .addSectionComponents((section) =>
                    section
                        .setThumbnailAccessory((thumbnail) => thumbnail.setURL(guildIcon))
                        .addTextDisplayComponents(
                            (text) => text.setContent(`# Serwer *${guildName}*`),
                            (text) =>
                                text.setContent(
                                    `${premiumStatus ? '-# **Reklama Premium** \\⭐\n' : ''}` +
                                        `-# > <:membersblue:1378689365949022349> Ilość osób: \`${guildMembers}\`\n` +
                                        `-# > <:bumpblue:1378688393571074119> Ilość boostów: \`${guildBoosts}\`\n` +
                                        `-# > <:bumpblue:1378688393571074119> Ilość głosów: \`${ad.total_votes || 0}\``,
                                ),
                        ),
                )
                .addMediaGalleryComponents((gallery) =>
                    gallery.addItems((media) => media.setURL(bot.config.embedImage)),
                )
                .addTextDisplayComponents((text) => text.setContent(content))
                .addSeparatorComponents((sep) => sep.setSpacing(2))
                .addSectionComponents((section) =>
                    section
                        .setButtonAccessory((btn) =>
                            btn.setLabel('Dołącz na serwer').setStyle(ButtonStyle.Link).setURL(link),
                        )
                        .addTextDisplayComponents((text) => text.setContent('Serwer Cię zachęcił do dołączenia?')),
                )
                .addSectionComponents((section) =>
                    section
                        .setButtonAccessory((btn) =>
                            btn
                                .setLabel('Zobacz stronę')
                                .setStyle(ButtonStyle.Link)
                                .setURL(`${instance.siteUrl}/server/${ad.id}`),
                        )
                        .addTextDisplayComponents((text) => text.setContent('Zobacz stronę serwera!')),
                );
            if (premiumStatus && ad.color) {
                container.setAccentColor(parseInt(ad.color, 16));
            } else {
                container.setAccentColor(0x376bad);
            }
        } else if (type === 'bot') {
            const ad = await db.queryOne(
                'SELECT ads_bot.*, premium.guildId IS NOT NULL AS is_premium FROM ads_bot LEFT JOIN premium ON ads_bot.id = premium.guildId WHERE ads_bot.clientId = ?',
                [id],
            );
            if (!ad) return interaction.reply({ content: 'Nie znaleziono reklamy bota.', flags: ['Ephemeral'] });
            let botUser;
            try {
                botUser = await bot.users.fetch(ad.clientId);
            } catch (err) {
                return interaction.reply({ content: 'Nie znaleziono użytkownika bota.', flags: ['Ephemeral'] });
            }
            const premiumStatus = !!ad.is_premium;
            const content = premiumStatus
                ? (ad.content || '')
                      .replace(/{servername}/g, '')
                      .replace(/{members}/g, '')
                      .replace(/{boosts}/g, '')
                      .replace(/{premium}/g, '⭐')
                : ad.content;
            const link = ad.customLink || ad.invite || '';
            let imageUrl = bot.config.embedImage;
            if (premiumStatus && ad.image) {
                try {
                    new URL(ad.image);
                    imageUrl = ad.image;
                } catch {}
            }

            let guildCount = null;
            const cacheKey = ad.clientId;
            const now = Date.now();
            if (botGuildCountCache.has(cacheKey)) {
                const { value, expires } = botGuildCountCache.get(cacheKey);
                if (expires > now) {
                    guildCount = value;
                } else {
                    botGuildCountCache.delete(cacheKey);
                }
            }
            if (guildCount === null) {
                try {
                    const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
                    const response = await fetch('https://api.pawelb.link/api/bot', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ bot_id: ad.clientId }),
                    });
                    const stats = await response.json();
                    if (typeof stats.guild_count === 'number') {
                        guildCount = stats.guild_count;
                        botGuildCountCache.set(cacheKey, {
                            value: guildCount,
                            expires: now + BOT_GUILD_COUNT_CACHE_TTL,
                        });
                    }
                } catch {}
            }

            container = new ContainerBuilder()
                .addSectionComponents((section) =>
                    section
                        .setThumbnailAccessory((thumbnail) => thumbnail.setURL(botUser.displayAvatarURL()))
                        .addTextDisplayComponents(
                            (text) => text.setContent(`# Bot *${botUser.username}*`),
                            (text) =>
                                text.setContent(
                                    `${premiumStatus ? '-# **Reklama Premium** \\⭐\n' : ''}` +
                                        `-# > <:membersblue:1378689365949022349> Serwery Bota: \`${guildCount}\`\n` +
                                        `-# > <:bumpblue:1378688393571074119> Ilość głosów: \`${ad.total_votes || 0}\``,
                                ),
                        ),
                )
                .addMediaGalleryComponents((gallery) => gallery.addItems((media) => media.setURL(imageUrl)))
                .addTextDisplayComponents((text) => {
                    const maxLength = 2000;
                    const truncatedContent =
                        content && content.length > maxLength ? content.substring(0, maxLength - 3) + '...' : content;
                    text.setContent(truncatedContent || '*Treść reklamy*');
                })
                .addSeparatorComponents((sep) => sep.setSpacing(2))
                .addSectionComponents((section) =>
                    section
                        .setButtonAccessory((btn) => btn.setLabel('Dodaj bota').setStyle(ButtonStyle.Link).setURL(link))
                        .addTextDisplayComponents((text) =>
                            text.setContent('Bot Cię zachęcił do dodania na Twój serwer?'),
                        ),
                );
            if (premiumStatus && ad.color) {
                container.setAccentColor(parseInt(ad.color, 16));
            } else {
                container.setAccentColor(0x376bad);
            }
        } else {
            return interaction.reply({ content: 'Nieprawidłowy typ reklamy.', flags: ['Ephemeral'] });
        }
        return interaction.reply({
            flags: ['IsComponentsV2', 'Ephemeral'],
            components: [container],
        });
    },
};
