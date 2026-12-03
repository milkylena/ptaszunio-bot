const instance = require('../../../../config/instance');
const express = require('express');
const db = require('../../../../utils/mysql');

const APPLICATION_NOTIFY_CHANNEL = instance.applicationsChannelId;
let tablesReady = false;

async function ensureColumn(tableName, columnName, definition) {
    const exists = await db.queryOne(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
        [tableName, columnName],
    );

    if (!exists) {
        await db.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
}

async function ensureApplicationTables() {
    if (tablesReady) return;

    await db.execute(`
    CREATE TABLE IF NOT EXISTS team_applications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      userId VARCHAR(64) NOT NULL,
      position VARCHAR(100) NOT NULL,
      experience TEXT NOT NULL,
      portfolio TEXT,
      motivation TEXT NOT NULL,
      availability VARCHAR(500),
      status VARCHAR(32) DEFAULT 'pending',
      reviewedBy VARCHAR(64),
      reviewedAt BIGINT,
      reviewNote TEXT,
      createdAt BIGINT,
      updatedAt BIGINT,
      INDEX idx_user (userId),
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    await ensureColumn('team_applications', 'age', 'INT NULL');
    await ensureColumn('team_applications', 'aboutMe', 'TEXT NULL');
    await ensureColumn('team_applications', 'supportExperience', 'TEXT NULL');
    await ensureColumn('team_applications', 'whyJoin', 'TEXT NULL');

    await db.execute(`
    CREATE TABLE IF NOT EXISTS recruiters (
      userId VARCHAR(64) PRIMARY KEY,
      addedBy VARCHAR(64),
      addedAt BIGINT,
      isActive TINYINT(1) DEFAULT 1
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    tablesReady = true;
}

function getOwnerSet(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    return new Set([...envOwners, ...configOwners]);
}

async function isRecruiter(userId) {
    if (!userId) return false;
    const row = await db.queryOne('SELECT userId FROM recruiters WHERE userId = ? AND isActive = 1', [userId]);
    return !!row;
}

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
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

async function notifyRecruiters(bot, title, description) {
    try {
        const embed = {
            title,
            description,
            color: 0x8b5cf6,
            timestamp: new Date().toISOString(),
        };
        const channel = await bot.channels.fetch(APPLICATION_NOTIFY_CHANNEL).catch(() => null);
        if (channel) {
            await channel.send({ embeds: [embed] }).catch(() => {});
        }

        const recruiters = await db.query('SELECT userId FROM recruiters WHERE isActive = 1');
        await Promise.all(
            recruiters.map(async (rec) => {
                try {
                    let user = bot.users.cache.get(rec.userId);
                    if (!user) {
                        user = await bot.users.fetch(rec.userId).catch(() => null);
                    }
                    if (user) {
                        await user.send({ embeds: [embed] }).catch(() => {});
                    }
                } catch {}
            }),
        );
    } catch {}
}

async function notifyApplicantDM(bot, userId, applicationId, status, note = null) {
    try {
        if (!userId) return;

        let user = bot.users.cache.get(userId);
        if (!user) {
            user = await bot.users.fetch(userId).catch(() => null);
        }
        if (!user) return;

        const applicationUrl = `${instance.siteUrl}/team/my-applications`;
        let embed = {
            color: status === 'accepted' ? 0x10b981 : status === 'rejected' ? 0xef4444 : 0x8b5cf6,
            timestamp: new Date().toISOString(),
            url: applicationUrl,
        };

        if (status === 'accepted') {
            embed.title = `Twoje podanie #${applicationId} zostalo zaakceptowane`;
            embed.description = `Gratulacje! Zostałeś przyjęty do zespołu Ptaszunio.\n\n[Zobacz szczegóły](${applicationUrl})`;
            if (note) {
                embed.fields = [{ name: 'Wiadomość od zespołu', value: note }];
            }
        } else if (status === 'rejected') {
            embed.title = `Twoje podanie #${applicationId} zostalo odrzucone`;
            embed.description = `Niestety, tym razem nie możemy przyjąć Cię do zespołu.\n\n[Zobacz szczegóły](${applicationUrl})`;
            if (note) {
                embed.fields = [{ name: 'Powód', value: note }];
            }
        } else if (status === 'submitted') {
            embed.title = `Twoje podanie #${applicationId} zostalo wyslane`;
            embed.description = `Dziękujemy! Twoje podanie jest rozpatrywane przez nasz zespół.\n\n[Zobacz status](${applicationUrl})`;
            embed.color = 0x3b82f6;
        }

        await user.send({ embeds: [embed] }).catch(() => {});
    } catch {}
}

module.exports = (bot) => {
    const router = express.Router();
    const ownerSet = getOwnerSet(bot);

    router.get('/team/join', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            const existingPending = await db.queryOne(
                "SELECT id FROM team_applications WHERE userId = ? AND status = 'pending' LIMIT 1",
                [userId],
            );

            const myApplications = await db.query(
                'SELECT * FROM team_applications WHERE userId = ? ORDER BY createdAt DESC LIMIT 10',
                [userId],
            );

            res.render('team/join', {
                pageTitle: 'Dołącz do Zespołu - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isRecruiter: isOwner || isRec,
                hasPendingApplication: !!existingPending,
                myApplications,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania strony.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/team/my-applications', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            const myApplications = await db.query(
                'SELECT * FROM team_applications WHERE userId = ? ORDER BY createdAt DESC',
                [userId],
            );

            const userIdsToFetch = myApplications.map((app) => app.reviewedBy).filter(Boolean);
            const usersMap = await buildUserMap(bot, userIdsToFetch);

            const applicationsWithUsers = myApplications.map((app) => ({
                ...app,
                reviewerName: app.reviewedBy ? usersMap.get(app.reviewedBy)?.username || 'Nieznany' : null,
                reviewerAvatar: app.reviewedBy ? usersMap.get(app.reviewedBy)?.avatarURL || null : null,
            }));

            res.render('team/my-applications', {
                pageTitle: 'Moje Podania - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isRecruiter: isOwner || isRec,
                applications: applicationsWithUsers,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania podań.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/team/applications', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            if (!isOwner && !isRec) {
                return res.redirect('/team/join?error=' + encodeURIComponent('Brak uprawnień.'));
            }

            const pendingApps = await db.query(
                "SELECT * FROM team_applications WHERE status = 'pending' ORDER BY createdAt DESC",
            );

            const acceptedApps = await db.query(
                "SELECT * FROM team_applications WHERE status = 'accepted' ORDER BY reviewedAt DESC LIMIT 50",
            );

            const rejectedApps = await db.query(
                "SELECT * FROM team_applications WHERE status = 'rejected' ORDER BY reviewedAt DESC LIMIT 50",
            );

            const userIdsToFetch = [];
            [...pendingApps, ...acceptedApps, ...rejectedApps].forEach((app) => {
                userIdsToFetch.push(app.userId, app.reviewedBy);
            });

            const usersMap = await buildUserMap(bot, userIdsToFetch);

            const withUsers = (app) => ({
                ...app,
                userName: usersMap.get(app.userId)?.username || 'Nieznany',
                userAvatar: usersMap.get(app.userId)?.avatarURL || null,
                reviewerName: app.reviewedBy ? usersMap.get(app.reviewedBy)?.username || 'Nieznany' : null,
                reviewerAvatar: app.reviewedBy ? usersMap.get(app.reviewedBy)?.avatarURL || null : null,
            });

            res.render('team/applications', {
                pageTitle: 'Zarządzanie Podaniami - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isRecruiter: true,
                pendingApplications: pendingApps.map(withUsers),
                acceptedApplications: acceptedApps.map(withUsers),
                rejectedApplications: rejectedApps.map(withUsers),
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania panelu.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/team/application/:id', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const applicationId = parseInt(req.params.id, 10);
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            if (!applicationId) {
                return res.redirect('/team/my-applications?error=' + encodeURIComponent('Nieprawidłowe ID.'));
            }

            const application = await db.queryOne('SELECT * FROM team_applications WHERE id = ?', [applicationId]);

            if (!application) {
                return res.redirect('/team/my-applications?error=' + encodeURIComponent('Podanie nie znalezione.'));
            }

            const canView = isOwner || isRec || application.userId === userId;
            if (!canView) {
                return res.redirect('/team/my-applications?error=' + encodeURIComponent('Brak dostępu.'));
            }

            const usersMap = await buildUserMap(bot, [application.userId, application.reviewedBy]);

            const applicationWithUsers = {
                ...application,
                userName: usersMap.get(application.userId)?.username || 'Nieznany',
                userAvatar: usersMap.get(application.userId)?.avatarURL || null,
                reviewerName: application.reviewedBy
                    ? usersMap.get(application.reviewedBy)?.username || 'Nieznany'
                    : null,
                reviewerAvatar: application.reviewedBy ? usersMap.get(application.reviewedBy)?.avatarURL || null : null,
            };

            res.render('team/application-view', {
                pageTitle: `Podanie #${applicationId} - Ptaszunio`,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isRecruiter: isOwner || isRec,
                application: applicationWithUsers,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (e) {
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania podania.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/team/applications/submit', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const positionRaw = (req.body.position || 'Support').trim();
            const validPositions = ['Support', 'Betatester'];
            const position = validPositions.includes(positionRaw) ? positionRaw : 'Support';
            const ageRaw = String(req.body.age || '').trim();
            const age = Number.parseInt(ageRaw, 10);
            const aboutMe = (req.body.aboutMe || '').trim().slice(0, 3000);
            const supportExperience = (req.body.supportExperience || '').trim().slice(0, 3000);
            const whyJoin = (req.body.whyJoin || '').trim().slice(0, 3000);
            const experience = supportExperience;
            const portfolio = (req.body.portfolio || '').trim().slice(0, 500);
            const motivation = whyJoin;
            const availability = (req.body.availability || '').trim().slice(0, 500);

            if (!Number.isInteger(age) || age < 13 || age > 99 || !aboutMe || !supportExperience || !whyJoin) {
                return res.redirect('/team/join?error=' + encodeURIComponent('Wypełnij wszystkie wymagane pola.'));
            }

            const existingPending = await db.queryOne(
                "SELECT id FROM team_applications WHERE userId = ? AND status = 'pending' LIMIT 1",
                [userId],
            );

            if (existingPending) {
                return res.redirect('/team/join?error=' + encodeURIComponent('Masz już oczekujące podanie.'));
            }

            const now = Date.now();
            const result = await db.execute(
                'INSERT INTO team_applications (userId, position, age, aboutMe, supportExperience, whyJoin, experience, portfolio, motivation, availability, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    userId,
                    position,
                    age,
                    aboutMe,
                    supportExperience,
                    whyJoin,
                    experience,
                    portfolio,
                    motivation,
                    availability,
                    'pending',
                    now,
                    now,
                ],
            );

            const applicationId = result?.insertId;

            await notifyRecruiters(
                bot,
                `Nowe podanie #${applicationId}`,
                `Od: <@${userId}>\nStanowisko: ${position}\nWiek: ${age}\n\n[Zobacz podanie](${instance.siteUrl}/team/application/${applicationId})`,
            );

            await notifyApplicantDM(bot, userId, applicationId, 'submitted');

            return res.redirect(`/team/application/${applicationId}?message=${encodeURIComponent('Podanie wysłane!')}`);
        } catch (e) {
            return res.redirect('/team/join?error=' + encodeURIComponent('Błąd wysyłania podania.'));
        }
    });

    router.post('/team/applications/:id/accept', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const applicationId = parseInt(req.params.id, 10);
            const note = (req.body.note || '').trim().slice(0, 1000);
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            if (!isOwner && !isRec) {
                return res.redirect('/team/applications?error=' + encodeURIComponent('Brak uprawnień.'));
            }

            const application = await db.queryOne('SELECT * FROM team_applications WHERE id = ?', [applicationId]);
            if (!application) {
                return res.redirect('/team/applications?error=' + encodeURIComponent('Podanie nie znalezione.'));
            }

            const now = Date.now();
            await db.execute(
                "UPDATE team_applications SET status = 'accepted', reviewedBy = ?, reviewedAt = ?, reviewNote = ?, updatedAt = ? WHERE id = ?",
                [userId, now, note || null, now, applicationId],
            );

            await notifyApplicantDM(bot, application.userId, applicationId, 'accepted', note);

            return res.redirect(
                `/team/application/${applicationId}?message=${encodeURIComponent('Podanie zaakceptowane.')}`,
            );
        } catch (e) {
            return res.redirect('/team/applications?error=' + encodeURIComponent('Błąd akceptacji.'));
        }
    });

    router.post('/team/applications/:id/reject', ensureAuthenticated, async (req, res) => {
        try {
            await ensureApplicationTables();
            const userId = req.user.id;
            const applicationId = parseInt(req.params.id, 10);
            const note = (req.body.note || '').trim().slice(0, 1000);
            const isOwner = ownerSet.has(userId);
            const isRec = await isRecruiter(userId);

            if (!isOwner && !isRec) {
                return res.redirect('/team/applications?error=' + encodeURIComponent('Brak uprawnień.'));
            }

            const application = await db.queryOne('SELECT * FROM team_applications WHERE id = ?', [applicationId]);
            if (!application) {
                return res.redirect('/team/applications?error=' + encodeURIComponent('Podanie nie znalezione.'));
            }

            const now = Date.now();
            await db.execute(
                "UPDATE team_applications SET status = 'rejected', reviewedBy = ?, reviewedAt = ?, reviewNote = ?, updatedAt = ? WHERE id = ?",
                [userId, now, note || null, now, applicationId],
            );

            await notifyApplicantDM(bot, application.userId, applicationId, 'rejected', note);

            return res.redirect(
                `/team/application/${applicationId}?message=${encodeURIComponent('Podanie odrzucone.')}`,
            );
        } catch (e) {
            return res.redirect('/team/applications?error=' + encodeURIComponent('Błąd odrzucenia.'));
        }
    });

    return router;
};
