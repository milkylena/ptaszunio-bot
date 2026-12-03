const instance = require('../../../../config/instance');

const express = require('express');
const router = express.Router();
const { PermissionsBitField } = require('discord.js');
const security = require('../../services/security');
const db = require('../../../../utils/mysql');
const { ensureStickyMessagesTable } = require('../../../../utils/stickyMessages');
const { createCompV2OnSyntax } = require('../../../../utils/compv2syntax');
const { readCommandMessages, readCommandEmojis } = require('../../../core/commandMessagesHotReload');
const { flattenCommandMessageStrings } = require('../../../../utils/commandMessageEditor');

const createEnsureAuthenticatedMiddleware = security.createEnsureAuthenticatedMiddleware;
const verifyRealTimePermissions = security.verifyRealTimePermissions;
const verifySettingsSectionRoleAccess =
    typeof security.verifySettingsSectionRoleAccess === 'function'
        ? security.verifySettingsSectionRoleAccess
        : async () => true;

const AVATAR_CHANGE_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const avatarChangeTracker = new Map();
const PREMIUM_LOCKED_SECTIONS = new Set(['anti-raid', 'customize-bot']);
const SETTINGS_SECTIONS = new Set([
    'overview',
    'stats',
    'members',
    'welcome',
    'goodbye',
    'welcome-dm',
    'link-videos',
    'moderation-permissions',
    'moderation-approval',
    'proposals',
    'partnerships',
    'autorole',
    'activity',
    'sticky-messages',
    'ad-stats',
    'logs',
    'autovoice',
    'voice-leaderboard',
    'leaderboard',
    'levels',
    'boost',
    'vote-reminders',
    'verification',
    'anti-raid',
    'ai-chat',
    'customize-bot',
    'tickets',
    'custom-links',
]);

module.exports = (bot) => {
    const ensureAuthenticated = createEnsureAuthenticatedMiddleware();

    async function resolveGuildAccess(req, res, guildId) {
        const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
        if (!hasPermission) {
            req.flash && req.flash('error_msg', 'Brak uprawnień do zarządzania tym serwerem.');
            res.redirect('/dashboard');
            return null;
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            req.flash && req.flash('error_msg', 'Bot nie jest na tym serwerze.');
            res.redirect('/dashboard');
            return null;
        }

        return guild;
    }

    router.get('/dashboard/:guildId/settings', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = req.params.guildId;
            const guild = await resolveGuildAccess(req, res, guildId);
            if (!guild) return;

            const hasSettingsAccess = await verifySettingsSectionRoleAccess(req.user.id, guildId, 'settings', bot);
            if (!hasSettingsAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Ustawienia.');
                return res.redirect(`/dashboard/${guildId}`);
            }

            const premiumStatus = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [guildId, Date.now()],
            );

            res.render('dashboard/settings-hub', {
                pageTitle: `Ustawienia - ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                isPremium: !!premiumStatus,
                isGuildOwner: req.user?.id === guild.ownerId,
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /dashboard/:guildId/settings:', error);
            req.flash && req.flash('error_msg', 'Błąd podczas ładowania ustawień.');
            res.redirect('/dashboard');
        }
    });

    router.get('/dashboard/:guildId/settings/:section', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = req.params.guildId;
            const selectedSection = String(req.params.section || '').toLowerCase();

            if (!SETTINGS_SECTIONS.has(selectedSection)) {
                return res.redirect(`/dashboard/${guildId}/settings`);
            }

            const guild = await resolveGuildAccess(req, res, guildId);
            if (!guild) return;

            const premiumStatus = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [guildId, Date.now()],
            );
            const isPremium = !!premiumStatus;
            const isGuildOwner = req.user?.id === guild.ownerId;

            if (!isPremium && PREMIUM_LOCKED_SECTIONS.has(selectedSection)) {
                req.flash && req.flash('error_msg', 'Ta sekcja jest dostępna tylko dla serwerów Premium.');
                return res.redirect(`/dashboard/${guildId}/settings`);
            }

            if (
                (selectedSection === 'moderation-permissions' || selectedSection === 'moderation-approval') &&
                !isGuildOwner
            ) {
                req.flash && req.flash('error_msg', 'Tylko właściciel serwera może konfigurować permisje moderacji.');
                return res.redirect(`/dashboard/${guildId}/settings`);
            }

            const hasSectionRoleAccess = await verifySettingsSectionRoleAccess(req.user.id, guildId, 'settings', bot);
            if (!hasSectionRoleAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Ustawienia.');
                return res.redirect(`/dashboard/${guildId}`);
            }

            const textChannels = guild.channels.cache
                .filter((c) => c.type === 0 && guild.members.me?.permissionsIn(c)?.has(['ViewChannel', 'SendMessages']))
                .map((c) => ({ id: c.id, name: c.name }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const voiceChannels = guild.channels.cache
                .filter(
                    (c) =>
                        c.type === 2 &&
                        guild.members.me?.permissionsIn(c)?.has(['ViewChannel', 'Connect', 'ManageChannels']),
                )
                .map((c) => ({ id: c.id, name: c.name }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const forumChannels = guild.channels.cache
                .filter((c) => c.type === 15 && guild.members.me?.permissionsIn(c)?.has(['ViewChannel', 'SendMessages']))
                .map((c) => ({ id: c.id, name: c.name }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const categories = guild.channels.cache
                .filter((c) => c.type === 4)
                .map((c) => ({ id: c.id, name: c.name }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const roles = guild.roles.cache
                .filter((r) => !r.managed && r.id !== guild.id)
                .sort((a, b) => b.position - a.position)
                .map((r) => ({ id: r.id, name: r.name }));

            const adStatsRow = await db.queryOne(
                'SELECT SUM(viewCount) as views, SUM(clickCount) as clicks, SUM(favoriteCount) as favorites FROM server_statistics WHERE serverId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)',
                [guildId],
            );

            const adStats = {
                views: adStatsRow?.views || 0,
                clicks: adStatsRow?.clicks || 0,
                favorites: adStatsRow?.favorites || 0,
            };

            const topCountries = await db.query(
                "SELECT country, COUNT(*) as count FROM view_logs WHERE serverId = ? AND country IS NOT NULL AND country != '' GROUP BY country ORDER BY count DESC LIMIT 5",
                [guildId],
            );

            const historyRows = await db.query(
                'SELECT adId, userId, field, oldValue, newValue, changedAt FROM ad_changes_history WHERE adId = ? ORDER BY changedAt DESC LIMIT 10',
                [guildId],
            );

            const adHistory = await Promise.all(
                (historyRows || []).map(async (row) => {
                    let username = row.userId;
                    try {
                        const user = await bot.users.fetch(row.userId);
                        username = user?.tag || user?.username || row.userId;
                    } catch {}
                    return {
                        ...row,
                        username,
                    };
                }),
            );

            const adData = await db.queryOne('SELECT id, content, short_description FROM ads WHERE id = ?', [guildId]);

            const adStatus = {
                active: !!(adData?.content && adData?.content.trim()),
                adChannel: null,
                daysUntilNextBump: null,
            };

            const guildSettings = await db.queryOne(
                'SELECT welcomeChannel, welcomeMessage, goodbyeChannel, goodbyeMessage, logsChannel, statsChannel, autoVoiceChannel FROM guilds WHERE guildId = ?',
                [guildId],
            );

            const customizations = await db.queryOne(
                'SELECT customBotName, customBotAvatarUrl, customBotBannerUrl FROM guilds WHERE guildId = ?',
                [guildId],
            );

            let ticketPanels = [];
            if (selectedSection === 'tickets') {
                ticketPanels = await db.query(
                    'SELECT tid, mentions, cperms, channelsyntxname, category, color, startmessage, panelmessage FROM tickets WHERE tid LIKE ?',
                    [`${guildId}-%`],
                );
                if (!ticketPanels || ticketPanels.length === 0) {
                    try {
                        ticketPanels = await db.query(
                            'SELECT tid, mentions, cperms, channelsyntxname, category, color, startmessage, panelmessage FROM tickets WHERE guildId = ?',
                            [guildId],
                        );
                    } catch (_legacyErr) {
                    }
                }
                ticketPanels = (ticketPanels || []).map((p) => ({
                    ...p,
                    friendlyId: p.tid.startsWith(`${guildId}-`) ? p.tid.slice(guildId.length + 1) : p.tid,
                }));
            }

            let moderationMembers = [];
            if (selectedSection === 'moderation-permissions' || selectedSection === 'moderation-approval') {
                await guild.members.fetch().catch(() => null);
                moderationMembers = guild.members.cache
                    .filter((m) => !m.user.bot)
                    .map((m) => ({
                        id: m.id,
                        displayName: m.displayName || m.user?.globalName || m.user?.username || m.id,
                        tag: m.user?.tag || m.user?.username || m.id,
                    }))
                    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'))
                    .slice(0, 500);
            }

            if (selectedSection === 'levels') {
                return res.render('dashboard/settings-levels', {
                    pageTitle: `Leveling - ${guild.name}`,
                    favicon: bot.user.displayAvatarURL(),
                    guildId,
                    guild,
                    textChannels,
                    roles,
                    isPremium,
                    isGuildOwner,
                    user: req.user,
                    isAdmin: res.locals.isAdmin,
                });
            }

            res.render('dashboard/settings-page', {
                pageTitle: `Ustawienia - ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                bot: { username: bot.user.username, displayAvatarURL: bot.user.displayAvatarURL() },
                textChannels,
                forumChannels,
                voiceChannels,
                roles,
                adStats,
                topCountries,
                adHistory,
                adStatus,
                settings: guildSettings || {},
                customizations: customizations || {},
                moderationMembers,
                categories,
                ticketPanels,
                isPremium,
                isGuildOwner,
                selectedSection,
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /dashboard/:guildId/settings/:section:', error);
            req.flash && req.flash('error_msg', 'Błąd podczas ładowania ustawień.');
            res.redirect('/dashboard');
        }
    });

    router.post('/dashboard/:guildId/settings/customize-bot', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = req.params.guildId;
            const { customBotName, customBotAvatarUrl, customBotBannerUrl } = req.body;

            const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
            if (!hasPermission) {
                return res.json({ success: false, error: 'Brak uprawnień' });
            }

            const premiumStatus = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [guildId, Date.now()],
            );

            if (!premiumStatus) {
                return res.json({ success: false, error: 'Ta funkcja jest dostępna tylko dla serwerów z premium!' });
            }

            if (customBotName && (customBotName.length < 1 || customBotName.length > 32)) {
                return res.json({ success: false, error: 'Nazwa bota musi mieć 1-32 znaki' });
            }

            const isAvatarUpdateRequested = customBotAvatarUrl !== undefined;
            const isBannerUpdateRequested = customBotBannerUrl !== undefined;
            const isDeveloper = Array.isArray(bot.config?.owners) && bot.config.owners.includes(req.user?.id);
            if ((isAvatarUpdateRequested || isBannerUpdateRequested) && !isDeveloper) {
                const lastAvatarChange = avatarChangeTracker.get(guildId) || 0;
                const now = Date.now();
                const remaining = AVATAR_CHANGE_COOLDOWN_MS - (now - lastAvatarChange);

                if (remaining > 0) {
                    const remainingMinutes = Math.ceil(remaining / 60000);
                    return res.json({
                        success: false,
                        error: `Avatar lub banner bota można zmieniać co 2 godziny. Spróbuj ponownie za ${remainingMinutes} min.`,
                    });
                }
            }

            await db
                .prepare(
                    'UPDATE guilds SET customBotName = ?, customBotAvatarUrl = ?, customBotBannerUrl = ?, customizations_updated_at = NOW() WHERE guildId = ?',
                )
                .run(customBotName || null, customBotAvatarUrl || null, customBotBannerUrl || null, guildId);

            try {
                const guild = bot.guilds.cache.get(guildId);
                if (guild && guild.members?.me) {
                    const editMeData = {};

                    const isReset =
                        (!customBotName || customBotName === '') &&
                        (!customBotAvatarUrl || customBotAvatarUrl === '') &&
                        (!customBotBannerUrl || customBotBannerUrl === '');

                    if (isReset) {
                        editMeData.nick = process.env.PREMIUM_NICK || 'Ptaszunio Premium';
                        editMeData.avatar = process.env.PREMIUM_AVATAR_URL || 'https://i.imgur.com/Xy5lMLv.png';
                        editMeData.banner = process.env.PREMIUM_BANNER_URL || 'https://i.imgur.com/TUoE5Zk.png';
                    } else {
                        if (customBotName !== undefined) {
                            editMeData.nick = customBotName || null;
                        }

                        if (customBotAvatarUrl !== undefined) {
                            editMeData.avatar = customBotAvatarUrl || null;
                        }

                        if (customBotBannerUrl !== undefined) {
                            editMeData.banner = customBotBannerUrl || null;
                        }
                    }

                    if (Object.keys(editMeData).length > 0) {
                        await guild.members.editMe(editMeData);

                        if (customBotAvatarUrl !== undefined || customBotBannerUrl !== undefined || isReset) {
                            avatarChangeTracker.set(guildId, Date.now());
                        }
                    }
                }
            } catch (discordError) {
                console.error('[CUSTOMIZATION] Błąd podczas zmiany profilu na Discord:', discordError);
            }

            res.json({ success: true, message: 'Ustawienia bota zostały zaktualizowane!' });
        } catch (error) {
            console.error('[WEB_ERROR] Error in POST /customize-bot:', error);
            res.json({ success: false, error: 'Błąd serwera' });
        }
    });

    router.get('/dashboard/:guildId/compv2-editor/:settingType', ensureAuthenticated, async (req, res) => {
        try {
            const { guildId, settingType } = req.params;

            const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
            if (!hasPermission) {
                req.flash && req.flash('error_msg', 'Brak uprawnień do zarządzania tym serwerem.');
                return res.redirect('/dashboard');
            }

            const guild = bot.guilds.cache.get(guildId);
            if (!guild) {
                req.flash && req.flash('error_msg', 'Bot nie jest na tym serwerze.');
                return res.redirect('/dashboard');
            }

            const settingTypes = {
                welcome: {
                    name: 'Wiadomość Powitalna',
                    dbColumn: 'welcomeMessage',
                    table: 'guilds',
                    variables: [
                        { code: '{{user}}', desc: 'Oznaczenie użytkownika' },
                        { code: '{{user.name}}', desc: 'Nazwa użytkownika' },
                        { code: '{{user.avatar}}', desc: 'URL avatara użytkownika (np. do ::thumbnail<...>)' },
                        { code: '{{user.avatar:static}}', desc: 'URL statycznego avatara (PNG)' },
                        { code: '{{member.avatar}}', desc: 'Alias avatara użytkownika' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{current_members}}', desc: 'Liczba członków' },
                        { code: '{{timestamp}}', desc: 'Czas dołączenia' },
                    ],
                },
                goodbye: {
                    name: 'Wiadomość Pożegnalna',
                    dbColumn: 'goodbyeMessage',
                    table: 'guilds',
                    variables: [
                        { code: '{{user}}', desc: 'Oznaczenie użytkownika' },
                        { code: '{{user.name}}', desc: 'Nazwa użytkownika' },
                        { code: '{{user.avatar}}', desc: 'URL avatara użytkownika (np. do ::thumbnail<...>)' },
                        { code: '{{user.avatar:static}}', desc: 'URL statycznego avatara (PNG)' },
                        { code: '{{member.avatar}}', desc: 'Alias avatara użytkownika' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{current_members}}', desc: 'Liczba członków' },
                    ],
                },
                bump_disboard: {
                    name: 'Przypomnienie Bump - Disboard',
                    dbColumn: 'bumpMessage',
                    table: 'bump_settings',
                    whereClause: 'bottype = "disboard"',
                    variables: [
                        { code: '{{user}}', desc: 'Oznaczenie użytkownika' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{time}}', desc: 'Czas (godziny)' },
                        { code: '{{cmd}}', desc: 'Komenda bump' },
                        { code: '{{bot}}', desc: 'Oznaczenie bota' },
                        { code: '{{role}}', desc: 'Oznaczenie roli' },
                    ],
                },
                bump_ptaszunio: {
                    name: 'Przypomnienie Głosowania - Ptaszunio',
                    dbColumn: 'bumpMessage',
                    table: 'bump_settings',
                    whereClause: 'bottype = "ptaszunio"',
                    variables: [
                        { code: '{{user}}', desc: 'Oznaczenie użytkownika' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{time}}', desc: 'Czas (godziny)' },
                        { code: '{{cmd}}', desc: 'Komenda głosowania' },
                        { code: '{{bot}}', desc: 'Oznaczenie bota' },
                    ],
                },
                proposals: {
                    name: 'Wiadomość Propozycji',
                    dbColumn: 'proposalMessage',
                    table: 'guilds',
                    variables: [
                        { code: '{{user}}', desc: 'Autor propozycji' },
                        { code: '{{content}}', desc: 'Treść propozycji' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                    ],
                },
                partnerships: {
                    name: 'Wiadomość Partnerstwa',
                    dbColumn: 'partnerships_message',
                    table: 'guilds',
                    variables: [
                        { code: '{{user}}', desc: 'Partner' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{invite}}', desc: 'Link zaproszenia' },
                    ],
                },
                voice_leaderboard: {
                    name: 'Wiadomość Topki Głosowej',
                    dbColumn: 'message_template',
                    table: 'voice_leaderboard_settings',
                    variables: [
                        { code: '{{date}}', desc: 'Data topki' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{total_time}}', desc: 'Łączny czas głosowy' },
                        { code: '{{leaderboard}}', desc: 'Lista rankingu' },
                    ],
                },
                leaderboard: {
                    name: 'Wiadomość Topki Wiadomości',
                    dbColumn: 'message_template',
                    table: 'leaderboard_settings',
                    variables: [
                        { code: '{{date}}', desc: 'Data topki' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{total_messages}}', desc: 'Łączna liczba wiadomości' },
                        { code: '{{leaderboard}}', desc: 'Lista rankingu' },
                    ],
                },
                boost: {
                    name: 'Wiadomość Boostu',
                    dbColumn: 'boostMessage',
                    table: 'guilds',
                    variables: [
                        { code: '{{user}}', desc: 'Użytkownik, który zboostował' },
                        { code: '{{boost_level}}', desc: 'Poziom boostu serwera' },
                        { code: '{{boost_count}}', desc: 'Liczba boostów' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                    ],
                },
                verification: {
                    name: 'Wiadomość Weryfikacyjna',
                    dbColumn: 'compv2_message',
                    table: 'verification_settings',
                    variables: [
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{server.id}}', desc: 'ID serwera' },
                        { code: '{{server.icon}}', desc: 'URL ikony serwera' },
                        { code: '{{server.members}}', desc: 'Liczba członków serwera' },
                        { code: '{{timestamp}}', desc: 'Aktualny znacznik czasu' },
                    ],
                },
                command_messages: {
                    name: 'Developer • command-messages.json',
                    source: 'commandMessagesFile',
                    variables: [],
                },
            };

            settingTypes.sticky_messages = {
                name: 'Przyczepiona Wiadomosc',
                dbColumn: 'messageContent',
                table: 'guild_sticky_messages',
                variables: [
                    { code: '{{server}}', desc: 'Nazwa serwera' },
                    { code: '{{user}}', desc: 'Oznaczenie autora ostatniej wiadomosci' },
                    { code: '{{user.name}}', desc: 'Nazwa autora ostatniej wiadomosci' },
                    { code: '{{user.tag}}', desc: 'Tag autora ostatniej wiadomosci' },
                    { code: '{{channel}}', desc: 'Oznaczenie kanalu sticky' },
                ],
            };

            let config = settingTypes[settingType];

            if (!config && (String(settingType || '').startsWith('ticket_') || String(settingType || '').startsWith('ticket_panel_'))) {
                const isPanelMessage = String(settingType || '').startsWith('ticket_panel_');
                const ticketId = String(settingType).slice(isPanelMessage ? 'ticket_panel_'.length : 'ticket_'.length);
                if (!/^[a-z1-9.\-_]{5,20}$/.test(ticketId)) {
                    req.flash && req.flash('error_msg', 'Nieprawidłowe ID panelu ticketów.');
                    return res.redirect(`/dashboard/${guildId}/settings/tickets`);
                }

                const tid = `${guildId}-${ticketId}`;
                const panel = await db.queryOne('SELECT tid FROM tickets WHERE tid = ?', [tid]);
                if (!panel) {
                    req.flash && req.flash('error_msg', 'Panel ticketów nie istnieje.');
                    return res.redirect(`/dashboard/${guildId}/settings/tickets`);
                }

                config = {
                    name: isPanelMessage
                        ? `Wiadomość panelu otwierającego: ${ticketId}`
                        : `Wiadomość startowa ticketu: ${ticketId}`,
                    dbColumn: isPanelMessage ? 'panelmessage' : 'startmessage',
                    table: 'tickets',
                    variables: [
                        { code: '{{user}}', desc: 'Oznaczenie użytkownika' },
                        { code: '{{user.name}}', desc: 'Nazwa użytkownika' },
                        { code: '{{user.display_name}}', desc: 'Display name użytkownika' },
                        { code: '{{server}}', desc: 'Nazwa serwera' },
                        { code: '{{server.id}}', desc: 'ID serwera' },
                    ],
                    ticketTid: tid,
                };
            }

            if (!config) {
                req.flash && req.flash('error_msg', 'Nieznany typ ustawienia.');
                return res.redirect(`/dashboard/${guildId}/settings`);
            }

            if (config.source === 'commandMessagesFile') {
                const isDeveloper = Array.isArray(bot.config?.owners) && bot.config.owners.includes(req.user?.id);
                if (!isDeveloper) {
                    req.flash && req.flash('error_msg', 'Ta sekcja jest dostępna tylko dla developera.');
                    return res.redirect(`/dashboard/${guildId}/settings`);
                }
            }

            let currentMessage = '';
            let commandMessagesEditor = null;
            try {
                if (config.source === 'commandMessagesFile') {
                    const commandMessages = readCommandMessages();
                    const commandEmojis = readCommandEmojis();
                    commandMessagesEditor = {
                        entries: flattenCommandMessageStrings(commandMessages).sort((a, b) => a.path.localeCompare(b.path, 'pl')),
                        filePath: bot.commandMessagesPath || null,
                        source: commandMessages,
                        emojis: commandEmojis,
                    };
                } else if (settingType === 'sticky_messages') {
                    await ensureStickyMessagesTable();
                } else {
                    let query;
                    let params;

                    if (config.table === 'tickets' && config.ticketTid) {
                        query = `SELECT ${config.dbColumn} FROM tickets WHERE tid = ?`;
                        params = [config.ticketTid];
                    } else {
                        query = `SELECT ${config.dbColumn} FROM ${config.table} WHERE guildId = ?`;
                        params = [guildId];
                    }

                    if (config.whereClause) {
                        query += ` AND ${config.whereClause}`;
                    }

                    const result = await db.queryOne(query, params);
                    currentMessage = result?.[config.dbColumn] || '';
                }
            } catch (error) {
                console.error('[COMPV2_EDITOR] Error fetching message:', error);
            }

            const toHex = (n) => {
                const num = Number(n);
                if (!Number.isFinite(num) || num < 0) return '#6c53ff';
                return `#${num.toString(16).padStart(6, '0')}`;
            };

            const emojiToString = (emoji) => {
                if (!emoji) return '';
                if (typeof emoji === 'string') return emoji;
                if (emoji.id && emoji.name) {
                    return `${emoji.animated ? '<a:' : '<:'}${emoji.name}:${emoji.id}>`;
                }
                return emoji.name || '';
            };

            const safeGetUrl = (maybe) => {
                try {
                    const raw = String(maybe || '').trim();
                    if (!raw) return '';
                    const u = new URL(raw);
                    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
                    return u.toString();
                } catch {
                    return '';
                }
            };

            const compv2SyntaxToVisual = (rawText) => {
                const content = String(rawText || '')
                    .replace(/\r\n/g, '\n')
                    .replace(/\\n/g, '\n')
                    .replace(/::section<\s*:<([\s\S]*?)>\s*>\s*\[/g, '::section<::thumbnail<$1>> [')
                    .trim();
                const urlVariableMarkers = [
                    { variable: '{{user.avatar}}', marker: 'https://compv2.local/__user_avatar__' },
                    { variable: '{{user.avatar:static}}', marker: 'https://compv2.local/__user_avatar_static__' },
                    { variable: '{{member.avatar}}', marker: 'https://compv2.local/__member_avatar__' },
                    { variable: '{{member.avatar:static}}', marker: 'https://compv2.local/__member_avatar_static__' },
                    { variable: '{{server.icon}}', marker: 'https://compv2.local/__server_icon__' },
                ];
                const restoreUrlVariable = (url) => {
                    const raw = String(url || '');
                    const found = urlVariableMarkers.find((entry) => entry.marker === raw);
                    return found ? found.variable : raw;
                };
                let parsed = [];

                if (content) {
                    parsed = createCompV2OnSyntax(content, [
                        { from: /{{user\.avatar}}/gi, to: urlVariableMarkers[0].marker, in: 'url' },
                        { from: /{{user\.avatar:static}}/gi, to: urlVariableMarkers[1].marker, in: 'url' },
                        { from: /{{member\.avatar}}/gi, to: urlVariableMarkers[2].marker, in: 'url' },
                        { from: /{{member\.avatar:static}}/gi, to: urlVariableMarkers[3].marker, in: 'url' },
                        { from: /{{server\.icon}}/gi, to: urlVariableMarkers[4].marker, in: 'url' },
                    ]);
                }

                const jsonItems = parsed
                    .map((item) => (item && typeof item.toJSON === 'function' ? item.toJSON() : null))
                    .filter(Boolean);

                let containerJson = jsonItems.find((j) => j.type === 17) || null;
                if (!containerJson) {
                    containerJson = {
                        type: 17,
                        accent_color: 0x6c53ff,
                        components: jsonItems,
                    };
                }

                const accentColor = toHex(containerJson.accent_color ?? 0x6c53ff);
                const blocks = [];

                const comps = Array.isArray(containerJson.components) ? containerJson.components : [];
                for (const c of comps) {
                    if (!c || typeof c !== 'object') continue;

                    if (c.type === 10) {
                        blocks.push({ id: null, type: 'text', content: String(c.content || '') });
                        continue;
                    }

                    if (c.type === 14) {
                        blocks.push({
                            id: null,
                            type: 'separator',
                            divider: c.divider !== false,
                            spacing: c.spacing === 2 ? 'large' : 'small',
                        });
                        continue;
                    }

                    if (c.type === 9) {
                        const sectionText = Array.isArray(c.components)
                            ? c.components
                                  .filter((x) => x && x.type === 10)
                                  .map((x) => String(x.content || ''))
                                  .join('\n')
                            : '';

                        const accessory = c.accessory || null;
                        if (!accessory) {
                            blocks.push({
                                id: null,
                                type: 'section',
                                content: sectionText,
                                accessoryType: 'button',
                                button: { label: 'Otwórz', url: `${instance.siteUrl}`, emoji: '' },
                                thumbnail: { url: urlVariableMarkers[0].marker, description: '', spoiler: false },
                            });
                            continue;
                        }

                        if (accessory.type === 2 && accessory.style === 5 && accessory.url) {
                            blocks.push({
                                id: null,
                                type: 'section',
                                content: sectionText,
                                accessoryType: 'button',
                                button: {
                                    label: String(accessory.label || ''),
                                    url: restoreUrlVariable(String(accessory.url || '')),
                                    emoji: emojiToString(accessory.emoji),
                                },
                                thumbnail: { url: urlVariableMarkers[0].marker, description: '', spoiler: false },
                            });
                            continue;
                        }

                        if (accessory.type === 11 && accessory.media?.url) {
                            blocks.push({
                                id: null,
                                type: 'section',
                                content: sectionText,
                                accessoryType: 'thumbnail',
                                button: { label: 'Otwórz', url: `${instance.siteUrl}`, emoji: '' },
                                thumbnail: {
                                    url: restoreUrlVariable(String(accessory.media.url || '')),
                                    description: String(accessory.description || ''),
                                    spoiler: !!accessory.spoiler,
                                },
                            });
                            continue;
                        }

                        throw new Error('Nieobsługiwany accessory w sekcji.');
                    }

                    if (c.type === 1) {
                        const btns = Array.isArray(c.components) ? c.components : [];
                        const buttons = btns
                            .filter((b) => b && b.type === 2 && b.style === 5 && b.url && b.label)
                            .map((b) => ({
                                label: String(b.label || ''),
                                url: restoreUrlVariable(String(b.url || '')),
                                emoji: emojiToString(b.emoji),
                            }));
                        if (!buttons.length) throw new Error('Nieobsługiwane przyciski w rzędzie.');
                        blocks.push({ id: null, type: 'row', buttons });
                        continue;
                    }

                    if (c.type === 12) {
                        const items = Array.isArray(c.items) ? c.items : [];
                        const out = items
                            .filter((it) => it && it.media?.url)
                            .map((it) => ({
                                url: restoreUrlVariable(String(it.media.url || '')),
                                description: String(it.description || ''),
                                spoiler: !!it.spoiler,
                            }));
                        if (!out.length) continue;
                        blocks.push({ id: null, type: 'gallery', items: out });
                        continue;
                    }

                    throw new Error(`Nieobsługiwany komponent: type=${c.type}`);
                }

                for (const b of blocks) {
                    if (b.type === 'section' && b.accessoryType === 'button') {
                        b.button.url = safeGetUrl(b.button.url) || b.button.url;
                    }
                    if (b.type === 'section' && b.accessoryType === 'thumbnail') {
                        b.thumbnail.url = safeGetUrl(b.thumbnail.url) || b.thumbnail.url;
                    }
                    if (b.type === 'row') {
                        b.buttons.forEach((btn) => {
                            btn.url = safeGetUrl(btn.url) || btn.url;
                        });
                    }
                    if (b.type === 'gallery') {
                        b.items.forEach((it) => {
                            it.url = safeGetUrl(it.url) || it.url;
                        });
                    }
                }

                return {
                    container: { accentColor },
                    blocks,
                };
            };

            let initialVisual = null;
            let initialVisualError = null;
            if (config.source !== 'commandMessagesFile') {
                try {
                    initialVisual = compv2SyntaxToVisual(currentMessage);
                } catch (e) {
                    initialVisual = null;
                    initialVisualError = String(e?.message || e || 'Nie udało się przekonwertować wiadomości na tryb wizualny.');
                }
            }

            res.render('dashboard/compv2-editor', {
                pageTitle: `Edytor - ${config.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                settingType,
                settingTypeName: config.name,
                variables: config.variables,
                currentMessage,
                initialVisual,
                initialVisualError,
                commandMessagesEditor,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                previewName: bot?.config?.name || bot?.user?.username || 'Ptaszunio',
                previewAvatar:
                    bot?.user?.displayAvatarURL?.({ size: 128, extension: 'png' }) ||
                    bot?.user?.displayAvatarURL?.({ size: 128 }) ||
                    'https://cdn.discordapp.com/embed/avatars/0.png',
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /compv2-editor:', error);
            req.flash && req.flash('error_msg', 'Błąd podczas ładowania edytora.');
            res.redirect('/dashboard');
        }
    });

    return router;
};
