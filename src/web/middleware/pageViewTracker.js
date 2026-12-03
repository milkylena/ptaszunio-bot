const TRACKED_PAGES = [
    '/dashboard',
    '/profil',
    '/catalog',
    '/feed',
    '/top',
    '/reviews',
    '/servers',
    '/admin',
];

function shouldTrackPage(path) {
    if (!path) return false;

    if (/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot|map)$/i.test(path)) {
        return false;
    }

    if (path.startsWith('/api')) return false;
    if (path.startsWith('/auth')) return false;
    if (path.startsWith('/js')) return false;
    if (path.startsWith('/health')) return false;

    const cleanPath = path.split('?')[0];

    if (TRACKED_PAGES.some((p) => cleanPath.startsWith(p))) {
        return true;
    }

    if (cleanPath === '/' || cleanPath === '/home') return true;

    return false;
}

function getPageTitle(path) {
    const titles = {
        '/': 'Strona główna',
        '/home': 'Strona główna',
        '/dashboard': 'Panel główny',
        '/profil': 'Profil użytkownika',
        '/catalog': 'Katalog serwerów',
        '/feed': 'Feed',
        '/top': 'Top serwerów',
        '/reviews': 'Opinie',
        '/servers': 'Serwery',
        '/admin': 'Panel administracyjny',
        '/logout': 'Wylogowanie',
    };

    const cleanPath = path.split('?')[0];

    if (titles[cleanPath]) {
        return titles[cleanPath];
    }

    for (const [route, title] of Object.entries(titles)) {
        if (cleanPath.startsWith(route) && route !== '/') {
            return title;
        }
    }

    return `Strona: ${cleanPath}`;
}

module.exports = function createPageViewTracker(bot, userSessionService) {
    return (req, res, next) => {
        const originalEnd = res.end;

        res.on('finish', () => {
            if (!req.user || !req.user.id) {
                return;
            }

            const path = req.originalUrl || req.url || '';

            if (!shouldTrackPage(path)) {
                return;
            }

            const pageTitle = getPageTitle(path);
            const cleanPath = path.split('?')[0];

            userSessionService.updateCurrentPage(req.user.id, cleanPath, pageTitle).catch((err) => {
                console.error('[PAGE_VIEW_TRACKER] Error tracking page:', err.message);
            });
        });

        next();
    };
};

module.exports.shouldTrackPage = shouldTrackPage;
module.exports.getPageTitle = getPageTitle;
