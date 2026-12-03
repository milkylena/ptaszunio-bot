const { PermissionsBitField, ContainerBuilder, MediaGalleryBuilder } = require('discord.js');
const { buildCompV2Components } = require('../utils/compv2syntax');
const db = require('../utils/mysql');

module.exports = {
    name: 'guildMemberUpdate',
    once: false,
    async execute(oldMember, newMember, bot) {
        const hadBoostBefore = oldMember.premiumSince !== null;
        const hasBoostNow = newMember.premiumSince !== null;

        if (hadBoostBefore || !hasBoostNow) return;

        const guildId = newMember.guild.id;
        const guildHasPremium = !!await db.prepare('SELECT guildId FROM premium WHERE guildId = ?').get(guildId);

        try {
            const settings = await db.prepare('SELECT boostChannel, boostMessage FROM guilds WHERE guildId = ?').get(guildId);

            if (!settings?.boostChannel || !settings?.boostMessage) {
                bot.logger.debug(`[BOOST] Brak ustawionego kanału lub wiadomości boostów dla gildii ${guildId}`);
                return;
            }

            const channel = newMember.guild.channels.cache.get(settings.boostChannel);
            if (!channel) {
                bot.logger.error(`[BOOST] Kanał boostów ${settings.boostChannel} nie istnieje dla gildii ${guildId}`);
                return;
            }

            const requiredPermissions = [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.EmbedLinks,
            ];
            const botPermissions = channel.permissionsFor(newMember.guild.members.me);
            const missingPermissions = requiredPermissions.filter((perm) => !botPermissions.has(perm));
            if (missingPermissions.length > 0) {
                const permissionNames = missingPermissions.map((perm) =>
                    Object.keys(PermissionsBitField.Flags).find((key) => PermissionsBitField.Flags[key] === perm) || perm,
                );
                bot.logger.warn(`[BOOST] Brak uprawnień w kanale ${channel.id}: ${permissionNames.join(', ')}`);
                return;
            }

            const variables = [
                { from: /{{user}}/gi, to: `<@${newMember.id}>`, in: 'textDisplays' },
                { from: /{{user\.display_name}}/gi, to: newMember.user.displayName, in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{user\.avatar}}/gi, to: newMember.user.displayAvatarURL({ size: 1024 }), in: ['url', 'textDisplays'] },
                { from: /{{user\.avatar:static}}/gi, to: newMember.user.displayAvatarURL({ size: 1024, forceStatic: true }), in: ['url', 'textDisplays'] },
                { from: /{{user\.name}}/gi, to: newMember.user.username, in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{user\.id}}/gi, to: newMember.user.id, in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'] },
                { from: /{{server}}/gi, to: newMember.guild.name },
                { from: /{{server\.id}}/gi, to: guildId, in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'] },
                { from: /{{server\.icon}}/gi, to: newMember.guild.iconURL({ size: 1024 }), in: 'url' },
                { from: /{{boost_level}}/gi, to: (newMember.guild.premiumTier || 0).toString(), in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{boost_count}}/gi, to: newMember.guild.premiumSubscriptionCount?.toString() || '0', in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{boost_type}}/gi, to: 'start', in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{boost_action}}/gi, to: 'zboostował', in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>`, in: 'textDisplays' },
            ];

            let components;
            try {
                components = buildCompV2Components(settings.boostMessage, variables);
            } catch (error) {
                bot.logger.error(`[BOOST] Błąd analizy składni CompV2 dla gildii ${guildId}:`, error);
                return;
            }

            if (bot.config.embedImage && !guildHasPremium) {
                const imageComponent = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                if (components.at(-1) instanceof ContainerBuilder) {
                    components.at(-1).addMediaGalleryComponents(imageComponent);
                } else {
                    components.push(imageComponent);
                }
            }

            await channel.send({
                flags: ['IsComponentsV2'],
                components,
            });

            bot.logger.info(`[BOOST] Wysłano wiadomość boosta dla ${newMember.user.tag} w kanale ${channel.id} na gildii ${guildId}`);
        } catch (error) {
            bot.logger.error(`[BOOST] Błąd w obsłudze guildMemberBoost: ${error.message}`, error.stack);
        }
    },
};
