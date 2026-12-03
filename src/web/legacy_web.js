module.exports = function legacyWeb(bot, app) {
    console.warn('[legacy_web] Legacy web bootstrap mounted. This is a temporary shim.');

    app.locals.loadDocsContent = async function loadDocsContent() {
        console.warn('[legacy_web] loadDocsContent called - no-op placeholder');
        return { categories: [], articlesMap: new Map() };
    };

    app.get('/_legacy/health', (req, res) => {
        res.json({ status: 'ok', legacy: true, time: Date.now() });
    });

    return { mounted: true };
};
