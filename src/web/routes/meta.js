const instance = require('../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../utils/mysql');

module.exports = (bot) => {
    const base = `${instance.siteUrl}`;

    const staticPages = [
        { path: '/', changefreq: 'daily', priority: '1.0' },
        { path: '/catalog', changefreq: 'daily', priority: '0.95' },
        { path: '/top', changefreq: 'daily', priority: '0.9' },
        { path: '/feed', changefreq: 'daily', priority: '0.85' },
        { path: '/odznaki', changefreq: 'weekly', priority: '0.8' },
        { path: '/reviews', changefreq: 'weekly', priority: '0.8' },
        { path: '/changelog', changefreq: 'weekly', priority: '0.7' },
        { path: '/premium', changefreq: 'weekly', priority: '0.65' },
        { path: '/terms', changefreq: 'yearly', priority: '0.4' },
        { path: '/privacy', changefreq: 'yearly', priority: '0.4' },
    ];

    const escapeXml = (value) =>
        String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');

    const buildUrlSet = (urls) =>
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
    const buildSitemapIndex = (entries) =>
        `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</sitemapindex>`;
    const todayIso = () => new Date().toISOString();

    const toUrlEntry = (path, changefreq, priority) => {
        const now = todayIso();
        return `  <url><loc>${escapeXml(`${base}${path}`)}</loc><lastmod>${now}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
    };

    async function fetchServerIds() {
        try {
            const rows = await db.query("SELECT id FROM ads WHERE category = 'serwery'");
            return (rows || []).map((r) => r.id).filter(Boolean);
        } catch (_) {
            return [];
        }
    }

    async function fetchBotIds() {
        try {
            const rows = await db.query('SELECT DISTINCT clientId FROM ads_bot');
            return (rows || []).map((r) => r.clientId).filter(Boolean);
        } catch (_) {
            return [];
        }
    }

    async function fetchProfileIds() {
        try {
            const rows = await db.query('SELECT DISTINCT userId FROM user_levels');
            return (rows || []).map((r) => r.userId).filter(Boolean);
        } catch (_) {
            return [];
        }
    }

    async function fetchBioSlugs() {
        try {
            const rows = await db.query('SELECT DISTINCT slug FROM user_bio_profiles WHERE isPublic = 1 AND slug IS NOT NULL AND slug != ""');
            return (rows || []).map((r) => r.slug).filter(Boolean);
        } catch (_) {
            return [];
        }
    }

    router.get('/sitemap-pages.xml', (req, res) => {
        res.header('Content-Type', 'application/xml');
        const entries = staticPages.map((p) => toUrlEntry(p.path, p.changefreq, p.priority));
        res.send(buildUrlSet(entries));
    });

    router.get('/sitemap-servers.xml', async (req, res) => {
        res.header('Content-Type', 'application/xml');
        const ids = await fetchServerIds();
        const entries = ids.map((id) => toUrlEntry(`/server/${encodeURIComponent(id)}`, 'weekly', '0.75'));
        res.send(buildUrlSet(entries));
    });

    router.get('/sitemap-bots.xml', async (req, res) => {
        res.header('Content-Type', 'application/xml');
        const ids = await fetchBotIds();
        const entries = ids.map((id) => toUrlEntry(`/bot/${encodeURIComponent(id)}`, 'weekly', '0.7'));
        res.send(buildUrlSet(entries));
    });

    router.get('/sitemap-profiles.xml', async (req, res) => {
        res.header('Content-Type', 'application/xml');
        const [ids, slugs] = await Promise.all([fetchProfileIds(), fetchBioSlugs()]);
        const entries = [
            ...ids.map((id) => toUrlEntry(`/profil/${encodeURIComponent(id)}`, 'monthly', '0.5')),
            ...slugs.map((slug) => toUrlEntry(`/u/${encodeURIComponent(slug)}`, 'weekly', '0.65')),
        ];
        res.send(buildUrlSet(entries));
    });

    router.get(['/sitemap_index.xml', '/sitemap.xml'], (req, res) => {
        res.header('Content-Type', 'application/xml');
        const now = todayIso();
        const entries = [
            `${base}/sitemap-pages.xml`,
            `${base}/sitemap-servers.xml`,
            `${base}/sitemap-bots.xml`,
            `${base}/sitemap-profiles.xml`,
        ].map((loc) => `  <sitemap><loc>${escapeXml(loc)}</loc><lastmod>${now}</lastmod></sitemap>`);

        res.send(buildSitemapIndex(entries));
    });

    router.get('/robots.txt', (req, res) => {
        res.type('text/plain');
        res.send(`User-agent: *
Allow: /
Allow: /catalog
Allow: /top
Allow: /feed
Allow: /odznaki
Allow: /reviews
Allow: /changelog
Allow: /premium
Allow: /privacy
Allow: /terms
Allow: /support
Allow: /profil

Disallow: /admin/
Disallow: /dashboard/
Disallow: /server/*/edit
Disallow: /api/private/
Disallow: /api/admin/

Crawl-delay: 1

Sitemap: ${instance.siteUrl}/sitemap_index.xml`);
    });

    return router;
};
