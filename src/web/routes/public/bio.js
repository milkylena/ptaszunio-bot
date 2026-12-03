const instance = require('../../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const badgesUtil = require('../../../../utils/badges');
const BOT_DEVELOPER_ID = instance.ownerId;
const EASTER_BIO_BADGE_ID = 'season_easter_bunny_2026';
const EASTER_BIO_BADGE_DATE = '2026-04-05';

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
}

function slugify(input) {
    if (!input) return 'profil';
    return String(input)
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9_-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^[-_]+|[-_]+$/g, '')
        .slice(0, 32) || 'profil';
}

const RESERVED_SLUGS = new Set([
    'login',
    'logout',
    'dashboard',
    'catalog',
    'ranking',
    'premium',
    'changelog',
    'team',
    'support',
    'profil',
    'bio',
    'u',
    'admin',
    'api',
    'server',
    'bot',
    'feed',
    'top',
    'review',
    'reviews',
    'out',
    'links',
    'assets',
    'uploads',
    'web',
    'sitemap-profiles.xml',
    'sitemap.xml',
    'robots.txt',
    'favicon.ico',
]);

const DEFAULT_EXTRAS = {
    quote: '',
    pronouns: '',
    age: '',
    country: '',
    timezone: '',
    favoriteSongs: [],
    favoriteArtists: [],
    favoriteGames: [],
    favoriteAnime: [],
    setup: [],
    featuredFriends: [],
    heroStyle: 'aurora',
    decorationEffect: 'stars',
    enableParallax: true,
    enableGlow: true,
    enableAnimatedBorder: true,
    showPinnedLinks: true,
    showCollections: true,
    showGuestbook: true,
    showStats: true,
    showLikes: true,
    showViews: true,
};

let enhancementsReady = null;

function isReservedSlug(slug) {
    if (!slug) return true;
    if (RESERVED_SLUGS.has(slug)) return true;
    if (slug.includes('.')) return true;
    return false;
}

async function isSupportMember(userId, bot) {
    const supportGuildId = process.env.SUPPORT_SERVER_ID || bot?.config?.supportServerId || null;
    if (!supportGuildId) return true;
    const guild =
        bot.guilds.cache.get(supportGuildId) || (await bot.guilds.fetch(supportGuildId).catch(() => null));
    if (!guild) return false;
    const member = await guild.members.fetch(userId).catch(() => null);
    return Boolean(member);
}

function normalizeUrl(value) {
    if (!value || typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

function getWarsawDateStamp() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Warsaw',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

function isEasterBioBadgeActive() {
    return getWarsawDateStamp() === EASTER_BIO_BADGE_DATE;
}

async function ensureEasterBioBadgeExists() {
    const existing = await badgesUtil.getBadge(EASTER_BIO_BADGE_ID);
    if (existing?.success && existing.badge) return;
    await badgesUtil.addBadge(
        EASTER_BIO_BADGE_ID,
        'Króliczek Wielkanocny 2026',
        'Brał udział w wydarzeniu Wielkanocnym 2026',
        '<:bunny:1490290025676537949>',
        3,
        'Sezony',
        false,
    );
}

const SOCIAL_PREFIXES = {
    instagram: {
        prefix: 'https://instagram.com/',
        domains: ['instagram.com'],
    },
    tiktok: {
        prefix: 'https://tiktok.com/@',
        domains: ['tiktok.com', 'www.tiktok.com'],
    },
    youtube: {
        prefix: 'https://youtube.com/',
        domains: ['youtube.com', 'www.youtube.com', 'youtu.be'],
    },
    twitch: {
        prefix: 'https://twitch.tv/',
        domains: ['twitch.tv', 'www.twitch.tv'],
    },
    twitter: {
        prefix: 'https://x.com/',
        domains: ['x.com', 'twitter.com', 'www.twitter.com'],
    },
    github: {
        prefix: 'https://github.com/',
        domains: ['github.com', 'www.github.com'],
    },
    steam: {
        prefix: 'https://steamcommunity.com/',
        domains: ['steamcommunity.com', 'www.steamcommunity.com'],
    },
    spotify: {
        prefix: 'https://open.spotify.com/',
        domains: ['open.spotify.com', 'spotify.com', 'www.spotify.com'],
    },
};

const COLLECTION_LIMIT = 3;

function normalizeExternalUrl(value) {
    if (!value || typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

function normalizeCollectionText(value, max = 120) {
    return String(value || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, max);
}

function normalizeCollectionItems(value, kind, limit = COLLECTION_LIMIT) {
    const list = Array.isArray(value) ? value : [];
    const normalized = [];

    for (const rawItem of list) {
        if (normalized.length >= limit) break;
        if (!rawItem) continue;

        if (typeof rawItem === 'string') {
            const title = normalizeCollectionText(rawItem);
            if (!title) continue;
            normalized.push({
                id: `${kind}:${title.toLowerCase()}`,
                title,
                subtitle: '',
                image: '',
                url: '',
                source: '',
            });
            continue;
        }

        if (typeof rawItem !== 'object') continue;
        const title = normalizeCollectionText(rawItem.title || rawItem.name || rawItem.label);
        if (!title) continue;

        normalized.push({
            id: normalizeCollectionText(rawItem.id || `${kind}:${title.toLowerCase()}`, 128),
            title,
            subtitle: normalizeCollectionText(rawItem.subtitle, 140),
            image: normalizeExternalUrl(rawItem.image).slice(0, 512),
            url: normalizeExternalUrl(rawItem.url).slice(0, 512),
            source: normalizeCollectionText(rawItem.source, 32),
        });
    }

    return normalized;
}

function parseCollectionJson(value, kind) {
    if (!value) return [];
    try {
        return normalizeCollectionItems(JSON.parse(value), kind);
    } catch {
        return [];
    }
}

function sanitizeHandle(value) {
    if (!value) return '';
    return String(value)
        .trim()
        .replace(/^@+/, '')
        .replace(/\s+/g, '')
        .replace(/^\/+/, '')
        .replace(/\/+$/, '');
}

function buildSocialUrl(key, value) {
    const config = SOCIAL_PREFIXES[key];
    if (!config) return normalizeUrl(value);
    const raw = String(value || '').trim();
    if (!raw) return '';

    const looksLikeHandle = !raw.includes('.') && !raw.includes('/') && !raw.includes(':');
    if (looksLikeHandle) {
        const handle = sanitizeHandle(raw);
        return handle ? `${config.prefix}${handle}` : '';
    }

    const looksLikePath = !/^https?:\/\//i.test(raw) && !raw.includes('.') && raw.includes('/') && !raw.includes(':');
    if (looksLikePath) {
        const path = sanitizeHandle(raw);
        return path ? `${config.prefix}${path}` : '';
    }

    let url;
    try {
        url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
        const handle = sanitizeHandle(raw);
        return handle ? `${config.prefix}${handle}` : '';
    }

    const host = url.hostname.toLowerCase();
    const allowed = config.domains.some((d) => host === d || host.endsWith(`.${d}`));
    if (!allowed) return '';

    const path = url.pathname.replace(/^\/+/, '');
    if (!path) return '';
    return `${config.prefix}${path}`;
}

function stripSocialToHandle(key, value) {
    const config = SOCIAL_PREFIXES[key];
    if (!config || !value) return value || '';
    try {
        const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
        const host = url.hostname.toLowerCase();
        const allowed = config.domains.some((d) => host === d || host.endsWith(`.${d}`));
        if (!allowed) return '';
        return url.pathname.replace(/^\/+/, '');
    } catch {
        return '';
    }
}

function parseCsvList(value, limit = 8) {
    return String(value || '')
        .split(/\r?\n|,/)
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, limit);
}

function mapLegacyCollectionList(value, kind) {
    return parseCsvList(value, COLLECTION_LIMIT).map((entry) => ({
        id: `${kind}:${entry.toLowerCase()}`,
        title: entry,
        subtitle: '',
        image: '',
        url: '',
        source: '',
    }));
}

function parseSetupList(value, limit = 8) {
    return String(value || '')
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, limit);
}

function parseFeaturedFriends(value, limit = 6) {
    return String(value || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, limit)
        .map((line) => {
            const [name, url = ''] = line.split('|').map((part) => part.trim());
            return {
                name: String(name || '').slice(0, 32),
                url: normalizeUrl(url).slice(0, 255),
            };
        })
        .filter((entry) => entry.name);
}

function stringifyFeaturedFriends(list = []) {
    return list.map((item) => `${item.name}${item.url ? ` | ${item.url}` : ''}`).join('\n');
}

function parseExtras(value) {
    let raw = {};
    if (value) {
        try {
            raw = JSON.parse(value) || {};
        } catch {
            raw = {};
        }
    }

    return {
        ...DEFAULT_EXTRAS,
        ...raw,
        quote: String(raw.quote || '').trim().slice(0, 180),
        pronouns: String(raw.pronouns || '').trim().slice(0, 32),
        age: String(raw.age || '').trim().slice(0, 16),
        country: String(raw.country || '').trim().slice(0, 32),
        timezone: String(raw.timezone || '').trim().slice(0, 64),
        favoriteSongs: normalizeCollectionItems(raw.favoriteSongs, 'song'),
        favoriteArtists: normalizeCollectionItems(raw.favoriteArtists, 'artist'),
        favoriteGames: normalizeCollectionItems(raw.favoriteGames, 'game'),
        favoriteAnime: normalizeCollectionItems(raw.favoriteAnime, 'anime'),
        setup: normalizeCollectionItems(raw.setup, 'gear'),
        featuredFriends: Array.isArray(raw.featuredFriends) ? raw.featuredFriends.filter(Boolean).slice(0, 6) : [],
        heroStyle: ['aurora', 'glass', 'obsidian'].includes(raw.heroStyle) ? raw.heroStyle : 'aurora',
        decorationEffect: ['none', 'stars', 'sparkles', 'snow'].includes(raw.decorationEffect)
            ? raw.decorationEffect
            : 'stars',
        enableParallax: raw.enableParallax !== false,
        enableGlow: raw.enableGlow !== false,
        enableAnimatedBorder: raw.enableAnimatedBorder !== false,
        showPinnedLinks: raw.showPinnedLinks !== false,
        showCollections: raw.showCollections !== false,
        showGuestbook: raw.showGuestbook !== false,
        showStats: raw.showStats !== false,
        showLikes: raw.showLikes !== false,
        showViews: raw.showViews !== false,
    };
}

function buildExtrasPayload(body = {}) {
    const favoriteSongs = parseCollectionJson(body.favoriteSongsData, 'song');
    const favoriteArtists = parseCollectionJson(body.favoriteArtistsData, 'artist');
    const favoriteGames = parseCollectionJson(body.favoriteGamesData, 'game');
    const favoriteAnime = parseCollectionJson(body.favoriteAnimeData, 'anime');
    const setup = parseCollectionJson(body.setupData, 'gear');

    return {
        quote: String(body.quote || '').trim().slice(0, 180),
        pronouns: String(body.pronouns || '').trim().slice(0, 32),
        age: String(body.age || '').trim().slice(0, 16),
        country: String(body.country || '').trim().slice(0, 32),
        timezone: String(body.timezone || '').trim().slice(0, 64),
        favoriteSongs: favoriteSongs.length ? favoriteSongs : mapLegacyCollectionList(body.favoriteSongs, 'song'),
        favoriteArtists: favoriteArtists.length ? favoriteArtists : mapLegacyCollectionList(body.favoriteArtists, 'artist'),
        favoriteGames: favoriteGames.length ? favoriteGames : mapLegacyCollectionList(body.favoriteGames, 'game'),
        favoriteAnime: favoriteAnime.length ? favoriteAnime : mapLegacyCollectionList(body.favoriteAnime, 'anime'),
        setup: setup.length
            ? setup
            : parseSetupList(body.setup, COLLECTION_LIMIT).map((entry) => ({
                  id: `gear:${entry.toLowerCase()}`,
                  title: entry,
                  subtitle: '',
                  image: '',
                  url: '',
                  source: '',
              })),
        featuredFriends: parseFeaturedFriends(body.featuredFriends),
        heroStyle: ['aurora', 'glass', 'obsidian'].includes(body.heroStyle) ? body.heroStyle : 'aurora',
        decorationEffect: ['none', 'stars', 'sparkles', 'snow'].includes(body.decorationEffect)
            ? body.decorationEffect
            : 'stars',
        enableParallax: body.enableParallax === '0' ? false : true,
        enableGlow: body.enableGlow === '0' ? false : true,
        enableAnimatedBorder: body.enableAnimatedBorder === '0' ? false : true,
        showPinnedLinks: body.showPinnedLinks === '0' ? false : true,
        showCollections: body.showCollections === '0' ? false : true,
        showGuestbook: body.showGuestbook === '0' ? false : true,
        showStats: body.showStats === '0' ? false : true,
        showLikes: body.showLikes === '0' ? false : true,
        showViews: body.showViews === '0' ? false : true,
    };
}

function buildViewerKey(req) {
    if (req.user?.id) return `user:${req.user.id}`;
    if (req.sessionID) return `session:${req.sessionID}`;
    return `ip:${req.ip || req.headers['x-forwarded-for'] || 'guest'}`;
}

function getSocialLabel(key) {
    const map = {
        website: 'Strona',
        instagram: 'Instagram',
        tiktok: 'TikTok',
        youtube: 'YouTube',
        twitch: 'Twitch',
        twitter: 'X / Twitter',
        github: 'GitHub',
        spotify: 'Spotify',
    };
    return map[key] || key;
}

function stripHtmlTags(value) {
    return String(value || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function buildBioSeo(profile, profileUser, stats, baseUrl) {
    const name = String(profile.displayName || profileUser.username || 'Profil').trim();
    const username = String(profileUser.username || '').trim();
    const slug = String(profile.slug || '').trim();
    const headline = stripHtmlTags(profile.headline || '');
    const about = stripHtmlTags(profile.about || '');
    const shortText = headline || about || 'Publiczne bio uzytkownika na Ptaszunio.';
    const compactShortText = shortText.slice(0, 110);
    const statsText = `${Number(stats.likes || 0)} lajków i ${Number(stats.comments || 0)} komentarzy`;
    const title = `${name}${username ? ` (@${username})` : ''} | Ptaszunio Bio`;
    const description = `${compactShortText}${compactShortText ? ' • ' : ''}${statsText}.`;
    const url = `${baseUrl}/u/${encodeURIComponent(slug)}`;
    const image = profileUser.displayAvatarURL({ extension: 'png', size: 512 });

    const personJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        name,
        description,
        url,
        image,
        mainEntity: {
            '@type': 'Person',
            name,
            alternateName: username ? `@${username}` : undefined,
            description: description,
            image,
            url,
            interactionStatistic: [
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/LikeAction',
                    userInteractionCount: Number(stats.likes || 0),
                },
                {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/CommentAction',
                    userInteractionCount: Number(stats.comments || 0),
                },
            ],
        },
        isPartOf: {
            '@type': 'WebSite',
            name: 'Ptaszunio',
            url: baseUrl,
        },
    };

    const breadcrumbJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            {
                '@type': 'ListItem',
                position: 1,
                name: 'Ptaszunio',
                item: baseUrl,
            },
            {
                '@type': 'ListItem',
                position: 2,
                name: 'Bio',
                item: `${baseUrl}/bio`,
            },
            {
                '@type': 'ListItem',
                position: 3,
                name,
                item: url,
            },
        ],
    };

    return {
        title,
        description,
        url,
        image,
        keywords: `${name}, ${username}, bio discord, profil discord, ptaszunio bio, lajki, komentarze`,
        personJsonLd: JSON.stringify(personJsonLd),
        breadcrumbJsonLd: JSON.stringify(breadcrumbJsonLd),
    };
}

function mapWikipediaSearchItem(item, source, fallbackSubtitle = '') {
    return {
        id: `${source}:${item.id || item.key || item.title}`,
        title: item.title || 'Pozycja',
        subtitle: item.description || fallbackSubtitle,
        image: normalizeExternalUrl(item.thumbnail?.url || ''),
        url: item.key ? `https://en.wikipedia.org/wiki/${encodeURIComponent(item.key)}` : '',
        source,
    };
}

function buildCommonsFileUrl(fileName, width = 300) {
    if (!fileName) return '';
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=${width}`;
}

function extractWikipediaKey(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        if (!/wikipedia\.org$/i.test(parsed.hostname)) return '';
        const match = parsed.pathname.match(/\/wiki\/(.+)$/);
        return match ? decodeURIComponent(match[1]) : '';
    } catch {
        return '';
    }
}

async function fetchWikipediaSummaryImage(key) {
    if (!key) return '';
    try {
        const data = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(key)}`);
        return normalizeExternalUrl(data?.thumbnail?.source || data?.originalimage?.source || '');
    } catch {
        return '';
    }
}

async function fetchWikidataGearSearch(query, limit = 8) {
    const searchData = await fetchJson(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&format=json&limit=${limit}&origin=*`,
    );
    const rawItems = Array.isArray(searchData?.search) ? searchData.search : [];
    const filtered = rawItems.filter((item) => {
        const label = String(item?.label || '').toLowerCase();
        const desc = String(item?.description || '').toLowerCase();
        if (!label) return false;
        if (desc.includes('company') || desc.includes('business') || desc.includes('manufacturer')) return false;
        if (label.startsWith('list of ')) return false;
        return true;
    });

    if (!filtered.length) return [];

    const ids = filtered.map((item) => item.id).join('|');
    const entityData = await fetchJson(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ids)}&props=claims|sitelinks&languages=en&sitefilter=enwiki&format=json&origin=*`,
    );

    const mapped = await Promise.all(
        filtered.map(async (item) => {
            const entity = entityData?.entities?.[item.id] || {};
            const commonsFile = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value || '';
            const enwikiTitle = entity?.sitelinks?.enwiki?.title || '';
            let image = buildCommonsFileUrl(commonsFile);
            if (!image && enwikiTitle) {
                image = await fetchWikipediaSummaryImage(enwikiTitle);
            }
            return {
                id: `wikidata:${item.id}`,
                title: item.label || 'Sprzęt',
                subtitle: item.description || 'Sprzęt / setup',
                image,
                url: enwikiTitle
                    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(enwikiTitle)}`
                    : `https://www.wikidata.org/wiki/${encodeURIComponent(item.id)}`,
                source: 'wikidata',
            };
        }),
    );

    return mapped;
}

async function enrichWikipediaImages(items = []) {
    if (!Array.isArray(items) || !items.length) return items;
    return Promise.all(
        items.map(async (item) => {
            if (!item || item.image) return item;
            const key = extractWikipediaKey(item.url);
            if (!key) return item;
            const image = await fetchWikipediaSummaryImage(key);
            return image ? { ...item, image } : item;
        }),
    );
}

async function fetchJson(url) {
    const response = await fetch(url, {
        headers: {
            accept: 'application/json',
            'user-agent': 'PtaszunioBio/1.0',
        },
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return response.json();
}

async function ensureBioEnhancements() {
    if (enhancementsReady) return enhancementsReady;
    enhancementsReady = (async () => {
        await db.ensureColumns('user_bio_profiles', [
            {
                name: 'extras',
                definition: 'LONGTEXT NULL',
            },
        ]);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS user_bio_profile_views (
                profileUserId VARCHAR(64) NOT NULL,
                viewerKey VARCHAR(128) NOT NULL,
                firstViewedAt BIGINT NOT NULL,
                lastViewedAt BIGINT NOT NULL,
                PRIMARY KEY (profileUserId, viewerKey),
                INDEX idx_bio_views_profile (profileUserId)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS user_bio_profile_likes (
                profileUserId VARCHAR(64) NOT NULL,
                viewerKey VARCHAR(128) NOT NULL,
                createdAt BIGINT NOT NULL,
                PRIMARY KEY (profileUserId, viewerKey),
                INDEX idx_bio_likes_profile (profileUserId)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS user_bio_profile_guestbook (
                id BIGINT NOT NULL AUTO_INCREMENT,
                profileUserId VARCHAR(64) NOT NULL,
                authorUserId VARCHAR(64) NULL,
                authorKey VARCHAR(128) NOT NULL,
                authorName VARCHAR(64) NOT NULL,
                authorAvatar TEXT NULL,
                content VARCHAR(280) NOT NULL,
                createdAt BIGINT NOT NULL,
                PRIMARY KEY (id),
                INDEX idx_bio_guestbook_profile (profileUserId, createdAt)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
    })().catch((error) => {
        enhancementsReady = null;
        throw error;
    });
    return enhancementsReady;
}

module.exports = (bot) => {
    ensureBioEnhancements().catch((error) => {
        console.error('[WEB_ERROR] Nie udało się zainicjalizować rozszerzeń bio:', error.stack || error);
    });
    if (isEasterBioBadgeActive()) {
        ensureEasterBioBadgeExists().catch((error) => {
            console.error('[BADGES] Nie udało się przygotować odznaki wielkanocnej BIO:', error.stack || error);
        });
    }

    router.get('/bio', ensureAuthenticated, async (req, res) => {
        try {
            await ensureBioEnhancements();
            const userId = req.user.id;
            const allowed = await isSupportMember(userId, bot);
            const profileRow =
                (await db.queryOne('SELECT * FROM user_bio_profiles WHERE userId = ? LIMIT 1', [userId])) || null;

            const defaultSlug = slugify(req.user.username);
            let socials = {};
            if (profileRow?.socials) {
                try {
                    socials = JSON.parse(profileRow.socials) || {};
                } catch {
                    socials = {};
                }
            }
            Object.keys(SOCIAL_PREFIXES).forEach((key) => {
                if (socials[key]) socials[key] = stripSocialToHandle(key, socials[key]);
            });
            const previewSlug = profileRow?.slug || defaultSlug;
            const extras = parseExtras(profileRow?.extras);
            extras.favoriteGames = await enrichWikipediaImages(extras.favoriteGames);
            extras.setup = await enrichWikipediaImages(extras.setup);

            return res.render('bio', {
                pageTitle: 'Ptaszunio Bio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                allowed,
                easterBioEventActive: isEasterBioBadgeActive(),
                supportInvite: `${instance.supportUrl}`,
                profile: {
                    slug: previewSlug,
                    displayName: profileRow?.displayName || req.user.username,
                    headline: profileRow?.headline || '',
                    about: profileRow?.about || '',
                    location: profileRow?.location || '',
                    accentColor: profileRow?.accentColor || '#8b5cf6',
                    backgroundUrl: profileRow?.backgroundUrl || '',
                    guild_banner_url: profileRow?.guild_banner_url || '',
                    musicUrl: profileRow?.musicUrl || '',
                    isPublic: profileRow?.isPublic ?? 1,
                    socials,
                    extras: {
                        ...extras,
                        favoriteSongsText: extras.favoriteSongs.map((item) => item.title).join(', '),
                        favoriteArtistsText: extras.favoriteArtists.map((item) => item.title).join(', '),
                        favoriteGamesText: extras.favoriteGames.map((item) => item.title).join(', '),
                        favoriteAnimeText: extras.favoriteAnime.map((item) => item.title).join(', '),
                        setupText: extras.setup.map((item) => item.title).join('\n'),
                        featuredFriendsText: stringifyFeaturedFriends(extras.featuredFriends),
                    },
                },
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio:', error.stack);
            return res.status(500).render('404', {
                error: 'Błąd podczas ładowania panelu bio.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/bio/save', ensureAuthenticated, async (req, res) => {
        try {
            await ensureBioEnhancements();
            const userId = req.user.id;
            const allowed = await isSupportMember(userId, bot);
            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    message: 'Najpierw dołącz do serwera wsparcia, aby aktywować bio.',
                });
            }

            const rawSlug = slugify(req.body.slug || '');
            if (rawSlug.length < 3 || isReservedSlug(rawSlug)) {
                return res.status(400).json({
                    success: false,
                    message: 'Podany link jest niedozwolony lub zbyt krótki.',
                });
            }

            const existing = await db.queryOne(
                'SELECT userId FROM user_bio_profiles WHERE slug = ? AND userId != ? LIMIT 1',
                [rawSlug, userId],
            );
            if (existing) {
                return res.status(400).json({
                    success: false,
                    message: 'Ten link jest już zajęty.',
                });
            }

            const socials = {
                website: normalizeUrl(req.body.social_website),
                instagram: buildSocialUrl('instagram', req.body.social_instagram),
                tiktok: buildSocialUrl('tiktok', req.body.social_tiktok),
                youtube: buildSocialUrl('youtube', req.body.social_youtube),
                twitch: buildSocialUrl('twitch', req.body.social_twitch),
                twitter: buildSocialUrl('twitter', req.body.social_twitter),
                github: buildSocialUrl('github', req.body.social_github),
                steam: buildSocialUrl('steam', req.body.social_steam),
                spotify: buildSocialUrl('spotify', req.body.social_spotify),
            };

            const payload = {
                displayName: String(req.body.displayName || '').trim().slice(0, 64) || req.user.username,
                headline: String(req.body.headline || '').trim().slice(0, 160),
                about: String(req.body.about || '').trim().slice(0, 4000),
                location: String(req.body.location || '').trim().slice(0, 120),
                accentColor: String(req.body.accentColor || '#8b5cf6').trim().slice(0, 16),
                backgroundUrl: normalizeUrl(req.body.backgroundUrl).slice(0, 255),
                musicUrl: normalizeUrl(req.body.musicUrl).slice(0, 255),
                isPublic: req.body.isPublic === '0' ? 0 : 1,
                extras: JSON.stringify(buildExtrasPayload(req.body)),
            };

            const now = Date.now();
            await db.execute(
                `
                INSERT INTO user_bio_profiles
                (userId, slug, displayName, headline, about, location, accentColor, backgroundUrl, musicUrl, socials, extras, isPublic, createdAt, updatedAt)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    slug = VALUES(slug),
                    displayName = VALUES(displayName),
                    headline = VALUES(headline),
                    about = VALUES(about),
                    location = VALUES(location),
                    accentColor = VALUES(accentColor),
                    backgroundUrl = VALUES(backgroundUrl),
                    musicUrl = VALUES(musicUrl),
                    socials = VALUES(socials),
                    extras = VALUES(extras),
                    isPublic = VALUES(isPublic),
                    updatedAt = VALUES(updatedAt)
            `,
                [
                    userId,
                    rawSlug,
                    payload.displayName,
                    payload.headline,
                    payload.about,
                    payload.location,
                    payload.accentColor,
                    payload.backgroundUrl,
                    payload.musicUrl,
                    JSON.stringify(socials),
                    payload.extras,
                    payload.isPublic,
                    now,
                    now,
                ],
            );

            let badgeAwarded = false;
            if (isEasterBioBadgeActive()) {
                await ensureEasterBioBadgeExists();
                const beforeBadge = await db.queryOne(
                    'SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ? LIMIT 1',
                    [userId, EASTER_BIO_BADGE_ID],
                );
                await badgesUtil.assignBadge(userId, EASTER_BIO_BADGE_ID, 'system', now);
                badgeAwarded = !beforeBadge;
            }

            return res.json({ success: true, slug: rawSlug, badgeAwarded });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/save:', error.stack);
            return res.status(500).json({
                success: false,
                message: 'Błąd serwera podczas zapisu.',
            });
        }
    });

    router.get('/bio/discover/random', async (req, res) => {
        try {
            await ensureBioEnhancements();
            const randomProfile = await db.queryOne(
                'SELECT slug FROM user_bio_profiles WHERE isPublic = 1 ORDER BY RAND() LIMIT 1',
            );
            if (!randomProfile?.slug) return res.redirect('/bio');
            return res.redirect(`/u/${randomProfile.slug}`);
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/discover/random:', error.stack);
            return res.redirect('/bio');
        }
    });

    router.get('/bio/catalog/search', ensureAuthenticated, async (req, res) => {
        try {
            const type = String(req.query.type || '').toLowerCase();
            const query = normalizeCollectionText(req.query.q, 80);
            if (!query || query.length < 2) {
                return res.json({ success: true, items: [] });
            }

            let items = [];

            if (type === 'games') {
                const data = await fetchJson(
                    `https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(`${query} video game`)}&limit=10`,
                );
                const rawItems = Array.isArray(data?.pages) ? data.pages : [];
                const filtered = rawItems.filter((item) => {
                    const haystack = `${item?.description || ''} ${item?.excerpt || ''}`.toLowerCase();
                    const title = String(item?.title || '').toLowerCase();
                    if (title.startsWith('list of ') || haystack.includes('fictional character')) return false;
                    return haystack.includes('video game') || haystack.includes('game');
                });
                items = await enrichWikipediaImages(
                    (filtered.length ? filtered : rawItems)
                        .slice(0, 8)
                        .map((item) => mapWikipediaSearchItem(item, 'wikipedia', 'Gra')),
                );
            } else if (type === 'anime') {
                const data = await fetchJson(
                    `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(query)}&limit=8`,
                );
                items = (Array.isArray(data?.data) ? data.data : []).slice(0, 8).map((item) => ({
                    id: `mal:${item.mal_id}`,
                    title: item.title_english || item.title || item.title_japanese || 'Anime',
                    subtitle: [item.type, item.episodes ? `${item.episodes} ep` : '']
                        .filter(Boolean)
                        .join(' • '),
                    image: item.images?.webp?.small_image_url || item.images?.jpg?.small_image_url || '',
                    url: item.url || '',
                    source: 'jikan',
                }));
            } else if (type === 'songs') {
                const data = await fetchJson(
                    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=8`,
                );
                items = (Array.isArray(data?.results) ? data.results : []).slice(0, 8).map((item) => ({
                    id: `itunes-song:${item.trackId}`,
                    title: item.trackName || 'Piosenka',
                    subtitle: item.artistName || item.collectionName || '',
                    image: item.artworkUrl100 || item.artworkUrl60 || '',
                    url: item.trackViewUrl || item.collectionViewUrl || '',
                    source: 'itunes',
                    }));
            } else if (type === 'artists') {
                const data = await fetchJson(
                    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=album&limit=20`,
                );
                const seen = new Set();
                items = (Array.isArray(data?.results) ? data.results : [])
                    .filter((item) => item?.artistId && item?.artistName)
                    .filter((item) => {
                        const key = String(item.artistId);
                        if (seen.has(key)) return false;
                        seen.add(key);
                        return true;
                    })
                    .slice(0, 8)
                    .map((item) => ({
                        id: `itunes-artist:${item.artistId}`,
                        title: item.artistName,
                        subtitle: item.primaryGenreName || 'Artysta',
                        image: item.artworkUrl100 || item.artworkUrl60 || '',
                        url: item.artistViewUrl || '',
                        source: 'itunes',
                    }));
            } else if (type === 'gear') {
                const wikidataItems = await fetchWikidataGearSearch(query, 8);
                if (wikidataItems.length) {
                    items = wikidataItems.slice(0, 8);
                } else {
                    const data = await fetchJson(
                        `https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=10`,
                    );
                    items = await enrichWikipediaImages(
                        (Array.isArray(data?.pages) ? data.pages : [])
                            .filter((item) => {
                                const title = String(item?.title || '').toLowerCase();
                                const desc = String(item?.description || '').toLowerCase();
                                if (!title) return false;
                                if (title.startsWith('list of ')) return false;
                                if (desc.includes('company') || desc.includes('manufacturer') || desc.includes('business')) {
                                    return false;
                                }
                                return true;
                            })
                            .slice(0, 8)
                            .map((item) => mapWikipediaSearchItem(item, 'wikipedia', 'Sprzęt / setup')),
                    );
                }
            } else {
                return res.status(400).json({ success: false, message: 'Nieznany typ kolekcji.' });
            }

            return res.json({ success: true, items });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/catalog/search:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Nie udało się pobrać wyników.' });
        }
    });

    router.post('/bio/like/:slug', async (req, res) => {
        try {
            await ensureBioEnhancements();
            const slug = String(req.params.slug || '').toLowerCase();
            const profileRow = await db.queryOne(
                'SELECT userId, slug, isPublic FROM user_bio_profiles WHERE slug = ? LIMIT 1',
                [slug],
            );
            if (!profileRow || profileRow.isPublic === 0) {
                return res.status(404).json({ success: false, message: 'Profil nie istnieje.' });
            }

            const viewerKey = buildViewerKey(req);
            const existing = await db.queryOne(
                'SELECT 1 FROM user_bio_profile_likes WHERE profileUserId = ? AND viewerKey = ? LIMIT 1',
                [profileRow.userId, viewerKey],
            );

            if (existing) {
                await db.execute('DELETE FROM user_bio_profile_likes WHERE profileUserId = ? AND viewerKey = ?', [
                    profileRow.userId,
                    viewerKey,
                ]);
            } else {
                await db.execute(
                    `
                    INSERT INTO user_bio_profile_likes (profileUserId, viewerKey, createdAt)
                    VALUES (?, ?, ?)
                `,
                    [profileRow.userId, viewerKey, Date.now()],
                );
            }

            const likeCountRow = await db.queryOne(
                'SELECT COUNT(*) AS total FROM user_bio_profile_likes WHERE profileUserId = ?',
                [profileRow.userId],
            );

            return res.json({
                success: true,
                liked: !existing,
                total: Number(likeCountRow?.total || 0),
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/like/:slug:', error.stack);
            return res.status(500).json({ success: false, message: 'Nie udało się zapisać lajka.' });
        }
    });

    router.post('/bio/guestbook/:slug', ensureAuthenticated, async (req, res) => {
        try {
            await ensureBioEnhancements();
            const slug = String(req.params.slug || '').toLowerCase();
            const profileRow = await db.queryOne(
                'SELECT userId, slug, isPublic FROM user_bio_profiles WHERE slug = ? LIMIT 1',
                [slug],
            );
            if (!profileRow || profileRow.isPublic === 0) {
                return res.status(404).json({ success: false, message: 'Profil nie istnieje.' });
            }

            const content = String(req.body.content || '').trim().slice(0, 280);
            if (!content || content.length < 2) {
                return res.status(400).json({ success: false, message: 'Wpis jest za krótki.' });
            }

            const alreadyCommented = await db.queryOne(
                `
                SELECT id
                FROM user_bio_profile_guestbook
                WHERE profileUserId = ? AND authorUserId = ?
                LIMIT 1
            `,
                [profileRow.userId, req.user.id],
            );
            if (alreadyCommented) {
                return res.status(409).json({ success: false, message: 'Możesz dodać tylko jeden komentarz na tym profilu.' });
            }

            await db.execute(
                `
                INSERT INTO user_bio_profile_guestbook
                (profileUserId, authorUserId, authorKey, authorName, authorAvatar, content, createdAt)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `,
                [
                    profileRow.userId,
                    req.user.id,
                    buildViewerKey(req),
                    String(req.user.global_name || req.user.username || 'Gość').slice(0, 64),
                    req.user.avatar
                        ? `https://cdn.discordapp.com/avatars/${req.user.id}/${req.user.avatar}.png?size=128`
                        : '',
                    content,
                    Date.now(),
                ],
            );

            return res.json({ success: true });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/guestbook/:slug:', error.stack);
            return res.status(500).json({ success: false, message: 'Nie udało się dodać wpisu.' });
        }
    });

    router.post('/bio/guestbook/delete/:id', ensureAuthenticated, async (req, res) => {
        try {
            await ensureBioEnhancements();
            if (String(req.user?.id || '') !== BOT_DEVELOPER_ID) {
                return res.status(403).json({ success: false, message: 'Brak uprawnień.' });
            }

            const entryId = Number(req.params.id);
            if (!Number.isFinite(entryId) || entryId <= 0) {
                return res.status(400).json({ success: false, message: 'Nieprawidłowy komentarz.' });
            }

            await db.execute('DELETE FROM user_bio_profile_guestbook WHERE id = ? LIMIT 1', [entryId]);
            return res.json({ success: true });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /bio/guestbook/delete/:id:', error.stack);
            return res.status(500).json({ success: false, message: 'Nie udało się usunąć komentarza.' });
        }
    });

    async function renderPublicProfile(req, res, slug) {
        await ensureBioEnhancements();
        const profileRow = await db.queryOne('SELECT * FROM user_bio_profiles WHERE slug = ? LIMIT 1', [slug]);
        if (!profileRow || profileRow.isPublic === 0) return null;

        const profileUser = await bot.users.fetch(profileRow.userId).catch(() => null);
        if (!profileUser) return null;

        let socials = {};
        if (profileRow?.socials) {
            try {
                socials = JSON.parse(profileRow.socials) || {};
            } catch {
                socials = {};
            }
        }
        const extras = parseExtras(profileRow?.extras);
        extras.favoriteGames = await enrichWikipediaImages(extras.favoriteGames);
        extras.setup = await enrichWikipediaImages(extras.setup);
        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const viewerKey = buildViewerKey(req);
        const now = Date.now();

        await db.execute(
            `
            INSERT INTO user_bio_profile_views (profileUserId, viewerKey, firstViewedAt, lastViewedAt)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE lastViewedAt = VALUES(lastViewedAt)
        `,
            [profileRow.userId, viewerKey, now, now],
        );

        const [viewCountRow, likeCountRow, guestbookCountRow, likedByViewer, viewerGuestbookEntry, guestbookRows] = await Promise.all([
            db.queryOne('SELECT COUNT(*) AS total FROM user_bio_profile_views WHERE profileUserId = ?', [profileRow.userId]),
            db.queryOne('SELECT COUNT(*) AS total FROM user_bio_profile_likes WHERE profileUserId = ?', [profileRow.userId]),
            db.queryOne('SELECT COUNT(*) AS total FROM user_bio_profile_guestbook WHERE profileUserId = ?', [
                profileRow.userId,
            ]),
            db.queryOne('SELECT 1 FROM user_bio_profile_likes WHERE profileUserId = ? AND viewerKey = ? LIMIT 1', [
                profileRow.userId,
                viewerKey,
            ]),
            req.user?.id
                ? db.queryOne(
                      'SELECT id FROM user_bio_profile_guestbook WHERE profileUserId = ? AND authorUserId = ? LIMIT 1',
                      [profileRow.userId, req.user.id],
                  )
                : Promise.resolve(null),
            db.query(
                `
                SELECT id, authorUserId, authorName, authorAvatar, content, createdAt
                FROM user_bio_profile_guestbook
                WHERE profileUserId = ?
                ORDER BY createdAt DESC
                LIMIT 10
            `,
                [profileRow.userId],
            ),
        ]);

        const guestbookAuthorIds = [...new Set((guestbookRows || []).map((entry) => String(entry.authorUserId || '').trim()).filter(Boolean))];
        const guestbookBioRows = guestbookAuthorIds.length
            ? await db.query(
                  `SELECT userId, slug FROM user_bio_profiles WHERE isPublic = 1 AND userId IN (${guestbookAuthorIds.map(() => '?').join(',')})`,
                  guestbookAuthorIds,
              )
            : [];
        const guestbookBadgeRows = guestbookAuthorIds.length
            ? await db.query(
                  `
                    SELECT ub.userId, b.badgeId, b.name, b.emoji, b.tier
                    FROM user_badges ub
                    JOIN badges b ON b.badgeId = ub.badgeId
                    WHERE ub.userId IN (${guestbookAuthorIds.map(() => '?').join(',')})
                    ORDER BY ub.userId ASC, b.tier DESC, ub.awardedAt ASC, b.name ASC
                  `,
                  guestbookAuthorIds,
              )
            : [];
        const guestbookBioMap = new Map(
            (guestbookBioRows || []).map((row) => [String(row.userId), `/u/${encodeURIComponent(row.slug)}`]),
        );
        const guestbookBadgeMap = new Map();
        for (const badge of guestbookBadgeRows || []) {
            const userId = String(badge.userId || '');
            if (!userId || guestbookBadgeMap.has(userId)) continue;
            const emojiString = badge.emoji || '';
            const match = emojiString.match(/^<a?:(\w+):(\d+)>$/);
            guestbookBadgeMap.set(userId, {
                badgeId: badge.badgeId,
                name: badge.name,
                emoji: badge.emoji,
                isCustom: Boolean(match),
                imageUrl: match
                    ? `https://cdn.discordapp.com/emojis/${match[2]}.${emojiString.startsWith('<a:') ? 'gif' : 'png'}`
                    : '',
            });
        }
        const guestbookWithLinks = (guestbookRows || []).map((entry) => ({
            ...entry,
            authorProfileUrl: entry.authorUserId
                ? guestbookBioMap.get(String(entry.authorUserId)) || `/profil/${encodeURIComponent(entry.authorUserId)}`
                : '',
            authorPrimaryBadge: entry.authorUserId
                ? guestbookBadgeMap.get(String(entry.authorUserId)) || null
                : null,
        }));

        const badgesResult = await badgesUtil.getUserBadges(profileRow.userId);
        const ptaszunioBadges = (badgesResult?.badges || []).map((badge) => {
            const emojiString = badge.emoji || '';
            const match = emojiString.match(/^<a?:(\w+):(\d+)>$/);
            if (match) {
                const isAnimated = emojiString.startsWith('<a:');
                return {
                    ...badge,
                    isCustom: true,
                    imageUrl: `https://cdn.discordapp.com/emojis/${match[2]}.${isAnimated ? 'gif' : 'png'}`,
                };
            }
            return { ...badge, isCustom: false, imageUrl: null };
        });

        const ownedGuilds = bot.guilds.cache
            .filter((g) => g.ownerId === profileRow.userId)
            .map((g) => ({
                id: g.id,
                name: g.name,
                memberCount: g.memberCount || 0,
                iconUrl: g.iconURL({ dynamic: true, size: 64, format: 'png' }) || '',
            }))
            .sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0))
            .slice(0, 6);

        const pinnedLinks = Object.entries(socials || {})
            .filter(([, value]) => Boolean(value))
            .slice(0, 4)
            .map(([key, value]) => ({
                key,
                label: getSocialLabel(key),
                url: value,
            }));

        const stats = {
            views: Number(viewCountRow?.total || 0),
            likes: Number(likeCountRow?.total || 0),
            comments: Number(guestbookCountRow?.total || 0),
            likedByViewer: Boolean(likedByViewer),
        };
        const profilePayload = {
            slug: profileRow.slug,
            displayName: profileRow.displayName || profileUser.username,
            headline: profileRow.headline || '',
            about: profileRow.about || '',
            location: profileRow.location || '',
            accentColor: profileRow.accentColor || '#8b5cf6',
            backgroundUrl: profileRow.backgroundUrl || '',
            musicUrl: profileRow.musicUrl || '',
            socials,
            extras,
        };
        const seo = buildBioSeo(profilePayload, profileUser, stats, baseUrl);

        res.render('bio-public', {
            pageTitle: seo.title,
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            user: req.user,
            viewerHasGuestbookComment: Boolean(viewerGuestbookEntry),
            profileUser,
            ptaszunioBadges,
            ownedGuilds,
            pinnedLinks,
            guestbook: guestbookWithLinks,
            canModerateComments: String(req.user?.id || '') === BOT_DEVELOPER_ID,
            stats,
            seo,
            profile: profilePayload,
            apiBase: `${instance.presenceApiUrl}`,
            baseUrl,
        });

        return true;
    }

    router.get('/u/:slug', async (req, res, next) => {
        try {
            const slug = String(req.params.slug || '').toLowerCase();
            if (!slug || isReservedSlug(slug)) return next();
            const rendered = await renderPublicProfile(req, res, slug);
            if (!rendered) return next();
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /u/:slug:', error.stack);
            return res.status(500).render('404', {
                error: 'Błąd podczas ładowania bio.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/:slug', async (req, res, next) => {
        try {
            const slug = String(req.params.slug || '').toLowerCase();
            if (!slug || isReservedSlug(slug)) return next();
            const rendered = await renderPublicProfile(req, res, slug);
            if (!rendered) return next();
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /:slug bio fallback:', error.stack);
            return next();
        }
    });

    return router;
};
