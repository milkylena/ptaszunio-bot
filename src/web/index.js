const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const mysql = require('../../utils/mysql');
const passport = require('passport');
const flash = require('express-flash');
const path = require('path');
const bodyParser = require('body-parser');
const { createServer } = require('http');
const { Server: SocketIOServer } = require('socket.io');
const RealtimeService = require('./services/realtimeService');
const UserSessionService = require('./services/userSessionService');
const setupLiveUsersHandler = require('./services/liveUsersHandler');
const createPageViewTracker = require('./middleware/pageViewTracker');
const { startRouteHotReload } = require('./services/routeHotReload');
const { validateRuntimeConfig } = require('../core/runtimeConfig');
const { initSentry, captureException } = require('../core/sentry');
const { createRouteRateLimiter } = require('./middleware/rateLimit');

module.exports = (bot) => {
    validateRuntimeConfig({ requireSessionSecret: true, requireDiscordOAuth: true });
    initSentry({ service: 'ptaszunio-web', processType: 'web' });

    const app = express();
    app.locals.instance = require('../../config/instance');
    const config = bot.config;

    const viewsPath = path.join(__dirname, '../../views');
    const publicPath = path.join(__dirname, '../../public');
    app.set('views', viewsPath);
    app.set('view engine', 'ejs');

    const routeHotReload = startRouteHotReload({
        app,
        bot,
        enableWatcher: process.env.WEB_HOT_RELOAD === 'true' || process.env.NODE_ENV !== 'production',
        watchDirectories: [path.join(__dirname, 'routes')],
    });
    app.locals.reloadWebRoutes = routeHotReload.reloadAll;

    app.use(routeHotReload.preStaticRouter);

    app.use(require('./routes/public/short-link-redirect'));

    app.use(express.static(viewsPath));
    app.use(express.static(publicPath));

    app.use(express.json({ limit: '2mb' }));
    app.use(express.urlencoded({ extended: true, limit: '2mb' }));
    app.use(bodyParser.json({ limit: '2mb' }));

    const authRateLimiter = createRouteRateLimiter({
        name: 'auth',
        windowMs: 10 * 60 * 1000,
        limit: 20,
        message: 'Zbyt wiele prób logowania. Spróbuj ponownie za kilka minut.',
    });
    const publicActionRateLimiter = createRouteRateLimiter({
        name: 'public-actions',
        windowMs: 15 * 60 * 1000,
        limit: 60,
    });
    const webhookRateLimiter = createRouteRateLimiter({
        name: 'webhooks',
        windowMs: 5 * 60 * 1000,
        limit: 30,
        message: 'Zbyt wiele żądań webhook. Spróbuj ponownie później.',
    });

    app.use('/auth/discord', authRateLimiter);
    app.use('/auth/discord/callback', authRateLimiter);
    app.use('/login', authRateLimiter);
    app.use('/github-webhook', webhookRateLimiter);
    app.use('/api/vote', publicActionRateLimiter);
    app.use('/api/favorite', publicActionRateLimiter);
    app.use('/api/fingerprint', publicActionRateLimiter);
    app.use('/report-ad', publicActionRateLimiter);

    const sessionStore = new MySQLStore(mysql.getMysqlConfig());

    app.use(
        session({
            secret: process.env.SESSION_SECRET,
            resave: false,
            saveUninitialized: false,
            store: sessionStore,
            cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000, httpOnly: true },
        }),
    );
    app.use(flash());
    app.use(passport.initialize());
    app.use(passport.session());

    require('./middleware/ipBlockGuard')(app, bot);

    require('./middleware/banGuard')(app, bot);

    const userSessionService = new UserSessionService(bot);
    app.locals.userSessionService = userSessionService;
    app.locals.bot = bot;

    const webActivityLogger = require('./middleware/web-activity-logger')(bot);
    app.locals.webActivityLogger = webActivityLogger;
    app.use(webActivityLogger.middleware);

    require('./middleware/audit')(app);
    require('./middleware/locals')(app, bot, config);
    require('./middleware/cache')(app);
    require('./middleware/jsEnforcement')(app, bot);

    require('./middleware/passport')(bot, app);

    require('./middleware/maintenanceGuard')(app, bot);
    require('./middleware/selectiveMaintenanceGuard')(app, bot);

    app.use(createPageViewTracker(bot, userSessionService));

    app.use('/api', require('./routes/api'));

    app.use(routeHotReload.appRouter);

    try {
        const securityManager = require('../../utils/securityManager');
        if (securityManager && typeof securityManager.initializeSecurityTables === 'function') {
            securityManager
                .initializeSecurityTables()
                .then(() => bot.logger?.debug?.('[WEB] Security tables initialized'))
                .catch((error) =>
                    console.error('[WEB][SECURITY] Failed to initialize security tables:', error.message),
                );
        }
    } catch (e) {
        console.error('[WEB][SECURITY] Failed to initialize security tables:', e.message);
    }

    try {
        const customLinksManager = require('../../utils/customLinksManager');
        if (customLinksManager && typeof customLinksManager.initializeTable === 'function') {
            customLinksManager
                .initializeTable()
                .then(() => bot.logger?.debug?.('[WEB] Custom links table initialized'))
                .catch((error) =>
                    console.error('[WEB][CUSTOM-LINKS] Failed to initialize custom links table:', error.message),
                );
        }
    } catch (e) {
        console.error('[WEB][CUSTOM-LINKS] Failed to initialize custom links table:', e.message);
    }

    const port = config.port || 38765;
    const httpServer = createServer(app);

    const io = new SocketIOServer(httpServer, {
        cors: {
            origin: process.env.CORS_ORIGIN || '*',
            methods: ['GET', 'POST'],
            credentials: true,
        },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: 5,
    });

    io.use((socket, next) => {
        const session = socket.handshake.auth;
        if (!session || !session.userId) {
            return next(new Error('Brak autoryzacji'));
        }
        next();
    });

    const realtimeService = new RealtimeService(io, bot);
    app.locals.realtimeService = realtimeService;
    realtimeService.startPeriodicBroadcasts();

    const liveUsersHandler = setupLiveUsersHandler(io, userSessionService);
    app.locals.liveUsersHandler = liveUsersHandler;

    app.use((req, res, next) => {
        if (req.user && req.user.id) {
            const sessionId = req.sessionID;
            userSessionService
                .createSession(req.user, sessionId, req)
                .catch((err) => console.error('[WEB] Error tracking session:', err.message));
        }
        next();
    });

    app.get('/logout', (req, res, next) => {
        if (req.user && req.user.id) {
            const userId = req.user.id;
            req.logout((err) => {
                if (err) return next(err);

                userSessionService
                    .endSession(userId)
                    .then(() => liveUsersHandler.broadcastUserLoggedOut(userId))
                    .catch((err) => console.error('[WEB] Error tracking logout:', err.message));

                res.redirect('/');
            });
        } else {
            res.redirect('/');
        }
    });

    process.on('SIGTERM', () => {
        routeHotReload.close();
        realtimeService.shutdown();
        liveUsersHandler.stop();
    });
    process.on('SIGINT', () => {
        routeHotReload.close();
        realtimeService.shutdown();
        liveUsersHandler.stop();
    });

    httpServer.listen(port, () => {
        bot.logger?.info?.(`[WEB] HTTP i WebSocket aktywne na porcie ${port}`);
    });

    app.use((err, req, res, next) => {
        captureException(err, {
            level: 'error',
            tags: { source: 'web-express' },
            extra: {
                method: req.method,
                path: req.originalUrl,
            },
            user: req.user?.id ? { id: req.user.id } : undefined,
        });
        next(err);
    });

    if (process.env.USE_LEGACY_WEB === 'true') {
        try {
            const legacy = require('./legacy_web');
            if (typeof legacy === 'function') {
                legacy(bot, app);
                console.log('[WEB] Legacy web module mounted (USE_LEGACY_WEB=true)');
            }
        } catch (e) {
            console.error('[WEB] Failed to mount legacy_web:', e.message);
        }
    }

    return { app, httpServer, io, realtimeService };
};
