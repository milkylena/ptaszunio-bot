const instance = require('../config/instance');
const {
    EmbedBuilder,
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    PermissionsBitField,
    ContainerBuilder,
    TextDisplayBuilder,
    MediaGalleryBuilder,
    StringSelectMenuBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    SectionBuilder,
} = require('discord.js');
const djs = require('discord.js');
const os = require('node:os');
const { showCommandsInCategory } = require('../utils/helpUtils');
const { formatError } = require('../utils/messageStyle');

const { setTimeout: promiseTimeout } = require('timers/promises');

const autoimports = [
    { name: 'djs', package: 'discord.js' },
    { name: 'fs', package: 'node:fs' },
    { name: 'chalk', package: 'chalk' },
    { name: 'DBScripts', package: '../../database.db' },
];

const EvalTools = {
    reloadFile(loc) {
        loc = path.join(process.cwd(), 'src', loc);
        const oldmod = require(loc);
        const _tmp = {
            s: oldmod._$gor && oldmod._$sar ? oldmod._$gor() : [],
            r: oldmod._$ror && oldmod._$rar ? oldmod._$ror() : [],
        };
        delete require.cache[require.resolve(loc)];
        const newmod = require(loc);
        if (oldmod._$gor && oldmod._$sar && newmod._$gor && newmod._$sar) newmod._$sar(..._tmp.s);
        if (oldmod._$ror && oldmod._$rar && newmod._$ror && newmod._$rar) newmod._$rar(..._tmp.r);
    },
};

const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');
const { createCompV2OnSyntax } = require('../utils/compv2syntax');
const db = require('../utils/mysql');
const { getLocalShardIds } = require('../utils/sharding');
const { getPendingAction, resolvePendingAction } = require('../utils/moderationApproval');
const { createLiveEmoji } = require('../utils/emoji');
const bumpTimers = new Map();

const EMOJI_NO_RED = createLiveEmoji(process.env, 'NO', '<a:No:1376280947669864479>');
const EMOJI_YES_GREEN = createLiveEmoji(process.env, 'YES', '<a:check_yes:1376280971141447882>');
const EMOJI_YES = createLiveEmoji(process.env, 'YES_BLUE', '<a:niebienkicheck:1486061970548457693>');
const EMOJI_NO = createLiveEmoji(process.env, 'TIME', '<:timer:1486065091135799478>');
const EMOJI_INFO = createLiveEmoji(process.env, 'LINK', '<:topggDotPurple:1381737706878537858>');
const OWNER_SURVEY_REPORT_USER_ID = instance.ownerId;
const EMOJI_YES_BLUE = createLiveEmoji(process.env, 'YES_BLUE', '<a:niebienkicheck:1486061970548457693>');
const EMOJI_SHIELD = createLiveEmoji(process.env, 'SHIELD', '<:shield:1486065112426221618>');
const EMOJI_INFO_BLUE = createLiveEmoji(process.env, 'INFO_BLUE', '<:information:1486065140880248903>');
const strzalka = createLiveEmoji(process.env, 'ARROW', '<a:strzalkaniebienka:1486064312786092163>');
function trimFieldValue(value, maxLen = 1024) {
    const txt = String(value || '').trim();
    if (!txt) return 'Brak';
    return txt.length > maxLen ? `${txt.slice(0, maxLen - 3)}...` : txt;
}

function serializeInteractionOptionNode(node) {
    if (!node) return null;

    const serialized = {
        name: node.name,
        type: node.type,
    };

    if (typeof node.value !== 'undefined') {
        serialized.value = node.value;
    }

    if (Array.isArray(node.options) && node.options.length > 0) {
        serialized.options = node.options.map((child) => serializeInteractionOptionNode(child));
    }

    return serialized;
}

function getInteractionOptionsSummary(interaction) {
    try {
        const raw = Array.isArray(interaction?.options?.data) ? interaction.options.data : [];
        const mapped = raw.map((node) => serializeInteractionOptionNode(node));
        return mapped.length > 0 ? JSON.stringify(mapped) : 'Brak argumentow';
    } catch {
        return 'Nie udalo sie odczytac argumentow';
    }
}

async function logInteractionError(bot, scope, interaction, error, extra = {}) {
    try {
        const guildName = interaction.guild?.name || 'DM';
        const guildId = interaction.guildId || 'N/A';
        const channelName = interaction.channel?.name
            ? `#${interaction.channel.name}`
            : `Channel(${interaction.channelId || 'N/A'})`;
        const channelId = interaction.channelId || 'N/A';
        const userTag = interaction.user?.tag || 'Unknown';
        const userId = interaction.user?.id || 'N/A';
        const commandPath = interaction.isChatInputCommand?.()
            ? `/${[interaction.commandName, interaction.options.getSubcommandGroup(false), interaction.options.getSubcommand(false)].filter(Boolean).join(' ')}`
            : interaction.customId
              ? `customId:${interaction.customId}`
              : interaction.type;

        const errorName = error?.name || 'UnknownError';
        const errorMsg = error?.message || String(error);
        const stackFirst = (error?.stack || '').split('\n')[0] || 'Brak stack trace';
        const optionsSummary = getInteractionOptionsSummary(interaction);

        const extraDetails = Object.entries(extra)
            .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
            .join(' | ');

        await bot.logger.error(
            `[${scope}] Blad podczas obslugi interakcji`,
            `Co sie stalo: ${errorName} - ${errorMsg}`,
            `Uzytkownik: ${userTag} (${userId})`,
            `Serwer: ${guildName} (${guildId})`,
            `Kanal: ${channelName} (${channelId})`,
            `Komenda/akcja: ${commandPath}`,
            `Argumenty: ${optionsSummary}`,
            `Stack (pierwsza linia): ${stackFirst}`,
            extraDetails ? `Szczegoly: ${extraDetails}` : 'Szczegoly: brak',
        );
    } catch (logError) {
        bot.logger.error(`[${scope}] Nie udalo sie zalogowac szczegolow bledu: ${logError?.message || logError}`);
    }
}

async function safeRespondInteraction(interaction, payload, preferred = 'auto') {
    if (!interaction?.isRepliable?.()) return null;

    const isDeferred = Boolean(interaction.deferred);
    const isReplied = Boolean(interaction.replied);

    if (preferred === 'reply' && !isDeferred && !isReplied) {
        return interaction.reply(payload);
    }

    if (preferred === 'edit' && isDeferred) {
        return interaction.editReply(payload);
    }

    if (preferred === 'followUp' && (isDeferred || isReplied)) {
        return interaction.followUp(payload);
    }

    if (!isDeferred && !isReplied) {
        return interaction.reply(payload);
    }

    if (isDeferred) {
        return interaction.editReply(payload);
    }

    return interaction.followUp(payload);
}

function isInteractionInNsfwChannel(interaction) {
    if (!interaction?.guildId) return false;

    const channel = interaction.channel;
    if (!channel) return false;

    return Boolean(channel.nsfw || channel.parent?.nsfw);
}

function createModalTimeoutContainer(bot) {
    const color = parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16);
    const container = new ContainerBuilder()
        .setAccentColor(color)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## ${EMOJI_NO} Czas minął\nFormularz nie został wysłany na czas. Uruchom komendę ponownie i uzupełnij formularz jeszcze raz.`,
            ),
        );

    if (bot?.config?.embedImage) {
        container.addMediaGalleryComponents((gallery) =>
            gallery.addItems((item) => item.setURL(bot.config.embedImage)),
        );
    }

    return container;
}

const MOD_ACTION_LABELS = {
    kick: 'Wyrzucenie',
    ban: 'Zbanowanie',
    mute: 'Wyciszenie',
    unban: 'Odbanowanie',
};

async function updatePendingSourceMessage(bot, pending, options = {}) {
    const extra = pending?.extra_data || {};
    if (!extra.sourceChannelId || !extra.sourceMessageId) return;

    const channel = await bot.channels.fetch(extra.sourceChannelId).catch(() => null);
    if (!channel?.messages?.fetch) return;

    const message = await channel.messages.fetch(extra.sourceMessageId).catch(() => null);
    if (!message) return;

    const statusColor =
        options.status === 'approved'
            ? parseInt((bot?.config?.mainColor || '#10B981').replace(/^#/, ''), 16)
            : options.status === 'rejected'
              ? parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16)
              : parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16);

    const updated = new ContainerBuilder()
        .setAccentColor(statusColor)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                [
                    options.status === 'approved'
                        ? `## ${EMOJI_SHIELD} Akcja zatwierdzona`
                        : `## ${EMOJI_SHIELD} Akcja odrzucona`,
                    `${strzalka} **Akcja:** ${MOD_ACTION_LABELS[pending.action]}`,
                    `${strzalka} **Użytkownik:** ${options.targetLabel || pending.targetUserId}`,
                    `${strzalka} **Moderator:** ${options.moderatorLabel || pending.moderatorUserId}`,
                    `${strzalka} **Powód:** ${pending.reason || 'Nie podano powodu'}`,
                    `${strzalka} **Decyzja:** ${options.decisionBy || 'Nieznany moderator'}`,
                ].join('\n'),
            ),
        );

    if (options.actionResultText) {
        updated
            .addSeparatorComponents(
                new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`**Wynik:** ${options.actionResultText}`),
            );
    }

    if (options.rejectReason) {
        updated
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`**Powód odrzucenia:** ${options.rejectReason}`),
            );
    }

    await message.edit({ flags: ['IsComponentsV2'], components: [updated] }).catch((err) => {
        bot.logger.warn('[MOD_APPROVAL] Błąd edycji wiadomości:', err);
    });
}

async function handleModerationApprovalButton(interaction, bot) {
    const customId = interaction.customId;
    const isApprove = customId.startsWith('modapprove_');
    const pendingId = customId.replace(/^mod(?:approve|reject)_/, '');

    const pending = await getPendingAction(pendingId);

    if (!pending) {
        return interaction.reply({
            content: formatError('Nie znaleziono tej akcji lub już została rozpatrzona.'),
            flags: ['Ephemeral'],
        });
    }
    if (pending.status !== 'pending') {
        const statusMap = { approved: 'zatwierdzona', rejected: 'odrzucona' };
        return interaction.reply({
            content: `${EMOJI_INFO_BLUE} Ta akcja została już **${statusMap[pending.status] || pending.status}**.`,
            flags: ['Ephemeral'],
        });
    }

    const guild = bot.guilds.cache.get(pending.guildId);
    if (!guild) {
        return interaction.reply({ content: formatError('Serwer niedostępny.'), flags: ['Ephemeral'] });
    }

    const config = await (async () => {
        try {
            await db.ensureColumns('guild_moderation_permissions', [
                { name: 'moderation_approval_config_json', definition: 'LONGTEXT NULL' },
            ]);
            const row = await db.queryOne(
                'SELECT moderation_approval_config_json FROM guild_moderation_permissions WHERE guildId = ?',
                [pending.guildId],
            );
            return row?.moderation_approval_config_json ? JSON.parse(row.moderation_approval_config_json) : null;
        } catch {
            return null;
        }
    })();

    const actionConfig = config?.[pending.action];
    const configApproverRoleIds = Array.isArray(actionConfig?.approver_role_ids)
        ? actionConfig.approver_role_ids.map((id) => String(id))
        : [];
    const pendingApproverRoleIds = Array.isArray(pending?.extra_data?.approverRoleIds)
        ? pending.extra_data.approverRoleIds.map((id) => String(id))
        : [];
    const approverRoleIds = pendingApproverRoleIds.length > 0 ? pendingApproverRoleIds : configApproverRoleIds;

    const approverMember = await guild.members.fetch(interaction.user.id).catch(() => null);
    const isGuildOwner = interaction.user.id === guild.ownerId;

    if (!isGuildOwner && approverMember) {
        const memberRoleIds = [...approverMember.roles.cache.keys()].map((id) => String(id));
        const hasApproverRole = memberRoleIds.some((r) => approverRoleIds.includes(r));
        if (!hasApproverRole) {
            return interaction.reply({
                content: formatError('Nie masz uprawnień do zatwierdzania tej akcji.'),
                flags: ['Ephemeral'],
            });
        }
    }

    if (isApprove) {
        await executeApprovedAction(interaction, bot, guild, pending);
    } else {
        const modal = new ModalBuilder()
            .setCustomId(`modreject_reason_${pendingId}`)
            .setTitle('Powód odrzucenia')
            .addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder()
                        .setCustomId('reason')
                        .setLabel('Dlaczego odrzucasz tę akcję?')
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(500)
                        .setPlaceholder('Opisz powód odrzucenia...'),
                ),
            );
        await interaction.showModal(modal);
    }
}

async function executeApprovedAction(interaction, bot, guild, pending) {
    const { action, targetUserId, moderatorUserId, reason, extra_data: extra } = pending;

    try {
        let targetUser;
        try {
            targetUser = await bot.users.fetch(targetUserId);
        } catch {
            targetUser = null;
        }

        if (action === 'kick') {
            const member = await guild.members.fetch(targetUserId).catch(() => null);
            if (member) {
                await member.kick(`[Zatwierdzone przez ${interaction.user.tag}] ${reason}`);
            }
        } else if (action === 'ban') {
            const member = await guild.members.fetch(targetUserId).catch(() => null);
            if (member?.communicationDisabledUntil) {
                await member.timeout(null).catch((err) => {
                    bot.logger.warn('[TIMEOUT] Błąd usunięcia timeout:', err);
                });
            }
            await guild.members.ban(targetUserId, {
                reason: `[Zatwierdzone przez ${interaction.user.tag}] ${reason}`,
                deleteMessageDays: extra?.deleteDays || 0,
            });
        } else if (action === 'unban') {
            await guild.members.unban(targetUserId, `[Zatwierdzone przez ${interaction.user.tag}] ${reason}`);
        } else if (action === 'mute') {
        }

        await resolvePendingAction(pending.id, 'approved', interaction.user.id);

        let moderatorUser = null;
        try {
            moderatorUser = await bot.users.fetch(moderatorUserId);
        } catch {
            moderatorUser = null;
        }

        await updatePendingSourceMessage(bot, pending, {
            status: 'approved',
            targetLabel: targetUser?.tag || targetUserId,
            moderatorLabel: moderatorUser?.tag || moderatorUserId,
            decisionBy: interaction.user.tag,
            actionResultText:
                action === 'mute'
                    ? `Wyciszenie zostało zatwierdzone i pozostaje aktywne${extra?.timeString ? ` (${extra.timeString})` : ''}.`
                    : action === 'kick'
                      ? 'Użytkownik został wyrzucony z serwera.'
                      : action === 'ban'
                        ? 'Użytkownik został zbanowany.'
                        : 'Użytkownik został odbanowany.',
        });

        try {
            const modUser = moderatorUser || (await bot.users.fetch(moderatorUserId));
            const modDm = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#10B981').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `## ${EMOJI_YES} Akcja zatwierdzona\nTwoja akcja **${MOD_ACTION_LABELS[action]}** na użytkowniku ${targetUser?.tag || targetUserId} na serwerze **${guild.name}** została zatwierdzona przez ${interaction.user.tag}.`,
                    ),
                );
            await modUser.send({ flags: ['IsComponentsV2'], components: [modDm] });
        } catch {
        }

        if (targetUser && action !== 'ban' && action !== 'kick') {
            try {
                const targetDm = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#10B981').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `## ${EMOJI_YES} Decyzja w sprawie Twojego przypadku\nAkcja **${MOD_ACTION_LABELS[action]}** na serwerze **${guild.name}** została **zatwierdzona** przez wyższą rangę.\n\n**Powód oryginału:** ${reason}`,
                        ),
                    );
                await targetUser.send({ flags: ['IsComponentsV2'], components: [targetDm] });
            } catch {
            }
        }

        const successMsg = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#10B981').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `## ${EMOJI_YES} Akcja zatwierdzona\n**${MOD_ACTION_LABELS[action]}** użytkownika ${targetUser?.tag || targetUserId} została wykonana.`,
                ),
            );
        await interaction.reply({ flags: ['IsComponentsV2', 'Ephemeral'], components: [successMsg] });
    } catch (err) {
        console.error('[modApproval] Błąd wykonywania zatwierdzonej akcji:', err);
        await interaction.reply({
            content: formatError(`Błąd podczas wykonywania akcji: ${err.message}`),
            flags: ['Ephemeral'],
        });
    }
}

async function handleModerationRejectModal(interaction, bot) {
    const pendingId = interaction.customId.replace('modreject_reason_', '');
    const rejectReason = interaction.fields.getTextInputValue('reason');

    const pending = await getPendingAction(pendingId);
    if (!pending || pending.status !== 'pending') {
        return interaction.reply({
            content: formatError('Nie znaleziono akcji lub już została rozpatrzona.'),
            flags: ['Ephemeral'],
        });
    }

    const guild = bot.guilds.cache.get(pending.guildId);
    if (!guild) {
        return interaction.reply({ content: formatError('Serwer niedostępny.'), flags: ['Ephemeral'] });
    }

    if (pending.extra_data?.tempMuteApplied && pending.action !== 'mute') {
        try {
            const member = await guild.members.fetch(pending.targetUserId).catch(() => null);
            if (member) {
                await member.timeout(null, 'Akcja moderacyjna odrzucona przez wyższą rangę');
            }
        } catch {
        }
    } else if (pending.action === 'mute' && pending.extra_data?.tempMuteApplied) {
        try {
            const member = await guild.members.fetch(pending.targetUserId).catch(() => null);
            if (member) {
                await member.timeout(null, 'Wyciszenie odrzucone przez wyższą rangę');
            }
        } catch {
        }
    }

    await resolvePendingAction(pending.id, 'rejected', interaction.user.id, rejectReason);

    let targetUser;
    try {
        targetUser = await bot.users.fetch(pending.targetUserId);
    } catch {
        targetUser = null;
    }
    let moderatorUser;
    try {
        moderatorUser = await bot.users.fetch(pending.moderatorUserId);
    } catch {
        moderatorUser = null;
    }

    await updatePendingSourceMessage(bot, pending, {
        status: 'rejected',
        targetLabel: targetUser?.tag || pending.targetUserId,
        moderatorLabel: moderatorUser?.tag || pending.moderatorUserId,
        decisionBy: interaction.user.tag,
        rejectReason,
        actionResultText:
            pending.action === 'mute'
                ? 'Wyciszenie zostało cofnięte po odrzuceniu.'
                : pending.action === 'kick' || pending.action === 'ban'
                  ? 'Akcja nie została wykonana, a tymczasowe wyciszenie zostało cofnięte.'
                  : 'Akcja nie została wykonana.',
    });

    try {
        const modUser = moderatorUser || (await bot.users.fetch(pending.moderatorUserId));
        const modDm = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `## ${EMOJI_SHIELD} Akcja odrzucona\n${EMOJI_INFO_BLUE} Twoja akcja **${MOD_ACTION_LABELS[pending.action]}** na użytkowniku ${targetUser?.tag || pending.targetUserId} na serwerze **${guild.name}** została **odrzucona** przez ${interaction.user.tag}.\n\n**Powód odrzucenia:** ${rejectReason}`,
                ),
            );
        await modUser.send({ flags: ['IsComponentsV2'], components: [modDm] });
    } catch {
    }

    if (targetUser) {
        try {
            const targetDm = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#10B981').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `## ${EMOJI_YES} Wynik weryfikacji Twojej sprawy\nAkcja **${MOD_ACTION_LABELS[pending.action]}** na serwerze **${guild.name}** wobec Ciebie została **odrzucona** przez wyższą rangę${pending.action === 'mute' ? ' i wyciszenie zostało cofnięte' : ''}.`,
                    ),
                )
                .addSeparatorComponents(
                    new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                )
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(`**Powód odrzucenia:** ${rejectReason}`),
                );
            await targetUser.send({ flags: ['IsComponentsV2'], components: [targetDm] });
        } catch {
        }
    }

    const doneMsg = new ContainerBuilder()
        .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## ${EMOJI_NO} Akcja odrzucona\n**${MOD_ACTION_LABELS[pending.action]}** użytkownika ${targetUser?.tag || pending.targetUserId} została odrzucona. Moderator i użytkownik zostali powiadomieni.`,
            ),
        );
    await interaction.reply({ flags: ['IsComponentsV2', 'Ephemeral'], components: [doneMsg] });
}

async function getDailyStats(date) {
    return db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(date);
}

async function incrementDailyStats(date, totalServers) {
    const existing = await getDailyStats(date);
    if (existing) {
        await db.prepare('UPDATE daily_stats SET commands_used = commands_used + 1 WHERE date = ?').run(date);
        return {
            ...existing,
            commands_used: (existing.commands_used || 0) + 1,
            total_servers: existing.total_servers ?? totalServers,
        };
    }

    await db
        .prepare('INSERT INTO daily_stats (date, commands_used, total_servers) VALUES (?, 1, ?)')
        .run(date, totalServers);

    return {
        date,
        commands_used: 1,
        total_servers: totalServers,
    };
}

const { generateCaptchaImage, generateMathChallenge, generateLogicChallenge } = require('../utils/verification');

let pollCheckInterval = null;
let pollSystemInitialized = false;

async function initializePollAutoEndSystem(bot) {
    if (pollSystemInitialized) {
        return;
    }
    pollSystemInitialized = true;

    const isPrimaryShard = getLocalShardIds(bot).includes(0);
    if (!isPrimaryShard) {
        bot.logger.info('[POLL] Pomijam inicjalizacje systemu auto-zamykania ankiet na shardzie nieglownym');
        return;
    }

    bot.logger.info('[POLL] Inicjalizacja systemu automatycznego kończenia ankiet...');

    if (pollCheckInterval) {
        clearInterval(pollCheckInterval);
    }

    try {
        await db.prepare("UPDATE polls SET status = 'active' WHERE status IS NULL").run();
    } catch (error) {
        console.error('[POLL] Błąd inicjalizacji tabeli polls:', error);
    }

    const checkExpiredPolls = async () => {
        try {
            const now = new Date().toISOString();
            const expiredPolls = await db
                .prepare(
                    `
                SELECT * FROM polls 
                WHERE expires_at IS NOT NULL 
                AND expires_at <= ? 
                AND (status IS NULL OR status != 'ended')
            `,
                )
                .all(now);

            if (expiredPolls.length > 0) {
                bot.logger.debug('[POLL] Znaleziono wygasłych ankiet', { count: expiredPolls.length });

                for (const poll of expiredPolls) {
                    try {
                        bot.logger.debug('[POLL] Kończenie ankiety', { pollId: poll.id, question: poll.question.substring(0, 50) });

                        const options = JSON.parse(poll.options);
                        const anonymous = poll.anonymous === 1;

                        const votes = await db
                            .prepare(
                                'SELECT option_index, COUNT(*) as count FROM poll_votes WHERE poll_id = ? GROUP BY option_index',
                            )
                            .all(poll.id);
                        const total = votes.reduce((s, v) => s + v.count, 0);

                        let finalResults = '';
                        for (let i = 0; i < options.length; i++) {
                            const v = votes.find((x) => x.option_index === i);
                            const count = v ? v.count : 0;
                            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                            finalResults += `**${i + 1}. ${options[i]}** - ${pct}% (${count} głosów)\n`;
                        }

                        const finalContainer = new ContainerBuilder()
                            .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Ankieta Zakończona\n**${poll.question}**\n\n` +
                                        `**Wyniki końcowe:**\n\n${finalResults}\n\n` +
                                        `**Łącznie głosów:** ${total}\n` +
                                        (anonymous ? '<:purple:1449099850808430592> Ankieta była anonimowa\n' : '') +
                                        `*Głosowanie zakończyło się <t:${Math.floor(new Date(poll.expires_at).getTime() / 1000)}:R>*`,
                                ),
                            );

                        const channel = await bot.channels.fetch(poll.channel_id).catch(() => null);
                        if (channel) {
                            const message = await channel.messages.fetch(poll.message_id).catch(() => null);
                            if (message) {
                                await message.edit({
                                    flags: ['IsComponentsV2'],
                                    components: [finalContainer],
                                });
                            }
                        }

                        await db.prepare('UPDATE polls SET status = ? WHERE id = ?').run('ended', poll.id);
                        bot.logger.debug('[POLL] Ankieta zakończona pomyślnie', { pollId: poll.id });
                    } catch (pollError) {
                        console.error(`[POLL] Błąd kończenia ankiety ${poll.id}:`, pollError);
                    }
                }
            }
        } catch (error) {
            console.error('[POLL] Błąd podczas automatycznego kończenia ankiet:', error);
        }
    };

    pollCheckInterval = setInterval(checkExpiredPolls, 60000);

    setTimeout(checkExpiredPolls, 5000);

    bot.logger.info('[POLL] System automatycznego kończenia ankiet uruchomiony');
}

async function handleCaptchaVerification(interaction, settings, bot) {
    const captcha = await generateCaptchaImage();

    bot.pendingVerifications = bot.pendingVerifications || new Map();
    bot.pendingVerifications.set(interaction.user.id, {
        answer: captcha.text,
        guildId: interaction.guild.id,
        roleId: settings.role_id,
        removeRoleId: settings.remove_role_id,
        method: 'captcha',
        expires: Date.now() + 5 * 60 * 1000,
    });

    const captchaContainer = new ContainerBuilder()
        .setAccentColor(parseInt((bot.config.mainColor || '#8B5CF6').replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '# Weryfikacja CAPTCHA\n**Wpisz tekst z obrazka w formularzu poniżej**\n\n*Masz 5 minut na rozwiązanie zadania.*',
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems((item) => item.setURL('attachment://captcha.png')),
        )
        .addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(bot.config.embedImage || null)));

    await interaction.reply({
        files: [
            {
                attachment: captcha.image,
                name: 'captcha.png',
            },
        ],
        components: [captchaContainer],
        flags: ['IsComponentsV2', 'Ephemeral'],
    });

    const buttonContainer = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent('**Kliknij przycisk poniżej aby otworzyć formularz:**'),
        )
        .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
        .addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(bot.config.embedImage || null)))
        .addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent('### Formularz weryfikacyjny jest gotowy do otwarcia.'),
                )
                .setButtonAccessory(
                    new ButtonBuilder()
                        .setCustomId(`open_captcha_modal_${interaction.user.id}`)
                        .setLabel('Otwórz Formularz Weryfikacji')
                        .setStyle(ButtonStyle.Primary),
                ),
        );

    await interaction.followUp({
        flags: ['IsComponentsV2', 'Ephemeral'],
        components: [buttonContainer],
    });
}

async function handleMathVerification(interaction, settings, bot) {
    const challenge = generateMathChallenge();

    bot.pendingVerifications = bot.pendingVerifications || new Map();
    bot.pendingVerifications.set(interaction.user.id, {
        answer: challenge.answer.toString(),
        guildId: interaction.guild.id,
        roleId: settings.role_id,
        removeRoleId: settings.remove_role_id,
        method: 'math',
        expires: Date.now() + 5 * 60 * 1000,
    });

    const modal = new ModalBuilder()
        .setCustomId(`math_verify_${interaction.user.id}`)
        .setTitle('Weryfikacja Matematyczna')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('answer')
                    .setLabel(`Rozwiąż: ${challenge.question}`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setPlaceholder('Wpisz wynik liczbowy')
                    .setMaxLength(10),
            ),
        );

    await interaction.showModal(modal);
}

async function handleLogicVerification(interaction, settings, bot) {
    const challenge = generateLogicChallenge();

    bot.pendingVerifications = bot.pendingVerifications || new Map();
    bot.pendingVerifications.set(interaction.user.id, {
        answer: challenge.answer.toLowerCase(),
        guildId: interaction.guild.id,
        roleId: settings.role_id,
        removeRoleId: settings.remove_role_id,
        method: 'logic',
        expires: Date.now() + 5 * 60 * 1000,
    });

    const modal = new ModalBuilder()
        .setCustomId(`logic_verify_${interaction.user.id}`)
        .setTitle('Weryfikacja Logiczna')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('answer')
                    .setLabel('Odpowiedz na pytanie')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setPlaceholder(challenge.question)
                    .setMaxLength(50),
            ),
        );

    await interaction.showModal(modal);
}

async function startVerificationProcess(interaction, method, settings, bot) {
    try {
        switch (method) {
            case 'captcha':
                await handleCaptchaVerification(interaction, settings, bot);
                break;
            case 'math':
                await handleMathVerification(interaction, settings, bot);
                break;
            case 'logic':
                await handleLogicVerification(interaction, settings, bot);
                break;
            default:
                const errorContainer = new ContainerBuilder()
                    .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Nieznana metoda weryfikacji!`),
                    )
                    .addSeparatorComponents(
                        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                    )
                    .addMediaGalleryComponents((gallery) =>
                        gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                    );

                await interaction.reply({
                    flags: ['IsComponentsV2', 'Ephemeral'],
                    components: [errorContainer],
                });
        }
    } catch (error) {
        console.error(`Błąd weryfikacji ${method}:`, error);

        const errorContainer = new ContainerBuilder()
            .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Wystąpił błąd podczas uruchamiania weryfikacji!`),
            )
            .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
            .addMediaGalleryComponents((gallery) =>
                gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
            );

        await interaction.reply({
            flags: ['IsComponentsV2', 'Ephemeral'],
            components: [errorContainer],
        });
    }
}

function createChangesContainer(tempData, bot) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents((text) =>
            text.setContent(
                `# 📝 Dodawanie zmian\n## Wersja: ${tempData.version}\n### ${tempData.title}\n\nDodaj zmiany używając menu poniżej:`,
            ),
        )
        .addSeparatorComponents((sep) => sep)
        .addActionRowComponents((row) =>
            row.addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('changelog_add_change')
                    .setPlaceholder('➕ Wybierz typ zmiany...')
                    .addOptions(
                        { label: '✨ Nowa funkcja', value: 'new' },
                        { label: '⚡ Ulepszenie', value: 'improvement' },
                        { label: '🐛 Poprawka błędu', value: 'fix' },
                        { label: '🔧 Zmiana', value: 'change' },
                        { label: '🗑️ Usunięcie', value: 'remove' },
                    ),
            ),
        )
        .addSeparatorComponents((sep) => sep);

    if (tempData.changes.length > 0) {
        container.addTextDisplayComponents((text) => text.setContent('### 📋 Dotychczas dodane zmiany:'));

        tempData.changes.forEach((change, index) => {
            container.addTextDisplayComponents((text) =>
                text.setContent(`${getChangeEmoji(change.type)} ${change.description}`),
            );
        });

        container
            .addSeparatorComponents((sep) => sep)
            .addActionRowComponents((row) =>
                row.addComponents(
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Success)
                        .setLabel(`💾 Zapisz (${tempData.changes.length} zmian)`)
                        .setCustomId(`changelog_final_save`),
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Danger)
                        .setLabel(`${EMOJI_NO} Anuluj`)
                        .setCustomId('changelog_cancel'),
                ),
            );
    }

    container.addMediaGalleryComponents((media) => media.addItems((item) => item.setURL(bot.config.embedImage)));

    return container;
}

function getChangeEmoji(type) {
    const emojis = {
        new: '✨',
        improvement: '⚡',
        fix: '🐛',
        change: '🔧',
        remove: '🗑️',
    };
    return emojis[type] || '📌';
}

function createBugReportActionsRow(reportId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`bug_ack_${reportId}`).setLabel('Obejrzane').setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`bug_progress_${reportId}`)
            .setLabel('W trakcie')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`bug_resolve_${reportId}`).setLabel('Rozwiązane').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`bug_contact_${reportId}`).setLabel('Kontakt').setStyle(ButtonStyle.Secondary),
    );
}

function createBugReportMessageComponents(container, reportId) {
    return [container, createBugReportActionsRow(reportId)];
}

function getChangeTypeName(type) {
    const names = {
        new: 'Nowa funkcja',
        improvement: 'Ulepszenie',
        fix: 'Poprawka błędu',
        change: 'Zmiana',
        remove: 'Usunięcie',
    };
    return names[type] || 'Zmiana';
}

function getChangePlaceholder(type) {
    const placeholders = {
        new: 'Opisz nową funkcję...',
        improvement: 'Opisz ulepszenie...',
        fix: 'Opisz poprawiony błąd...',
        change: 'Opisz zmianę...',
        remove: 'Opisz co zostało usunięte...',
    };
    return placeholders[type] || 'Opisz zmianę...';
}

function createChangelogContainer(changelog, changes, bot) {
    const container = new ContainerBuilder().addTextDisplayComponents((text) =>
        text.setContent(`# Wersja ${changelog.version}\n## ${changelog.title}`),
    );

    if (changelog.description) {
        container.addTextDisplayComponents((text) => text.setContent(`### Opis\n${changelog.description}`));
        container.addSeparatorComponents((sep) => sep);
    }

    const changesByType = {
        new: changes.filter((c) => c.type === 'new'),
        improvement: changes.filter((c) => c.type === 'improvement'),
        fix: changes.filter((c) => c.type === 'fix'),
        change: changes.filter((c) => c.type === 'change'),
        remove: changes.filter((c) => c.type === 'remove'),
    };

    const hasAnyChanges = Object.values(changesByType).some((arr) => arr.length > 0);

    if (!hasAnyChanges) {
        container.addTextDisplayComponents((text) =>
            text.setContent('## Lista zmian\n*Brak szczegółowych zmian dla tej wersji*'),
        );
    } else {
        container.addTextDisplayComponents((text) => text.setContent('## Lista zmian'));
        container.addSeparatorComponents((sep) => sep);

        if (changesByType.new.length > 0) {
            container.addTextDisplayComponents((text) => text.setContent('### Nowe funkcje'));
            changesByType.new.forEach((change) => {
                container.addTextDisplayComponents((text) => text.setContent(`- ${change.description}`));
            });
            container.addSeparatorComponents((sep) => sep);
        }

        if (changesByType.improvement.length > 0) {
            container.addTextDisplayComponents((text) => text.setContent('### Ulepszenia'));
            changesByType.improvement.forEach((change) => {
                container.addTextDisplayComponents((text) => text.setContent(`- ${change.description}`));
            });
            container.addSeparatorComponents((sep) => sep);
        }

        if (changesByType.fix.length > 0) {
            container.addTextDisplayComponents((text) => text.setContent('### Poprawki błędów'));
            changesByType.fix.forEach((change) => {
                container.addTextDisplayComponents((text) => text.setContent(`- ${change.description}`));
            });
            container.addSeparatorComponents((sep) => sep);
        }

        if (changesByType.change.length > 0) {
            container.addTextDisplayComponents((text) => text.setContent('### Zmiany'));
            changesByType.change.forEach((change) => {
                container.addTextDisplayComponents((text) => text.setContent(`- ${change.description}`));
            });
            container.addSeparatorComponents((sep) => sep);
        }

        if (changesByType.remove.length > 0) {
            container.addTextDisplayComponents((text) => text.setContent('### Usunięcia'));
            changesByType.remove.forEach((change) => {
                container.addTextDisplayComponents((text) => text.setContent(`- ${change.description}`));
            });
            container.addSeparatorComponents((sep) => sep);
        }
    }

    container
        .addTextDisplayComponents((text) =>
            text.setContent(`・ *Data wydania: <t:${Math.floor(changelog.timestamp / 1000)}:F>* ・`),
        )
        .addActionRowComponents((row) =>
            row.addComponents(
                new ButtonBuilder()
                    .setStyle(ButtonStyle.Secondary)
                    .setLabel('← Wróć do listy')
                    .setCustomId('changelog_back'),
            ),
        )
        .addMediaGalleryComponents((media) => media.addItems((item) => item.setURL(bot.config.embedImage)));

    return container;
}

async function createChangelogListContainer(changelogs, bot) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents((text) =>
            text.setContent('# Historia zmian bota\nWybierz wersję z listy poniżej, aby zobaczyć pełną listę zmian:'),
        )
        .addSeparatorComponents((sep) => sep);

    const latest = await db.prepare('SELECT * FROM changelogs ORDER BY timestamp DESC LIMIT 1').get();
    if (latest) {
        const latestChanges = JSON.parse(latest.changes);
        const totalChanges = latestChanges.length;

        container.addTextDisplayComponents((text) =>
            text.setContent(
                `## Najnowsza wersja: **${latest.version}**\n### ${latest.title}\n${latest.description || ''}\n\n**Liczba zmian:** ${totalChanges}`,
            ),
        );

        container.addSeparatorComponents((sep) => sep);
    }

    const options = [];
    for (const clog of changelogs) {
        const row = await db.prepare('SELECT changes FROM changelogs WHERE version = ?').get(clog.version);
        const changesCount = row ? JSON.parse(row.changes).length : 0;
        options.push({
            label: clog.version,
            description: `${changesCount} zmian • ${clog.title.substring(0, 47)}${clog.title.length > 47 ? '...' : ''}`,
            value: clog.version,
        });
    }

    container
        .addActionRowComponents((row) =>
            row.addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('changelog_select')
                    .setPlaceholder('Wybierz wersję do wyświetlenia...')
                    .setOptions(options),
            ),
        )
        .addMediaGalleryComponents((media) => media.addItems((item) => item.setURL(bot.config.embedImage)));

    return container;
}

module.exports = {
    name: 'interactionCreate',
    once: false,
    async execute(interaction, bot) {
        try {
            const isCommandInteraction =
                (typeof interaction.isCommand === 'function' && interaction.isCommand()) ||
                (typeof interaction.isChatInputCommand === 'function' && interaction.isChatInputCommand()) ||
                (typeof interaction.isUserContextMenuCommand === 'function' && interaction.isUserContextMenuCommand()) ||
                (typeof interaction.isMessageContextMenuCommand === 'function' && interaction.isMessageContextMenuCommand());

            if (isCommandInteraction) {
                const {
                    getState: getMaintenanceState,
                    getSelectiveMaintenanceMatch,
                    isOwnerUser,
                } = require('../src/web/services/maintenanceMode');
                const maintenanceState = await getMaintenanceState('dashboard');

                const ownerBypassActive = maintenanceState.bypassOwners !== false;
                if (maintenanceState.enabled && !(ownerBypassActive && isOwnerUser(bot, interaction.user?.id))) {
                    const maintenanceEmbed = new EmbedBuilder()
                        .setColor('#ff3b5c')
                        .setTitle('Ptaszunio jest w trybie konserwacji')
                        .setDescription(
                            `${maintenanceState.reason || 'Aktualnie trwają prace serwisowe.'}\n\nSpróbuj ponownie za chwilę albo sprawdź serwer wsparcia po więcej informacji.`,
                        )
                        .setImage(bot.config.embedImage || null);

                    if (interaction.isRepliable()) {
                        await interaction.reply({ embeds: [maintenanceEmbed], flags: ['Ephemeral'] }).catch(() => {});
                    }
                    return;
                }

                const selectiveMatch = await getSelectiveMaintenanceMatch({
                    commandName: interaction.commandName,
                    isOwner: isOwnerUser(bot, interaction.user?.id),
                });

                if (selectiveMatch) {
                    const maintenanceEmbed = new EmbedBuilder()
                        .setColor('#ff3b5c')
                        .setTitle('Ta komenda jest w trybie konserwacji')
                        .setDescription(
                            `${selectiveMatch.settings.reason || 'Wybrana komenda jest chwilowo niedostepna.'}\n\nSprobuj ponownie za chwile.`,
                        )
                        .setImage(bot.config.embedImage || null);

                    if (interaction.isRepliable()) {
                        await interaction.reply({ embeds: [maintenanceEmbed], flags: ['Ephemeral'] }).catch(() => {});
                    }
                    return;
                }
            }
        } catch (error) {
            bot.logger?.error?.('[MAINTENANCE] Błąd sprawdzania trybu maintenance:', error);
        }

        try {
            const banInfo = await bot.db
                .prepare('SELECT * FROM bans WHERE userId = ? AND banned = 1')
                .get(interaction.user.id);

            if (banInfo) {
                bot.logger.warn(
                    `Zablokowano interakcję od zbanowanego użytkownika - ${interaction.user.tag} (${interaction.user.id}) - Powód: ${banInfo.reason || 'Nie określono'}`,
                );

                const bannedEmbed = new EmbedBuilder()
                    .setColor('#4631de')
                    .setImage(process.env.EMBED_IMAGE_URL)
                    .setTitle(`To konto jest zablokowane!`)
                    .setDescription(
                        `**Twoje konto zostało objęte ograniczeniem w naszym systemie.**\n` +
                            `Nie możesz korzystać z funkcji bota, dopóki ban nie zostanie zdjęty.`,
                    )
                    .addFields(
                        {
                            name: '<:logBan:1383196729326960641> Powód bana',
                            value: banInfo.reason || '`Nie określono powodu.`',
                        },
                        {
                            name: '<:topggDotPurple:1381737706878537858> Więcej informacji',
                            value: 'Jeśli uważasz, że to pomyłka, skontaktuj się z administracją serwera wsparcia.',
                        },
                        {
                            name: '<:warningIcon:1383196829197537441> Ostrzeżenie',
                            value: 'Wszelkie próby obejścia bana będą skutkowały dalszymi konsekwencjami.',
                        },
                    );
                if (interaction.isRepliable()) {
                    await interaction.reply({ embeds: [bannedEmbed], flags: ['Ephemeral'] });
                }
                return;
            }
        } catch (error) {
            bot.logger.error(`Błąd podczas sprawdzania globalnego bana dla ${interaction.user.tag}:`, error);
        }

        if (!pollSystemInitialized) {
            await initializePollAutoEndSystem(bot);
        }

        if (interaction.isModalSubmit && interaction.isModalSubmit() && interaction.customId?.startsWith('person_below:modal:')) {
            try {
                await interaction.deferReply({ flags: ['Ephemeral'] }).catch(() => {});
                const parts = interaction.customId.split(':');
                const messageId = parts[2];
                const voteValue = parts[3];
                const post = await db.prepare('SELECT * FROM person_below_posts WHERE message_id = ?').get(messageId);
                if (!post) {
                    return interaction.editReply({ content: formatError('Nie znaleziono tej ankiety.') });
                }

                const raw = String(interaction.fields.getTextInputValue('person_below_text') || '').trim();
                const cleaned = raw.replace(/\s+/g, ' ').replace(/\?+$/, '');
                if (cleaned.length < 16) {
                    return interaction.editReply({ content: formatError('Pytanie jest zbyt krótkie.') });
                }
                if (!cleaned.toLowerCase().startsWith('czy osoba poniżej')) {
                    return interaction.editReply({
                        content: formatError('Pytanie musi zaczynać się od "Czy osoba poniżej".'),
                    });
                }
                const rest = cleaned.slice('czy osoba poniżej'.length).trim();
                if (!rest) {
                    return interaction.editReply({ content: formatError('Dopisz własne pytanie po "Czy osoba poniżej".') });
                }

                if (voteValue !== 'yes' && voteValue !== 'no') {
                    return interaction.editReply({ content: formatError('Nieprawidłowa opcja.') });
                }
                const existing = await db
                    .prepare('SELECT vote_value FROM person_below_votes WHERE message_id = ? AND user_id = ?')
                    .get(messageId, interaction.user.id);
                if (existing) {
                    return interaction.editReply({ content: 'Już głosowałaś/eś w tej ankiecie.' });
                }
                const voteLabel = voteValue === 'yes' ? 'Tak' : 'Nie';

                const channel = interaction.channel || (await interaction.client.channels.fetch(post.channel_id).catch(() => null));
                if (!channel) {
                    return interaction.editReply({ content: formatError('Nie znaleziono kanału.') });
                }

                const targetChannel = channel.isThread() ? channel.parent : channel;
                if (!targetChannel || !targetChannel.fetchWebhooks) {
                    return interaction.editReply({ content: formatError('Brak dostępu do webhooków w tym kanale.') });
                }

                const hooks = await targetChannel.fetchWebhooks().catch(() => null);
                let hook = hooks?.find((h) => h.owner?.id === interaction.client.user.id) || hooks?.find((h) => h.name === 'Ptaszunio Premium');
                if (!hook) {
                    hook = await targetChannel.createWebhook({
                        name: 'Ptaszunio Premium',
                        avatar: interaction.client.user.displayAvatarURL(),
                    }).catch(() => null);
                }
                if (!hook) {
                    return interaction.editReply({ content: formatError('Nie udało się utworzyć webhooka.') });
                }

                const handler = interaction.client.activityManager?.getHandler?.('person_below');
                const content = `${voteLabel} — ${cleaned}?`;

                if (handler?.isRecentlyUsed && handler?.markUsed) {
                    const alreadyUsed = await handler.isRecentlyUsed(channel.id, content);
                    if (alreadyUsed) {
                        return interaction.editReply({
                            content: formatError('To pytanie już ostatnio było użyte. Wpisz inne.'),
                        });
                    }
                }

                const sent = await hook.send({
                    content,
                    username: interaction.member?.displayName || interaction.user.username,
                    avatarURL: interaction.user.displayAvatarURL({ size: 128 }),
                    threadId: channel.isThread() ? channel.id : undefined,
                });

                if (handler?.createButtons && sent?.id) {
                    const updatedButtons = handler.createButtons(sent.id);
                    await hook
                        .editMessage(sent.id, {
                            components: updatedButtons,
                            threadId: channel.isThread() ? channel.id : undefined,
                        })
                        .catch((e) => {
                            bot.logger?.warn?.('[PERSON_BELOW] Nie udało się zaktualizować przycisków webhooka:', e?.message || e);
                        });
                }

                if (sent?.id) {
                    await db.prepare(
                        `REPLACE INTO person_below_posts (message_id, channel_id, guild_id, seed_text, created_at, author_id)
                         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)`,
                    ).run(
                        sent.id,
                        channel.id,
                        channel.guild?.id || interaction.guildId || '',
                        cleaned,
                        interaction.user.id,
                    );
                    if (handler?.markUsed) {
                        await handler.markUsed(channel.id, content);
                    }
                    await db.prepare(
                        `REPLACE INTO person_below_votes (message_id, user_id, vote_value, voted_at)
                         VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
                    ).run(messageId, interaction.user.id, voteValue);
                }

                try {
                    const sourceMessageId = messageId;
                    if (sourceMessageId) {
                        const sourceMessage = await channel.messages.fetch(sourceMessageId).catch(() => null);
                        const createdAt = sourceMessage?.createdAt || new Date();
                        const dateStr = new Date(createdAt).toLocaleDateString('pl-PL', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            timeZone: 'Europe/Warsaw',
                        });
                        const baseContainer = handler?.createContainer
                            ? handler.createContainer(post.seed_text || '...', dateStr, '')
                            : null;
                        const disabledButtons = handler?.createButtons ? handler.createButtons(sourceMessage.id, true) : [];
                        let removed = false;
                        if (sourceMessage?.webhookId) {
                            const baseChannel = channel.isThread() ? channel.parent : channel;
                            const hooks = await baseChannel.fetchWebhooks().catch(() => null);
                            const hookForMsg = hooks?.find((h) => h.id === sourceMessage.webhookId);
                            if (hookForMsg) {
                                await hookForMsg
                                    .editMessage(sourceMessage.id, {
                                        components: disabledButtons,
                                        threadId: channel.isThread() ? channel.id : undefined,
                                    })
                                    .then(() => {
                                        removed = true;
                                    })
                                    .catch((e) => {
                                        bot.logger?.warn?.('[PERSON_BELOW] Nie udało się edytować webhooka:', e?.message || e);
                                    });
                            }
                        }
                        if (sourceMessage && !removed) {
                            await sourceMessage
                                .edit({
                                    flags: ['IsComponentsV2'],
                                    components: baseContainer ? [baseContainer, ...disabledButtons] : disabledButtons,
                                })
                                .then(() => {
                                    removed = true;
                                })
                                .catch(() => null);
                        }
                    }
                } catch {}

                return interaction.editReply({ content: `${EMOJI_YES_BLUE} Wysłano nowe pytanie.` });
            } catch (err) {
                bot.logger?.error?.('[PERSON_BELOW] Błąd obsługi modala:', err);
                if (interaction.deferred || interaction.replied) {
                    return interaction.editReply({ content: formatError('Wystąpił błąd podczas wysyłki.') });
                }
                return interaction.reply({ content: formatError('Wystąpił błąd podczas wysyłki.'), flags: ['Ephemeral'] });
            }
        }

        if (interaction.isButton() && interaction.customId === 'terms_accept') {
            try {
                const acceptedAt = Date.now();
                await bot.db.execute(
                    `INSERT INTO user_levels (userId, level, exp, termsAcceptedAt)
                     VALUES (?, 0, 0, ?)
                     ON DUPLICATE KEY UPDATE termsAcceptedAt = VALUES(termsAcceptedAt)`,
                    [interaction.user.id, acceptedAt],
                );

                const successColor =
                    typeof bot.config.successColor === 'string'
                        ? parseInt(bot.config.successColor.replace('#', ''), 16)
                        : 0x10b981;
                const disabledRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('terms_accept')
                        .setLabel('Zaakceptowano')
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(true),
                );

                const successEmbed = new EmbedBuilder()
                    .setColor(bot.config.mainColor)
                    .setTitle('Dziękujemy!')
                    .setImage(bot.config.embedImage || null)
                    .setDescription(
                        'Twoja akceptacja regulaminu i polityki prywatności została zapisana.',
                    );
                if (interaction.message) {
                    await interaction.update({ embeds: [successEmbed], components: [disabledRow] });
                } else {
                    await interaction.reply({ embeds: [successEmbed], flags: ['Ephemeral'] });
                }
            } catch (error) {
                bot.logger.error('[TERMS] Błąd zapisu akceptacji:', error);
                if (interaction.isRepliable()) {
                    const errorColor =
                        typeof bot.config.errorColor === 'string'
                            ? parseInt(bot.config.errorColor.replace('#', ''), 16)
                            : 0xef4444;
                    const errorEmbed = new EmbedBuilder()
                        .setColor(errorColor)
                        .setTitle('Błąd zapisu')
                        .setDescription('Wystąpił błąd podczas zapisu akceptacji. Spróbuj ponownie później.');
                    await interaction.reply({ embeds: [errorEmbed], flags: ['Ephemeral'] });
                }
            }
            return;
        }

        try {
            const { checkAccountAgeBadges } = require('../utils/badges');
            const user = await bot.users.fetch(interaction.user.id).catch(() => null);
            if (user) {
                await checkAccountAgeBadges(interaction.user.id, user);
            }
        } catch (badgeError) {
            console.error('[BADGE] Error checking account age badges:', badgeError);
        }

        const isCommandInteraction =
            (typeof interaction.isCommand === 'function' && interaction.isCommand()) ||
            (typeof interaction.isChatInputCommand === 'function' && interaction.isChatInputCommand()) ||
            (typeof interaction.isUserContextMenuCommand === 'function' && interaction.isUserContextMenuCommand()) ||
            (typeof interaction.isMessageContextMenuCommand === 'function' && interaction.isMessageContextMenuCommand());

        if (isCommandInteraction) {
            try {
                const termsConfig = bot.config?.termsAndPrivacy;
                if (termsConfig?.enabled) {
                    const row = await bot.db.queryOne('SELECT termsAcceptedAt FROM user_levels WHERE userId = ?', [
                        interaction.user.id,
                    ]);
                    const acceptedAtRaw = row?.termsAcceptedAt ?? 0;
                    const acceptedAt = Number(acceptedAtRaw);
                    bot.logger.info?.('[TERMS] check', {
                        userId: interaction.user.id,
                        acceptedAtRaw,
                        acceptedAt,
                        enabled: termsConfig.enabled,
                        commandType: interaction.type,
                    });
                    if (!Number.isFinite(acceptedAt) || acceptedAt <= 0) {
                        bot.logger.info?.('[TERMS] prompt', {
                            userId: interaction.user.id,
                            commandType: interaction.type,
                            deferred: !!interaction.deferred,
                            replied: !!interaction.replied,
                        });
                        const warningColor =
                            typeof bot.config.warningColor === 'string'
                                ? parseInt(bot.config.warningColor.replace('#', ''), 16)
                                : 0xf59e0b;
                        const infoTitle = termsConfig.acceptanceMessageTitle || 'Wymagana akceptacja';
                        const infoDesc =
                            termsConfig.acceptanceMessageDescription ||
                            'Korzystając z komend i usług projektu, akceptujesz regulamin i politykę prywatności. Zapoznaj się z dokumentami i potwierdź.';
                        const infoEmbed = new EmbedBuilder()
                            .setColor(bot.config.mainColor)
                            .setTitle(infoTitle)
                            .setImage(bot.config.embedImage || null)
                            .setDescription(infoDesc);

                        const row1 = new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId('terms_accept')
                                .setLabel('Potwierdzam zapoznanie')
                                .setStyle(ButtonStyle.Success),
                        );

                        const replyPayload = { embeds: [infoEmbed], components: [row1], flags: ['Ephemeral'] };
                        if (interaction.deferred || interaction.replied) {
                            await interaction.followUp(replyPayload);
                        } else {
                            await interaction.reply(replyPayload);
                        }
                        return;
                    }
                    bot.logger.info?.('[TERMS] accepted', {
                        userId: interaction.user.id,
                        acceptedAt,
                    });
                }
            } catch (error) {
                bot.logger.error('[TERMS] Błąd sprawdzania akceptacji:', error);
            }
        }

        if (interaction.isChatInputCommand()) {
            const commandName = interaction.commandName;
            const subcommandGroup = interaction.options.getSubcommandGroup(false);
            const subcommand = interaction.options.getSubcommand(false);

            let fullCommandPath = commandName;
            if (subcommandGroup) fullCommandPath += ` ${subcommandGroup}`;
            if (subcommand) fullCommandPath += ` ${subcommand}`;

            let channelInfo = 'Unknown';
            if (interaction.channel) {
                if (interaction.channel.name) {
                    channelInfo = `#${interaction.channel.name}`;
                } else if (interaction.channel.id) {
                    channelInfo = `Channel(${interaction.channel.id})`;
                }
            }

            const cooldownCheck = bot.cooldownManager.checkCooldown(
                commandName,
                interaction.user.id,
                interaction.guildId,
            );

            if (cooldownCheck.onCooldown) {
                const remainingSeconds = Math.ceil(cooldownCheck.remaining / 1000);
                const errorResponse = await bot.errorHandler.handleError('CMD_COOLDOWN_ACTIVE', {
                    command: commandName,
                    user: interaction.user.tag,
                    remaining: remainingSeconds,
                    type: cooldownCheck.type,
                });

                return await safeRespondInteraction(interaction, {
                    content: formatError(`${errorResponse.userMessage} (${remainingSeconds}s)`),
                    flags: ['Ephemeral'],
                });
            }

            bot.cooldownManager.applyCooldown(commandName, interaction.user.id, interaction.guildId);

            const commandStartTime = Date.now();

            const commandTimeout = setTimeout(async () => {
                bot.logger.warn(`Command timeout: /${fullCommandPath} took longer than 30 seconds`);
            }, 30000);

            const syntax = [
                interaction.commandName,
                interaction.options.getSubcommandGroup(false),
                interaction.options.getSubcommand(false),
            ].filter((x) => x !== null);
            let file,
                dir = path.join(__dirname, '..', 'commands', syntax[0]);
            if (syntax.length == 1 || !fs.existsSync(dir)) {
                file = dir + '.js';
            } else {
                dir = path.join(dir, syntax[1]);
                if (syntax.length == 2 || !fs.existsSync(dir)) {
                    file = dir + '.js';
                } else {
                    file = path.join(dir, `${syntax[2]}.js`);
                }
            }

            const optionsSummary = getInteractionOptionsSummary(interaction);

            await bot.logger.command(
                `Komenda użyta: /${fullCommandPath}`,
                `Interakcja: ${interaction.id} | Typ: ${interaction.type}`,
                `Użytkownik: ${interaction.user.tag} (${interaction.user.id})`,
                `Serwer: ${interaction.guild?.name || 'DM'} (${interaction.guildId || 'N/A'})`,
                `Kanał: ${channelInfo}`,
                `Plik komendy: ${file}`,
                `Argumenty: ${optionsSummary}`,
                `Locale: ${interaction.locale || 'N/A'} | GuildLocale: ${interaction.guildLocale || 'N/A'}`,
                `Timestamp: ${new Date().toISOString()}`,
            );

            const today = new Date().toISOString().split('T')[0];
            const updatedStats = await incrementDailyStats(today, bot.guilds.cache.size);

            await bot.logger.database(
                `Zaktualizowano statystyki dzienne`,
                `Data: ${today}`,
                `Komendy użyte: ${updatedStats?.commands_used ?? 1}`,
                `Łączna liczba serwerów: ${bot.guilds.cache.size}`,
            );

            const commandStartedAt = Date.now();

            try {
                const c = require(file);
                if (c.devOnly && (!interaction.guildId || interaction.guildId !== process.env.DEV_GUILD_ID)) {
                    return await interaction.reply({
                        content: 'Ta komenda jest dostępna tylko na serwerze deweloperskim.',
                        flags: ['Ephemeral'],
                    });
                }
                if (c.nsfw && !isInteractionInNsfwChannel(interaction)) {
                    return await safeRespondInteraction(interaction, {
                        content: formatError('Ta komenda działa wyłącznie na kanałach NSFW.'),
                        flags: ['Ephemeral'],
                    });
                }
                await c.run(interaction, bot);

                clearTimeout(commandTimeout);

                try {
                    const { trackCommandUsage } = require('../utils/badges');
                    await trackCommandUsage(interaction.user.id);
                } catch (badgeError) {
                    console.error('[BADGE] Error tracking command usage:', badgeError);
                }
            } catch (error) {
                clearTimeout(commandTimeout);
                const executionTime = Date.now() - commandStartedAt;

                if (error.code === 10008) {
                    console.warn(`[COMMAND WARNING]: Próba interakcji z nieistniejącą wiadomością (10008) - ignoruję.`);
                    return;
                }

                const errorResponse = await bot.errorHandler.handleError('CMD_EXECUTION_FAILED', {
                    command: interaction.commandName,
                    user: interaction.user.tag,
                    guild: interaction.guild?.name || 'DM',
                    error: error.message,
                    stack: error.stack,
                });

                await logInteractionError(bot, 'COMMAND_EXECUTION', interaction, error, {
                    commandPath: `/${fullCommandPath}`,
                    commandFile: file,
                    executionTimeMs: executionTime,
                    errorId: errorResponse.id,
                    errorCode: errorResponse.fullCode,
                });

                const errorMessage = String(error?.message || '');
                const isModalTimeoutError =
                    errorMessage.includes('Modal submission timed out or failed') ||
                    errorMessage.toLowerCase().includes('modal submit interaction timed out');

                if (isModalTimeoutError) {
                    const timeoutContainer = createModalTimeoutContainer(bot);
                    await safeRespondInteraction(interaction, {
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [timeoutContainer],
                    }).catch((e) => console.error('Error sending modal-timeout response:', e));
                    return;
                }

                await bot.logger.error(
                    `Błąd komendy: /${fullCommandPath}`,
                    `Użytkownik: ${interaction.user.tag} (${interaction.user.id})`,
                    `Serwer: ${interaction.guild?.name || 'DM'} (${interaction.guildId || 'N/A'})`,
                    `Kanał: ${channelInfo}`,
                    `Plik komendy: ${file}`,
                    `Argumenty: ${optionsSummary}`,
                    `Czas wykonania: ${executionTime}ms`,
                    `Błąd: ${error.message}`,
                    `Nazwa wyjątku: ${error.name || 'UnknownError'}`,
                    `Stack (pierwsza linia): ${(error.stack || '').split('\n')[0] || 'Brak stack trace'}`,
                    `Error ID: ${errorResponse.id}`,
                    `Kod błędu: ${errorResponse.fullCode}`,
                );

                const userMessage = errorResponse.userMessage;

                await safeRespondInteraction(interaction, { content: formatError(userMessage), flags: ['Ephemeral'] }).catch(
                    (e) => console.error('Error sending error response:', e),
                );
            }
        }

        if (interaction.isModalSubmit()) {
            if (interaction.customId?.startsWith('owner_survey_submit_')) {
                try {
                    const ratingRaw = interaction.fields.getTextInputValue('survey_rating') || '';
                    const ratingNum = Number.parseInt(ratingRaw, 10);
                    if (Number.isNaN(ratingNum) || ratingNum < 1 || ratingNum > 10) {
                        return await interaction.reply({
                            content: 'Podaj ocene od 1 do 10 w polu oceny.',
                            flags: ['Ephemeral'],
                        });
                    }

                    const ownerGuilds = bot.guilds.cache.filter((g) => g.ownerId === interaction.user.id);
                    const isSurveyTester = interaction.user.id === OWNER_SURVEY_REPORT_USER_ID;
                    if (ownerGuilds.size === 0 && !isSurveyTester) {
                        return await interaction.reply({
                            content: 'Ta ankieta jest przeznaczona dla wlascicieli serwerow korzystajacych z bota.',
                            flags: ['Ephemeral'],
                        });
                    }

                    const missing = interaction.fields.getTextInputValue('survey_missing') || '';
                    const usage = interaction.fields.getTextInputValue('survey_usage') || '';
                    const recommend = interaction.fields.getTextInputValue('survey_recommend') || '';
                    const useful = interaction.fields.getTextInputValue('survey_useful') || '';

                    const guildNames = isSurveyTester
                        ? 'Tryb testowy (manualny odbiorca ankiety)'
                        : ownerGuilds
                              .map((g) => `${g.name} (${g.id})`)
                              .join('\n')
                              .slice(0, 1024);
                    const EMOJI_INF =
                        'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';
                    const reportUser = await bot.users.fetch(OWNER_SURVEY_REPORT_USER_ID).catch(() => null);
                    if (reportUser) {
                        const reportEmbed = new EmbedBuilder()
                            .setColor('#4F46E5')
                            .setAuthor({ name: 'Nowa odpowiedź z Ankiety', iconURL: EMOJI_INF })
                            .addFields(
                                {
                                    name: 'Wlasciciel',
                                    value: `${interaction.user.tag} (${interaction.user.id})`,
                                    inline: false,
                                },
                                {
                                    name: 'Ocena bota',
                                    value: `${ratingNum}/10`,
                                    inline: false,
                                },
                                {
                                    name: 'Czy polecilby innym?',
                                    value: trimFieldValue(recommend, 300),
                                    inline: false,
                                },
                                {
                                    name: 'Czy bot jest przydatny?',
                                    value: trimFieldValue(useful, 300),
                                    inline: false,
                                },
                                {
                                    name: 'Do czego sluzy bot na serwerze?',
                                    value: trimFieldValue(usage),
                                    inline: false,
                                },
                                {
                                    name: 'Czego brakuje?',
                                    value: trimFieldValue(missing),
                                    inline: false,
                                },
                                {
                                    name: 'Serwery ownera',
                                    value: guildNames || 'Brak',
                                    inline: false,
                                },
                            )
                            .setImage(bot.config.embedImage || null)

                        await reportUser.send({ embeds: [reportEmbed] }).catch(() => null);
                    }

                    const thanksContainer = new ContainerBuilder()
                        .setAccentColor(parseInt((bot.config.mainColor || '#10B981').replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `${EMOJI_YES} Dziekujemy za wypelnienie ankiety! Twoja odpowiedz zostala zapisana.`,
                            ),
                        );

                    return await interaction.reply({
                        flags: ['IsComponentsV2'],
                        components: [thanksContainer],
                    });
                } catch (error) {
                    bot.logger.error('[OWNER_SURVEY] Blad podczas zapisu odpowiedzi:', error);
                    return await interaction.reply({
                        content: 'Wystapil blad podczas zapisywania odpowiedzi. Sprobuj ponownie za chwile.',
                        flags: ['Ephemeral'],
                    });
                }
            }

            if (interaction.customId?.startsWith('modreject_reason_')) {
                await handleModerationRejectModal(interaction, bot);
                return;
            }

            if (interaction.customId === 'eval_modal') {
                if (!bot.config?.owners?.includes(interaction.user.id)) {
                    return await interaction.reply({
                        content: formatError('Brak uprawnień!'),
                        flags: ['Ephemeral'],
                    });
                }

                await interaction.reply({
                    flags: ['IsComponentsV2'],
                    components: [
                        new djs.ContainerBuilder()
                            .addTextDisplayComponents((text) =>
                                text.setContent('# Wykonywanie kodu, Proszę o cierpliwość!'),
                            )
                            .addSeparatorComponents((sep) => sep.setSpacing(1))
                            .addTextDisplayComponents((text) =>
                                text.setContent(
                                    `Zużycie ramu: **${Math.round((1 - os.freemem() / os.totalmem()) * 10000) / 100}%**\nUżytych rdzeni CPU: **${os.availableParallelism()}**`,
                                ),
                            ),
                    ],
                });

                const timeout = setTimeout(async () => {
                    await interaction.editReply({
                        components: [
                            new djs.ContainerBuilder()
                                .addTextDisplayComponents((text) =>
                                    text.setContent('# Wykonywanie kodu, Proszę o cierpliwość!'),
                                )
                                .addSeparatorComponents((sep) => sep.setSpacing(1))
                                .addTextDisplayComponents((text) =>
                                    text.setContent(
                                        `Zużycie ramu: **${Math.round((1 - os.freemem() / os.totalmem()) * 10000) / 100}%**\nUżytych rdzeni CPU: **${os.availableParallelism()}**`,
                                    ),
                                ),
                        ],
                    });
                    timeout.refresh();
                }, 3000);

                await promiseTimeout(500);

                const $sdata = {
                    log: '[LOG]   | ',
                    warn: '[WARN]  | ',
                    error: '[ERROR] | ',
                    empty: '        | ',
                };
                Object.freeze($sdata);

                const $code = interaction.fields.getTextInputValue('eval_code');
                let $output = '';
                let $err = false;
                var len = 0;

                const { Writable } = require('stream');

                const $msout = new Writable({
                    write(chunk, encoding, callback) {
                        $output += $sdata.log;
                        $output += chunk.toString().split(`\n`).join(`\n${$sdata.empty}`);
                        callback();
                    },
                });
                const $mserr = new Writable({
                    write(chunk, encoding, callback) {
                        $output += $sdata.error;
                        $output += chunk.toString().split(`\n`).join(`\n${$sdata.empty}`);
                        callback();
                    },
                });

                $c = new console.Console({ stdout: $msout, stderr: $mserr });

                try {
                    len = Date.now();
                    var func = async function () {};
                    const codedata = $code
                        .split(/"|'/g)
                        .map((x, i) => (i % 2 === 0 ? { string: x, type: 'code' } : { string: x, type: 'string' }));
                    var imports = autoimports.filter((x) => {
                        return codedata.some(
                            (y) =>
                                y.type === 'code' &&
                                new RegExp(`(\\b|[{\\(\\[])${x.name}(\\b|[}\\)\\].=-])`).test(y.string),
                        );
                    });

                    eval(`func = async function() {
                        ${imports.map((x) => `const ${x.name} = require('${x.package}');`).join('\n')}
                        try {
                            ${$code.replace(/(?:console\.|)(log|error|warn)\(/g, `$c.$1(`)}
                        } catch (err) {
                            $err = true;
                            $c.error(err);
                        }
                    }`);

                    await func();
                    len = Math.abs(len - Date.now());
                    clearTimeout(timeout);
                } catch (e) {
                    $err = true;
                    $c.error(e);
                    clearTimeout(timeout);
                }

                let file = null;
                const comps = [
                    new djs.ContainerBuilder()
                        .addTextDisplayComponents((text) =>
                            text.setContent(
                                !$err
                                    ? `## Kod wykonany poprawnie!\n-# Wykonano przez \`${len}ms\`\n-# Ilość importów: **${imports.length}**`
                                    : '## Złapano błąd w kodzie!',
                            ),
                        )
                        .addSeparatorComponents((sep) => sep.setSpacing(1))
                        .addTextDisplayComponents((text) => text.setContent(`\`\`\`js\n${$code}\`\`\``))
                        .setAccentColor($err ? 0xff0000 : 0x00ff00),
                ];

                if ($output.length <= 1300 && $output.length > 0) {
                    comps.push(new djs.TextDisplayBuilder().setContent('```\n' + $output + '\n```'));
                } else if ($output.length > 0) {
                    file = new djs.AttachmentBuilder(Buffer.from($output, 'utf-8'), { name: 'eval.txt' });
                    comps.push(new djs.FileBuilder().setURL('attachment://eval.txt'));
                }

                await interaction.editReply({
                    files: file ? [file] : null,
                    components: comps,
                });
                return;
            }

            if (interaction.customId === 'bug_report_modal') {
                bot.logger.info(`Zgłoszony błąd przez ${interaction.user.tag}`);
                return;
            }

            if (interaction.customId.startsWith('feedback_submit_')) {
                try {
                    const guildId = interaction.customId.split('_')[2];
                    const reason = interaction.fields.getTextInputValue('reason');
                    const improvement = interaction.fields.getTextInputValue('improvement') || 'Brak sugestii';
                    const rating = interaction.fields.getTextInputValue('rating');

                    const ratingNum = parseInt(rating);
                    if (isNaN(ratingNum) || ratingNum < 1 || ratingNum > 10) {
                        return await interaction.reply({
                            content: formatError('Proszę podać poprawną ocenę od 1 do 10.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    const feedbackChannelId = instance.surveyChannelId;
                    const feedbackChannel = feedbackChannelId
                        ? bot.channels.cache.get(feedbackChannelId) ||
                          (await bot.channels.fetch(feedbackChannelId).catch(() => null))
                        : null;

                    if (feedbackChannel) {
                        const feedbackEmbed = new EmbedBuilder()
                            .setAuthor({ name: 'Nowe wyniki ankiety', iconURL: 'https://cdn3.emoji.gg/emojis/784724-bluemoon.png', url: `${instance.siteUrl}/`})
                            .setColor('#0900af')
                            .addFields(
                                { name: 'Serwer ID', value: `\`${guildId}\``, inline: true },
                                { name: 'Ocena', value: `\`${rating}/10\``, inline: true },
                                {
                                    name: 'Użytkownik',
                                    value: `${interaction.user.tag} (\`${interaction.user.id}\`)`,
                                    inline: false,
                                },
                                {
                                    name: 'Powód usunięcia',
                                    value: reason.length > 1024 ? reason.substring(0, 1021) + '...' : reason,
                                    inline: false,
                                },
                            )
                            .setImage(bot.config.embedImage)

                        if (improvement && improvement !== 'Brak sugestii') {
                            feedbackEmbed.addFields({
                                name: 'Sugestie poprawy',
                                value: improvement.length > 1024 ? improvement.substring(0, 1021) + '...' : improvement,
                                inline: false,
                            });
                        }

                        await feedbackChannel.send({ embeds: [feedbackEmbed] }).catch((e) => {
                            bot.logger.error(`[FEEDBACK] Błąd przy wysyłaniu feedbacku na kanał:`, e);
                        });
                    } else {
                        bot.logger.warn(`[FEEDBACK] Nie znaleziono kanału feedbacku (${feedbackChannelId})`);
                    }

                    await interaction.reply({
                        content: `> ${EMOJI_YES} **・** \`Dziękujemy za wypełnienie ankiety! Twoja opinia pomoże nam ulepszyć bota.\``,
                        flags: ['Ephemeral'],
                    });

                    bot.logger.info(
                        `[FEEDBACK] Otrzymano feedback od ${interaction.user.tag} dla serwera ${guildId} - ocena: ${rating}/10`,
                    );
                } catch (error) {
                    bot.logger.error(`[FEEDBACK] Błąd podczas przetwarzania feedbacku:`, error);
                    await interaction
                        .reply({
                            content: formatError('Wystąpił błąd podczas przesyłania odpowiedzi.'),
                            flags: ['Ephemeral'],
                        })
                        .catch((err) => {
                            bot.logger.warn('[FEEDBACK] Błąd wysyłania odpowiedzi błędu:', err);
                        });
                }
                return;
            }

            if (interaction.customId.includes('_verify_')) {
                const [method, __, userId] = interaction.customId.split('_');

                if (interaction.user.id !== userId) {
                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(`## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Ten formularz nie jest dla Ciebie!`),
                        )
                        .addSeparatorComponents(
                            new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                        )
                        .addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                        );

                    return await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [errorContainer],
                    });
                }

                const session = bot.pendingVerifications?.get(userId);
                if (!session || Date.now() > session.expires) {
                    bot.pendingVerifications?.delete(userId);

                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(parseInt('#F59E0B'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `## ${EMOJI_INFO_BLUE} Czas minął\n<a:strzalkaniebienka:1486064312786092163> Sesja weryfikacji wygasła! Kliknij przycisk weryfikacji ponownie.`,
                            ),
                        )
                        .addSeparatorComponents(
                            new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                        )
                        .addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                        );

                    return await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [errorContainer],
                    });
                }

                const userAnswer = interaction.fields.getTextInputValue('answer').trim().toLowerCase();
                const correctAnswer = session.answer.toLowerCase();

                if (userAnswer === correctAnswer) {
                    try {
                        const member = await interaction.guild.members.fetch(userId);
                        await member.roles.add(session.roleId);

                        if (session.removeRoleId) {
                            await member.roles.remove(session.removeRoleId);
                        }

                        bot.pendingVerifications.delete(userId);

                        let methodName = '';
                        let methodColor = '';
                        switch (method) {
                            case 'captcha':
                                methodName = 'CAPTCHA';
                                methodColor = '#8B5CF6';
                                break;
                            case 'math':
                                methodName = 'Matematyka';
                                methodColor = '#10B981';
                                break;
                            case 'logic':
                                methodName = 'Logika';
                                methodColor = '#3B82F6';
                                break;
                        }

                        const successContainer = new ContainerBuilder()
                            .setAccentColor(parseInt(methodColor.replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## ${EMOJI_YES_BLUE} Weryfikacja Powiodła się!\n<a:strzalkaniebienka:1486064312786092163> Gratulacje! Zostałeś pomyślnie zweryfikowany i otrzymałeś rolę <@&${session.roleId}>.\n\n<a:strzalkaniebienka:1486064312786092163> **Metoda:** ${methodName}`,
                                ),
                            )
                            .addSeparatorComponents(
                                new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                            )
                            .addMediaGalleryComponents((gallery) =>
                                gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                            );

                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [successContainer],
                        });
                    } catch (error) {
                        console.error('Błąd nadawania roli:', error);

                        const errorContainer = new ContainerBuilder()
                            .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Wystąpił błąd podczas nadawania roli! Skontaktuj się z administracją.`,
                                ),
                            )
                            .addSeparatorComponents(
                                new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                            )
                            .addMediaGalleryComponents((gallery) =>
                                gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                            );

                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [errorContainer],
                        });
                    }
                } else {
                    bot.pendingVerifications.delete(userId);

                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `## ${EMOJI_NO} Błędna odpowiedź\n<a:strzalkaniebienka:1486064312786092163> Weryfikacja nie powiodła się. Kliknij przycisk weryfikacji ponownie aby spróbować jeszcze raz.`,
                            ),
                        )
                        .addSeparatorComponents(
                            new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                        )
                        .addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                        );

                    await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [errorContainer],
                    });
                }
                return;
            }

            if (interaction.customId.startsWith('reject_modal_')) {
                const adManagement = require('./btns/ad_management.js');
                await adManagement.execute(interaction, bot);
                return;
            }

            if (interaction.customId === 'changelog_basic_info') {
                try {
                    const version = interaction.fields.getTextInputValue('version');
                    const title = interaction.fields.getTextInputValue('title');
                    const description = interaction.fields.getTextInputValue('description');

                    const existing = await db.prepare('SELECT id FROM changelogs WHERE version = ?').get(version);
                    if (existing) {
                        return interaction.reply({
                            flags: ['Ephemeral'],
                            components: [
                                new ContainerBuilder()
                                    .addTextDisplayComponents((text) =>
                                        text.setContent(
                                            `# ❌ Wersja już istnieje\nChangelog dla wersji **${version}** już istnieje w bazie danych.`,
                                        ),
                                    )
                                    .addMediaGalleryComponents((media) =>
                                        media.addItems((item) => item.setURL(bot.config.embedImage)),
                                    ),
                            ],
                        });
                    }

                    const tempData = {
                        version,
                        title,
                        description: description || null,
                        author_id: interaction.user.id,
                        timestamp: Date.now(),
                        changes: [],
                    };

                    bot.tempChangelogData = bot.tempChangelogData || {};
                    bot.tempChangelogData[interaction.user.id] = tempData;

                    const changesContainer = createChangesContainer(tempData, bot);

                    await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [changesContainer],
                    });
                } catch (error) {
                    console.error('Błąd przy przetwarzaniu podstawowych informacji:', error);
                    await interaction.reply({
                        content: formatError('Wystąpił błąd podczas przetwarzania formularza.'),
                        flags: ['Ephemeral'],
                    });
                }
                return;
            }

            if (interaction.customId.startsWith('changelog_change_modal_')) {
                try {
                    const changeType = interaction.customId.replace('changelog_change_modal_', '');
                    const description = interaction.fields.getTextInputValue('change_description');
                    const tempData = bot.tempChangelogData?.[interaction.user.id];

                    if (tempData) {
                        tempData.changes.push({
                            type: changeType,
                            description: description,
                        });

                        const updatedContainer = createChangesContainer(tempData, bot);

                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [updatedContainer],
                        });
                    }
                } catch (error) {
                    console.error('Błąd przy dodawaniu zmiany:', error);
                    await interaction.reply({
                        content: formatError('Wystąpił błąd podczas dodawania zmiany.'),
                        flags: ['Ephemeral'],
                    });
                }
                return;
            }
        }

        if (interaction.isButton()) {
            if (interaction.customId?.startsWith('owner_survey_open_')) {
                const modal = new ModalBuilder()
                    .setCustomId(interaction.customId.replace('owner_survey_open_', 'owner_survey_submit_'))
                    .setTitle('Ankieta dla wlascicieli serwerow')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('survey_missing')
                                .setLabel('Czego brakuje Ci w bocie?')
                                .setPlaceholder('Jakie funkcje chcialbys/chcialabys dodac?')
                                .setStyle(TextInputStyle.Paragraph)
                                .setRequired(true)
                                .setMaxLength(1000),
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('survey_rating')
                                .setLabel('Jak oceniasz bota? (1-10)')
                                .setPlaceholder('Wpisz liczbe od 1 do 10')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                                .setMaxLength(2),
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('survey_usage')
                                .setLabel('Do czego uzywasz bota najczesciej?')
                                .setPlaceholder('Np. moderacja, tickety, rankingi, ankiety...')
                                .setStyle(TextInputStyle.Paragraph)
                                .setRequired(true)
                                .setMaxLength(1000),
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('survey_recommend')
                                .setLabel('Czy polecilbys/polecilabys bota innym?')
                                .setPlaceholder('Tak / Nie / Raczej tak / Raczej nie + dlaczego')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                                .setMaxLength(200),
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('survey_useful')
                                .setLabel('Czy bot jest dla Ciebie przydatny?')
                                .setPlaceholder('Tak/Nie i krotko dlaczego')
                                .setStyle(TextInputStyle.Short)
                                .setRequired(true)
                                .setMaxLength(200),
                        ),
                    );

                await interaction.showModal(modal);
                return;
            }

            if (interaction.customId?.startsWith('modapprove_') || interaction.customId?.startsWith('modreject_')) {
                await handleModerationApprovalButton(interaction, bot);
                return;
            }

            if (interaction.customId === 'help_back_to_main') {
                const pomocCommand = global.Ptaszunio?.commandsData?.get('pomoc');
                if (pomocCommand && pomocCommand.showAllCommands) {
                    try {
                        if (interaction.replied || interaction.deferred) {
                            await pomocCommand.showAllCommands(interaction, bot);
                        } else {
                            await interaction.deferUpdate();
                            await pomocCommand.showAllCommands(interaction, bot);
                        }
                    } catch (error) {
                        console.error('Błąd przy powrocie do głównego menu:', error);
                    }
                }
                return;
            }

            if (interaction.customId?.startsWith('reaction_details:')) {
                try {
                    const parts = interaction.customId.split(':');
                    const sub = parts[1];
                    const authorId = parts[2];
                    const targetId = parts[3];
                    const timestamp = parts[4] ? parseInt(parts[4]) : Math.floor(Date.now() / 1000);

                    if (interaction.user.id !== authorId) {
                        return await interaction.reply({
                            content: formatError('Nie możesz wyświetlić szczegółów tej reakcji.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    const reactionMap = {
                        głaskanie: { color: '#FF69B4', category: 'uczucia', intensity: 'delikatne' },
                        uścisk: { color: '#FFB6C1', category: 'uczucia', intensity: 'ciepłe' },
                        pocałunek: { color: '#FF1493', category: 'uczucia', intensity: 'romantyczne' },
                        uśmiech: { color: '#FFD700', category: 'pozytywne', intensity: 'pogodne' },
                        smutek: { color: '#4682B4', category: 'smutek', intensity: 'melancholijne' },
                        płacz: { color: '#6495ED', category: 'smutek', intensity: 'emocjonalne' },
                        śmiech: { color: '#32CD32', category: 'pozytywne', intensity: 'radosne' },
                        mrugnięcie: { color: '#FF6347', category: 'zabawne', intensity: 'zalotne' },
                        rumieniec: { color: '#FFA07A', category: 'uczucia', intensity: 'nieśmiałe' },
                        klaskanie: { color: '#FF8C00', category: 'wsparcie', intensity: 'entuzjastyczne' },
                        taniec: { color: '#9370DB', category: 'pozytywne', intensity: 'energiczne' },
                        szczęście: { color: '#FFA500', category: 'pozytywne', intensity: 'promienne' },
                        miłość: { color: '#DC143C', category: 'uczucia', intensity: 'namiętne' },
                        nie: { color: '#CD5C5C', category: 'neutralne', intensity: 'zdecydowane' },
                        tak: { color: '#228B22', category: 'pozytywne', intensity: 'potwierdzające' },
                        wzruszenie: { color: '#A9A9A9', category: 'neutralne', intensity: 'obojętne' },
                        machanie: { color: '#87CEEB', category: 'neutralne', intensity: 'przyjazne' },
                        szturchnięcie: { color: '#DAA520', category: 'zabawne', intensity: 'zaczepne' },
                        klaps: { color: '#B22222', category: 'zabawne', intensity: 'figlarne' },
                        przytulanie: { color: '#DDA0DD', category: 'uczucia', intensity: 'przytulne' },
                        lizanie: { color: '#FF69B4', category: 'zabawne', intensity: 'głupkowate' },
                        przeprosiny: { color: '#6A5ACD', category: 'neutralne', intensity: 'przepraszające' },
                        spojrzenie: { color: '#800080', category: 'neutralne', intensity: 'intensywne' },
                        kciuk: { color: '#32CD32', category: 'wsparcie', intensity: 'zatwierdzające' },
                        radość: { color: '#FF69B4', category: 'pozytywne', intensity: 'ekstatyczne' },
                    };

                    const meta = reactionMap[sub] || { color: '#9048ac', category: 'neutralne', intensity: 'info' };
                    const parseColor = (hex) => parseInt((hex || '#9048ac').replace(/^#/, ''), 16);

                    const infoContainer = new ContainerBuilder()
                        .setAccentColor(parseColor(meta.color))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `${'<:topggDotPurple:1381737706878537858>'} **Typ reakcji:** ${meta.intensity}\n` +
                                    `${'<:topggDotPurple:1381737706878537858>'} **Kategoria:** ${meta.category}\n` +
                                    `${'<:topggDotPurple:1381737706878537858>'} **Użytkownik:** <@${authorId}>\n` +
                                    `${targetId !== authorId ? '<:topggDotPurple:1381737706878537858> **Cel:** <@' + targetId + '>\n' : ''}` +
                                    `${'<:topggDotPurple:1381737706878537858>'} **Czas:** <t:${timestamp}:R>`,
                            ),
                        );

                    if (bot.config.embedImage) {
                        infoContainer.addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                        );
                    }

                    await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [infoContainer],
                    });
                } catch (e) {
                    await interaction
                        .reply({ content: formatError('Nie udało się wyświetlić szczegółów.'), flags: ['Ephemeral'] })
                        .catch((err) => {
                            bot.logger.warn('[PROPOSAL] Błąd wyświetlenia szczegółów:', err);
                        });
                }
                return;
            }

            if (interaction.customId?.startsWith('bug_')) {
                try {
                    const [action, reportId] = interaction.customId.split('_').slice(1);
                    const getReportFromDB = async (reportId) => {
                        try {
                            const db = interaction.client.db || bot.db;
                            if (!db) {
                                return null;
                            }

                            let report = await db.prepare('SELECT * FROM bug_reports WHERE id = ?').get(reportId);

                            if (!report) {
                                report = await db
                                    .prepare('SELECT * FROM bug_reports WHERE message_id = ?')
                                    .get(reportId);
                            }

                            if (!report) {
                                report = await db
                                    .prepare('SELECT * FROM bug_reports WHERE created_at = ?')
                                    .get(reportId);
                            }

                            return report;
                        } catch (error) {
                            console.error('Błąd pobierania zgłoszenia z bazy:', error);
                            return null;
                        }
                    };

                    const updateReportStatus = async (reportId, status) => {
                        try {
                            const db = interaction.client.db || bot.db;
                            if (!db) return false;
                            await db
                                .prepare('UPDATE bug_reports SET status = ?, updated_at = ? WHERE id = ?')
                                .run(status, Date.now(), reportId);
                            return true;
                        } catch (error) {
                            console.error('Błąd aktualizacji statusu zgłoszenia:', error);
                            return false;
                        }
                    };

                    const EMOJI_YES = '<a:check_yes:1376280971141447882>';
                    const EMOJI_NO = '<a:No:1376280947669864479>';

                    if (action === 'check') {
                        const reportData = await getReportFromDB(reportId);

                        if (!reportData) {
                            return interaction.reply({
                                content: formatError('Nie znaleziono zgłoszenia w bazie danych.'),
                                flags: ['Ephemeral'],
                            });
                        }

                        const statusMap = {
                            pending: { emoji: '🟡', text: 'Oczekuje na przegląd', color: '#f59e0b' },
                            viewed: { emoji: '🔵', text: 'Obejrzane', color: '#3B82F6' },
                            in_progress: { emoji: '🟠', text: 'W trakcie', color: '#EAB308' },
                            resolved: { emoji: '🟢', text: 'Rozwiązane', color: '#10B981' },
                        };

                        const status = statusMap[reportData.status] || statusMap['pending'];

                        const updatedContainer = new ContainerBuilder()
                            .setAccentColor(parseInt((bot.config.mainColor || '#10B981').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## ${EMOJI_YES_BLUE} Zgłoszenie #${reportData.id || reportId} Wysłane!\n<a:strzalkaniebienka:1486064312786092163> Twoje zgłoszenie zostało pomyślnie przekazane administratorom. Dziękujemy za pomoc w ulepszaniu Ptaszunio!\n\n<a:strzalkaniebienka:1486064312786092163> **Temat:** ${reportData.subject.slice(0, 100)}\n<a:strzalkaniebienka:1486064312786092163> **Status:** ${status.emoji} ${status.text}\n<a:strzalkaniebienka:1486064312786092163> **Data:** <t:${Math.floor((reportData.updated_at || Date.now()) / 1000)}:R>`,
                                ),
                            );

                        if (bot.config.embedImage) {
                            updatedContainer.addMediaGalleryComponents((gallery) =>
                                gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                            );
                        }

                        await interaction.update({
                            flags: ['IsComponentsV2'],
                            components: createBugReportMessageComponents(updatedContainer, reportData.id || reportId),
                        });
                        return;
                    }

                    if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
                        return interaction.reply({
                            content: formatError('Brak uprawnień do zarządzania zgłoszeniami.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    const reportData = getReportFromDB(reportId);
                    if (!reportData) {
                        return interaction.reply({
                            content: formatError('Nie znaleziono zgłoszenia.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    let newStatus = reportData.status;
                    let newContent = interaction.message.components[0].components[0].data.content;
                    let newColor = '#f59e0b';

                    if (action === 'ack') {
                        newStatus = 'viewed';
                        newContent = newContent.replace(
                            /🟡 Oczekuje na przegląd|🟠 W trakcie|🟢 Rozwiązane/g,
                            '🔵 Obejrzane',
                        );
                        newColor = '#3B82F6';
                    } else if (action === 'progress') {
                        newStatus = 'in_progress';
                        newContent = newContent.replace(
                            /🟡 Oczekuje na przegląd|🔵 Obejrzane|🟢 Rozwiązane/g,
                            '🟠 W trakcie',
                        );
                        newColor = '#EAB308';
                    } else if (action === 'resolve') {
                        newStatus = 'resolved';
                        newContent = newContent.replace(
                            /🟡 Oczekuje na przegląd|🔵 Obejrzane|🟠 W trakcie/g,
                            '🟢 Rozwiązane',
                        );
                        newColor = '#10B981';
                    } else if (action === 'contact') {
                        const user = await interaction.client.users.fetch(reportData.user_id).catch(() => null);
                        if (!user) {
                            return interaction.reply({
                                content: formatError('Nie znaleziono użytkownika.'),
                                flags: ['Ephemeral'],
                            });
                        }

                        const contactContainer = new ContainerBuilder()
                            .setAccentColor(parseInt('#3B82F6'.replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## 📞 Skontaktuj się z:\n**Użytkownik:** ${user.tag}\n**ID:** \`${user.id}\`\n**Zgłoszenie:** #${reportData.id || reportId}\n**Temat:** ${reportData.subject.slice(0, 50)}`,
                                ),
                            );

                        if (bot.config.embedImage) {
                            contactContainer.addMediaGalleryComponents((gallery) =>
                                gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                            );
                        }

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [contactContainer],
                        });
                    }

                    const updatedContainer = new ContainerBuilder()
                        .setAccentColor(parseInt(newColor.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(new TextDisplayBuilder().setContent(newContent));

                    if (bot.config.embedImage) {
                        updatedContainer.addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                        );
                    }

                    await interaction.message.edit({
                        flags: ['IsComponentsV2'],
                        components: createBugReportMessageComponents(updatedContainer, reportData.id || reportId),
                    });

                    await updateReportStatus(reportData.id || reportId, newStatus);

                    await interaction.reply({
                        content: `${EMOJI_YES} Zgłoszenie zaktualizowane do statusu: ${newStatus}.`,
                        flags: ['Ephemeral'],
                    });
                } catch (err) {
                    const EMOJI_NO = '<a:No:1376280947669864479>';
                    bot.logger.error('[Błąd obsługi przycisku bug_]:', err);
                    await interaction
                        .reply({
                            content: formatError('Wystąpił błąd podczas obsługi przycisku.'),
                            flags: ['Ephemeral'],
                        })
                        .catch((e) => {
                            bot.logger.warn('[BUG_REPORT] Błąd wysyłania błędu:', e);
                        });
                }
                return;
            }

            if (interaction.customId.startsWith('feedback_modal_')) {
                try {
                    const guildId = interaction.customId.split('_')[2];

                    const modal = new ModalBuilder()
                        .setCustomId(`feedback_submit_${guildId}`)
                        .setTitle('Ankieta - Powód usunięcia bota');

                    const reasonInput = new TextInputBuilder()
                        .setCustomId('reason')
                        .setLabel('Jaki był główny powód usunięcia bota?')
                        .setPlaceholder('np. brak potrzebnych funkcji, problemy z działaniem, etc.')
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(1000);

                    const improvementInput = new TextInputBuilder()
                        .setCustomId('improvement')
                        .setLabel('Co moglibyśmy poprawić?')
                        .setPlaceholder('Twoje sugestie są dla nas bardzo cenne...')
                        .setStyle(TextInputStyle.Paragraph)
                        .setRequired(false)
                        .setMaxLength(1000);

                    const ratingInput = new TextInputBuilder()
                        .setCustomId('rating')
                        .setLabel('Ogólna ocena bota (1-10)')
                        .setPlaceholder('Wpisz liczbę od 1 do 10')
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true)
                        .setMaxLength(2);

                    modal.addComponents(
                        new ActionRowBuilder().addComponents(reasonInput),
                        new ActionRowBuilder().addComponents(improvementInput),
                        new ActionRowBuilder().addComponents(ratingInput),
                    );

                    await interaction.showModal(modal);
                } catch (error) {
                    bot.logger.error(`[FEEDBACK] Błąd podczas otwierania modala:`, error);
                    await interaction
                        .reply({
                            content: formatError('Wystąpił błąd podczas otwierania formularza.'),
                            flags: ['Ephemeral'],
                        })
                        .catch((err) => {
                            bot.logger.warn('[FEEDBACK] Błąd wysyłania błędu otwarcia modala:', err);
                        });
                }
                return;
            }

            if (interaction.customId.startsWith('verify_')) {
                const [_, method, guildId] = interaction.customId.split('_');

                const settings = await bot.db
                    .prepare('SELECT * FROM verification_settings WHERE guildId = ?')
                    .get(guildId);
                if (!settings) {
                    return await interaction.reply({
                        content: formatError('System weryfikacji nie jest skonfigurowany!'),
                        flags: ['Ephemeral'],
                    });
                }

                const member = interaction.member;
                if (member.roles.cache.has(settings.role_id)) {
                    return await interaction.reply({
                        content: `${EMOJI_YES} Już jesteś zweryfikowany!`,
                        flags: ['Ephemeral'],
                    });
                }

                await startVerificationProcess(interaction, method, settings, bot);
                return;
            }

            if (interaction.customId.startsWith('open_')) {
                const [_, method, __, userId] = interaction.customId.split('_');

                if (interaction.user.id !== userId) {
                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(parseInt('#EF4444'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(`## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Ten formularz nie jest dla Ciebie!`),
                        )
                        .addSeparatorComponents(
                            new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                        )
                        .addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                        );

                    return await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [errorContainer],
                    });
                }

                const session = bot.pendingVerifications?.get(userId);
                if (!session || Date.now() > session.expires) {
                    bot.pendingVerifications?.delete(userId);

                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(parseInt('#F59E0B'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `## ${EMOJI_INFO_BLUE} Czas minął\n<a:strzalkaniebienka:1486064312786092163> Sesja weryfikacji wygasła! Kliknij przycisk weryfikacji ponownie.`,
                            ),
                        )
                        .addSeparatorComponents(
                            new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true),
                        )
                        .addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                        );

                    return await interaction.reply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [errorContainer],
                    });
                }

                let modal;
                if (method === 'captcha') {
                    modal = new ModalBuilder()
                        .setCustomId(`captcha_verify_${userId}`)
                        .setTitle('Weryfikacja CAPTCHA')
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId('answer')
                                    .setLabel('Wpisz tekst z obrazka')
                                    .setStyle(TextInputStyle.Short)
                                    .setRequired(true)
                                    .setMinLength(4)
                                    .setMaxLength(8)
                                    .setPlaceholder('Wpisz tekst z obrazka'),
                            ),
                        );
                } else if (method === 'math') {
                    const challenge = generateMathChallenge();
                    session.answer = challenge.answer.toString();

                    modal = new ModalBuilder()
                        .setCustomId(`math_verify_${userId}`)
                        .setTitle('Weryfikacja Matematyczna')
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId('answer')
                                    .setLabel(`Rozwiąż: ${challenge.question}`)
                                    .setStyle(TextInputStyle.Short)
                                    .setRequired(true)
                                    .setPlaceholder('Wpisz wynik')
                                    .setMaxLength(10),
                            ),
                        );
                } else if (method === 'logic') {
                    const challenge = generateLogicChallenge();
                    session.answer = challenge.answer.toLowerCase();

                    modal = new ModalBuilder()
                        .setCustomId(`logic_verify_${userId}`)
                        .setTitle('Weryfikacja Logiczna')
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId('answer')
                                    .setLabel('Odpowiedz na pytanie')
                                    .setStyle(TextInputStyle.Short)
                                    .setRequired(true)
                                    .setPlaceholder(challenge.question)
                                    .setMaxLength(50),
                            ),
                        );
                }

                await interaction.showModal(modal);
                return;
            }

            if (interaction.customId.startsWith('changelog_')) {
                try {
                    const tempData = bot.tempChangelogData?.[interaction.user.id];

                    switch (interaction.customId) {
                        case 'changelog_add_new': {
                            if (!bot.config.owners?.includes(interaction.user.id)) return;

                            const modal = new ModalBuilder()
                                .setCustomId('changelog_basic_info')
                                .setTitle('Dodaj nowy changelog - Krok 1/2')
                                .addComponents(
                                    new ActionRowBuilder().addComponents(
                                        new TextInputBuilder()
                                            .setCustomId('version')
                                            .setLabel('Wersja bota')
                                            .setPlaceholder('np. 2.1.0')
                                            .setStyle(TextInputStyle.Short)
                                            .setRequired(true)
                                            .setMaxLength(20),
                                    ),
                                    new ActionRowBuilder().addComponents(
                                        new TextInputBuilder()
                                            .setCustomId('title')
                                            .setLabel('Tytuł aktualizacji')
                                            .setPlaceholder('np. Major Update - System Ticketów')
                                            .setStyle(TextInputStyle.Short)
                                            .setRequired(true)
                                            .setMaxLength(100),
                                    ),
                                    new ActionRowBuilder().addComponents(
                                        new TextInputBuilder()
                                            .setCustomId('description')
                                            .setLabel('Krótki opis (opcjonalnie)')
                                            .setPlaceholder('Główny opis zmian w tej wersji...')
                                            .setStyle(TextInputStyle.Paragraph)
                                            .setRequired(false)
                                            .setMaxLength(500),
                                    ),
                                );

                            await interaction.showModal(modal);
                            break;
                        }

                        case 'changelog_final_save': {
                            if (!tempData || tempData.changes.length === 0) {
                                return interaction.reply({
                                    content: formatError('Brak danych do zapisania!'),
                                    flags: ['Ephemeral'],
                                });
                            }

                            await db
                                .prepare(
                                    `
                                INSERT INTO changelogs (version, title, description, changes, timestamp, author_id)
                                VALUES (?, ?, ?, ?, ?, ?)
                            `,
                                )
                                .run(
                                    tempData.version,
                                    tempData.title,
                                    tempData.description,
                                    JSON.stringify(tempData.changes),
                                    tempData.timestamp,
                                    tempData.author_id,
                                );

                            delete bot.tempChangelogData[interaction.user.id];

                            await interaction.update({
                                flags: ['IsComponentsV2'],
                                components: [
                                    new ContainerBuilder()
                                        .addTextDisplayComponents((text) =>
                                            text.setContent(
                                                `## ${EMOJI_YES_BLUE} Changelog zapisany!\n### Wersja ${tempData.version}\n#### ${tempData.title}\n\n<a:strzalkaniebienka:1486064312786092163> Pomyślnie dodano changelog z ${tempData.changes.length} zmianami.`,
                                            ),
                                        )
                                        .addMediaGalleryComponents((media) =>
                                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                                        ),
                                ],
                            });
                            break;
                        }

                        case 'changelog_cancel': {
                            delete bot.tempChangelogData[interaction.user.id];
                            await interaction.update({
                                flags: ['IsComponentsV2'],
                                components: [
                                    new ContainerBuilder()
                                        .addTextDisplayComponents((text) =>
                                            text.setContent(`## ${EMOJI_NO} Anulowano dodawanie changeloga`),
                                        )
                                        .addMediaGalleryComponents((media) =>
                                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                                        ),
                                ],
                            });
                            break;
                        }

                        case 'changelog_back': {
                            const changelogs = await db
                                .prepare(
                                    'SELECT version, title, timestamp FROM changelogs ORDER BY timestamp DESC LIMIT 10',
                                )
                                .all();
                            const container = await createChangelogListContainer(changelogs, bot);
                            await interaction.update({
                                flags: ['IsComponentsV2'],
                                components: [container],
                            });
                            break;
                        }
                    }
                } catch (error) {
                    console.error('Błąd w handlerze changelogów:', error);
                    await interaction.reply({
                        content: formatError('Wystąpił błąd podczas przetwarzania żądania.'),
                        flags: ['Ephemeral'],
                    });
                }
                return;
            }

            if (interaction.customId.startsWith('proposal_vote_')) {
                try {
                    const [_, __, voteType, proposalId] = interaction.customId.split('_');
                    const proposal = await bot.db
                        .prepare('SELECT * FROM proposals WHERE proposalId = ?')
                        .get(proposalId);

                    if (!proposal) {
                        return interaction.reply({
                            content: formatError('Propozycja nie istnieje!'),
                            flags: ['Ephemeral'],
                            allowedMentions: { parse: [] },
                        });
                    }

                    const updateVote = async (voteType, proposalId, userId) => {
                        const existingVote = await bot.db
                            .prepare(`SELECT voteType FROM proposal_votes WHERE proposalId = ? AND userId = ?`)
                            .get(proposalId, userId);

                        if (existingVote) {
                            if (existingVote.voteType === voteType) {
                                await bot.db
                                    .prepare(`DELETE FROM proposal_votes WHERE proposalId = ? AND userId = ?`)
                                    .run(proposalId, userId);

                                const voteField = voteType === 'for' ? 'votesFor' : 'votesAgainst';
                                await bot.db
                                    .prepare(
                                        `UPDATE proposals SET ${voteField} = GREATEST(${voteField} - 1, 0) WHERE proposalId = ?`,
                                    )
                                    .run(proposalId);

                                return { removedVote: true, removedVoteType: voteType };
                            }

                            await bot.db
                                .prepare(`UPDATE proposal_votes SET voteType = ? WHERE proposalId = ? AND userId = ?`)
                                .run(voteType, proposalId, userId);

                            const oldVoteField = existingVote.voteType === 'for' ? 'votesFor' : 'votesAgainst';
                            const newVoteField = voteType === 'for' ? 'votesFor' : 'votesAgainst';
                            await bot.db
                                .prepare(
                                    `UPDATE proposals SET ${oldVoteField} = ${oldVoteField} - 1, ${newVoteField} = ${newVoteField} + 1 WHERE proposalId = ?`,
                                )
                                .run(proposalId);
                        } else {
                            await bot.db
                                .prepare(`INSERT INTO proposal_votes (proposalId, userId, voteType) VALUES (?, ?, ?)`)
                                .run(proposalId, userId, voteType);

                            const updateField = voteType === 'for' ? 'votesFor' : 'votesAgainst';
                            await bot.db
                                .prepare(
                                    `UPDATE proposals SET ${updateField} = ${updateField} + 1 WHERE proposalId = ?`,
                                )
                                .run(proposalId);
                        }
                        return { changedVote: true };
                    };

                    const userId = interaction.user.id;
                    const userVotesRow = await bot.db.prepare('SELECT COUNT(*) as total FROM proposal_votes WHERE userId = ?').get(userId);
                    const totalUserVotes = userVotesRow?.total || 0;
                    try {
                        const { checkAndAwardQuestBadges } = require('../utils/badges');
                        await checkAndAwardQuestBadges(userId, 'voting', totalUserVotes);
                    } catch (badgeError) {
                        console.error('[BADGE] Error checking voting badges:', badgeError);
                    }

                    const result = await updateVote(voteType, proposalId, userId);

                    const updatedProposal = await bot.db
                        .prepare('SELECT * FROM proposals WHERE proposalId = ?')
                        .get(proposalId);
                    const totalVotes = updatedProposal.votesFor + updatedProposal.votesAgainst;
                    const forPercentage = totalVotes ? ((updatedProposal.votesFor / totalVotes) * 100).toFixed(1) : 0;
                    const againstPercentage = totalVotes
                        ? ((updatedProposal.votesAgainst / totalVotes) * 100).toFixed(1)
                        : 0;

                    const guildSettings = await bot.db
                        .prepare('SELECT proposalMessage, proposalColor FROM guilds WHERE guildId = ?')
                        .get(interaction.guild.id);
                    const imageLabel = updatedProposal.imageUrl
                        ? `[Zobacz zdjęcie](${updatedProposal.imageUrl})`
                        : 'Brak załączonego zdjęcia';
                    const defaultMessage = `Nowa propozycja od {{user}}!\n\nTreść: {{content}}\nZdjęcie: {{image}}`;
                    let customMessage = guildSettings.proposalMessage || defaultMessage;

                    let compV2Components;
                    try {
                        compV2Components = createCompV2OnSyntax(customMessage, [
                            { from: /{{user}}/gi, to: `<@${updatedProposal.authorId}>` },
                            {
                                from: /{{user\.display_name}}/gi,
                                to:
                                    interaction.guild.members.cache.get(updatedProposal.authorId)?.displayName ||
                                    'Nieznany użytkownik',
                            },
                            {
                                from: /{{user\.name}}/gi,
                                to:
                                    interaction.guild.members.cache.get(updatedProposal.authorId)?.user.username ||
                                    'Nieznany użytkownik',
                            },
                            { from: /{{user\.id}}/gi, to: updatedProposal.authorId },
                            { from: /{{server}}/gi, to: interaction.guild.name },
                            { from: /{{server\.id}}/gi, to: interaction.guild.id },
                            { from: /{{content}}/gi, to: updatedProposal.content },
                            { from: /{{image}}/gi, to: imageLabel },
                            { from: /{{timestamp}}/gi, to: `<t:${Math.floor(updatedProposal.createdAt / 1000)}:R>` },
                        ]);
                    } catch (e) {
                        bot.logger.error(`[PROPOSALS] Błąd analizy składni CompV2 podczas aktualizacji:`, e);
                        return interaction.reply({
                            content: formatError('Błąd analizy składni wiadomości. Skontaktuj się z administracją.'),
                            flags: ['Ephemeral'],
                            allowedMentions: { parse: [] },
                        });
                    }

                    if (updatedProposal.imageUrl) {
                        const proposalMedia = new MediaGalleryBuilder().addItems((item) =>
                            item.setURL(updatedProposal.imageUrl),
                        );
                        if (compV2Components.at(-1) instanceof ContainerBuilder)
                            compV2Components.at(-1).addMediaGalleryComponents(proposalMedia);
                        else compV2Components.push(proposalMedia);
                    }

                    const guildHasPremium = !!db
                        .prepare('SELECT guildId FROM premium WHERE guildId = ?')
                        .get(interaction.guild.Id);

                    const votingRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`proposal_vote_for_${proposalId}`)
                            .setLabel(`ㅤㅤ✅ ZA (${forPercentage}%) - ${updatedProposal.votesFor}ㅤㅤㅤ`)
                            .setStyle(2),
                        new ButtonBuilder()
                            .setCustomId(`proposal_vote_against_${proposalId}`)
                            .setLabel(`ㅤㅤ❌ PRZECIW (${againstPercentage}%) - ${updatedProposal.votesAgainst}ㅤㅤㅤ`)
                            .setStyle(2),
                    );

                    if (compV2Components.at(-1) instanceof ContainerBuilder)
                        compV2Components.at(-1).addActionRowComponents(votingRow);
                    else compV2Components.push(votingRow);

                    if (bot.config.embedImage && !guildHasPremium) {
                        const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                        if (compV2Components.at(-1) instanceof ContainerBuilder)
                            compV2Components.at(-1).addMediaGalleryComponents(sep);
                        else compV2Components.push(sep);
                    }

                    await interaction.update({
                        flags: ['IsComponentsV2'],
                        components: compV2Components,
                        allowedMentions: { parse: [] },
                    });

                    const statusContainer = new ContainerBuilder()
                        .setAccentColor(parseInt((bot.config.mainColor || '#10B981').replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                result.removedVote
                                    ? `${EMOJI_YES} Głos ${result.removedVoteType === 'for' ? 'za' : 'przeciw'} został usunięty.`
                                    : `${EMOJI_YES} Głos ustawiono na: ${voteType === 'for' ? 'jestem za' : 'jestem przeciw'}!`,
                            ),
                        );
                    if (bot.config.embedImage) {
                        statusContainer.addMediaGalleryComponents((gallery) =>
                            gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                        );
                    }
                    await interaction.followUp({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [statusContainer],
                        allowedMentions: { parse: [] },
                    });

                    bot.logger.info(
                        `[PROPOSALS] Użytkownik ${interaction.user.tag} (${interaction.user.id}) ${result.removedVote ? 'usunął' : 'ustawił'} głos na ${voteType} dla propozycji ${proposalId}`,
                    );
                } catch (error) {
                    await logInteractionError(bot, 'PROPOSALS_VOTING', interaction, error, {
                        proposalId,
                        voteType,
                    });
                    if (interaction.replied || interaction.deferred) {
                        await interaction
                            .followUp({
                                content: formatError('Wystąpił błąd podczas głosowania. Skontaktuj się z administracją.'),
                                flags: ['Ephemeral'],
                                allowedMentions: { parse: [] },
                            })
                            .catch((err) => {
                                bot.logger.warn('[PROPOSAL] Błąd wysyłania followUp błędu:', err);
                            });
                    } else {
                        await interaction
                            .reply({
                                content: formatError('Wystąpił błąd podczas głosowania. Skontaktuj się z administracją.'),
                                flags: ['Ephemeral'],
                                allowedMentions: { parse: [] },
                            })
                            .catch((err) => {
                                bot.logger.warn('[PROPOSAL] Błąd wysyłania błędu głosu:', err);
                            });
                    }
                }
                return;
            }
            if (interaction.customId.startsWith('approve_report_')) {
                const reportId = interaction.customId.split('_')[2];

                if (
                    interaction.guild.id !== process.env.MAIN_GUILD_ID ||
                    !interaction.member.permissions.has(PermissionsBitField.Flags.ManageMessages)
                ) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} Tylko moderatorzy głównego serwera bota mogą zatwierdzać zgłoszenia!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const report = await bot.db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
                if (!report) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} Zgłoszenie nie zostało znalezione!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                if (report.status !== 'pending') {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} To zgłoszenie zostało już przetworzone!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                await bot.db
                    .prepare('UPDATE reports SET status = ?, verifier_id = ?, verified_at = ? WHERE id = ?')
                    .run('approved', interaction.user.id, Date.now(), reportId);

                const mainSettings = await bot.db
                    .prepare('SELECT * FROM report_settings WHERE guild_id = ?')
                    .get(process.env.MAIN_GUILD_ID);
                if (!mainSettings || !mainSettings.announcement_channel_id) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} Główny kanał ogłoszeniowy nie jest skonfigurowany!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const mainChannel = bot.channels.cache.get(mainSettings.announcement_channel_id);
                if (!mainChannel) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} Główny kanał ogłoszeniowy nie istnieje!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const targetUser = await bot.users.fetch(report.user_id).catch(() => null);
                const reporterUser = await bot.users.fetch(report.reporter_id).catch(() => null);

                const announcementEmbed = new EmbedBuilder()
                    .setColor('#ff0000')
                    .setAuthor({
                        name: 'Uwaga! Nowe Zgłoszenie',
                        iconURL:
                            'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png',
                    })
                    .setThumbnail(targetUser?.displayAvatarURL({ dynamic: true }) || null)
                    .setDescription(
                        `Ptaszunio ostrzega przed następującym użytkownikiem zgłoszonym. Zgłoszenie #${reportId} zostało **Zatwierdzone**`,
                    )
                    .addFields(
                        {
                            name: '•  Zgłoszony użytkownik',
                            value: `${targetUser?.tag || 'Nieznany'} (${report.user_id})`,
                            inline: false,
                        },
                        {
                            name: '•  Zgłaszający/a',
                            value: `${reporterUser?.tag || 'Nieznany'} (${report.reporter_id})`,
                            inline: false,
                        },
                        { name: '•  Powód', value: `\`${report.reason}\``, inline: false },
                        {
                            name: '•  Zweryfikował/a',
                            value: `${interaction.user.tag} (${interaction.user.id})`,
                            inline: false,
                        },
                    );

                if (report.evidence_urls) {
                    try {
                        const evidenceUrls = JSON.parse(report.evidence_urls);
                        if (evidenceUrls && evidenceUrls.length > 0) {
                            announcementEmbed.setImage(evidenceUrls[0]);
                            announcementEmbed.addFields({
                                name: '•  Dowód',
                                value: 'Zobacz obrazek powyżej',
                                inline: false,
                            });
                        } else {
                            announcementEmbed.setImage(bot.config.embedImage || null);
                        }
                    } catch (error) {
                        console.error('Błąd parsowania evidence_urls:', error);
                        announcementEmbed.setImage(bot.config.embedImage || null);
                    }
                } else {
                    announcementEmbed.setImage(bot.config.embedImage || null);
                }
                const announcementMessage = await mainChannel.send({ embeds: [announcementEmbed] });
                await announcementMessage.crosspost();

                const disabledButtons = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('approved_disabled')
                        .setLabel('Zatwierdzone')
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(true),
                    new ButtonBuilder()
                        .setCustomId('rejected_disabled')
                        .setLabel('Odrzucone')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
                );

                await interaction.update({
                    embeds: [interaction.message.embeds[0]],
                    components: [disabledButtons],
                });

                try {
                    const reporter = await bot.users.fetch(report.reporter_id);
                    const acceptEmbed = new EmbedBuilder()
                        .setColor('#00ff00')
                        .setAuthor({
                            name: 'Zgłoszenie Zatwierdzone!',
                            iconURL:
                                'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png',
                        })
                        .setDescription(
                            `Twoje zgłoszenie zostało **zatwierdzone** przez weryfikatora!\n\nZgłoszony użytkownik: ${targetUser?.tag || 'Nieznany'}\nPowód: \`${report.reason}\``,
                        )
                        .setImage(bot.config.embedImage || null);

                    await reporter.send({ embeds: [acceptEmbed] }).catch(() => {
                    });
                } catch (error) {
                    console.error('Błąd podczas wysyłania powiadomienia o akceptacji:', error);
                }

                const confirmEmbed = new EmbedBuilder()
                    .setColor('#00ff00')
                    .setDescription(`Zgłoszenie #${reportId} zostało zatwierdzone i opublikowane!`);
                await interaction.followUp({ embeds: [confirmEmbed], flags: ['Ephemeral'] });
            } else if (interaction.customId.startsWith('reject_report_')) {
                const reportId = interaction.customId.split('_')[2];

                if (
                    interaction.guild.id !== process.env.MAIN_GUILD_ID ||
                    !interaction.member.permissions.has(PermissionsBitField.Flags.ManageMessages)
                ) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('Tylko weryfikatorzy bota mogą odrzucać zgłoszenia!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const report = await bot.db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
                if (!report) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('Zgłoszenie nie zostało znalezione!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                if (report.status !== 'pending') {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('To zgłoszenie zostało już przetworzone!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                await bot.db
                    .prepare('UPDATE reports SET status = ?, verifier_id = ?, verified_at = ? WHERE id = ?')
                    .run('rejected', interaction.user.id, Date.now(), reportId);

                const disabledButtons = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('approved_disabled')
                        .setLabel('Zatwierdzone')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
                    new ButtonBuilder()
                        .setCustomId('rejected_disabled')
                        .setLabel('Odrzucone')
                        .setStyle(ButtonStyle.Danger)
                        .setDisabled(true),
                );

                await interaction.update({
                    embeds: [interaction.message.embeds[0]],
                    components: [disabledButtons],
                });

                try {
                    const reporter = await bot.users.fetch(report.reporter_id);
                    const rejectEmbed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setAuthor({
                            name: 'Zgłoszenie Odrzucone!',
                            iconURL:
                                'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f6e1.png',
                        })
                        .setDescription(
                            `Twoje zgłoszenie zostało **odrzucone** przez weryfikatora.\n\nZgłoszony użytkownik: ${targetUser?.tag || 'Nieznany'}\nPowód: \`${report.reason}\``,
                        )
                        .setImage(bot.config.embedImage || null);

                    await reporter.send({ embeds: [rejectEmbed] }).catch(() => {
                    });
                } catch (error) {
                    console.error('Błąd podczas wysyłania powiadomienia o odrzuceniu:', error);
                }

                const confirmEmbed = new EmbedBuilder()
                    .setColor('#ffa500')
                    .setDescription(`Zgłoszenie #${reportId} zostało odrzucone.`);
                await interaction.followUp({ embeds: [confirmEmbed], flags: ['Ephemeral'] });
            } else if (interaction.customId.startsWith('backup_confirm_')) {
                const filename = interaction.customId.split('_')[2];

                if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('Tylko administratorzy mogą przywracać backup!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                await interaction.deferUpdate();

                try {
                    const result = await bot.backupManager.restoreBackup(filename);

                    if (result.success) {
                        const embed = new EmbedBuilder()
                            .setTitle(`${EMOJI_YES} Backup Przywrócony`)
                            .setColor('#4CAF50')
                            .setDescription(`Baza danych została pomyślnie przywrócona z backup **${filename}**.`)
                            .addFields({
                                name: '🛡️ Backup bezpieczeństwa',
                                value: `Utworzono backup bezpieczeństwa: **${result.emergencyBackup}**`,
                                inline: false,
                            });

                        await interaction.editReply({ embeds: [embed], components: [] });

                        await bot.logger.database(
                            `Baza danych przywrócona z backup`,
                            `Plik: ${filename}`,
                            `Backup bezpieczeństwa: ${result.emergencyBackup}`,
                            `Administrator: ${interaction.user.tag} (${interaction.user.id})`,
                        );
                    } else {
                        const embed = new EmbedBuilder()
                            .setTitle(`${EMOJI_NO} Błąd Przywracania`)
                            .setColor('#f44336')
                            .setDescription(`Nie udało się przywrócić backup: ${result.error}`);

                        await interaction.editReply({ embeds: [embed], components: [] });
                    }
                } catch (error) {
                    const embed = new EmbedBuilder()
                        .setTitle(`${EMOJI_NO} Błąd`)
                        .setColor('#f44336')
                        .setDescription(`Wystąpił błąd podczas przywracania backup: ${error.message}`);

                    await interaction.editReply({ embeds: [embed], components: [] });
                }
            } else if (interaction.customId === 'backup_cancel') {
                const embed = new EmbedBuilder()
                    .setTitle(`${EMOJI_NO} Anulowano`)
                    .setColor('#9E9E9E')
                    .setDescription('Operacja przywracania backup została anulowana.');

                await interaction.update({ embeds: [embed], components: [] });
            } else if (interaction.customId.startsWith('subscribe_reports_')) {
                const targetGuildId = interaction.customId.split('_')[2];

                if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('Musisz mieć uprawnienia administratora, aby zasubskrybować kanał!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const mainSettings = await bot.db
                    .prepare('SELECT * FROM report_settings WHERE guild_id = ?')
                    .get(process.env.MAIN_GUILD_ID);
                if (!mainSettings || !mainSettings.announcement_channel_id) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription('Skontaktuj sie z developerem!');
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                const mainChannel = bot.channels.cache.get(mainSettings.announcement_channel_id);
                if (!mainChannel) {
                    const embed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(`${EMOJI_NO} Główny kanał ogłoszeniowy nie istnieje!`);
                    return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                }

                try {
                    const targetSettings = await bot.db
                        .prepare('SELECT * FROM report_settings WHERE guild_id = ?')
                        .get(interaction.guild.id);
                    if (!targetSettings || !targetSettings.announcement_channel_id) {
                        const embed = new EmbedBuilder()
                            .setColor('#ff0000')
                            .setDescription(`${EMOJI_NO} Kanał odbiorczy nie jest skonfigurowany na tym serwerze!`);
                        return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                    }

                    const targetChannel = interaction.guild.channels.cache.get(targetSettings.announcement_channel_id);
                    if (!targetChannel) {
                        const embed = new EmbedBuilder()
                            .setColor('#ff0000')
                            .setDescription(`${EMOJI_NO} Kanał odbiorczy nie istnieje!`);
                        return await interaction.reply({ embeds: [embed], flags: ['Ephemeral'] });
                    }

                    const inviteLink = `${instance.supportUrl}`;
                    const channelLink = `https://discord.com/channels/${mainChannel.guild.id}/${mainChannel.id}`;
                    const EMOJI_INFO_BLUE =
                        'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';

                    const successEmbed = new EmbedBuilder()
                        .setColor('#00ff00')
                        .setAuthor({ name: 'Instrukcja Śledzenia Kanału Zgłoszeń!', iconURL: EMOJI_INFO_BLUE })
                        .setDescription(
                            `Aby zasubskrybować kanał zgłoszeń Ptaszunia, wykonaj następujące kroki:\n\n` +
                                `1️⃣ **Dołącz do serwera support:** [Kliknij tutaj](${inviteLink})\n` +
                                `2️⃣ **Przejdź do kanału zgłoszeń:** [Kliknij tutaj](${channelLink})\n` +
                                `3️⃣ **Kliknij** \`śledź\`** pod dowolną wiadomością w kanale**\n\n` +
                                `Po wykonaniu tych kroków, wszystkie zatwierdzone zgłoszenia oszustów będą automatycznie publikowane na Twoim kanale <#${targetChannel.id}>.`,
                        )
                        .addFields({
                            name: 'Kanał źródłowy',
                            value: `<#${mainChannel.id}> (${mainChannel.guild.name})`,
                            inline: false,
                        })
                        .setImage(bot.config.embedImage || null);

                    await interaction.reply({ embeds: [successEmbed], flags: ['Ephemeral'] });
                } catch (error) {
                    console.error('Błąd podczas subskrypcji kanału:', error);
                    const errorEmbed = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setDescription(
                            `Nie udało się zasubskrybować kanału!\n\n` +
                                `**Możliwe przyczyny:**\n` +
                                `• Brak uprawnień bota\n` +
                                `• Kanał docelowy nie jest Announcement Channel\n` +
                                `• Limit subskrypcji został osiągnięty\n\n` +
                                `**Błąd:** ${error.message}`,
                        );
                    await interaction.reply({ embeds: [errorEmbed], flags: ['Ephemeral'] });
                }
            }

            if (
                interaction.customId.startsWith('accept_ad_') ||
                interaction.customId.startsWith('reject_ad_') ||
                interaction.customId.startsWith('generate_invite_')
            ) {
                const adManagement = require('./btns/ad_management.js');
                await adManagement.execute(interaction, bot);
                return;
            }

            if (interaction.customId?.startsWith('poll:')) {
                try {
                    const parts = interaction.customId.split(':');
                    const action = parts[1];
                    const pollId = parts[2];

                    const poll = await db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
                    if (!poll) {
                        const err = new ContainerBuilder()
                            .setAccentColor(parseInt((bot.config.mainColor || '#FF000D').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${EMOJI_NO} Ankieta nie istnieje lub została usunięta!`,
                                ),
                            );
                        return interaction.reply({ flags: ['IsComponentsV2', 'Ephemeral'], components: [err] });
                    }

                    const parsedOptions = (() => {
                        if (!poll.options) return null;
                        try {
                            const parsed = JSON.parse(poll.options);
                            return Array.isArray(parsed) ? parsed : null;
                        } catch (e) {
                            return null;
                        }
                    })();
                    if (!parsedOptions || parsedOptions.length === 0) {
                        const err = new ContainerBuilder()
                            .setAccentColor(parseInt((bot.config.mainColor || '#FF000D').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${EMOJI_NO} Ta ankieta ma uszkodzone dane odpowiedzi.`,
                                ),
                            );
                        return interaction.reply({ flags: ['IsComponentsV2', 'Ephemeral'], components: [err] });
                    }

                    const now = Date.now();
                    if (poll.expires_at && new Date(poll.expires_at).getTime() <= now) {
                        const anonymous = poll.anonymous === 1;
                        const finalResults = await formatPollResults(pollId, parsedOptions, anonymous);

                        const finalContainer = new ContainerBuilder()
                            .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Ankieta Zakończona\n**${poll.question}**\n\n${finalResults}\n\n` +
                                        `*Głosowanie zakończyło się <t:${Math.floor(new Date(poll.expires_at).getTime() / 1000)}:R>*`,
                                ),
                            );

                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [finalContainer],
                        });

                        if (!poll.status || poll.status !== 'ended') {
                            await endPoll(pollId, bot, poll, parsedOptions);
                        }
                        return;
                    }

                    const options = parsedOptions;
                    const anonymous = poll.anonymous === 1;

                    function createProgressBar(percentage, opts = {}) {
                        const {
                            length = 10,

                            fill = '<:1381737064344584303:1449103756615487538>',
                            empty = '<:1381737192094830745:1449103760637956187>',

                            leftFilled = '<:1381737124537176094:1449103759182397625>',
                            leftEmpty = '<:1381737212571418765:1449103762399564028>',
                            rightFilled = '<:1381737308117663935:1449103757865521232>',
                            rightEmpty = '<:1381737171525963827:1449103763833884784>',

                            center = null,
                            centerPercentage = null,
                            centerFixedIndex = null,
                        } = opts;

                        let filledCount = Math.round((percentage / 100) * length);
                        if (filledCount > length) filledCount = length;

                        const left = filledCount > 0 ? leftFilled : leftEmpty;

                        const right = filledCount === length ? rightFilled : rightEmpty;

                        let barArray = [...Array(filledCount).fill(fill), ...Array(length - filledCount).fill(empty)];

                        if (center) {
                            let idx;

                            if (centerFixedIndex != null) {
                                idx = Math.max(0, Math.min(centerFixedIndex, barArray.length));
                            } else if (centerPercentage != null) {
                                idx = Math.floor((centerPercentage / 100) * barArray.length);
                            } else {
                                idx = Math.floor(barArray.length / 2);
                            }

                            barArray.splice(idx, 0, center);
                        }

                        return `${left}${barArray.join('')}${right}`;
                    }

                    async function getCurrentVotes(pollId) {
                        return db
                            .prepare(
                                `
                SELECT option_index, COUNT(*) as count
                FROM poll_votes
                WHERE poll_id = ?
                GROUP BY option_index
            `,
                            )
                            .all(pollId);
                    }

                    function formatVoteWord(count) {
                        return count === 1 ? 'głos' : count >= 2 && count <= 4 ? 'głosy' : 'głosów';
                    }

                    function shouldShowOptionNumbers(options = []) {
                        if (!Array.isArray(options) || options.length <= 2) return false;
                        return options.some((option) => String(option || '').trim().length > 22);
                    }

                    function getLeadingOptionIndexes(options = [], votes = []) {
                        const counts = options.map(
                            (_, index) => votes.find((vote) => vote.option_index === index)?.count || 0,
                        );
                        const maxVotes = Math.max(0, ...counts);
                        if (maxVotes <= 0) return new Set();
                        return new Set(
                            counts
                                .map((count, index) => ({ count, index }))
                                .filter((item) => item.count === maxVotes)
                                .map((item) => item.index),
                        );
                    }

                    function buildPollMetaLine({ anonymous = false, expiresAt = null, totalVotes = 0, ended = false }) {
                        const parts = [];
                        if (anonymous) parts.push('anonimowa');
                        if (ended) {
                            parts.push('ankieta zakończona');
                        } else if (expiresAt) {
                            parts.push(`kończy się <t:${Math.floor(expiresAt / 1000)}:R>`);
                        }
                        parts.push(`głosów: ${totalVotes}`);
                        return parts.join(' • ');
                    }

                    function parsePollOptions(row) {
                        if (!row?.options) return null;
                        try {
                            const parsed = JSON.parse(row.options);
                            return Array.isArray(parsed) ? parsed : null;
                        } catch {
                            return null;
                        }
                    }

                    function canManagePoll(interaction, poll) {
                        const perms = interaction.memberPermissions || interaction.member?.permissions;
                        if (!perms) return interaction.user.id === poll.author_id;

                        return (
                            interaction.user.id === poll.author_id ||
                            perms.has(PermissionsBitField.Flags.Administrator) ||
                            perms.has(PermissionsBitField.Flags.ManageGuild) ||
                            perms.has(PermissionsBitField.Flags.ManageMessages)
                        );
                    }

                    function renderPollContainer(poll, options, votes, anonymous) {
                        const safeVotes = Array.isArray(votes) ? votes : [];
                        const totalVotes = safeVotes.reduce((sum, v) => sum + v.count, 0);
                        const now = Date.now();
                        const expiresAt = poll.expires_at ? new Date(poll.expires_at).getTime() : null;
                        const timeLeft = expiresAt ? expiresAt - now : null;
                        const showNumbers = shouldShowOptionNumbers(options);
                        const leaders = getLeadingOptionIndexes(options, safeVotes);
                        const metaLine = buildPollMetaLine({
                            anonymous,
                            expiresAt,
                            totalVotes,
                            ended: Boolean(expiresAt && timeLeft <= 0),
                        });

                        const container = new ContainerBuilder()
                            .setAccentColor(parseInt(bot.config.mainColor?.replace('#', '') || '7a2cff', 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## **${poll.question}**\n${metaLine}`,
                                ),
                            )
                            .addSeparatorComponents(new SeparatorBuilder());

                        options.forEach((option, index) => {
                            const voteData = safeVotes.find((v) => v.option_index === index);
                            const count = voteData?.count || 0;
                            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                            const bar = createProgressBar(pct);
                            const optionTitle = `${showNumbers ? `${index + 1}. ` : ''}${option}`;
                            const leaderBadge = leaders.has(index) ? ' • Lider' : '';

                            container.addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `**${optionTitle}**\n${bar}\n**${pct}%** • ${count} ${formatVoteWord(count)}${leaderBadge}`,
                                ),
                            );

                            if (!expiresAt || timeLeft > 0) {
                                container.addActionRowComponents(
                                    new ActionRowBuilder().addComponents(
                                        new ButtonBuilder()
                                            .setCustomId(`poll:vote:${poll.id}:${index}`)
                                            .setLabel('Głosuj')
                                            .setStyle(ButtonStyle.Primary),
                                    ),
                                );
                            }
                        });

                        if (!expiresAt || timeLeft > 0) {
                            container.addSeparatorComponents(new SeparatorBuilder());
                            container.addActionRowComponents(
                                new ActionRowBuilder().addComponents(
                                    new ButtonBuilder()
                                        .setCustomId(`poll:panel:${poll.id}`)
                                        .setLabel('Panel')
                                        .setEmoji('<:developer:1486065092771450950>')
                                        .setStyle(ButtonStyle.Secondary),
                                ),
                            );
                        }

                        return container;
                    }

                    async function getPollVoters(pollId, anonymous, bot) {
                        if (anonymous) return '<:purple:1449099850808430592> Ta ankieta jest anonimowa.';

                        const rows = await db
                            .prepare(
                                `
                SELECT user_id, option_index, voted_at
                FROM poll_votes
                WHERE poll_id = ?
                ORDER BY voted_at ASC
            `,
                            )
                            .all(pollId);

                        if (!Array.isArray(rows) || rows.length === 0) return 'Brak głosów w tej ankiecie.';

                        const pollRow = await db.prepare('SELECT options FROM polls WHERE id = ?').get(pollId);
                        let opts = null;
                        if (pollRow?.options) {
                            try {
                                const parsed = JSON.parse(pollRow.options);
                                opts = Array.isArray(parsed) ? parsed : null;
                            } catch {
                                opts = null;
                            }
                        }
                        if (!opts) return 'Brak danych opcji ankiety.';

                        let txt = '';
                        for (const row of rows) {
                            let userName = 'Nieznany użytkownik';
                            try {
                                const u = await bot.users.fetch(row.user_id);
                                userName = u.username;
                            } catch {}

                            const optionText = opts[row.option_index];
                            const time = `<t:${Math.floor(new Date(row.voted_at).getTime() / 1000)}:R>`;
                            txt += `- **${userName}** → ${optionText} ${time}\n`;
                        }

                        return txt;
                    }

                    async function computeVoteStats(pollId) {
                        const votes = await db
                            .prepare(
                                'SELECT option_index, COUNT(*) as count FROM poll_votes WHERE poll_id = ? GROUP BY option_index',
                            )
                            .all(pollId);
                        const safeVotes = Array.isArray(votes) ? votes : [];
                        const total = safeVotes.reduce((s, v) => s + v.count, 0);
                        return { votes: safeVotes, total };
                    }

                    async function formatPollResults(pollId, options, anonymous = false) {
                        const { votes, total } = await computeVoteStats(pollId);
                        const showNumbers = shouldShowOptionNumbers(options);
                        const leaders = getLeadingOptionIndexes(options, votes);
                        let results = '';
                        for (let i = 0; i < options.length; i++) {
                            const v = votes.find((x) => x.option_index === i);
                            const count = v ? v.count : 0;
                            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                            const bar = createProgressBar(pct);
                            const title = `${showNumbers ? `${i + 1}. ` : ''}${options[i]}`;
                            const leaderBadge = leaders.has(i) ? ' • Najwięcej głosów' : '';
                            results += `**${title}**\n${bar}\n**${pct}%** • ${count} ${formatVoteWord(count)}${leaderBadge}\n\n`;
                        }

                        if (anonymous)
                            results +=
                                '<:purple:1449099850808430592> Ankieta była anonimowa — brak listy głosujących.\n';
                        return results.trim();
                    }

                    async function endPoll(pollId, bot, existingPoll = null, existingOptions = null) {
                        const pollRow = existingPoll || db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
                        if (!pollRow) return;

                        const options = existingOptions || parsePollOptions(pollRow);
                        if (!options || options.length === 0) {
                            throw new Error(`Poll ${pollId} has invalid or missing options`);
                        }
                        const anonymous = pollRow.anonymous === 1;

                        const finalResults = await formatPollResults(pollId, options, anonymous);
                        const { total } = await computeVoteStats(pollId);
                        const metaLine = buildPollMetaLine({ anonymous, totalVotes: total, ended: true });
                        const finalContainer = new ContainerBuilder()
                            .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Ankieta zakończona\n**${pollRow.question}**\n${metaLine}\n\n${finalResults}`,
                                ),
                            );

                        try {
                            const channel = await bot.channels.fetch(pollRow.channel_id).catch(() => null);
                            if (channel) {
                                const message = await channel.messages.fetch(pollRow.message_id).catch(() => null);
                                if (message) {
                                    await message
                                        .edit({
                                            flags: ['IsComponentsV2'],
                                            components: [finalContainer],
                                        })
                                        .catch((e) => console.error('Error editing poll message:', e));
                                }
                            }
                        } catch (e) {
                            console.error('Error ending poll:', e);
                        }

                        db.prepare('UPDATE polls SET status = ? WHERE id = ?').run('ended', pollId);
                    }

                    if (action === 'vote') {
                        if (poll.expires_at && new Date(poll.expires_at).getTime() <= Date.now()) {
                            const anonymous = poll.anonymous === 1;
                            const finalResults = await formatPollResults(pollId, options, anonymous);
                            const { total } = await computeVoteStats(pollId);
                            const metaLine = buildPollMetaLine({ anonymous, totalVotes: total, ended: true });

                            const finalContainer = new ContainerBuilder()
                                .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        `## Ankieta zakończona\n**${poll.question}**\n${metaLine}\n\n${finalResults}`,
                                    ),
                                );

                            return interaction.reply({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [finalContainer],
                            });
                        }

                        const optionIndex = parseInt(parts[3]);
                        if (optionIndex < 0 || optionIndex >= options.length) {
                            return interaction.reply({
                                content: 'Nieprawidłowa opcja!',
                                flags: ['Ephemeral'],
                            });
                        }

                        const existing = await db
                            .prepare(
                                `
                SELECT option_index FROM poll_votes
                WHERE poll_id = ? AND user_id = ?
            `,
                            )
                            .get(pollId, interaction.user.id);

                        if (existing)
                            await db
                                .prepare(
                                    `
                    UPDATE poll_votes SET option_index = ?, voted_at = CURRENT_TIMESTAMP
                    WHERE poll_id = ? AND user_id = ?
                `,
                                )
                                .run(optionIndex, pollId, interaction.user.id);
                        else
                            await db
                                .prepare(
                                    `
                    INSERT INTO poll_votes (poll_id, user_id, option_index)
                    VALUES (?, ?, ?)
                `,
                                )
                                .run(pollId, interaction.user.id, optionIndex);

                        const votes = await getCurrentVotes(pollId);
                        const updated = renderPollContainer(poll, options, votes, anonymous);

                        await interaction.update({
                            flags: ['IsComponentsV2'],
                            components: [updated],
                        });

                        const confirm = new ContainerBuilder()
                            .setAccentColor(parseInt((bot.config.mainColor || '#00C78F').replace('#', ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${existing ? 'Głos zmieniony' : 'Głos oddany'} na: **${options[optionIndex]}**`,
                                ),
                            );

                        return interaction.followUp({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [confirm],
                        });
                    }

                    if (action === 'panel') {
                        if (!canManagePoll(interaction, poll)) {
                            const denied = new ContainerBuilder()
                                .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        '## Brak dostępu\nTylko administratorzy lub autor ankiety mogą otworzyć ten panel.',
                                    ),
                                );

                            return interaction.reply({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [denied],
                            });
                        }

                        const panel = new ContainerBuilder()
                            .setAccentColor(parseInt((bot?.config?.infoColor || '#3B82F6').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Panel ankiety\n**${poll.question}**\nZarządzaj ankietą z tego miejsca.`,
                                ),
                            )
                            .addActionRowComponents(
                                new ActionRowBuilder().addComponents(
                                    new ButtonBuilder()
                                        .setCustomId(`poll:close:${poll.id}`)
                                        .setLabel('Zamknij ankietę')
                                        .setEmoji('<:7544moonoutline:1486065087335895163>')
                                        .setStyle(ButtonStyle.Danger)
                                        .setDisabled(Boolean(poll.expires_at && new Date(poll.expires_at).getTime() <= Date.now())),
                                    new ButtonBuilder()
                                        .setCustomId(`poll:voters:${poll.id}`)
                                        .setLabel('Lista głosujących')
                                        .setEmoji('<:contributer:1486065139173294251>')
                                        .setStyle(ButtonStyle.Secondary),
                                ),
                            );

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [panel],
                        });
                    }

                    if (action === 'close') {
                        if (!canManagePoll(interaction, poll)) {
                            const denied = new ContainerBuilder()
                                .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        '## Brak dostępu\nTylko administratorzy lub autor ankiety mogą zamknąć ankietę.',
                                    ),
                                );

                            return interaction.reply({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [denied],
                            });
                        }

                        await endPoll(pollId, bot, poll, options);

                        const closed = new ContainerBuilder()
                            .setAccentColor(parseInt((bot?.config?.successColor || '#10B981').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent('## Ankieta zakończona\nAnkieta została zamknięta ręcznie.'),
                            );

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [closed],
                        });
                    }

                    if (action === 'voters') {
                        if (!canManagePoll(interaction, poll)) {
                            const denied = new ContainerBuilder()
                                .setAccentColor(parseInt((bot?.config?.errorColor || '#FF000D').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        '## Brak dostępu\nLista głosujących jest dostępna tylko dla administratorów lub autora ankiety.',
                                    ),
                                );

                            return interaction.reply({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [denied],
                            });
                        }

                        if (poll.expires_at && new Date(poll.expires_at).getTime() <= Date.now()) {
                            const finalContainer = new ContainerBuilder()
                                .setAccentColor(parseInt((bot?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        `## Ankieta zakończona\nLista głosujących nie jest już dostępna.\n\n**${poll.question}**\n\n` +
                                            `Głosowanie zakończyło się <t:${Math.floor(new Date(poll.expires_at).getTime() / 1000)}:R>`,
                                    ),
                                );

                            return interaction.reply({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [finalContainer],
                            });
                        }

                        const text = await getPollVoters(pollId, anonymous, bot);

                        const c = new ContainerBuilder()
                            .setAccentColor(parseInt(bot.config.infoColor?.replace('#', '') || '3B82F6', 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## <:wifilovepurple:1449099851923984424> Lista Głosujących\n${text}`,
                                ),
                            );

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [c],
                        });
                    }
                } catch (e) {
                    bot.logger.error('[POLL] Błąd:', e);
                    const err = new ContainerBuilder()
                        .setAccentColor(0xff000d)
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(`## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163> Wystąpił błąd podczas obsługi ankiety!`),
                        );

                    try {
                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [err],
                        });
                    } catch {
                        return interaction.followUp({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [err],
                        });
                    }
                }
            }

            if (interaction.customId?.startsWith('this_or_that:')) {
                try {
                    const parts = interaction.customId.split(':');
                    const action = parts[1];
                    const messageId = parts[2];
                    const optionIndex = parts[3] ? parseInt(parts[3], 10) : null;

                    const post = await db.prepare('SELECT * FROM this_or_that_posts WHERE message_id = ?').get(messageId);
                    if (!post) {
                        return interaction.reply({
                            content: formatError('Nie znaleziono tej ankiety.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    const renderButtons = async () => {
                        const rows = await db
                            .prepare(
                                'SELECT option_index, COUNT(*) as count FROM this_or_that_votes WHERE message_id = ? GROUP BY option_index',
                            )
                            .all(messageId);
                        const counts = Array.isArray(rows) ? rows : [];
                        const countA = counts.find((v) => v.option_index === 0)?.count || 0;
                        const countB = counts.find((v) => v.option_index === 1)?.count || 0;
                        const total = countA + countB;
                        const pctA = total > 0 ? Math.round((countA / total) * 100) : 0;
                        const pctB = total > 0 ? Math.round((countB / total) * 100) : 0;

                        const row = new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`this_or_that:vote:${messageId}:0`)
                                .setLabel(`${post.option_a} (${pctA}%)`)
                                .setStyle(ButtonStyle.Primary),
                            new ButtonBuilder()
                                .setCustomId(`this_or_that:vote:${messageId}:1`)
                                .setLabel(`${post.option_b} (${pctB}%)`)
                                .setStyle(ButtonStyle.Primary),
                            new ButtonBuilder()
                                .setCustomId(`this_or_that:voters:${messageId}`)
                                .setLabel('Lista głosów')
                                .setStyle(ButtonStyle.Secondary),
                        );
                        return { row, total, countA, countB };
                    };

                    if (action === 'vote') {
                        if (optionIndex !== 0 && optionIndex !== 1) {
                            return interaction.reply({ content: formatError('Nieprawidłowa opcja.'), flags: ['Ephemeral'] });
                        }

                        await db.prepare(
                            `REPLACE INTO this_or_that_votes (message_id, user_id, option_index, voted_at)
                             VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
                        ).run(messageId, interaction.user.id, optionIndex);

                        const channel = interaction.channel || (await interaction.client.channels.fetch(post.channel_id).catch(() => null));
                        const message = channel ? await channel.messages.fetch(messageId).catch(() => null) : null;

                        if (message) {
                            const { row } = await renderButtons();
                            const container = new ContainerBuilder()
                                .setAccentColor(parseInt((interaction.client?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        `## 🤔 Co wolisz?\n<a:strzalkaniebienka:1486064312786092163> **${post.option_a}**\n<a:strzalkaniebienka:1486064312786092163> **${post.option_b}**`,
                                    ),
                                )
                                .addSeparatorComponents(new SeparatorBuilder())
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        '<a:strzalkaniebienka:1486064312786092163> **Głosuj przyciskiem poniżej.**',
                                    ),
                                );

                            await message.edit({ flags: ['IsComponentsV2'], components: [container, row] }).catch(() => null);
                        }

                        return interaction.reply({
                            content: `${EMOJI_YES_BLUE} Głos zapisany.`,
                            flags: ['Ephemeral'],
                        });
                    }

                    if (action === 'voters') {
                        const rows = await db
                            .prepare(
                                `SELECT user_id, option_index, voted_at
                                 FROM this_or_that_votes
                                 WHERE message_id = ?
                                 ORDER BY voted_at ASC`,
                            )
                            .all(messageId);
                        if (!Array.isArray(rows) || rows.length === 0) {
                            return interaction.reply({
                                content: 'Brak głosów dla tej ankiety.',
                                flags: ['Ephemeral'],
                            });
                        }

                        let txt = '';
                        for (const row of rows) {
                            const optionText = row.option_index === 0 ? post.option_a : post.option_b;
                            const time = `<t:${Math.floor(new Date(row.voted_at).getTime() / 1000)}:R>`;
                            txt += `- <@${row.user_id}> → ${optionText} ${time}\n`;
                        }

                        const container = new ContainerBuilder()
                            .setAccentColor(parseInt((interaction.client?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Lista głosów\n**${post.option_a}** / **${post.option_b}**\n\n${txt.trim()}`,
                                ),
                            );

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [container],
                        });
                    }
                } catch (err) {
                    bot.logger?.error?.('[THIS_OR_THAT] Błąd obsługi przycisku:', err);
                    return interaction.reply({
                        content: formatError('Wystąpił błąd podczas obsługi głosu.'),
                        flags: ['Ephemeral'],
                    });
                }
            }

            if (interaction.customId?.startsWith('kit_hit:')) {
                try {
                    const parts = interaction.customId.split(':');
                    const action = parts[1];
                    const messageId = parts[2];
                    const optionIndex = parts[3] ? parseInt(parts[3], 10) : null;

                    const post = await db.prepare('SELECT * FROM kit_hit_posts WHERE message_id = ?').get(messageId);
                    if (!post) {
                        return interaction.reply({ content: formatError('Nie znaleziono tej ankiety.'), flags: ['Ephemeral'] });
                    }

                    const renderButtons = async () => {
                        const rows = await db
                            .prepare('SELECT option_index, COUNT(*) as count FROM kit_hit_votes WHERE message_id = ? GROUP BY option_index')
                            .all(messageId);
                        const counts = Array.isArray(rows) ? rows : [];
                        const countKit = counts.find((v) => v.option_index === 0)?.count || 0;
                        const countHit = counts.find((v) => v.option_index === 1)?.count || 0;
                        const total = countKit + countHit;
                        const pctKit = total > 0 ? Math.round((countKit / total) * 100) : 0;
                        const pctHit = total > 0 ? Math.round((countHit / total) * 100) : 0;

                        const row = new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`kit_hit:vote:${messageId}:0`)
                                .setLabel(`Kit (${pctKit}%)`)
                                .setStyle(ButtonStyle.Primary),
                            new ButtonBuilder()
                                .setCustomId(`kit_hit:vote:${messageId}:1`)
                                .setLabel(`Hit (${pctHit}%)`)
                                .setStyle(ButtonStyle.Primary),
                            new ButtonBuilder()
                                .setCustomId(`kit_hit:voters:${messageId}`)
                                .setLabel('Lista głosów')
                                .setStyle(ButtonStyle.Secondary),
                        );
                        return { row };
                    };

                    if (action === 'vote') {
                        if (optionIndex !== 0 && optionIndex !== 1) {
                            return interaction.reply({ content: formatError('Nieprawidłowa opcja.'), flags: ['Ephemeral'] });
                        }

                        await db.prepare(
                            `REPLACE INTO kit_hit_votes (message_id, user_id, option_index, voted_at)
                             VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
                        ).run(messageId, interaction.user.id, optionIndex);

                        const channel = interaction.channel || (await interaction.client.channels.fetch(post.channel_id).catch(() => null));
                        const message = channel ? await channel.messages.fetch(messageId).catch(() => null) : null;

                        if (message) {
                            const { row } = await renderButtons();
                            const container = new ContainerBuilder()
                                .setAccentColor(parseInt((interaction.client?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        `## Kit czy Hit\n<a:strzalkaniebienka:1486064312786092163> **Temat:** ${post.topic}`,
                                    ),
                                )
                                .addSeparatorComponents(new SeparatorBuilder())
                                .addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        '<a:strzalkaniebienka:1486064312786092163> **Głosuj przyciskiem poniżej.**',
                                    ),
                                );

                            await message.edit({ flags: ['IsComponentsV2'], components: [container, row] }).catch(() => null);
                        }

                        return interaction.reply({
                            content: `${EMOJI_YES_BLUE} Głos zapisany.`,
                            flags: ['Ephemeral'],
                        });
                    }

                    if (action === 'voters') {
                        const rows = await db
                            .prepare(
                                `SELECT user_id, option_index, voted_at
                                 FROM kit_hit_votes
                                 WHERE message_id = ?
                                 ORDER BY voted_at ASC`,
                            )
                            .all(messageId);
                        if (!Array.isArray(rows) || rows.length === 0) {
                            return interaction.reply({ content: 'Brak głosów dla tej ankiety.', flags: ['Ephemeral'] });
                        }

                        let txt = '';
                        for (const row of rows) {
                            const optionText = row.option_index === 0 ? 'Kit' : 'Hit';
                            const time = `<t:${Math.floor(new Date(row.voted_at).getTime() / 1000)}:R>`;
                            txt += `- <@${row.user_id}> → ${optionText} ${time}\n`;
                        }

                        const container = new ContainerBuilder()
                            .setAccentColor(parseInt((interaction.client?.config?.mainColor || '#7a2cff').replace(/^#/, ''), 16))
                            .addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `## Lista głosów\n**Temat:** ${post.topic}\n\n${txt.trim()}`,
                                ),
                            );

                        return interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [container],
                        });
                    }
                } catch (err) {
                    bot.logger?.error?.('[KIT_HIT] Błąd obsługi przycisku:', err);
                    return interaction.reply({ content: formatError('Wystąpił błąd podczas obsługi głosu.'), flags: ['Ephemeral'] });
                }
            }

            if (interaction.customId?.startsWith('person_below:')) {
                try {
                    const parts = interaction.customId.split(':');
                    const action = parts[1];
                    const messageId = parts[2];
                    const voteValue = parts[3];

                    const post = await db.prepare('SELECT * FROM person_below_posts WHERE message_id = ?').get(messageId);
                    if (!post) {
                        return interaction.reply({ content: formatError('Nie znaleziono tej ankiety.'), flags: ['Ephemeral'] });
                    }

                    if (action === 'vote') {
                        if (voteValue !== 'yes' && voteValue !== 'no') {
                            return interaction.reply({ content: formatError('Nieprawidłowa opcja.'), flags: ['Ephemeral'] });
                        }
                        if (messageId === 'pending') {
                            return interaction.reply({ content: 'Ta ankieta jeszcze się tworzy. Spróbuj za chwilę.', flags: ['Ephemeral'] });
                        }

                        if (post?.author_id && interaction.user?.id === post.author_id) {
                            return interaction.reply({ content: 'Nie możesz odpowiadać na własne pytanie.', flags: ['Ephemeral'] });
                        }

                        const handler = interaction.client.activityManager?.getHandler?.('person_below');
                        const defaultText = '';
                        const modal = handler?.buildModal
                            ? handler.buildModal(interaction, `Czy osoba poniżej ${defaultText}?`, messageId, voteValue)
                            : null;
                        if (!modal) {
                            return interaction.reply({ content: 'Nie udało się otworzyć formularza.', flags: ['Ephemeral'] });
                        }

                        return interaction.showModal(modal);
                    }

                } catch (err) {
                    bot.logger?.error?.('[PERSON_BELOW] Błąd obsługi przycisku:', err);
                    return interaction.reply({ content: formatError('Wystąpił błąd podczas obsługi.'), flags: ['Ephemeral'] });
                }
            }

            if (interaction.customId.startsWith('konkurs:')) {
                const konkursModule = require('../commands/ustaw/konkurs.js');
                await konkursModule.handleComponentInteraction(interaction, bot);
                return;
            }

            const [func, ...args] = interaction.customId.split('\u0000');
            if (fs.existsSync(`btns/${func}.js`)) {
                const b = require(`../btns/${func}.js`);
                await b.run(interaction, bot, ...args);
            }
        }

        if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'music_action_select') {
                try {
                    const action = interaction.values[0];
                    const player = bot.lavalink?.players?.get(interaction.guildId);
                    const musicControls = bot.musicControls;

                    if (!player || !musicControls) {
                        await interaction.reply({
                            content: formatError('Odtwarzacz muzyki nie jest teraz aktywny.'),
                            flags: ['Ephemeral'],
                        });
                        return;
                    }

                    const currentTrack = player.queue?.current;
                    if (!currentTrack) {
                        await interaction.reply({
                            content: formatError('Aktualnie nic nie gra.'),
                            flags: ['Ephemeral'],
                        });
                        return;
                    }

                    if (action === 'lyrics') {
                        await interaction.deferReply({ ephemeral: true });

                        const lyricsResult = await musicControls.fetchLyrics(currentTrack);
                        const lyricsCards = lyricsResult ? musicControls.createLyricsCards(currentTrack, lyricsResult) : [];

                        if (!lyricsCards.length) {
                            await interaction.editReply(
                                musicControls.createEphemeralCard('Tekst Piosenki', [
                                    `${strzalka} Nie udało się znaleźć tekstu piosenki w dostępnych źródłach.`,
                                ], '#F59E0B'),
                            );
                            return;
                        }

                        await interaction.editReply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [lyricsCards[0]],
                        });

                        for (let index = 1; index < lyricsCards.length; index++) {
                            await interaction.followUp({
                                flags: ['IsComponentsV2', 'Ephemeral'],
                                components: [lyricsCards[index]],
                            });
                        }
                        return;
                    }

                    if (action === 'filters') {
                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [
                                musicControls.createMusicContainer('Filtry Muzyczne', [
                                    `${strzalka} Aktualne filtry: **${musicControls.formatActiveFilters(player)}**`,
                                    `${strzalka} Wybierz niżej efekt, który chcesz ustawić dla odtwarzacza.`,
                                ], '#8B5CF6'),
                                musicControls.createFilterActionRow(),
                            ],
                        });
                        return;
                    }

                    if (action === 'queue') {
                        const queuedTracks = Array.isArray(player.queue?.tracks) ? player.queue.tracks : [];
                        await interaction.reply({
                            flags: ['IsComponentsV2', 'Ephemeral'],
                            components: [
                                musicControls.createMusicContainer('Status Kolejki', [
                                    `${strzalka} Teraz gra: **${currentTrack.info?.title || 'Brak'}**`,
                                    `${strzalka} Oczekujące utwory: **${queuedTracks.length}**`,
                                    `${strzalka} Filtry: **${musicControls.formatActiveFilters(player)}**`,
                                    `${strzalka} Głośność: **${player.volume ?? 100}%**`,
                                ], '#22C55E'),
                            ],
                        });
                        return;
                    }
                } catch (error) {
                    console.error('Błąd przy obsłudze music_action_select:', error);
                    await interaction.reply({
                        content: formatError('Nie udało się obsłużyć akcji muzycznej.'),
                        flags: ['Ephemeral'],
                    }).catch(() => null);
                    return;
                }
            }

            if (interaction.customId === 'music_filter_select') {
                try {
                    const player = bot.lavalink?.players?.get(interaction.guildId);
                    const musicControls = bot.musicControls;

                    if (!player || !musicControls) {
                        await interaction.reply({
                            content: formatError('Odtwarzacz muzyki nie jest teraz aktywny.'),
                            flags: ['Ephemeral'],
                        });
                        return;
                    }

                    const voiceChannel = interaction.member?.voice?.channelId;
                    if (!voiceChannel || voiceChannel !== player.voiceChannelId) {
                        await interaction.reply({
                            content: formatError('Musisz być na tym samym kanale głosowym co bot, aby zmieniać filtr.'),
                            flags: ['Ephemeral'],
                        });
                        return;
                    }

                    const selectedFilter = interaction.values[0];
                    await musicControls.applyNamedFilter(player, selectedFilter);

                    await interaction.update({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            musicControls.createMusicContainer('Filtr Zmieniony', [
                                `${strzalka} Ustawiono filtr: **${musicControls.filterChoices[selectedFilter] || selectedFilter}**`,
                                `${strzalka} Aktywne filtry: **${musicControls.formatActiveFilters(player)}**`,
                            ], '#22C55E'),
                            musicControls.createFilterActionRow(),
                        ],
                    });
                    return;
                } catch (error) {
                    console.error('Błąd przy obsłudze music_filter_select:', error);
                    await interaction.reply({
                        content: formatError('Nie udało się zmienić filtra.'),
                        flags: ['Ephemeral'],
                    }).catch(() => null);
                    return;
                }
            }

            if (interaction.customId === 'help_select_category') {
                const selectedCategory = interaction.values[0];
                const { showCommandsInCategory } = require('../utils/helpUtils');
                await showCommandsInCategory(interaction, selectedCategory, bot);
                return;
            }

            if (interaction.customId === 'help_select_command') {
                return;
            }

            if (interaction.customId === 'changelog_select') {
                try {
                    const version = interaction.values[0];
                    const changelog = await db.prepare('SELECT * FROM changelogs WHERE version = ?').get(version);

                    if (!changelog) {
                        return interaction.reply({
                            content: formatError('Nie znaleziono changeloga dla tej wersji.'),
                            flags: ['Ephemeral'],
                        });
                    }

                    const changes = JSON.parse(changelog.changes);
                    const container = createChangelogContainer(changelog, changes, bot);

                    await interaction.update({
                        flags: ['IsComponentsV2'],
                        components: [container],
                    });
                } catch (error) {
                    console.error('Błąd przy wyświetlaniu changeloga:', error);
                    await interaction.reply({
                        content: formatError('Wystąpił błąd podczas ładowania changeloga.'),
                        flags: ['Ephemeral'],
                    });
                }
                return;
            }

            if (interaction.customId === 'changelog_add_change') {
                try {
                    const changeType = interaction.values[0];
                    const tempData = bot.tempChangelogData?.[interaction.user.id];
                    if (!tempData) return;

                    const modal = new ModalBuilder()
                        .setCustomId(`changelog_change_modal_${changeType}`)
                        .setTitle(`Dodaj zmianę - ${getChangeTypeName(changeType)}`)
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId('change_description')
                                    .setLabel(`Opis zmiany (${getChangeTypeName(changeType)})`)
                                    .setPlaceholder(getChangePlaceholder(changeType))
                                    .setStyle(TextInputStyle.Paragraph)
                                    .setRequired(true)
                                    .setMaxLength(200),
                            ),
                        );

                    await interaction.showModal(modal);
                } catch (error) {
                    console.error('Błąd przy dodawaniu zmiany:', error);
                }
                return;
            }

            if (
                interaction.customId.startsWith('accept_ad_') ||
                interaction.customId.startsWith('reject_ad_') ||
                interaction.customId.startsWith('generate_invite_')
            ) {
                const adManagement = require('./btns/ad_management.js');
                await adManagement.execute(interaction, bot);
                return;
            }
        }
    },
};
