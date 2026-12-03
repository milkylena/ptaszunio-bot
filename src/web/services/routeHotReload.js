const express = require('express');
const fs = require('fs');
const path = require('path');

const PRE_STATIC_ROUTE_DEFINITIONS = [{ modulePath: '../routes/meta' }];

const APP_ROUTE_DEFINITIONS = [
    { modulePath: '../routes/health' },
    { modulePath: '../routes/api/stats', args: ['bot', 'console'] },
    { modulePath: '../routes/api/vote' },
    { modulePath: '../routes/api/recent-votes' },
    { modulePath: '../routes/api/live-users' },
    { modulePath: '../routes/api/fingerprint' },
    { modulePath: '../routes/public/js', args: ['bot', 'app'] },
    { modulePath: '../routes/public/verifyCaptcha' },
    { modulePath: '../routes/public/githubWebhook' },
    { modulePath: '../routes/public/login' },
    { modulePath: '../routes/public/logout' },
    { modulePath: '../routes/public/desktop-auth' },
    { modulePath: '../routes/public/home' },
    { modulePath: '../routes/public/catalog' },
    { modulePath: '../routes/public/feed' },
    { modulePath: '../routes/public/top' },
    { modulePath: '../routes/public/changelog' },
    { modulePath: '../routes/public/add-server-ad' },
    { modulePath: '../routes/public/add-bot' },
    { modulePath: '../routes/public/out' },
    { modulePath: '../routes/public/reviews' },
    { modulePath: '../routes/public/review' },
    { modulePath: '../routes/public/report-ad' },
    { modulePath: '../routes/public/report-comment' },
    { modulePath: '../routes/public/favorites-api' },
    { modulePath: '../routes/public/profil' },
    { modulePath: '../routes/public/odznaki' },
    { modulePath: '../routes/public/polecanie' },
    { modulePath: '../routes/public/meta-pages' },
    { modulePath: '../routes/public/support' },
    { modulePath: '../routes/public/team' },
    { modulePath: '../routes/public/applications' },
    { modulePath: '../routes/public/edit-server' },
    { modulePath: '../routes/public/server-details' },
    { modulePath: '../routes/public/bot-details' },
    { modulePath: '../routes/api/dashboard-settings', extraRouterProperty: 'router' },
    { modulePath: '../routes/dashboard' },
    { modulePath: '../routes/dashboard/guild-pages' },
    { modulePath: '../routes/dashboard/server-settings' },
    { modulePath: '../routes/dashboard/changes' },
    { modulePath: '../routes/admin' },
    { modulePath: '../routes/admin/changelog' },
    { modulePath: '../routes/admin/live-users' },
    { modulePath: '../routes/admin/ads' },
    { modulePath: '../routes/admin/premium' },
    { modulePath: '../routes/admin/comment-reports' },
    { modulePath: '../routes/admin/devtools', optional: true },
    { modulePath: '../routes/public/bio' },
    { modulePath: '../routes/public/links' },
];

function clearRequireCacheByPrefix(prefixPath) {
    const normalizedPrefix = path.resolve(prefixPath);
    for (const cacheKey of Object.keys(require.cache)) {
        if (cacheKey.startsWith(normalizedPrefix)) {
            delete require.cache[cacheKey];
        }
    }
}

function resolveArgs(args, context) {
    return (args || ['bot']).map((arg) => context[arg]);
}

function mountRouteDefinitions(targetRouter, routeDefinitions, context) {
    targetRouter.stack = [];

    for (const definition of routeDefinitions) {
        const resolvedPath = path.resolve(__dirname, definition.modulePath);

        try {
            const routeFactory = require(resolvedPath);
            const mountedRouter = routeFactory(...resolveArgs(definition.args, context));
            targetRouter.use(mountedRouter);

            if (definition.extraRouterProperty && routeFactory[definition.extraRouterProperty]) {
                targetRouter.use(routeFactory[definition.extraRouterProperty]);
            }
        } catch (error) {
            if (definition.optional) {
                console.error(`[WEB][ROUTES] Optional route ${definition.modulePath} failed to mount:`, error.message);
                continue;
            }

            throw error;
        }
    }
}

function createReloadableRouter(label, routeDefinitions, context, cachePrefixes) {
    const router = express.Router();

    const reload = (reason = 'manual') => {
        for (const cachePrefix of cachePrefixes) {
            clearRequireCacheByPrefix(cachePrefix);
        }

        mountRouteDefinitions(router, routeDefinitions, context);
        context.bot?.logger?.debug?.(`[WEB][ROUTES] Reloaded ${label} (${reason})`);
    };

    reload('initial');

    return { router, reload };
}

function startRouteHotReload(options) {
    const { app, bot, enableWatcher, watchDirectories } = options;

    const context = { app, bot, console };
    const routesRoot = path.resolve(__dirname, '../routes');
    const preStaticController = createReloadableRouter('pre-static routes', PRE_STATIC_ROUTE_DEFINITIONS, context, [
        routesRoot,
    ]);
    const appController = createReloadableRouter('application routes', APP_ROUTE_DEFINITIONS, context, [routesRoot]);

    const reloadAll = (reason = 'manual') => {
        preStaticController.reload(reason);
        appController.reload(reason);
    };

    const watchers = [];
    if (enableWatcher) {
        let reloadTimer = null;
        const triggerReload = (reason) => {
            clearTimeout(reloadTimer);
            reloadTimer = setTimeout(() => {
                try {
                    reloadAll(reason);
                } catch (error) {
                    console.error('[WEB][ROUTES] Reload failed:', error);
                }
            }, 150);
        };

        for (const watchDirectory of watchDirectories) {
            if (!fs.existsSync(watchDirectory)) {
                continue;
            }

            try {
                const watcher = fs.watch(watchDirectory, { recursive: true }, (eventType, filename) => {
                    if (!filename || !/\.(js|ejs)$/.test(filename)) {
                        return;
                    }

                    triggerReload(`${eventType}:${filename}`);
                });
                watchers.push(watcher);
            } catch (error) {
                console.error(`[WEB][ROUTES] Failed to watch ${watchDirectory}:`, error.message);
            }
        }
    }

    return {
        preStaticRouter: preStaticController.router,
        appRouter: appController.router,
        reloadAll,
        close() {
            for (const watcher of watchers) {
                watcher.close();
            }
        },
    };
}

module.exports = {
    startRouteHotReload,
};
