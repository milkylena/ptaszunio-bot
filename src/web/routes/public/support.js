const instance = require('../../../../config/instance');
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../../../../utils/mysql');

const NOTIFY_CHANNEL_IDS = [instance.supportTicketsChannelId].filter(Boolean);
const TICKET_LIFECYCLE_CHANNEL_ID = instance.supportLogChannelId;
const uploadDir = path.join(__dirname, '../../../../public/uploads/tickets');
let tablesReady = false;
const activeSupport = new Map();
const offerCooldown = new Map();
const ACTIVE_TTL_MS = 60 * 1000;
const OFFER_COOLDOWN_MS = 2 * 60 * 1000;

async function ensureSupportTables() {
    if (tablesReady) return;
    fs.mkdirSync(uploadDir, { recursive: true });
    await db.execute(`
    CREATE TABLE IF NOT EXISTS support_users (
      userId VARCHAR(64) PRIMARY KEY,
      addedBy VARCHAR(64),
      addedAt BIGINT,
      isActive TINYINT(1) DEFAULT 1
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    await db.execute(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId VARCHAR(64) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      status VARCHAR(32) DEFAULT 'open',
      priority VARCHAR(16) DEFAULT 'normal',
      assignedTo VARCHAR(64),
      assignedAt BIGINT,
      createdAt BIGINT,
      updatedAt BIGINT,
      closedAt BIGINT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    await db.execute(`
    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ticketId INT NOT NULL,
      authorId VARCHAR(64) NOT NULL,
      authorType VARCHAR(16) NOT NULL,
      content TEXT NOT NULL,
      attachments TEXT,
      createdAt BIGINT,
      INDEX idx_ticket (ticketId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    await db.execute(`
    CREATE TABLE IF NOT EXISTS support_user_notes (
      userId VARCHAR(64) PRIMARY KEY,
      note TEXT,
      updatedBy VARCHAR(64),
      updatedAt BIGINT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    const attachmentsCol = await db.queryOne(
        "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'support_ticket_messages' AND column_name = 'attachments'",
    );
    if (!attachmentsCol) {
        await db.execute('ALTER TABLE support_ticket_messages ADD COLUMN attachments TEXT');
    }

    const assignedAtCol = await db.queryOne(
        "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'support_tickets' AND column_name = 'assignedAt'",
    );
    if (!assignedAtCol) {
        await db.execute('ALTER TABLE support_tickets ADD COLUMN assignedAt BIGINT');
    }

    tablesReady = true;
}

async function ensureDiscordTicketTranscriptTable() {
        await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_transcripts (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            transcriptToken VARCHAR(96) UNIQUE,
            guildId VARCHAR(64) NOT NULL,
            tid VARCHAR(64) NOT NULL,
            channelId VARCHAR(64) NOT NULL,
            authorId VARCHAR(64) NULL,
            closedById VARCHAR(64) NULL,
            participantIds TEXT,
            htmlContent LONGTEXT,
            createdAt BIGINT,
            INDEX idx_token (transcriptToken),
            INDEX idx_guild_tid (guildId, tid)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
        cb(null, safeName);
    },
});

const allowedTypes = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/gif',
    'image/webp',
    'image/bmp',
    'image/svg+xml',
    'application/pdf',
    'text/plain',
    'text/html',
    'text/css',
    'text/javascript',
    'text/markdown',
    'text/csv',
    'text/xml',
    'application/javascript',
    'application/json',
    'application/xml',
    'application/x-yaml',
    'application/x-sh',
    'application/x-log',
]);

const allowedExtensions = new Set([
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.webp',
    '.bmp',
    '.svg',
    '.pdf',
    '.txt',
    '.text',
    '.md',
    '.markdown',
    '.log',
    '.js',
    '.mjs',
    '.cjs',
    '.jsx',
    '.ts',
    '.tsx',
    '.json',
    '.json5',
    '.html',
    '.htm',
    '.css',
    '.scss',
    '.sass',
    '.less',
    '.xml',
    '.yaml',
    '.yml',
    '.toml',
    '.ini',
    '.conf',
    '.config',
    '.sh',
    '.bash',
    '.bat',
    '.cmd',
    '.ps1',
    '.sql',
    '.csv',
    '.env',
    '.gitignore',
    '.dockerfile',
    '.makefile',
]);

const upload = multer({
    storage,
    limits: { files: 8, fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();

        if (allowedTypes.has(file.mimetype) || allowedExtensions.has(ext)) {
            return cb(null, true);
        }

        req.fileValidationError =
            'Nieobsługiwany typ pliku. Dozwolone: obrazy, PDF, pliki tekstowe, kod źródłowy, logi.';
        return cb(null, false);
    },
});

function normalizePriority(value) {
    const val = (value || '').toString().toLowerCase();
    const allowed = new Set(['low', 'normal', 'high', 'urgent']);
    return allowed.has(val) ? val : 'normal';
}

function getAccountCreatedAt(userId) {
    try {
        const id = BigInt(userId);
        const ms = Number((id >> 22n) + 1420070400000n);
        return new Date(ms);
    } catch {
        return null;
    }
}

async function getMutualGuilds(bot, userId) {
    if (!bot?.guilds?.cache) return { count: 0, names: [] };

    if (typeof bot.shard?.broadcastEval === 'function') {
        try {
            const chunks = await bot.shard.broadcastEval(
                (client, context) => {
                    const names = [];
                    for (const guild of client.guilds.cache.values()) {
                        if (guild?.members?.cache?.has(context.userId)) {
                            names.push(guild.name);
                        }
                    }
                    return names;
                },
                { context: { userId } },
            );

            const allNames = [...new Set((chunks || []).flat().filter(Boolean))];
            return { count: allNames.length, names: allNames.slice(0, 8) };
        } catch {
        }
    }

    const matches = [];
    for (const guild of bot.guilds.cache.values()) {
        if (guild?.members?.cache?.has(userId)) {
            matches.push(guild.name);
        }
    }
    return { count: matches.length, names: matches.slice(0, 8) };
}

async function buildUserMap(bot, ids) {
    const map = new Map();
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));

    await Promise.all(
        uniqueIds.map(async (id) => {
            let user = bot.users.cache.get(id);
            if (!user) {
                user = await bot.users.fetch(id).catch(() => null);
            }
            if (user) {
                map.set(id, {
                    id: user.id,
                    username: user.username,
                    avatarURL: user.displayAvatarURL({ dynamic: true, size: 64, format: 'png' }),
                });
            } else {
                map.set(id, { id, username: `User_${String(id).slice(0, 6)}`, avatarURL: null });
            }
        }),
    );

    return map;
}

function getOwnerSet(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    return new Set([...envOwners, ...configOwners]);
}

async function isSupportUser(userId) {
    if (!userId) return false;
    const row = await db.queryOne('SELECT userId FROM support_users WHERE userId = ? AND isActive = 1', [userId]);
    return !!row;
}

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
}

async function notify(bot, title, description) {
    try {
        const embed = {
            title,
            description,
            color: 0x8b5cf6,
            timestamp: new Date().toISOString(),
        };
        await Promise.all(
            NOTIFY_CHANNEL_IDS.map(async (channelId) => {
                const channel = await bot.channels.fetch(channelId).catch(() => null);
                if (!channel) return;
                await channel.send({ embeds: [embed] }).catch(() => {});
            }),
        );
    } catch {}
}

async function notifyLifecycle(bot, action, ticketId, subject, user) {
    try {
        const channel = await bot.channels.fetch(TICKET_LIFECYCLE_CHANNEL_ID).catch(() => null);
        if (!channel) return;
        const ticketUrl = `${instance.siteUrl}/support/ticket/${ticketId}`;
        const embed = {
            author: {
                name: user?.username || 'Nieznany',
                icon_url: user?.displayAvatarURL?.({ dynamic: true, size: 64, format: 'png' }) || undefined,
            },
            title: `Ticket #${ticketId} ${action}`,
            url: ticketUrl,
            description: `Temat: ${subject || 'Brak'}\nUzytkownik: <@${user?.id || 'unknown'}>`,
            color: action === 'zamkniety' ? 0x10b981 : 0x3b82f6,
            timestamp: new Date().toISOString(),
        };
        if (bot?.config?.embedImage) {
            embed.image = { url: bot.config.embedImage };
        }
        await channel.send({ embeds: [embed] }).catch(() => {});
    } catch {}
}

async function notifyTicketCreatorDM(bot, userId, ticketId, notificationType, data = {}) {
    try {
        if (!userId) return;

        let user = bot.users.cache.get(userId);
        if (!user) {
            user = await bot.users.fetch(userId).catch(() => null);
        }
        if (!user) return;

        const ticketUrl = `${instance.siteUrl}/support/ticket/${ticketId}`;
        let embed = {
            color: 0x8b5cf6,
            timestamp: new Date().toISOString(),
            url: ticketUrl,
        };

        if (notificationType === 'created') {
            embed.title = `Ticket #${ticketId} został utworzony`;
            embed.description = `Temat: ${data.subject}\n\n[Otwórz ticket](${ticketUrl})`;
            embed.color = 0x3b82f6;
        } else if (notificationType === 'assigned') {
            embed.title = `Ticket #${ticketId} został przejęty`;
            embed.description = `Support: <@${data.supportId}>\nTemat: ${data.subject}\n\n[Otwórz ticket](${ticketUrl})`;
            embed.color = 0xf59e0b;
        } else if (notificationType === 'reply') {
            embed.title = `Nowa odpowiedź w tickecie #${ticketId}`;
            embed.description = `Od: <@${data.supportId}>\n\n[Otwórz ticket](${ticketUrl})`;
            embed.color = 0x10b981;
        }

        await user.send({ embeds: [embed] }).catch(() => {});
    } catch {}
}

function markActiveSupport(userId) {
    if (!userId) return;
    activeSupport.set(userId, Date.now());
}

function isActiveSupport(userId) {
    const last = activeSupport.get(userId);
    if (!last) return false;
    return Date.now() - last < ACTIVE_TTL_MS;
}

function shouldOffer(ticketId, userId) {
    const key = `${ticketId}:${userId}`;
    const last = offerCooldown.get(key);
    if (last && Date.now() - last < OFFER_COOLDOWN_MS) return false;
    offerCooldown.set(key, Date.now());
    return true;
}

module.exports = (bot) => {
    const router = express.Router();
    const ownerSet = getOwnerSet(bot);

    router.get('/support', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isSupport = isOwner || (await isSupportUser(userId));

            const myTicketsCount = await db.queryOne('SELECT COUNT(*) as count FROM support_tickets WHERE userId = ?', [
                userId,
            ]);

            const hasOpenTicket = await db.queryOne(
                "SELECT id FROM support_tickets WHERE userId = ? AND status != 'closed' LIMIT 1",
                [userId],
            );

            const myOpenTicketsCount = await db.queryOne(
                "SELECT COUNT(*) as count FROM support_tickets WHERE userId = ? AND status != 'closed'",
                [userId],
            );

            let stats = null;
            let queueCount = 0;
            if (isSupport) {
                const open = await db.queryOne("SELECT COUNT(*) as count FROM support_tickets WHERE status = 'open'");
                const inProgress = await db.queryOne(
                    "SELECT COUNT(*) as count FROM support_tickets WHERE status = 'in_progress'",
                );
                const closedToday = await db.queryOne(
                    "SELECT COUNT(*) as count FROM support_tickets WHERE status = 'closed' AND closedAt > ?",
                    [Date.now() - 24 * 60 * 60 * 1000],
                );

                stats = {
                    open: open?.count || 0,
                    inProgress: inProgress?.count || 0,
                    closedToday: closedToday?.count || 0,
                    avgResponseTime: '~2h',
                };
                queueCount = stats.open;
            }

            res.render('support/index', {
                pageTitle: 'Centrum Pomocy - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isSupport,
                stats,
                hasOpenTicket: !!hasOpenTicket,
                myTicketsCount: myTicketsCount?.count || 0,
                myOpenTicketsCount: myOpenTicketsCount?.count || 0,
                queueCount,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania centrum pomocy.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/support/tickets', (req, res) => {
        if (req.query.ticket) {
            return res.redirect(`/support/ticket/${req.query.ticket}`);
        }
        return res.redirect('/support/my-tickets');
    });

    router.get('/support/ticket-transcript/:token', ensureAuthenticated, async (req, res) => {
        try {
            await ensureDiscordTicketTranscriptTable();
            const token = String(req.params.token || '').trim();
            if (!token) {
                return res.status(400).send('Brak tokenu transkrypcji.');
            }

            const row = await db.queryOne(
                'SELECT transcriptToken, guildId, tid, authorId, closedById, participantIds, htmlContent, createdAt FROM ticket_transcripts WHERE transcriptToken = ? LIMIT 1',
                [token],
            );

            if (!row || !row.htmlContent) {
                return res.status(404).send('Nie znaleziono transkrypcji.');
            }

            let participants = [];
            try {
                participants = JSON.parse(row.participantIds || '[]');
                if (!Array.isArray(participants)) participants = [];
            } catch {
                participants = [];
            }

            const userId = String(req.user?.id || '');
            const allowed =
                participants.includes(userId) || String(row.authorId || '') === userId || String(row.closedById || '') === userId;

            if (!allowed) {
                return res.status(403).send('Nie masz dostępu do tej transkrypcji ticketu.');
            }

            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.status(200).send(row.htmlContent);
        } catch (e) {
            console.error('[SUPPORT] Transcript access error:', e);
            return res.status(500).send('Błąd podczas ładowania transkrypcji.');
        }
    });

    router.get('/support/my-tickets', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isSupport = isOwner || (await isSupportUser(userId));
            const createForm = req.query.create === 'true';

            const myTickets = await db.query(
                'SELECT * FROM support_tickets WHERE userId = ? ORDER BY updatedAt DESC LIMIT 100',
                [userId],
            );

            const userIdsToFetch = [];
            myTickets.forEach((t) => userIdsToFetch.push(t.userId, t.assignedTo));

            const usersMap = await buildUserMap(bot, userIdsToFetch);
            const myTicketsWithUsers = myTickets.map((ticket) => ({
                ...ticket,
                userName: usersMap.get(ticket.userId)?.username || 'Nieznany',
                userAvatar: usersMap.get(ticket.userId)?.avatarURL || null,
                assignedName: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.username || 'Nieznany' : null,
                assignedAvatar: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.avatarURL || null : null,
            }));

            const myOpenTicketsCount = myTickets.filter((t) => t.status !== 'closed').length;

            res.render('support/my-tickets', {
                pageTitle: 'Moje Tickety - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isSupport,
                myTickets: myTicketsWithUsers,
                createForm,
                myOpenTicketsCount,
                queueCount: 0,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania ticketów.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/support/ticket/:id', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isSupport = isOwner || (await isSupportUser(userId));
            const ticketId = parseInt(req.params.id, 10);

            if (!ticketId) {
                return res.redirect('/support/my-tickets?error=' + encodeURIComponent('Nieprawidłowy ID ticketu.'));
            }

            const ticket = await db.queryOne('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);

            if (!ticket) {
                return res.redirect('/support/my-tickets?error=' + encodeURIComponent('Ticket nie znaleziony.'));
            }

            const canAccess = isSupport || ticket.userId === userId;
            if (!canAccess) {
                return res.redirect('/support/my-tickets?error=' + encodeURIComponent('Brak dostępu do tego ticketu.'));
            }

            const rawMessages = await db.query(
                'SELECT * FROM support_ticket_messages WHERE ticketId = ? ORDER BY createdAt ASC',
                [ticketId],
            );

            const userIdsToFetch = [ticket.userId, ticket.assignedTo];
            rawMessages.forEach((msg) => userIdsToFetch.push(msg.authorId));

            const usersMap = await buildUserMap(bot, userIdsToFetch);

            const ticketWithUsers = {
                ...ticket,
                userName: usersMap.get(ticket.userId)?.username || 'Nieznany',
                userAvatar: usersMap.get(ticket.userId)?.avatarURL || null,
                assignedName: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.username || 'Nieznany' : null,
                assignedAvatar: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.avatarURL || null : null,
            };

            const messages = rawMessages.map((msg) => {
                let attachments = [];
                try {
                    attachments = msg.attachments ? JSON.parse(msg.attachments) : [];
                } catch {
                    attachments = [];
                }
                return {
                    ...msg,
                    attachments,
                    authorName: usersMap.get(msg.authorId)?.username || 'Nieznany',
                    authorAvatar: usersMap.get(msg.authorId)?.avatarURL || null,
                };
            });

            let userInfo = null;
            let userNote = null;
            if (isSupport) {
                const createdAt = getAccountCreatedAt(ticket.userId);
                const mutual = await getMutualGuilds(bot, ticket.userId);
                const noteRow = await db.queryOne('SELECT note FROM support_user_notes WHERE userId = ?', [
                    ticket.userId,
                ]);

                userInfo = {
                    userId: ticket.userId,
                    username: usersMap.get(ticket.userId)?.username || 'Nieznany',
                    avatar: usersMap.get(ticket.userId)?.avatarURL || null,
                    createdAt: createdAt ? createdAt.toLocaleDateString('pl-PL') : 'Brak',
                    mutualCount: mutual.count,
                    mutualNames: mutual.names,
                };
                userNote = noteRow?.note || '';
            }

            res.render('support/ticket-view', {
                pageTitle: `Ticket #${ticketId} - ${ticket.subject} - Ptaszunio`,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isSupport,
                ticket: ticketWithUsers,
                messages,
                userInfo,
                userNote,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania ticketu.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/support/dashboard', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isSupport = isOwner || (await isSupportUser(userId));

            if (!isSupport) {
                return res.redirect('/support?error=' + encodeURIComponent('Brak uprawnień supportu.'));
            }

            const supportQueue = await db.query(
                "SELECT * FROM support_tickets WHERE status != 'closed' ORDER BY FIELD(priority, 'urgent', 'high', 'normal', 'low'), updatedAt DESC LIMIT 100",
            );

            const assignedToMe = await db.query(
                "SELECT * FROM support_tickets WHERE assignedTo = ? AND status != 'closed' ORDER BY updatedAt DESC LIMIT 50",
                [userId],
            );

            const closedTickets = await db.query(
                "SELECT * FROM support_tickets WHERE status = 'closed' ORDER BY closedAt DESC LIMIT 30",
            );

            const userIdsToFetch = [];
            supportQueue.forEach((t) => userIdsToFetch.push(t.userId, t.assignedTo));
            assignedToMe.forEach((t) => userIdsToFetch.push(t.userId, t.assignedTo));
            closedTickets.forEach((t) => userIdsToFetch.push(t.userId, t.assignedTo));

            const usersMap = await buildUserMap(bot, userIdsToFetch);
            const withUsers = (ticket) => ({
                ...ticket,
                userName: usersMap.get(ticket.userId)?.username || 'Nieznany',
                userAvatar: usersMap.get(ticket.userId)?.avatarURL || null,
                assignedName: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.username || 'Nieznany' : null,
                assignedAvatar: ticket.assignedTo ? usersMap.get(ticket.assignedTo)?.avatarURL || null : null,
            });

            const supportQueueWithUsers = supportQueue.map(withUsers);
            const assignedToMeWithUsers = assignedToMe.map(withUsers);
            const closedTicketsWithUsers = closedTickets.map(withUsers);

            const open = await db.queryOne("SELECT COUNT(*) as count FROM support_tickets WHERE status = 'open'");
            const inProgress = await db.queryOne(
                "SELECT COUNT(*) as count FROM support_tickets WHERE status = 'in_progress'",
            );
            const closedToday = await db.queryOne(
                "SELECT COUNT(*) as count FROM support_tickets WHERE status = 'closed' AND closedAt > ?",
                [Date.now() - 24 * 60 * 60 * 1000],
            );

            const stats = {
                open: open?.count || 0,
                inProgress: inProgress?.count || 0,
                closedToday: closedToday?.count || 0,
                avgResponseTime: '~2h',
            };

            res.render('support/dashboard', {
                pageTitle: 'Dashboard Supportu - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isSupport: true,
                stats,
                supportQueue: supportQueueWithUsers,
                assignedToMe: assignedToMeWithUsers,
                closedTickets: closedTicketsWithUsers,
                queueCount: stats.open,
                myOpenTicketsCount: 0,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania dashboardu.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/support/faq', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isSupport = isOwner || (await isSupportUser(userId));

            res.render('support/faq', {
                pageTitle: 'FAQ & Pomoc - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isSupport,
                myOpenTicketsCount: 0,
                queueCount: 0,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania FAQ.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/support/heartbeat', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (isSupport) {
                markActiveSupport(req.user.id);
            }
            return res.json({ ok: true });
        } catch {
            return res.json({ ok: false });
        }
    });

    router.get('/support/offer', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (!isSupport) return res.json({ offer: null });

            markActiveSupport(req.user.id);
            if (!isActiveSupport(req.user.id)) return res.json({ offer: null });

            const ticket = await db.queryOne(
                "SELECT * FROM support_tickets WHERE status = 'open' AND (assignedTo IS NULL OR assignedTo = '') ORDER BY createdAt ASC LIMIT 1",
            );
            if (!ticket) return res.json({ offer: null });
            if (!shouldOffer(ticket.id, req.user.id)) return res.json({ offer: null });

            return res.json({
                offer: {
                    id: ticket.id,
                    subject: ticket.subject,
                    priority: ticket.priority || 'normal',
                },
            });
        } catch {
            return res.json({ offer: null });
        }
    });

    router.post('/support/tickets/create', ensureAuthenticated, upload.array('attachments', 8), async (req, res) => {
        try {
            await ensureSupportTables();
            const subject = (req.body.subject || '').trim().slice(0, 200);
            const content = (req.body.content || '').trim().slice(0, 2000);
            const priority = normalizePriority(req.body.priority);
            if (!subject || !content) {
                return res.redirect(`/support/my-tickets?error=${encodeURIComponent('Brak tematu lub tresci.')}`);
            }

            const existing = await db.queryOne(
                "SELECT id FROM support_tickets WHERE userId = ? AND status != 'closed' LIMIT 1",
                [req.user.id],
            );
            if (existing) {
                return res.redirect(
                    `/support/ticket/${existing.id}?error=${encodeURIComponent('Masz juz otwarty ticket. Zamknij go przed utworzeniem nowego.')}`,
                );
            }

            const attachments = (req.files || []).map((file) => ({
                name: file.originalname,
                url: `/uploads/tickets/${file.filename}`,
                size: file.size,
                type: file.mimetype,
            }));

            const now = Date.now();
            const result = await db.execute(
                'INSERT INTO support_tickets (userId, subject, status, priority, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
                [req.user.id, subject, 'open', priority, now, now],
            );
            const ticketId = result?.insertId;

            await db.execute(
                'INSERT INTO support_ticket_messages (ticketId, authorId, authorType, content, attachments, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
                [ticketId, req.user.id, 'user', content, attachments.length ? JSON.stringify(attachments) : null, now],
            );

            await notify(
                bot,
                `Nowy ticket #${ticketId}`,
                `Od: <@${req.user.id}>\nTemat: ${subject}\nPriorytet: ${priority}`,
            );
            await notifyLifecycle(bot, 'utworzony', ticketId, subject, req.user);
            await notifyTicketCreatorDM(bot, req.user.id, ticketId, 'created', { subject });

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Ticket utworzony.')}`);
        } catch (e) {
            return res.redirect(`/support/my-tickets?error=${encodeURIComponent('Blad tworzenia ticketu.')}`);
        }
    });

    router.post('/support/tickets/:id/reply', ensureAuthenticated, upload.array('attachments', 8), async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            const content = (req.body.content || '').trim().slice(0, 2000);
            if (!ticketId || !content) {
                return res.redirect(
                    `/support/ticket/${ticketId}?error=${encodeURIComponent('Brak tresci odpowiedzi.')}`,
                );
            }

            const ticket = await db.queryOne('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
            if (!ticket) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Ticket nie istnieje.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            const canAccess = isSupport || ticket.userId === req.user.id;
            if (!canAccess) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const authorType = isSupport ? 'support' : 'user';
            const attachments = (req.files || []).map((file) => ({
                name: file.originalname,
                url: `/uploads/tickets/${file.filename}`,
                size: file.size,
                type: file.mimetype,
            }));
            const now = Date.now();
            const result = await db.execute(
                'INSERT INTO support_ticket_messages (ticketId, authorId, authorType, content, attachments, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
                [
                    ticketId,
                    req.user.id,
                    authorType,
                    content,
                    attachments.length ? JSON.stringify(attachments) : null,
                    now,
                ],
            );

            const realtimeService = req.app.locals.realtimeService;
            if (realtimeService) {
                realtimeService.broadcastNewMessage(ticketId, {
                    id: result?.insertId,
                    ticketId,
                    authorId: req.user.id,
                    authorName: req.user.username,
                    authorAvatar: req.user.avatarURL || null,
                    authorType,
                    content,
                    attachments,
                    createdAt: now,
                });
            }

            let wasAssigned = false;
            if (isSupport && (!ticket.assignedTo || ticket.status === 'open')) {
                wasAssigned = true;
                await db.execute(
                    "UPDATE support_tickets SET assignedTo = ?, assignedAt = ?, status = 'in_progress', updatedAt = ? WHERE id = ?",
                    [req.user.id, now, now, ticketId],
                );

                if (realtimeService) {
                    realtimeService.broadcastTicketUpdate(ticketId, {
                        assignedTo: req.user.id,
                        assignedAt: now,
                        assignedName: req.user.username,
                        assignedAvatar: req.user.avatarURL || null,
                        status: 'in_progress',
                        updatedAt: now,
                    });
                }
            } else {
                await db.execute('UPDATE support_tickets SET updatedAt = ? WHERE id = ?', [now, ticketId]);
            }

            await notify(bot, `Odpowiedz w tickecie #${ticketId}`, `Od: <@${req.user.id}>\nTyp: ${authorType}`);

            if (wasAssigned && isSupport) {
                await notifyTicketCreatorDM(bot, ticket.userId, ticketId, 'assigned', {
                    supportId: req.user.id,
                    subject: ticket.subject || 'Bez tematu',
                });
            } else if (isSupport) {
                await notifyTicketCreatorDM(bot, ticket.userId, ticketId, 'reply', {
                    supportId: req.user.id,
                });
            }

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Odpowiedz wyslana.')}`);
        } catch (e) {
            console.error('[SUPPORT] Błąd dodawania odpowiedzi:', e);
            const ticketId = req.params.id || 'unknown';
            return res.redirect(
                `/support/ticket/${ticketId}?error=${encodeURIComponent('Błąd dodawania odpowiedzi.')}`,
            );
        }
    });

    router.post('/support/tickets/:id/assign', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            if (!ticketId) {
                return res.redirect(`/support/dashboard?error=${encodeURIComponent('Brak ticketId.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (!isSupport) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const ticket = await db.queryOne('SELECT userId, subject FROM support_tickets WHERE id = ?', [ticketId]);
            const now = Date.now();
            await db.execute(
                "UPDATE support_tickets SET assignedTo = ?, assignedAt = ?, status = 'in_progress', updatedAt = ? WHERE id = ?",
                [req.user.id, now, now, ticketId],
            );

            const realtimeService = req.app.locals.realtimeService;
            if (realtimeService) {
                realtimeService.broadcastTicketUpdate(ticketId, {
                    assignedTo: req.user.id,
                    assignedAt: now,
                    assignedName: req.user.username,
                    assignedAvatar: req.user.avatarURL || null,
                    status: 'in_progress',
                    updatedAt: now,
                });
            }

            await notify(bot, `Ticket #${ticketId} przejety`, `Support: <@${req.user.id}>`);
            await notifyTicketCreatorDM(bot, ticket?.userId, ticketId, 'assigned', {
                supportId: req.user.id,
                subject: ticket?.subject || 'Bez tematu',
            });

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Ticket przejety.')}`);
        } catch (e) {
            console.error('[SUPPORT] Błąd przejmowania ticketu:', e);
            const ticketId = req.params.id || 'unknown';
            return res.redirect(
                `/support/ticket/${ticketId}?error=${encodeURIComponent('Błąd przejmowania ticketu.')}`,
            );
        }
    });

    router.post('/support/tickets/:id/close', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            if (!ticketId) {
                return res.redirect(`/support/my-tickets?error=${encodeURIComponent('Brak ticketId.')}`);
            }

            const ticket = await db.queryOne('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
            if (!ticket) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Ticket nie istnieje.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            const canClose = isSupport || ticket.userId === req.user.id;
            if (!canClose) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const now = Date.now();
            await db.execute("UPDATE support_tickets SET status = 'closed', closedAt = ?, updatedAt = ? WHERE id = ?", [
                now,
                now,
                ticketId,
            ]);

            const realtimeService = req.app.locals.realtimeService;
            if (realtimeService) {
                realtimeService.broadcastTicketUpdate(ticketId, {
                    status: 'closed',
                    closedAt: now,
                    updatedAt: now,
                });
            }

            await notify(bot, `Ticket #${ticketId} zamkniety`, `Przez: <@${req.user.id}>`);
            await notifyLifecycle(bot, 'zamkniety', ticketId, ticket.subject, req.user);

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Ticket zamknięty.')}`);
        } catch (e) {
            console.error('[SUPPORT] Błąd zamykania ticketu:', e);
            const ticketId = req.params.id || 'unknown';
            return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Błąd zamykania ticketu.')}`);
        }
    });

    router.post('/support/tickets/:id/status', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            const status = (req.body.status || '').toString().toLowerCase();
            const allowed = new Set(['open', 'in_progress', 'closed']);
            if (!ticketId || !allowed.has(status)) {
                return res.redirect(`/support/my-tickets?error=${encodeURIComponent('Nieprawidłowy status.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (!isSupport) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const ticket = await db.queryOne('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
            if (!ticket) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Ticket nie istnieje.')}`);
            }

            const now = Date.now();
            let closedAt = ticket.closedAt;
            if (status === 'closed') closedAt = now;
            if (status !== 'closed') closedAt = null;

            await db.execute('UPDATE support_tickets SET status = ?, closedAt = ?, updatedAt = ? WHERE id = ?', [
                status,
                closedAt,
                now,
                ticketId,
            ]);

            if (ticket.status !== 'closed' && status === 'closed') {
                await notify(bot, `Ticket #${ticketId} zamkniety`, `Przez: <@${req.user.id}>`);
                await notifyLifecycle(bot, 'zamkniety', ticketId, ticket.subject, req.user);
            }

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Status zaktualizowany.')}`);
        } catch (e) {
            console.error('[SUPPORT] Błąd zmiany statusu:', e);
            const ticketId = req.params.id || 'unknown';
            return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Błąd zmiany statusu.')}`);
        }
    });

    router.post('/support/tickets/:id/priority', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            const priority = normalizePriority(req.body.priority);
            if (!ticketId) {
                return res.redirect(`/support/dashboard?error=${encodeURIComponent('Brak ticketId.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (!isSupport) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            await db.execute('UPDATE support_tickets SET priority = ?, updatedAt = ? WHERE id = ?', [
                priority,
                Date.now(),
                ticketId,
            ]);

            return res.redirect(
                `/support/ticket/${ticketId}?message=${encodeURIComponent('Priorytet zaktualizowany.')}`,
            );
        } catch (e) {
            console.error('[SUPPORT] Błąd zmiany priorytetu:', e);
            const ticketId = req.params.id || 'unknown';
            return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Błąd zmiany priorytetu.')}`);
        }
    });

    router.post('/support/tickets/:id/note', ensureAuthenticated, async (req, res) => {
        try {
            await ensureSupportTables();
            const ticketId = parseInt(req.params.id, 10);
            const note = (req.body.note || '').trim().slice(0, 3000);
            if (!ticketId) {
                return res.redirect(`/support/dashboard?error=${encodeURIComponent('Brak ticketId.')}`);
            }

            const isOwner = ownerSet.has(req.user.id);
            const isSupport = isOwner || (await isSupportUser(req.user.id));
            if (!isSupport) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const ticket = await db.queryOne('SELECT userId FROM support_tickets WHERE id = ?', [ticketId]);
            if (!ticket) {
                return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Ticket nie istnieje.')}`);
            }

            await db.execute(
                'INSERT INTO support_user_notes (userId, note, updatedBy, updatedAt) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE note = VALUES(note), updatedBy = VALUES(updatedBy), updatedAt = VALUES(updatedAt)',
                [ticket.userId, note, req.user.id, Date.now()],
            );

            return res.redirect(`/support/ticket/${ticketId}?message=${encodeURIComponent('Notatka zapisana.')}`);
        } catch (e) {
            return res.redirect(`/support/ticket/${ticketId}?error=${encodeURIComponent('Blad zapisu notatki.')}`);
        }
    });

    return router;
};
