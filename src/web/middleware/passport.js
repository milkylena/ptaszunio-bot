const express = require('express');
const passport = require('passport');
const { Strategy: DiscordStrategy } = require('passport-discord');
const db = require('../../../utils/mysql');

function normalizeReturnTo(value) {
    if (typeof value !== 'string') return '/';
    if (!value.startsWith('/')) return '/';
    if (value.startsWith('//')) return '/';
    if (value === '/login' || value === '/logout' || value.startsWith('/auth/')) return '/';
    return value;
}

function parseAutoJoinSupportPreference(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (!raw) return true;
    if (['0', 'false', 'off', 'no'].includes(raw)) return false;
    return true;
}

function buildOAuthState({ isDesktopAuthRequest = false, autoJoinSupport = true } = {}) {
    const payload = JSON.stringify({
        v: 1,
        d: Boolean(isDesktopAuthRequest),
        a: Boolean(autoJoinSupport),
    });

    return Buffer.from(payload, 'utf8').toString('base64url');
}

function parseOAuthState(value) {
    if (typeof value !== 'string' || !value.trim()) return {};
    if (value === 'desktop') {
        return { isDesktopAuth: true };
    }

    try {
        const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
        return {
            isDesktopAuth: parsed?.d === true,
            autoJoinSupport: typeof parsed?.a === 'boolean' ? parsed.a : undefined,
        };
    } catch {
        return {};
    }
}

async function autoJoinSupportGuild({ userId, userAccessToken, botToken, supportGuildId }) {
    if (!userId || !userAccessToken || !botToken || !supportGuildId) return;
    if (typeof fetch !== 'function') return;

    try {
        const response = await fetch(`https://discord.com/api/v10/guilds/${supportGuildId}/members/${userId}`, {
            method: 'PUT',
            headers: {
                Authorization: `Bot ${botToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                access_token: userAccessToken,
            }),
        });

        if (!response.ok && response.status !== 201 && response.status !== 204) {
            const body = await response.text().catch(() => '');
            console.warn('[AUTH] Support auto-join failed:', response.status, body.slice(0, 200));
        }
    } catch (error) {
        console.warn('[AUTH] Support auto-join error:', error?.message || error);
    }
}

module.exports = (bot, app) => {
    const router = express.Router();

    passport.use(
        new DiscordStrategy(
            {
                clientID: process.env.DISCORD_CLIENT_ID,
                clientSecret: process.env.DISCORD_CLIENT_SECRET,
                callbackURL:
                    process.env.DISCORD_CALLBACK_URL ||
                    `http://localhost:${bot.config.port || 38765}/auth/discord/callback`,
                scope: ['identify', 'guilds', 'guilds.join'],
            },
            (accessToken, refreshToken, profile, done) => {
                profile.accessToken = accessToken;
                profile.refreshToken = refreshToken;

                profile.username =
                    profile.username || profile._json?.username || profile.user?.username || `User${profile.id}`;
                profile.avatar = profile.avatar || profile._json?.avatar || profile.user?.avatar || null;

                return done(null, profile);
            },
        ),
    );

    passport.serializeUser((user, done) => {
        done(null, user);
    });

    passport.deserializeUser((obj, done) => {
        done(null, obj);
    });

    router.get('/auth/discord', (req, res, next) => {
        const isDesktopAuthRequest = req.query.desktop === 'true';
        const autoJoinSupport = parseAutoJoinSupportPreference(req.query.autoJoinSupport);
        if (isDesktopAuthRequest) {
            req.session.isDesktopAuth = true;
        }
        req.session.autoJoinSupport = autoJoinSupport;

        const returnToFromQuery = normalizeReturnTo(req.query.returnTo);
        if (returnToFromQuery !== '/') {
            req.session.returnTo = returnToFromQuery;
        } else if (req.headers.referer && !req.headers.referer.includes('/login')) {
            try {
                const refererUrl = new URL(req.headers.referer);
                if (refererUrl.hostname === req.hostname) {
                    req.session.returnTo = normalizeReturnTo(refererUrl.pathname + refererUrl.search);
                }
            } catch {}
        }

        req.session.save(() => {
            const authOptions = {
                scope: ['identify', 'guilds', 'guilds.join'],
                state: buildOAuthState({ isDesktopAuthRequest, autoJoinSupport }),
            };

            if (isDesktopAuthRequest) {
                authOptions.prompt = 'login';
            }

            passport.authenticate('discord', authOptions)(req, res, next);
        });
    });

    router.get(
        '/auth/discord/callback',
        passport.authenticate('discord', {
            failureRedirect: '/',
            failureFlash: true,
        }),
        async (req, res) => {
            const oauthState = parseOAuthState(req.query.state);

            try {
                const bannedRow = await db.queryOne('SELECT banned FROM bans WHERE userId = ? LIMIT 1', [req.user?.id]);
                if (bannedRow?.banned === 1) {
                    return req.logout(() => {
                        return res.status(403).render('banned', {
                            error: 'Twoje konto jest zablokowane na stronie Ptaszunio.',
                            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                        });
                    });
                }
            } catch {}

            try {
                req.app?.locals?.webActivityLogger?.logLogin(req.user, req);
            } catch {}

            const shouldAutoJoinSupport =
                typeof req.session.autoJoinSupport === 'boolean'
                    ? req.session.autoJoinSupport
                    : typeof oauthState.autoJoinSupport === 'boolean'
                      ? oauthState.autoJoinSupport
                      : true;

            if (shouldAutoJoinSupport) {
                await autoJoinSupportGuild({
                    userId: req.user?.id,
                    userAccessToken: req.user?.accessToken,
                    botToken: process.env.DISCORD_BOT_TOKEN || bot?.token || null,
                    supportGuildId: process.env.SUPPORT_SERVER_ID || bot?.config?.supportServerId || null,
                });
            }

            const returnTo = normalizeReturnTo(req.session.returnTo || '/');
            const isDesktopAuth = req.session.isDesktopAuth === true || oauthState.isDesktopAuth === true;
            if (isDesktopAuth) {
                delete req.session.isDesktopAuth;
            }
            delete req.session.autoJoinSupport;
            delete req.session.returnTo;

            req.session.save((err) => {
                if (err) {
                    console.error('[AUTH] Session save error:', err);
                }
                if (isDesktopAuth) {
                    return res.redirect('/auth/desktop');
                }
                res.redirect(returnTo);
            });
        },
    );

    app.use(router);
};
