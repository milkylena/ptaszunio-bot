module.exports = (app, bot) => {
    function requireJavaScript(req, res, next) {
        if (req.path.startsWith('/api/') || req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
            return next();
        }
        if (req.query.js === 'disabled') {
            return res.render('nojavascript', {
                pageTitle: 'Wymagany JavaScript - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
        res.locals.requireJS = true;
        next();
    }

    function javascriptEnforcementMiddleware(req, res, next) {
        if (
            req.path.startsWith('/api/') ||
            req.path === '/no-javascript' ||
            req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)
        ) {
            return next();
        }
        const hasJS = req.cookies?.javascript_enabled === 'true' || req.query.js !== 'disabled';

        if (!hasJS && req.method === 'POST') {
            return res.status(403).render('nojavascript', {
                pageTitle: 'JavaScript Wymagany - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                error: 'Do wysyłania formularzy wymagane jest włączenie JavaScript.',
            });
        }

        if (req.path.startsWith('/dashboard') && !hasJS) {
            return res.redirect('/no-javascript?return=' + encodeURIComponent(req.originalUrl));
        }

        res.locals.javascriptRequired = true;
        res.locals.javascriptEnabled = hasJS;
        next();
    }

    app.use(requireJavaScript);
    app.use(javascriptEnforcementMiddleware);
};
