module.exports = (app) => {
    app.use((req, res, next) => {
        if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
            return next();
        }

        if (req.method === 'GET') {
            const isAuthenticated = !!(req.isAuthenticated && req.isAuthenticated());
            const isAuthRoute = req.path === '/login' || req.path === '/logout' || req.path.startsWith('/auth/');
            const isPrivateRoute =
                req.path.startsWith('/dashboard') || req.path.startsWith('/admin') || req.path.startsWith('/profil');

            if (isAuthenticated || isAuthRoute || isPrivateRoute) {
                res.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
                res.set('Pragma', 'no-cache');
                res.set('Expires', '0');
            } else {
                res.set('Cache-Control', 'public, max-age=300');
            }

            res.vary('Cookie');
        }

        next();
    });
};
