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
const antiRaid = require('../utils/antiRaid');
const { assignAdsRoleIfEligible } = require('../utils/adsRole');
const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const logsHandler = require('./logsHandler');

function parseAutoroleIds(rawValue) {
    if (!rawValue) return [];
    if (Array.isArray(rawValue)) {
        return [...new Set(rawValue.map((v) => String(v || '').trim()).filter(Boolean))];
    }

    const raw = String(rawValue).trim();
    if (!raw) return [];

    if (raw.startsWith('[')) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return [...new Set(parsed.map((v) => String(v || '').trim()).filter(Boolean))];
            }
        } catch {
            return [];
        }
    }

    if (raw.includes(',')) {
        return [...new Set(raw.split(',').map((v) => String(v || '').trim()).filter(Boolean))];
    }

    return [raw];
}

module.exports = {
    name: 'guildMemberAdd',
    once: false,
    async execute(member, bot) {

                if (member.guild.id === instance.supportGuildId) {
                    try {
                        const { assignBadge } = require('../utils/badges');
                        const hasBadge = await db.queryOne('SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ?', [member.user.id, 'support_member']);
                        if (!hasBadge) {
                            await assignBadge(member.user.id, 'support_member', 'system', Date.now());
                            bot.logger.info(`[BADGE] Nadano odznakę support_member użytkownikowi ${member.user.tag} (${member.user.id}) na serwerze supportu.`);
                        }
                    } catch (err) {
                        bot.logger.error(`[BADGE] Błąd przy nadawaniu odznaki support_member: ${err.message}`);
                    }
                }
        logsHandler.execute(
            {
                guildId: member.guild.id,
                type: 'member_join',
                user: member.user,
            },
            bot,
        );

        try {
            await antiRaid.handleJoin(member, bot);
        } catch (err) {
            bot.logger?.error?.(`[ANTI_RAID] Error in handleJoin: ${err.message}`);
        }

        try {
            await assignAdsRoleIfEligible(member, bot);
        } catch (err) {
            bot.logger?.error?.(`[ADS_ROLE] Błąd auto-nadawania roli reklam dla ${member.user?.id}: ${err.message}`);
        }

        const guildHasPremium = !!(await db
            .prepare(
                'SELECT guildId FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
            )
            .get(member.guild.id, Date.now()));

        try {
            if (member.user.bot) {
                bot.logger.debug(`[WELCOME/AUTOROLE] Pominięto dołączenie bota ${member.user.tag}`);
                return;
            }
            const guildSettings = await db.prepare('SELECT * FROM guilds WHERE guildId = ?').get(member.guild.id);

            if (guildSettings && guildSettings.ads_enabled) {
                const today = new Date().toISOString().split('T')[0];

                const existing = await db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);
                if (existing) {
                    await db
                        .prepare(
                            'UPDATE daily_stats SET members_joined_via_bot = members_joined_via_bot + 1 WHERE date = ?',
                        )
                        .run(today);
                } else {
                    await db
                        .prepare(
                            `
                        INSERT INTO daily_stats (date, servers_joined, servers_left, members_joined_via_bot, total_servers)
                        VALUES (?, 0, 0, 1, ?)
                    `,
                        )
                        .run(today, client.guilds.cache.size);
                }
            }

            const settings = await bot.db
                .prepare(
                    'SELECT welcomeChannel, welcomeMessage, welcomeColor, autoroleId, welcome_dm_enabled FROM guilds WHERE guildId = ?',
                )
                .get(member.guild.id);

            if (settings?.welcomeChannel && settings?.welcomeMessage) {
                const channel = member.guild.channels.cache.get(settings.welcomeChannel);
                if (!channel) {
                    bot.logger.error(
                        `[WELCOME] Kanał powitań ${settings.welcomeChannel} nie istnieje dla gildii ${member.guild.id}`,
                    );
                } else {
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
                                Object.keys(PermissionsBitField.Flags).find(
                                    (key) => PermissionsBitField.Flags[key] === perm,
                                ) || perm,
                        );
                        bot.logger.warn(
                            `[WELCOME] Brak uprawnień w kanale ${channel.id}: ${permissionNames.join(', ')}`,
                        );
                    } else {
                        const defaultMessage = `Witaj na serwerze {{server}}, {{user}}!\n\nJesteś naszym {{current_members}} użytkownikiem!`;
                        let message = settings.welcomeMessage || defaultMessage;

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
                                {
                                    from: /{{user\.name}}/gi,
                                    to: member.user.username,
                                    in: ['mediaDescriptions', 'textDisplays'],
                                },
                                {
                                    from: /{{user\.id}}/gi,
                                    to: member.user.id,
                                    in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                                },
                                { from: /{{member}}/gi, to: `<@${member.user.id}>`, in: 'textDisplays' },
                                {
                                    from: /{{member\.name}}/gi,
                                    to: member.displayName,
                                    in: ['mediaDescriptions', 'textDisplays'],
                                },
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
                                {
                                    from: /{{timestamp}}/gi,
                                    to: `<t:${Math.floor(Date.now() / 1000)}:R>`,
                                    in: 'textDisplays',
                                },
                            ]);
                        } catch (e) {
                            bot.logger.error(`[WELCOME] Błąd analizy składni CompV2 dla gildii ${member.guild.id}:`, e);
                            return;
                        }

                        if (bot.config.embedImage && !guildHasPremium) {
                            const sep = new MediaGalleryBuilder().addItems((item) =>
                                item.setURL(bot.config.embedImage),
                            );
                            if (components.at(-1) instanceof ContainerBuilder)
                                components.at(-1).addMediaGalleryComponents(sep);
                            else components.push(sep);
                        }

                        await channel.send({ flags: ['IsComponentsV2'], components: components });

                        bot.logger.info(
                            `[WELCOME] Wysłano powitalną wiadomość dla ${member.user.tag} (${member.id}) w kanale ${channel.id} na gildii ${member.guild.id}`,
                        );
                    }
                }
            } else {
                bot.logger.debug(
                    `[WELCOME] Brak ustawionego kanału lub wiadomości powitań dla gildii ${member.guild.id}`,
                );
            }

            const autoroleIds = parseAutoroleIds(settings?.autoroleId);
            if (autoroleIds.length > 0) {
                const requiredPermissions = [PermissionsBitField.Flags.ManageRoles];
                const botPermissions = member.guild.members.me.permissions;
                const missingPermissions = requiredPermissions.filter((perm) => !botPermissions.has(perm));
                if (missingPermissions.length > 0) {
                    bot.logger.error(
                        `[AUTOROLE] Brak uprawnień bota w gildii ${member.guild.id}: ${missingPermissions.join(', ')}`,
                    );
                } else {
                    const assignableRoleIds = [];

                    for (const roleId of autoroleIds) {
                        const role = member.guild.roles.cache.get(roleId);
                        if (!role) {
                            bot.logger.warn(`[AUTOROLE] Rola ${roleId} nie istnieje w gildii ${member.guild.id}`);
                            continue;
                        }

                        if (!role.editable) {
                            bot.logger.warn(`[AUTOROLE] Rola ${role.id} nie jest edytowalna w gildii ${member.guild.id}`);
                            continue;
                        }

                        assignableRoleIds.push(role.id);
                    }

                    if (assignableRoleIds.length > 0) {
                        await member.roles.add(assignableRoleIds);
                        bot.logger.info(
                            `[AUTOROLE] Przypisano ${assignableRoleIds.length} ról użytkownikowi ${member.user.tag} (${member.user.id}) w gildii ${member.guild.id}: ${assignableRoleIds.join(', ')}`,
                        );
                    } else {
                        bot.logger.warn(
                            `[AUTOROLE] Brak poprawnych ról do przypisania dla gildii ${member.guild.id}`,
                        );
                    }
                }
            } else {
                bot.logger.debug(`[AUTOROLE] Brak ustawionej autoroli dla gildii ${member.guild.id}`);
            }

            if (settings?.welcome_dm_enabled) {
                try {
                    const dmMessage = `Cześć {{user.name}}! 👋

Witam Cię na **{{server}}**! 

Jak sie trzymasz? Jestem Ptaszunio, bot wspierający aktywność i angażowanie się na serwerach Discord. Tutaj znajdziesz mnóstwo funkcji które uczynią Twoje doświadczenie bardziej interaktywnym i zabawnym.

💙 **Czym się zajmuje:**
• Motywuję do aktywności dzięki systemowi poziomów i nagród
• Organizuję konkursy, giveawaye i ciekawe gry
• Pomagam zarządzać serwerem z przydatnymi narzędziami
• Tworzę niesztywną i przyjazną atmosferę dla całej społeczności

🎮 **Zaobaczysz u mnie:**
• Systemy poziomu i odznak
• Interaktywne komendy 4FUN
• Systemy pomocne serwerą
• Reklamowanie serwerów
• Zaawansowany Anty-Raid

Bądź aktywny, baw się dobrze i wyróżniaj się na serwerze! 
Chcesz mnie dodać? Kliknij [tutaj](${instance.inviteUrl})
Dołącz do naszego serwera Support, aby otrzymać wsparcie w razie co lub pogadać sobie z ziomkami ${instance.supportUrl}

Miłego Dnia! ✨`;

                    const finalMessage = dmMessage
                        .replace(/{{user\.name}}/gi, member.user.username)
                        .replace(/{{user}}/gi, member.user.username)
                        .replace(/{{server}}/gi, member.guild.name);

                    await member.send(finalMessage);
                    bot.logger.info(
                        `[WELCOME_DM] Wysłano DM powitalne dla ${member.user.tag} (${member.id}) na gildii ${member.guild.id}`,
                    );
                } catch (dmError) {
                    bot.logger.warn(
                        `[WELCOME_DM] Nie udało się wysłać DM do ${member.user.tag} (${member.id}): ${dmError.message}`,
                    );
                }
            }
        } catch (error) {
            bot.logger.error(`[WELCOME/AUTOROLE/DM] Błąd w obsłudze guildMemberAdd: ${error.message}`, error.stack);
        }
    },
};
