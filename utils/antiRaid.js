const fs = require('fs');
const path = require('path');
const { PermissionsBitField, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder } = require('discord.js');
const db = require('./mysql');
const antiRaidConfig = require('./antiRaidConfig');

const state = new Map();
const prevPerms = new Map();

function ensure(guildId) {
    if (!state.has(guildId)) state.set(guildId, {
        joins: [],
        channelCreates: [],
        roleCreates: [],
        bans: [],
        kicks: [],
        channelDeletes: [],
        roleDeletes: [],
        messageBulkDeletes: [],
        channelUpdate: [],
        guildUpdate: [],
        mentionSpam: new Map()
    });
    return state.get(guildId);
}

async function readGuildRow(guildId) {
    try {
        await db.execute('INSERT IGNORE INTO guilds (guildId) VALUES (?)', [guildId]);
        return (await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildId])) || {};
    } catch (e) { console.error('[ANTI-RAID] readGuildRow', e && e.message); return {}; }
}

async function debugReadGuildRow(guildId) { return readGuildRow(guildId); }

async function getGuildConfig(bot, guildId) {
    try {
        const newConfig = await antiRaidConfig.getAntiRaidConfig(guildId);
        
        appendLog(`[CONFIG] Guild ${guildId}: action_type=${newConfig.actions?.type}, enabled=${newConfig.enabled}`);
        
        const thresholds = {};
        
        if (newConfig.thresholds) {
            for (const [key, value] of Object.entries(newConfig.thresholds)) {
                const camelKey = key.replace(/_([a-z])/g, (m) => m[1].toUpperCase());
                thresholds[camelKey] = value.count;
                thresholds[camelKey + 'Window'] = value.timeWindow;
                if (value && typeof value.mentionLimit !== 'undefined') {
                    thresholds[camelKey + 'MentionLimit'] = value.mentionLimit;
                }
            }
        }
        
        const defaultThresholds = {
            joins: 15, joinsWindow: 60,
            channelCreates: 5, channelCreatesWindow: 30,
            roleCreates: 5, roleCreatesWindow: 30,
            bans: 3, bansWindow: 60,
            kicks: 3, kicksWindow: 60,
            channelDeletes: 5, channelDeletesWindow: 30,
            roleDeletes: 5, roleDeletesWindow: 30,
            messageBulkDeletes: 10, messageBulkDeletesWindow: 30,
            channelUpdate: 5, channelUpdateWindow: 30,
            guildUpdate: 1, guildUpdateWindow: 30,
            mentionSpam: 3, mentionSpamWindow: 15, mentionSpamMentionLimit: 8
        };
        
        for (const [key, value] of Object.entries(defaultThresholds)) {
            if (!(key in thresholds)) {
                thresholds[key] = value;
            }
        }
        
        const action = newConfig.actions?.type || 'notify';
        const logsChannel = newConfig.logs_channel_id || null;
        const whitelist = newConfig.whitelisted_users || [];
        const exemptChannels = newConfig.exempt_channels || [];
        
        return {
            enabled: newConfig.enabled,
            thresholds,
            whitelist,
            action,
            logsChannel,
            exemptChannels
        };
    } catch (e) {
        console.error('[ANTI-RAID] getGuildConfig error:', e && e.message);
        appendLog(`[CONFIG ERROR] ${e && e.message}`);
        return {
            enabled: false,
            thresholds: {
                joins: 15, joinsWindow: 60,
                channelCreates: 5, channelCreatesWindow: 30,
                roleCreates: 5, roleCreatesWindow: 30,
                bans: 3, bansWindow: 60,
                kicks: 3, kicksWindow: 60,
                channelDeletes: 5, channelDeletesWindow: 30,
                roleDeletes: 5, roleDeletesWindow: 30,
                messageBulkDeletes: 10, messageBulkDeletesWindow: 30,
                channelUpdate: 5, channelUpdateWindow: 30,
                guildUpdate: 1, guildUpdateWindow: 30
            },
            whitelist: [],
            action: 'notify',
            logsChannel: null,
            exemptChannels: []
        };
    }
}

function appendLog(line) {
    try {
        const dir = path.join(process.cwd(), 'logs');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, 'antiRaid.log'), `${new Date().toISOString()} ${line}\n`);
    } catch (e) {  }
}

async function notifyGuild(guild, bot, text) {
    try {
        appendLog(`${guild.id}: ${text}`);

        const cleanText = String(text || '').trim();
        const [summaryRaw, detailRaw] = cleanText.split('—').map((part) => part.trim()).filter(Boolean);
        const summary = summaryRaw || cleanText || 'Wykryto podejrzaną aktywność';
        const details = detailRaw || '';
        const timestamp = Math.floor(Date.now() / 1000);
        const arrow = '<a:strzalkaniebienka:1486064312786092163>';
        const bodyLines = [
            `${arrow} **Zdarzenie:** ${summary}`,
            details ? `${arrow} **Szczegóły:** ${details}` : null,
            `${arrow} **Czas:** <t:${timestamp}:f>`,
        ].filter(Boolean);
        
        const config = await antiRaidConfig.getAntiRaidConfig(guild.id);
        const targetId = config.logs_channel_id || bot?.config?.logChannelId;
        
        if (targetId) {
            const ch = guild.channels.cache.get(targetId) || await bot.channels.fetch(targetId).catch(() => null);
            if (ch && ch.send) {
                const accentHex = (bot?.config?.mainColor || '#F59E0B').replace(/^#/, '');
                const accentColor = parseInt(accentHex, 16);
                const container = new ContainerBuilder()
                    .setAccentColor(accentColor)
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent('## Anti-Raid︲Wykryto zagrożenie'),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            bodyLines.join('\n'),
                        ),
                    );
                await ch.send({ flags: ['IsComponentsV2'], components: [container] }).catch((e) => {
                    appendLog(`Failed to send notification: ${e.message}`);
                });
                return;
            }
        }
        
        if (config.notify_owner) {
            const owner = await guild.fetchOwner().catch(() => null);
            if (owner && owner.send) {
                const accentHex = (bot?.config?.mainColor || '#F59E0B').replace(/^#/, '');
                const accentColor = parseInt(accentHex, 16);
                const dm = new ContainerBuilder()
                    .setAccentColor(accentColor)
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent('## Anti-Raid︲Powiadomienie'),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            bodyLines.join('\n'),
                        ),
                    );
                await owner.send({ flags: ['IsComponentsV2'], components: [dm] }).catch(() => { });
            }
        }
    } catch (e) { appendLog(`notifyGuild error: ${e && e.message}`); }
}

async function isWhitelisted(bot, guild, userId, roleIds = []) {
    if (!userId || !guild) return false;
    if (userId === guild.ownerId) return true;
    if (bot && bot.user && userId === bot.user.id) return true;
    const cfg = await antiRaidConfig.getAntiRaidConfig(guild.id);
    if ((cfg.whitelisted_users || []).includes(userId)) return true;

    let rolesToCheck = Array.isArray(roleIds) ? roleIds : [];
    if (!rolesToCheck.length) {
        const member = await guild.members.fetch(userId).catch(() => null);
        rolesToCheck = member?.roles?.cache ? Array.from(member.roles.cache.keys()) : [];
    }
    if (rolesToCheck.length && Array.isArray(cfg.whitelisted_roles)) {
        return rolesToCheck.some((rid) => cfg.whitelisted_roles.includes(rid));
    }
    return false;
}

async function applyActionForMember(guild, bot, member, action, reason) {
    try {
        if (!member) return;
        try {
            const uid = member.user?.id || (member.id ? member.id : null);
            if (uid && uid === guild.ownerId) {
                appendLog(`Skipping action for guild owner ${uid} on ${guild.id}`);
                return;
            }
            if (bot && bot.user && uid && uid === bot.user.id) {
                appendLog(`Skipping action for bot user ${uid} on ${guild.id}`);
                return;
            }
        } catch (e) {  }
        const adminRoles = member.roles?.cache ? member.roles.cache.filter(r => r.permissions && r.permissions.has(PermissionsBitField.Flags.Administrator)).map(r => r.id) : [];
        try { if (adminRoles && adminRoles.length >= 0) await persistSuspect(guild.id, member.id, { roles: adminRoles, ts: Date.now(), reason, actionTaken: action }); } catch (e) { appendLog(`persistSuspect warning: ${e && e.message}`); }

        if (action === 'ban' && member.bannable) {
            await member.ban({ reason }).catch(() => { });
            await notifyGuild(guild, bot, `Zbanuj: ${member.user.tag} (${member.id}) — ${reason}`);
            appendLog(`Zbanuj ${member.id} na ${guild.id} (${reason})`);
        } else if (action === 'timeout' && typeof member.timeout === 'function') {
            const timeoutMinutes = parseInt(process.env.ANTI_RAID_TIMEOUT_MINUTES || '10', 10);
            const timeoutMs = Math.max(1, timeoutMinutes) * 60 * 1000;
            await member.timeout(timeoutMs, reason).catch(() => { });
            await notifyGuild(guild, bot, `Wyciszono czasowo: ${member.user.tag} (${member.id}) — ${reason} (na ${timeoutMinutes} min)`);
            appendLog(`Timeout ${member.id} na ${guild.id} (${reason})`);
        } else if (action === 'kick' && member.kick) {
            await member.kick(reason).catch(() => { });
            await notifyGuild(guild, bot, `Wyrzucono: ${member.user.tag} (${member.id}) — ${reason}`);
            appendLog(`Wyrzucono ${member.id} na ${guild.id} (${reason})`);
        } else if (action === 'removeRoles') {
            for (const rid of adminRoles) { try { await member.roles.remove(rid); } catch (e) { } }
            await notifyGuild(guild, bot, `Usunięto role administracyjne: ${member.user.tag} (${member.id}) — ${reason}`);
            appendLog(`Usunięto role administracyjne ${member.id} na ${guild.id} (${reason})`);
        } else {
            await notifyGuild(guild, bot, `Wykryto podejrzaną aktywność ${member ? `${member.user.tag} (${member.id})` : 'nieznany'} — ${reason}`);
        }
    } catch (e) { appendLog(`applyAction error: ${e && e.message}`); }
}

function pushAndPrune(arr, now, windowSec) { arr.push(now); return arr.filter(t => now - t <= (windowSec || 60) * 1000); }

async function handleJoin(member, bot) {
    try {
        const guildId = member.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.joins = pushAndPrune(s.joins, now, cfg.thresholds.joinsWindow);
        if (!cfg.enabled) return;
        if (s.joins.length >= cfg.thresholds.joins) {
            appendLog(`Skok dołączyń ${guildId} count=${s.joins.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'member_joins',
                'system',
                'System',
                `Nagły wzrost dołączeń: ${s.joins.length} w ${cfg.thresholds.joinsWindow}s`,
                s.joins.length,
                cfg.action,
                'medium'
            );
            
            const guild = await bot.guilds.fetch(guildId).catch(() => null);
            if (guild) await notifyGuild(guild, bot, `Wykryto nagły wzrost dołączeń: ${s.joins.length} w ciągu ${cfg.thresholds.joinsWindow}s — akcja: ${cfg.action}`);
        }
    } catch (e) { appendLog(`handleJoin error: ${e && e.message}`); }
}

async function handleChannelCreate(channel, bot, executor) {
    try {
        if (!channel.guild) return;
        const guildId = channel.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.channelCreates = pushAndPrune(s.channelCreates, now, cfg.thresholds.channelCreatesWindow);
        if (!cfg.enabled) return;
        if (s.channelCreates.length >= cfg.thresholds.channelCreates) {
            appendLog(`Masowe tworzenie kanałów ${guildId} count=${s.channelCreates.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'channel_creates',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe tworzenie kanałów: ${s.channelCreates.length} w ${cfg.thresholds.channelCreatesWindow}s`,
                s.channelCreates.length,
                cfg.action,
                'high'
            );
            
            if (executor && !await isWhitelisted(bot, channel.guild, executor.id)) {
                const member = await channel.guild.members.fetch(executor.id).catch(() => null);
                await applyActionForMember(channel.guild, bot, member, cfg.action, 'mass channel creation');
            } else {
                await notifyGuild(channel.guild, bot, `Wykryto masowe tworzenie kanałów (${s.channelCreates.length})`);
            }
        }
    } catch (e) { appendLog(`handleChannelCreate error: ${e && e.message}`); }
}

async function handleRoleCreate(role, bot, executor) {
    try {
        if (!role.guild) return;
        const guildId = role.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.roleCreates = pushAndPrune(s.roleCreates, now, cfg.thresholds.roleCreatesWindow);
        if (!cfg.enabled) return;
        if (s.roleCreates.length >= cfg.thresholds.roleCreates) {
            appendLog(`Masowe tworzenie ról ${guildId} count=${s.roleCreates.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'role_creates',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe tworzenie ról: ${s.roleCreates.length} w ${cfg.thresholds.roleCreatesWindow}s`,
                s.roleCreates.length,
                cfg.action,
                'high'
            );
            
            if (executor && !await isWhitelisted(bot, role.guild, executor.id)) {
                const member = await role.guild.members.fetch(executor.id).catch(() => null);
                await applyActionForMember(role.guild, bot, member, cfg.action, 'mass role creation');
            } else {
                await notifyGuild(role.guild, bot, `Wykryto masowe tworzenie ról (${s.roleCreates.length})`);
            }
        }
    } catch (e) { appendLog(`handleRoleCreate error: ${e && e.message}`); }
}

async function handleChannelDelete(channel, bot, executor) {
    try {
        if (!channel.guild) return;
        const guildId = channel.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.channelDeletes = pushAndPrune(s.channelDeletes, now, cfg.thresholds.channelDeletesWindow);
        if (!cfg.enabled) return;
        if (s.channelDeletes.length >= cfg.thresholds.channelDeletes) {
            appendLog(`Masowe usuwanie kanałów ${guildId} count=${s.channelDeletes.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'channel_deletes',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe usuwanie kanałów: ${s.channelDeletes.length} w ${cfg.thresholds.channelDeletesWindow}s`,
                s.channelDeletes.length,
                cfg.action,
                'high'
            );
            
            if (executor && !await isWhitelisted(bot, channel.guild, executor.id)) {
                const member = await channel.guild.members.fetch(executor.id).catch(() => null);
                await applyActionForMember(channel.guild, bot, member, cfg.action, 'mass channel deletes');
            } else {
                await notifyGuild(channel.guild, bot, `Wykryto masowe usuwanie kanałów (${s.channelDeletes.length})`);
            }
        }
    } catch (e) { appendLog(`handleChannelDelete error: ${e && e.message}`); }
}

async function handleRoleDelete(role, bot, executor) {
    try {
        if (!role.guild) return;
        const guildId = role.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.roleDeletes = pushAndPrune(s.roleDeletes, now, cfg.thresholds.roleDeletesWindow);
        if (!cfg.enabled) return;
        if (s.roleDeletes.length >= cfg.thresholds.roleDeletes) {
            appendLog(`Masowe usuwanie ról ${guildId} count=${s.roleDeletes.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'role_deletes',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe usuwanie ról: ${s.roleDeletes.length} w ${cfg.thresholds.roleDeletesWindow}s`,
                s.roleDeletes.length,
                cfg.action,
                'high'
            );
            
            if (executor && !await isWhitelisted(bot, role.guild, executor.id)) {
                const member = await role.guild.members.fetch(executor.id).catch(() => null);
                await applyActionForMember(role.guild, bot, member, cfg.action, 'mass role deletes');
            } else {
                await notifyGuild(role.guild, bot, `Wykryto masowe usuwanie ról (${s.roleDeletes.length})`);
            }
        }
    } catch (e) { appendLog(`handleRoleDelete error: ${e && e.message}`); }
}

async function handleBan(ban, bot, executor) {
    try {
        if (!ban.guild) return;
        const guildId = ban.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.bans = pushAndPrune(s.bans, now, cfg.thresholds.bansWindow);
        if (!cfg.enabled) return;
        if (s.bans.length >= cfg.thresholds.bans) {
            appendLog(`Masowe bany ${guildId} count=${s.bans.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'mass_bans',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe bany: ${s.bans.length} w ${cfg.thresholds.bansWindow}s`,
                s.bans.length,
                cfg.action,
                'critical'
            );
            
            if (executor && !await isWhitelisted(bot, ban.guild, executor.id)) {
                const member = await ban.guild.members.fetch(executor.id).catch(() => null);
                await applyActionForMember(ban.guild, bot, member, cfg.action, 'mass bans');
            } else {
                await notifyGuild(ban.guild, bot, `Wykryto masowe bany (${s.bans.length})`);
            }
        }
    } catch (e) { appendLog(`handleBan error: ${e && e.message}`); }
}

async function handleKick(guild, bot, executor) {
    try {
        if (!guild) return;
        const guildId = guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.kicks = pushAndPrune(s.kicks, now, cfg.thresholds.kicksWindow);
        if (!cfg.enabled) return;
        if (s.kicks.length >= cfg.thresholds.kicks) {
            appendLog(`Masowe wyrzucanie uzytkownikow ${guildId} count=${s.kicks.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'mass_kicks',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe wyrzucanie użytkowników: ${s.kicks.length} w ${cfg.thresholds.kicksWindow}s`,
                s.kicks.length,
                cfg.action,
                'high'
            );
            
            if (executor && !await isWhitelisted(bot, guild, executor.id)) {
                const member = await guild.members.fetch(executor.id).catch(() => null);
                if (member) await applyActionForMember(guild, bot, member, cfg.action, 'mass kicks');
                else await notifyGuild(guild, bot, `Wykryto masowe wyrzucanie uzytkownikow — executor: ${executor ? `${executor.tag} (${executor.id})` : 'unknown'}`);
            } else {
                await notifyGuild(guild, bot, `Wykryto masowe wyrzucanie uzytkownikow (${s.kicks.length})`);
            }
        }
    } catch (e) { appendLog(`handleKick error: ${e && e.message}`); }
}

async function handleMessageBulk(channel, bot, executor, count) {
    try {
        if (!channel || !channel.guild) return;
        const guildId = channel.guild.id;
        const s = ensure(guildId);
        const now = Date.now();
        const cfg = await getGuildConfig(bot, guildId);
        s.messageBulkDeletes = pushAndPrune(s.messageBulkDeletes, now, cfg.thresholds.messageBulkDeletesWindow);
        if (!cfg.enabled) return;
        if (s.messageBulkDeletes.length >= cfg.thresholds.messageBulkDeletes) {
            appendLog(`Masowe usuwanie wiadomosci ${guildId} count=${s.messageBulkDeletes.length}`);
            
            await antiRaidConfig.logIncident(
                guildId,
                'bulk_deletes',
                executor?.id || 'unknown',
                executor?.tag || executor?.username || 'Unknown',
                `Masowe usuwanie wiadomości: ${s.messageBulkDeletes.length} akcji w ${cfg.thresholds.messageBulkDeletesWindow}s`,
                count || s.messageBulkDeletes.length,
                cfg.action,
                'medium'
            );
            
            if (executor && !await isWhitelisted(bot, channel.guild, executor.id)) {
                const member = await channel.guild.members.fetch(executor.id).catch(() => null);
                if (member) await applyActionForMember(channel.guild, bot, member, cfg.action, 'bulk message delete');
                else await notifyGuild(channel.guild, bot, `Wykryto masowe usuwanie wiadomosci — executor: ${executor ? `${executor.tag} (${executor.id})` : 'unknown'}`);
            } else {
                await notifyGuild(channel.guild, bot, `Wykryto masowe usuwanie wiadomosci (${s.messageBulkDeletes.length})`);
            }
        }
    } catch (e) { appendLog(`handleMessageBulk error: ${e && e.message}`); }
}

async function handleMentionSpam(message, bot) {
    try {
        if (!message?.guild || message.author?.bot) return;
        const guildId = message.guild.id;
        const cfg = await antiRaidConfig.getAntiRaidConfig(guildId);
        if (!cfg.enabled) return;
        if (cfg.detections?.mention_spam === false) return;
        if (Array.isArray(cfg.exempt_channels) && cfg.exempt_channels.includes(message.channel.id)) return;

        const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
        const roleIds = member?.roles?.cache ? Array.from(member.roles.cache.keys()) : [];
        if (await isWhitelisted(bot, message.guild, message.author.id, roleIds)) return;

        const content = String(message.content || '');
        const userMentionTokens = content.match(/<@!?(\d+)>/g) || [];
        const roleMentionTokens = content.match(/<@&(\d+)>/g) || [];
        const everyoneTokens = content.match(/@everyone|@here/g) || [];
        const mentionTokensCount = userMentionTokens.length + roleMentionTokens.length + everyoneTokens.length;
        const mentionCount =
            mentionTokensCount ||
            (message.mentions?.users?.size || 0) +
                (message.mentions?.roles?.size || 0) +
                (message.mentions?.everyone ? 1 : 0);

        const threshold = cfg.thresholds?.mention_spam || { count: 3, timeWindow: 15, mentionLimit: 8 };
        const mentionLimit = parseInt(threshold.mentionLimit || 8, 10);
        if (mentionCount < mentionLimit) return;

        const s = ensure(guildId);
        const now = Date.now();
        const prev = s.mentionSpam.get(message.author.id) || [];
        const windowMs = Math.max(5, parseInt(threshold.timeWindow || 15, 10)) * 1000;
        const filtered = prev.filter((t) => now - t <= windowMs);
        filtered.push(now);
        s.mentionSpam.set(message.author.id, filtered);

        if (filtered.length < (threshold.count || 3)) return;

        const reason = `mention spam: ${mentionCount} wzmianek, ${filtered.length}/${threshold.count} w ${threshold.timeWindow}s`;
        await antiRaidConfig.logIncident(
            guildId,
            'mention_spam',
            message.author.id,
            message.author.tag || message.author.username || 'Unknown',
            `Wykryto mention spam: ${mentionCount} wzmianek w wiadomości (${filtered.length}/${threshold.count} w ${threshold.timeWindow}s)`,
            mentionCount,
            cfg.actions?.type || cfg.action || 'notify',
            'high',
        );

        if (message.deletable) {
            await message.delete().catch(() => {});
        }

        if (member) {
            await applyActionForMember(message.guild, bot, member, cfg.actions?.type || cfg.action || 'notify', reason);
        } else {
            await notifyGuild(message.guild, bot, `Wykryto mention spam u ${message.author.tag} (${message.author.id}) — ${reason}`);
        }

        s.mentionSpam.set(message.author.id, []);
    } catch (e) {
        appendLog(`handleMentionSpam error: ${e && e.message}`);
    }
}

async function handleGuildUpdate(oldGuild, newGuild, bot, executor) {
    try {
        const guildId = newGuild.id;
        const cfg = await getGuildConfig(bot, guildId);
        if (!cfg.enabled) return;
        const s = ensure(guildId);
        const now = Date.now();
        s.guildUpdate = pushAndPrune(s.guildUpdate, now, cfg.thresholds.guildUpdateWindow);
        if (executor && !await isWhitelisted(bot, newGuild, executor.id)) {
            if (s.guildUpdate.length >= cfg.thresholds.guildUpdate) {
                appendLog(`Masowe zmiany guild ${guildId} count=${s.guildUpdate.length}`);
                
                await antiRaidConfig.logIncident(
                    guildId,
                    'guild_updates',
                    executor?.id || 'unknown',
                    executor?.tag || executor?.username || 'Unknown',
                    `Podejrzane zmiany ustawień serwera: ${s.guildUpdate.length} zmian w ${cfg.thresholds.guildUpdateWindow}s`,
                    s.guildUpdate.length,
                    cfg.action,
                    'high'
                );
                
                const member = await newGuild.members.fetch(executor.id).catch(() => null);
                if (member) await applyActionForMember(newGuild, bot, member, cfg.action, 'guild update exploit');
                else await notifyGuild(newGuild, bot, `Wykryto podejrzaną zmianę serwera — executor: ${executor ? `${executor.tag} (${executor.id})` : 'unknown'}`);
            }
        }
    } catch (e) { appendLog(`handleGuildUpdate error: ${e && e.message}`); }
}

async function handleChannelUpdate(oldChannel, newChannel, bot, executor) {
    try {
        if (!newChannel.guild) return;
        const guildId = newChannel.guild.id;
        const cfg = await getGuildConfig(bot, guildId);
        if (!cfg.enabled) return;
        const s = ensure(guildId);
        const now = Date.now();
        s.channelUpdate = pushAndPrune(s.channelUpdate, now, cfg.thresholds.channelUpdateWindow);
        if (executor && !await isWhitelisted(bot, newChannel.guild, executor.id)) {
            if (s.channelUpdate.length >= cfg.thresholds.channelUpdate) {
                appendLog(`Masowe zmiany permisji kanałów ${guildId} count=${s.channelUpdate.length}`);
                
                await antiRaidConfig.logIncident(
                    guildId,
                    'channel_updates',
                    executor?.id || 'unknown',
                    executor?.tag || executor?.username || 'Unknown',
                    `Masowe zmiany uprawnień kanałów: ${s.channelUpdate.length} zmian w ${cfg.thresholds.channelUpdateWindow}s`,
                    s.channelUpdate.length,
                    cfg.action,
                    'high'
                );
                
                const member = await newChannel.guild.members.fetch(executor.id).catch(() => null);
                if (member) await applyActionForMember(newChannel.guild, bot, member, cfg.action, 'channel permission change');
                else await notifyGuild(newChannel.guild, bot, `Wykryto masową zmianę uprawnień kanału — executor: ${executor ? `${executor.tag} (${executor.id})` : 'unknown'}`);
            }
        }
    } catch (e) { appendLog(`handleChannelUpdate error: ${e && e.message}`); }
}

async function persistWhitelist(guildId, whitelist) { await db.execute('UPDATE guilds SET antiRaidWhitelist = ? WHERE guildId = ?', [JSON.stringify(whitelist || []), guildId]); }
async function persistPrevPerms(guildId, bitfieldStr) { await db.execute('UPDATE guilds SET antiRaidPrevPerms = ? WHERE guildId = ?', [bitfieldStr || null, guildId]); }
async function readPrevPerms(guildId) { try { const row = await db.queryOne('SELECT antiRaidPrevPerms FROM guilds WHERE guildId = ?', [guildId]); return row?.antiRaidPrevPerms || null; } catch (e) { return null; } }
async function setLockedUntil(guildId, timestamp) { await db.execute('UPDATE guilds SET antiRaidLockedUntil = ? WHERE guildId = ?', [timestamp || 0, guildId]); }

async function readSuspects(guildId) {
    try {
        const row = (await db.queryOne('SELECT antiRaidSuspects FROM guilds WHERE guildId = ?', [guildId])) || {};
        if (!row.antiRaidSuspects) return {};
        return JSON.parse(row.antiRaidSuspects || '{}') || {};
    } catch (e) { return {}; }
}

async function persistSuspect(guildId, memberId, data) {
    try {
        appendLog(`persistSuspect: ${memberId} on ${guildId} (action: ${data.actionTaken})`);
    } catch (e) { appendLog(`persistSuspect error: ${e && e.message}`); }
}

async function removeSuspect(guildId, memberId) {
    try {
        const suspects = await readSuspects(guildId) || {};
        if (suspects[memberId]) delete suspects[memberId];
        await db.execute('UPDATE guilds SET antiRaidSuspects = ? WHERE guildId = ?', [JSON.stringify(suspects), guildId]);
        appendLog(`removeSuspect: ${memberId} on ${guildId} removed`);
    } catch (e) { appendLog(`removeSuspect error: ${e && e.message}`); }
}

async function restoreSuspectRoles(guild, bot, memberId) {
    try {
        const suspects = await readSuspects(guild.id) || {};
        const entry = suspects[memberId];
        if (!entry) return false;
        const member = await guild.members.fetch(memberId).catch(() => null);
        if (!member) return false;
        try {
            if (Array.isArray(entry.roles) && entry.roles.length > 0) {
                for (const rid of entry.roles) {
                    try { const role = guild.roles.cache.get(rid); if (role) await member.roles.add(role); } catch (e) { }
                }
            }
        } catch (e) { appendLog(`restoreSuspectRoles addRole error: ${e && e.message}`); }
        await removeSuspect(guild.id, memberId);
        appendLog(`Przywrócono wpis podejrzanego dla ${memberId} na ${guild.id}`);
        return true;
    } catch (e) { appendLog(`restoreSuspectRoles error: ${e && e.message}`); return false; }
}

async function rollbackLock(guildId, bot) {
    try {
        const guild = await bot.guilds.fetch(guildId).catch(() => null);
        if (!guild) return;
        const everyone = guild.roles.everyone;
        if (!everyone) return;
        let prev = prevPerms.get(guildId);
        if (!prev) prev = await readPrevPerms(guildId);
        if (!prev) return;
        const bit = BigInt(prev);
        await everyone.setPermissions(bit).catch(() => { });
        appendLog(`Rolled back perms for ${guildId}`);
        prevPerms.delete(guildId);
        await persistPrevPerms(guildId, null);
    } catch (e) { appendLog(`rollbackLock error: ${e && e.message}`); }
}

module.exports = {
    handleJoin,
    handleChannelCreate,
    handleChannelDelete,
    handleRoleCreate,
    handleRoleDelete,
    handleBan,
    handleGuildUpdate,
    handleChannelUpdate,
    isWhitelisted,
    getGuildConfig,
    handleMentionSpam,
    persistWhitelist,
    persistPrevPerms,
    readPrevPerms,
    setLockedUntil,
    rollbackLock,
    debugReadGuildRow,
    readSuspects,
    persistSuspect,
    removeSuspect,
    restoreSuspectRoles
};

module.exports.handleKick = handleKick;
module.exports.handleMessageBulk = handleMessageBulk;

async function punishExecutor(guild, bot, executor, reason) {
    try {
        if (!executor || !guild) return false;
        const cfg = await getGuildConfig(bot, guild.id);
        if (!cfg.enabled) return false;
        if (await isWhitelisted(bot, guild, executor.id)) {
            appendLog(`punishExecutor: executor ${executor.id} is whitelisted on ${guild.id}, skipping`);
            return false;
        }
        const member = await guild.members.fetch(executor.id).catch(() => null);
        if (!member) return false;
        await applyActionForMember(guild, bot, member, cfg.action, reason);
        return true;
    } catch (e) { appendLog(`punishExecutor error: ${e && e.message}`); return false; }
}

module.exports.punishExecutor = punishExecutor;
