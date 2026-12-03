module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();
    const db = require('../../../../utils/mysql');
    const { createEnsureAuthenticatedMiddleware, verifyRealTimePermissions } = require('../../services/security');
    const ensureAuthenticated = createEnsureAuthenticatedMiddleware();
    const TRIAL_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

    let premiumTrialTablesReady = false;

    async function ensurePremiumTrialTables() {
        if (premiumTrialTablesReady) return;

        await db.execute(`
      CREATE TABLE IF NOT EXISTS premium_trials (
        guildId VARCHAR(64) PRIMARY KEY,
        activatedBy VARCHAR(64) NOT NULL,
        activatedAt BIGINT NOT NULL,
        expiresAt BIGINT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

        await db.execute(`
      CREATE TABLE IF NOT EXISTS premium_trial_users (
        userId VARCHAR(64) PRIMARY KEY,
        guildId VARCHAR(64) NOT NULL,
        activatedAt BIGINT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

        await db.execute(`
      INSERT IGNORE INTO premium_trial_users (userId, guildId, activatedAt)
      SELECT activatedBy, guildId, activatedAt
      FROM premium_trials
      WHERE activatedBy IS NOT NULL AND activatedBy != ''
    `);

        premiumTrialTablesReady = true;
    }

    router.get('/terms', (req, res) => {
        res.render('terms', {
            pageTitle: 'Regulamin - Ptaszunio',
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
        });
    });

    router.get('/privacy', (req, res) => {
        res.render('privacy', {
            pageTitle: 'Polityka Prywatności - Ptaszunio',
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
        });
    });

    router.get('/premium', async (req, res) => {
        try {
            await ensurePremiumTrialTables();

            let manageableGuilds = [];
            if (req.user && Array.isArray(req.user.guilds)) {
                const guilds = req.user.guilds;
                for (const guild of guilds) {
                    try {
                        const perms = new (require('discord.js').PermissionsBitField)(BigInt(guild.permissions || 0));
                        const canManage = perms.has(require('discord.js').PermissionsBitField.Flags.ManageGuild);
                        if (!canManage) continue;
                        if (!bot.guilds.cache.has(guild.id)) continue;

                        const now = Date.now();
                        const activePremium = await db.queryOne(
                            'SELECT premium, expiresAt FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?) LIMIT 1',
                            [guild.id, now],
                        );
                        const usedTrial = await db.queryOne(
                            'SELECT guildId FROM premium_trials WHERE guildId = ? LIMIT 1',
                            [guild.id],
                        );

                        manageableGuilds.push({
                            id: guild.id,
                            name: guild.name,
                            isPremium: !!activePremium,
                            trialUsed: !!usedTrial,
                        });
                    } catch {}
                }

                manageableGuilds.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
            }

            const userTrialUsed = req.user
                ? !!(await db.queryOne('SELECT userId FROM premium_trial_users WHERE userId = ? LIMIT 1', [
                      req.user.id,
                  ]))
                : false;

            res.render('premium', {
                pageTitle: 'Premium - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                manageableGuilds,
                userTrialUsed,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch {
            res.render('premium', {
                pageTitle: 'Premium - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                manageableGuilds: [],
                userTrialUsed: false,
                message: null,
                error: 'Nie udalo sie zaladowac danych trial premium.',
            });
        }
    });

    router.post('/premium/trial/activate', ensureAuthenticated, async (req, res) => {
        try {
            await ensurePremiumTrialTables();

            const guildId = String(req.body.guildId || '').trim();
            if (!guildId) {
                return res.redirect(`/premium?error=${encodeURIComponent('Wybierz serwer.')}`);
            }

            const guildExists = bot.guilds.cache.has(guildId);
            if (!guildExists) {
                return res.redirect(`/premium?error=${encodeURIComponent('Bot nie jest na tym serwerze.')}`);
            }

            const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
            if (!hasPermission) {
                return res.redirect(
                    `/premium?error=${encodeURIComponent('Brak uprawnien Manage Server dla wybranego serwera.')}`,
                );
            }

            const now = Date.now();

            const activePremium = await db.queryOne(
                'SELECT guildId FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?) LIMIT 1',
                [guildId, now],
            );
            if (activePremium) {
                return res.redirect(`/premium?error=${encodeURIComponent('Ten serwer ma juz aktywne premium.')}`);
            }

            const usedTrial = await db.queryOne('SELECT guildId FROM premium_trials WHERE guildId = ? LIMIT 1', [
                guildId,
            ]);
            if (usedTrial) {
                return res.redirect(
                    `/premium?error=${encodeURIComponent('Okres probny byl juz wykorzystany na tym serwerze.')}`,
                );
            }

            const userTrialUsed = await db.queryOne('SELECT userId FROM premium_trial_users WHERE userId = ? LIMIT 1', [
                req.user.id,
            ]);
            if (userTrialUsed) {
                return res.redirect(
                    `/premium?error=${encodeURIComponent('Uzyles juz okresu probnego premium na innym serwerze.')}`,
                );
            }

            const expiresAt = now + TRIAL_DURATION_MS;

            await db.execute('INSERT INTO premium (guildId, premium, expiresAt) VALUES (?, ?, ?)', [
                guildId,
                'trial',
                expiresAt,
            ]);

            await db.execute(
                'INSERT INTO premium_trials (guildId, activatedBy, activatedAt, expiresAt) VALUES (?, ?, ?, ?)',
                [guildId, req.user.id, now, expiresAt],
            );

            await db.execute('INSERT INTO premium_trial_users (userId, guildId, activatedAt) VALUES (?, ?, ?)', [
                req.user.id,
                guildId,
                now,
            ]);

            return res.redirect(`/premium?message=${encodeURIComponent('Aktywowano 3-dniowy okres probny Premium.')}`);
        } catch {
            return res.redirect(`/premium?error=${encodeURIComponent('Nie udalo sie aktywowac okresu probnego.')}`);
        }
    });

    router.get('/list', (req, res, next) => {
        if (!req.isAuthenticated()) {
            req.session.returnTo = req.originalUrl;
            req.flash('error_msg', 'Musisz być zalogowany, aby uzyskać dostęp do tej strony.');
            return res.redirect('/login');
        }
        res.render('list', {
            pageTitle: 'Lista - Ptaszunio',
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
        });
    });

    return router;
};
