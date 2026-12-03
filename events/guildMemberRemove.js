const instance = require('../config/instance');
const {
    PermissionsBitField,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    MediaGalleryBuilder,
    ActionRowBuilder,
} = require('discord.js');
const { buildCompV2Components } = require('../utils/compv2syntax');
const db = require('../utils/mysql');
const logsHandler = require('./logsHandler');

module.exports = {
    name: 'guildMemberRemove',
    once: false,
    async execute(member, bot) {

                if (member.guild.id === instance.supportGuildId) {
                    try {
                        const { revokeBadge } = require('../utils/badges');
                        const hasBadge = await db.queryOne('SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ?', [member.user.id, 'support_member']);
                        if (hasBadge) {
                            await revokeBadge(member.user.id, 'support_member');
                            bot.logger.info(`[BADGE] Usunięto odznakę support_member użytkownikowi ${member.user.tag} (${member.user.id}) po opuszczeniu serwera supportu.`);
                        }
                    } catch (err) {
                        bot.logger.error(`[BADGE] Błąd przy usuwaniu odznaki support_member: ${err.message}`);
                    }
                }
        logsHandler.execute(
            {
                guildId: member.guild.id,
                type: 'member_leave',
                user: member.user,
            },
            bot,
        );
        const guildHasPremium = !!(await db
            .prepare('SELECT guildId FROM premium WHERE guildId = ?')
            .get(member.guild.id));

        try {
            if (member.user.bot) {
                bot.logger.debug(`[GOODBYE] Pominięto opuszczenie bota ${member.user.tag}`);
                return;
            }

            const settings = await bot.db
                .prepare('SELECT goodbyeChannel, goodbyeMessage, goodbyeColor FROM guilds WHERE guildId = ?')
                .get(member.guild.id);
            if (!settings || !settings.goodbyeChannel || !settings.goodbyeMessage) {
                bot.logger.debug(
                    `[GOODBYE] Brak ustawionego kanału lub wiadomości pożegnań dla gildii ${member.guild.id}`,
                );
                return;
            }

            const channel = member.guild.channels.cache.get(settings.goodbyeChannel);
            if (!channel) {
                bot.logger.error(
                    `[GOODBYE] Kanał pożegnań ${settings.goodbyeChannel} nie istnieje dla gildii ${member.guild.id}`,
                );
                return;
            }

            const requiredPermissions = [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.EmbedLinks,
            ];
            const botPermissions = channel.permissionsFor(member.guild.members.me);
            const missingPermissions = requiredPermissions.filter((perm) => !botPermissions.has(perm));
            if (missingPermissions.length > 0) {
                const permissionNames = missingPermissions.map(
                    (perm) =>
                        Object.keys(PermissionsBitField.Flags).find((key) => PermissionsBitField.Flags[key] === perm) ||
                        perm,
                );
                bot.logger.warn(`[GOODBYE] Brak uprawnień w kanale ${channel.id}: ${permissionNames.join(', ')}`);
                return;
            }

            const defaultMessage = `{{user}} opuścił {{server}}.\n\nJest nas teraz {{current_members}}.`;
            let message = settings.goodbyeMessage || defaultMessage;

            let components;
            try {
                components = buildCompV2Components(message, [
                    { from: /{{user}}/gi, to: `<@${member.id}>`, in: 'textDisplays' },
                    {
                        from: /{{user\.display_name}}/gi,
                        to: member.user.displayName,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar}}/gi,
                        to: member.user.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar:static}}/gi,
                        to: member.user.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    { from: /{{user\.name}}/gi, to: member.user.username, in: ['mediaDescriptions', 'textDisplays'] },
                    {
                        from: /{{user\.id}}/gi,
                        to: member.user.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{member}}/gi, to: `<@${member.user.id}>`, in: 'textDisplays' },
                    { from: /{{member\.name}}/gi, to: member.displayName, in: ['mediaDescriptions', 'textDisplays'] },
                    {
                        from: /{{member\.avatar}}/gi,
                        to: member.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{member\.avatar:static}}/gi,
                        to: member.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    { from: /{{server}}/gi, to: member.guild.name },
                    {
                        from: /{{server\.id}}/gi,
                        to: member.guild.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{server\.icon}}/gi, to: member.guild.iconURL({ size: 1024 }), in: 'url' },
                    {
                        from: /{{current_members}}|{{current_member}}|{{members_count}}|{{guild.members}}|{{guild.members_count}}`/gi,
                        to: member.guild.memberCount.toString(),
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>`, in: 'textDisplays' },
                ]);
            } catch (e) {
                bot.logger.error(`[GOODBYE] Błąd analizy składni CompV2 dla gildii ${member.guild.id}:`, e);
                return;
            }

            if (bot.config.embedImage && !guildHasPremium) {
                const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                if (components.at(-1) instanceof ContainerBuilder) components.at(-1).addMediaGalleryComponents(sep);
                else components.push(sep);
            }

            await channel.send({ flags: ['IsComponentsV2'], components: components });
            bot.logger.info(
                `[GOODBYE] Wysłano pożegnalną wiadomość dla ${member.user.tag} (${member.id}) w kanale ${channel.id} na gildii ${member.guild.id}`,
            );
        } catch (error) {
            bot.logger.error(`[GOODBYE] Błąd w obsłudze guildMemberRemove: ${error.message}`, error.stack);
        }
    },
};
