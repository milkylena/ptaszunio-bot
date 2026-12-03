const db = require('../utils/mysql');
const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder } = require('discord.js');

module.exports = {
    name: 'logsHandler',
    once: false,

    async execute(data, bot) {
        try {
            const { guildId, type, user, channel, message, extra = {} } = data;
            const guild = guildId ? bot.guilds.cache.get(guildId) : null;
            if (!guild) return;

            const settings = await db.prepare(`
                SELECT g.logsChannel, l.*
                FROM guilds g
                LEFT JOIN log_settings l ON g.guildId = l.guildId
                WHERE g.guildId = ?
            `).get(guildId);

            const columnForType = mapTypeToColumn(type);
            if (!settings?.logsChannel) {
                if (bot?.logger) bot.logger.debug(`[LOGS_HANDLER] Log channel not configured for guild ${guildId}`);
                else console.debug(`[LOGS_HANDLER] Log channel not configured for guild ${guildId}`);
                return;
            }

            if (settings[columnForType] === null) {
                try {
                    await db.prepare(`
                        INSERT IGNORE INTO log_settings (guildId) VALUES (?)
                    `).run(guildId);
                    const updatedSettings = await db.prepare(`
                        SELECT g.logsChannel, l.*
                        FROM guilds g
                        LEFT JOIN log_settings l ON g.guildId = l.guildId
                        WHERE g.guildId = ?
                    `).get(guildId);
                    Object.assign(settings, updatedSettings);
                } catch (err) {
                    if (bot?.logger) bot.logger.error(`[LOGS_HANDLER] Failed to initialize log_settings for guild ${guildId}:`, err);
                    else console.error(`[LOGS_HANDLER] Failed to initialize log_settings for guild ${guildId}:`, err);
                }
            }

            if (!settings[columnForType]) {
                if (bot?.logger) bot.logger.debug(`[LOGS_HANDLER] Logging disabled for guild ${guildId}, type=${type}`);
                else console.debug(`[LOGS_HANDLER] Logging disabled for guild ${guildId}, type=${type}`);
                return;
            }

            const logChannel = guild.channels.cache.get(settings.logsChannel);
            if (!logChannel) {
                if (bot?.logger) bot.logger.warn(`[LOGS_HANDLER] Log channel ${settings.logsChannel} not found in guild ${guildId}`);
                else console.warn(`[LOGS_HANDLER] Log channel ${settings.logsChannel} not found in guild ${guildId}`);
                return;
            }

            const auditType = getAuditType(type);
            let executor = null;
            if (auditType) {
                const audit = await guild.fetchAuditLogs({ limit: 10, type: auditType }).catch(() => null);
                if (audit?.entries) {
                    for (const entry of audit.entries.values()) {
                        if (Date.now() - entry.createdTimestamp < 10000) {
                            if (type === 'message_delete' && entry.target?.id === user?.id) {
                                executor = entry.executor;
                                break;
                            } else if (entry.target?.id === (user?.id || channel?.id || extra?.role?.id || extra?.emoji?.id)) {
                                executor = entry.executor;
                                break;
                            }
                        }
                    }
                }
            }

            let components = null;
            try {
                components = buildLogComponents(type, user, channel, message, extra, bot, executor);
            } catch (err) {
                if (bot?.logger) bot.logger.warn('[LOGS_HANDLER] buildLogComponents failed, falling back:', err.stack || err.message);
                else console.warn('[LOGS_HANDLER] buildLogComponents failed, falling back:', err.stack || err.message);
                components = null;
            }

            if (components && Array.isArray(components) && components.length) {
                try {
                    await logChannel.send({ flags: ['IsComponentsV2'], components });
                    return;
                } catch (err) {
                    if (bot?.logger) bot.logger.warn('[LOGS_HANDLER] Sending components failed, attempting embed fallback:', err.stack || err.message);
                    else console.warn('[LOGS_HANDLER] Sending components failed, attempting embed fallback:', err.stack || err.message);
                }
            }

            const text = buildLogText(type, user, channel, message, extra, bot, executor);
            if (!text) {
                if (bot?.logger) bot.logger.debug(`[LOGS_HANDLER] Unhandled log type: ${type}`);
                return;
            }

            await logChannel.send({ content: text });

        } catch (error) {
            console.error(`[LOGS_HANDLER] Error handling log ${data?.type || 'unknown'}:`, error);
        }
    }
};

function buildLogText(type, user, channel, message, extra, bot, executor) {
    const safeUser = formatUser(user);
    const safeChannel = formatChannel(channel);
    const mod = executor ? `Moderator: ${formatUserName(executor)}` : 'Moderator: Nieznany';
    const tsStr = `<t:${ts()}:R>`;

    switch (type) {
        case 'message_delete': {
            const content = message?.content || (message?.embeds?.length ? `Wiadomość miała ${message.embeds.length} embedów` : 'Brak treści');
            return `Usunięto wiadomość\nUżytkownik: ${safeUser}\nKanał: ${safeChannel}\nID: ${message?.id || 'Nieznane'}\nTreść: ${content.slice(0,900)}\n${mod}\n${tsStr}`;
        }
        case 'message_edit':
            return `Edytowano wiadomość\nUżytkownik: ${safeUser}\nKanał: ${safeChannel}\nPrzed: ${message?.old || 'Brak'}\nPo: ${message?.new || 'Brak'}\n${mod}\n${tsStr}`;
        case 'message_bulk_delete':
            return `Usunięto wiadomości zbiorczo\nKanał: ${safeChannel}\nIlość: ${extra?.count || 0}\n${mod}\n${tsStr}`;
        case 'emoji_create':
            return `Dodano emoji\nEmoji: ${extra?.emoji || 'Nieznane'}\nID: ${extra?.id || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'emoji_delete':
            return `Usunięto emoji\nEmoji: ${extra?.emoji || 'Nieznane'}\nID: ${extra?.id || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'emoji_update':
            return `Zmieniono emoji\nEmoji: ${extra?.emoji || 'Nieznane'}\nZmiany: ${(extra?.changes||[]).join(', ') || 'Brak'}\n${mod}\n${tsStr}`;
        case 'channel_create':
            return `Utworzono kanał\nKanał: ${safeChannel}\nTyp: ${getChannelType(channel?.type)}\nID: ${channel?.id || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'channel_delete':
            return `Usunięto kanał\nKanał: ${safeChannel}\nTyp: ${getChannelType(channel?.type)}\nID: ${channel?.id || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'channel_update':
            return `Zmieniono kanał\nKanał: ${safeChannel}\nID: ${channel?.id || 'Nieznane'}\nZmiany: ${(extra?.changes||[]).join(', ') || 'Brak'}\n${mod}\n${tsStr}`;
        case 'guild_update':
            return `Zmieniono ustawienia serwera\nZmiany: ${(extra?.changes||[]).join(', ') || 'Brak'}\n${mod}\n${tsStr}`;
        case 'member_join':
            return `Nowy członek\nUżytkownik: ${safeUser}\nID: ${user?.id || 'Nieznane'}\nKonto: ${user?.createdTimestamp?`<t:${Math.floor(user.createdTimestamp/1000)}:R>`:'Nieznane'}\n${tsStr}`;
        case 'member_leave':
            return `Opuścił serwer\nUżytkownik: ${safeUser}\nID: ${user?.id || 'Nieznane'}\n${tsStr}`;
        case 'member_ban':
            return `Ban\nUżytkownik: ${safeUser}\nID: ${user?.id || 'Nieznane'}\nPowód: ${extra?.reason || 'Brak'}\n${mod}\n${tsStr}`;
        case 'member_unban':
            return `Odblokowanie\nUżytkownik: ${safeUser}\nID: ${user?.id || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'member_update':
            return `Aktualizacja członka\nUżytkownik: ${safeUser}\n${formatMemberUpdateText(extra)}\n${tsStr}`;
        case 'role_create':
            return `Utworzono rolę\nRola: ${extra?.role?.name || extra?.name || 'Nieznana'}\nID: ${extra?.role?.id || extra?.roleId || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'role_delete':
            return `Usunięto rolę\nRola: ${extra?.role?.name || extra?.name || 'Nieznana'}\nID: ${extra?.role?.id || extra?.roleId || 'Nieznane'}\n${mod}\n${tsStr}`;
        case 'role_update':
            return `Zmieniono rolę\nRola: ${extra?.role?.name || 'Nieznana'}\nZmiany: ${(extra?.changes||[]).join(', ') || 'Brak'}\n${mod}\n${tsStr}`;
        case 'voice_join':
            return `Dołączył do kanału głosowego\nUżytkownik: ${safeUser}\nKanał: ${safeChannel}\n${tsStr}`;
        case 'voice_leave':
            return `Opuścił kanał głosowy\nUżytkownik: ${safeUser}\nKanał: ${safeChannel}\n${tsStr}`;
        case 'voice_move':
            return `Przeniesiony między kanałami\nUżytkownik: ${safeUser}\nZe: ${formatChannel(extra?.oldChannel)}\nDo: ${formatChannel(extra?.newChannel)}\n${tsStr}`;
        case 'voice_update':
            return `Zmiana stanu głosowego\nUżytkownik: ${safeUser}\nKanał: ${safeChannel}\nZmiana: ${extra?.type || (extra?.changes||[]).join(', ')}\n${tsStr}`;
        case 'invites':
        case 'invite_create':
            return `Stworzono zaproszenie\nKod: ${extra?.code || 'Nieznany'}\nTwórca: ${formatUser(extra?.inviter)}\n${tsStr}`;
        default:
            return null;
    }
}

function buildLogComponents(type, user, channel, message, extra, bot, executor) {
    const safeUser = formatUser(user);
    const safeChannel = formatChannel(channel);
    const mod = executor ? formatUserName(executor) : 'Nieznany';
    const tsStr = `<t:${ts()}:f>`;
    const arrow = '<a:strzalkaniebienka:1486064312786092163>';
    const accentColor = parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16);

    const makeCard = (title, lines) => {
        const container = new ContainerBuilder()
            .setAccentColor(accentColor)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`))
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(lines.filter(Boolean).join('\n')),
            );
        return [container];
    };

    const truncate = (text, max = 900) => {
        if (!text) return 'Brak';
        const str = String(text);
        return str.length > max ? `${str.slice(0, max)}…` : str;
    };

    switch (type) {
        case 'message_delete': {
            const content = message?.content
                || (message?.embeds?.length ? `Wiadomość miała ${message.embeds.length} embedów` : 'Brak treści');
            const attachments = Array.isArray(message?.attachments) ? message.attachments : [];
            const attachmentText = attachments.length
                ? attachments.map((url, i) => `[Załącznik ${i + 1}](${url})`).join('\n')
                : null;
            return makeCard('Usunięto wiadomość', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Treść:** ${truncate(content, 1200)}`,
                attachmentText ? `${arrow} **Załączniki:**\n${attachmentText}` : null,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        }
        case 'message_edit': {
            return makeCard('Edytowano wiadomość', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Przed:** ${truncate(message?.old, 900)}`,
                `${arrow} **Po:** ${truncate(message?.new, 900)}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        }
        case 'message_bulk_delete':
            return makeCard('Usunięto wiadomości zbiorczo', [
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Ilość:** ${extra?.count || 0}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'emoji_create':
            return makeCard('Dodano emoji', [
                `${arrow} **Emoji:** ${extra?.emoji || 'Nieznane'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'emoji_delete':
            return makeCard('Usunięto emoji', [
                `${arrow} **Emoji:** ${extra?.emoji || 'Nieznane'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'emoji_update':
            return makeCard('Zmieniono emoji', [
                `${arrow} **Emoji:** ${extra?.emoji || 'Nieznane'}`,
                `${arrow} **Zmiany:** ${(extra?.changes || []).join(', ') || 'Brak'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'channel_create':
            return makeCard('Utworzono kanał', [
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Typ:** ${getChannelType(channel?.type)}`,
                `${arrow} **ID:** ${channel?.id || 'Nieznane'}`,
                `${arrow} **Kategoria:** ${getChannelCategory(channel)}`,
                `${arrow} **NSFW:** ${formatYesNo(!!channel?.nsfw)}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'channel_delete': {
            return makeCard('Usunięto kanał', [
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Typ:** ${getChannelType(channel?.type)}`,
                `${arrow} **ID:** ${channel?.id || 'Nieznane'}`,
                `${arrow} **Kategoria:** ${getChannelCategory(channel)}`,
                `${arrow} **NSFW:** ${formatYesNo(!!channel?.nsfw)}`,
                channel?.topic ? `${arrow} **Temat:** ${truncate(channel.topic, 900)}` : null,
                channel?.rateLimitPerUser !== undefined ? `${arrow} **Slowmode:** ${formatSlowmode(channel.rateLimitPerUser)}` : null,
                channel?.userLimit !== undefined ? `${arrow} **Limit użytkowników:** ${channel.userLimit ? String(channel.userLimit) : 'Brak'}` : null,
                channel?.bitrate !== undefined ? `${arrow} **Bitrate:** ${formatBitrate(channel.bitrate)}` : null,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        }
        case 'channel_update': {
            const changes = extra?.changes || [];
            return makeCard('Zmieniono kanał', [
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Typ:** ${getChannelType(channel?.type)}`,
                `${arrow} **ID:** ${channel?.id || 'Nieznane'}`,
                `${arrow} **Kategoria:** ${getChannelCategory(channel)}`,
                `${arrow} **NSFW:** ${formatYesNo(!!channel?.nsfw)}`,
                changes.length ? `${arrow} **Zmiany:** ${truncate(changes.join(', '), 900)}` : null,
                channel?.topic ? `${arrow} **Temat:** ${truncate(channel.topic, 900)}` : null,
                channel?.rateLimitPerUser !== undefined ? `${arrow} **Slowmode:** ${formatSlowmode(channel.rateLimitPerUser)}` : null,
                channel?.userLimit !== undefined ? `${arrow} **Limit użytkowników:** ${channel.userLimit ? String(channel.userLimit) : 'Brak'}` : null,
                channel?.bitrate !== undefined ? `${arrow} **Bitrate:** ${formatBitrate(channel.bitrate)}` : null,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        }
        case 'guild_update':
            return makeCard('Zmieniono ustawienia serwera', [
                `${arrow} **Zmiany:** ${(extra?.changes || []).join(', ') || 'Brak'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'member_join':
            return makeCard('Nowy członek', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **ID:** ${user?.id || 'Nieznane'}`,
                `${arrow} **Konto:** ${user?.createdTimestamp ? `<t:${Math.floor(user.createdTimestamp / 1000)}:R>` : 'Nieznane'}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'member_leave':
            return makeCard('Opuścił serwer', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **ID:** ${user?.id || 'Nieznane'}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'member_ban':
            return makeCard('Ban', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Powód:** ${extra?.reason || 'Brak'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'member_unban':
            return makeCard('Odblokowanie', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'member_update':
            return makeCard('Aktualizacja członka', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Szczegóły:** ${formatMemberUpdateText(extra)}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'role_create':
            return makeCard('Utworzono rolę', [
                `${arrow} **Rola:** ${extra?.role?.name || extra?.name || 'Nieznana'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'role_delete':
            return makeCard('Usunięto rolę', [
                `${arrow} **Rola:** ${extra?.role?.name || extra?.name || 'Nieznana'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'role_update':
            return makeCard('Zmieniono rolę', [
                `${arrow} **Rola:** ${extra?.role?.name || 'Nieznana'}`,
                `${arrow} **Zmiany:** ${(extra?.changes || []).join(', ') || 'Brak'}`,
                `${arrow} **Moderator:** ${mod}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'voice_join':
            return makeCard('Dołączył do kanału głosowego', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'voice_leave':
            return makeCard('Opuścił kanał głosowy', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Kanał:** ${safeChannel}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'voice_move':
            return makeCard('Przeniesiony między kanałami', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Ze:** ${formatChannel(extra?.oldChannel)}`,
                `${arrow} **Do:** ${formatChannel(extra?.newChannel)}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'voice_update':
            return makeCard('Zmiana stanu głosowego', [
                `${arrow} **Użytkownik:** ${safeUser}`,
                `${arrow} **Zmiana:** ${extra?.type || (extra?.changes || []).join(', ') || 'Brak'}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        case 'invites':
        case 'invite_create':
            return makeCard('Stworzono zaproszenie', [
                `${arrow} **Kod:** ${extra?.code || 'Nieznany'}`,
                `${arrow} **Twórca:** ${formatUser(extra?.inviter)}`,
                `${arrow} **Czas:** ${tsStr}`,
            ]);
        default:
            return null;
    }
}

function getAuditType(type) {
    const map = {
        message_delete: 72,
        member_ban: 22,
        member_unban: 23,
        channel_create: 10,
        channel_delete: 12,
        channel_update: 11,
        role_create: 30,
        role_delete: 32,
        role_update: 31,
        guild_update: 1,
        emoji_create: 60,
        emoji_delete: 62,
        emoji_update: 61,
    };
    return map[type] || null;
}

function formatUser(user) {
    if (!user) return 'Nieznany użytkownik';
    return user.id ? `<@${user.id}> (${user.id})` : (user.tag || String(user));
}

function formatUserName(user) {
    if (!user) return 'Nieznany użytkownik';
    if (user.tag) return user.tag;
    if (user.username) return `${user.username}${user.discriminator?`#${user.discriminator}`:''}`;
    if (user.id) return `ID: ${user.id}`;
    return String(user);
}

function formatChannel(channel) {
    if (!channel) return 'Nieznany kanał';
    return channel.id ? `<#${channel.id}> (${channel.id})` : (channel.name || String(channel));
}

function getChannelType(type) {
    const types = { 0: 'Tekstowy', 2: 'Głosowy', 4: 'Kategoria', 5: 'Ogłoszeniowy', 10: 'Wątek', 15: 'Forum', 16: 'Media' };
    return types[type] || 'Nieznany';
}

function formatYesNo(value) {
    return value ? 'Tak' : 'Nie';
}

function formatSlowmode(value) {
    if (value === null || value === undefined) return 'Brak';
    if (!value) return 'Brak';
    return `${value}s`;
}

function formatBitrate(value) {
    if (!value) return 'Brak';
    return `${Math.round(value / 1000)} kbps`;
}

function getChannelCategory(channel) {
    const parent = channel?.parent;
    if (!parent) return 'Brak';
    return parent.id ? `${parent.name} (${parent.id})` : parent.name;
}

function formatMemberUpdateText(extra) {
    if (!extra || !extra.type) return 'Zmiany: Brak danych';
    if (extra.type === 'nickname') {
        const before = extra.old ?? 'Brak';
        const after = extra.new ?? 'Brak';
        return `Zmiana nicku:\nPrzed: ${before}\nPo: ${after}`;
    }
    if (extra.type === 'roles') {
        const added = Array.isArray(extra.added) && extra.added.length ? extra.added.join(', ') : 'Brak';
        const removed = Array.isArray(extra.removed) && extra.removed.length ? extra.removed.join(', ') : 'Brak';
        return `Zmiana ról:\nDodane: ${added}\nUsunięte: ${removed}`;
    }
    if (Array.isArray(extra.changes) && extra.changes.length) {
        return `Zmiany: ${extra.changes.join(', ')}`;
    }
    return 'Zmiany: Brak danych';
}

function formatMemberUpdateEmbed(extra) {
    if (!extra || !extra.type) return 'Brak danych.';
    if (extra.type === 'nickname') {
        const before = extra.old ?? 'Brak';
        const after = extra.new ?? 'Brak';
        return `Zmiana nicku:\nPrzed: ${before}\nPo: ${after}`;
    }
    if (extra.type === 'roles') {
        const added = Array.isArray(extra.added) && extra.added.length ? extra.added.join('\n') : 'Brak';
        const removed = Array.isArray(extra.removed) && extra.removed.length ? extra.removed.join('\n') : 'Brak';
        return `Zmiana ról:\nDodane:\n${added}\nUsunięte:\n${removed}`;
    }
    if (Array.isArray(extra.changes) && extra.changes.length) {
        return `Zmiany:\n${extra.changes.join('\n')}`;
    }
    return 'Brak danych.';
}

function yamlifyEmbeds(embeds = []) {
    return embeds.map((e, i) => `# Embed ${i+1}\n${JSON.stringify(e.toJSON ? e.toJSON() : e, null, 2)}`).join('\n\n').slice(0,1500);
}

function ts() { return Math.floor(Date.now()/1000); }

function mapTypeToColumn(type){
    const map = {
        invite_create: 'invites',
        invites: 'invites'
    };
    return map[type] || type;
}
