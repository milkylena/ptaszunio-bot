const axios = require('axios');

const WAIFU_TYPES = new Map([
    ['waifu', 'waifu'],
    ['trap', 'trap'],
]);

const WETGIF_TYPES = new Map([
    ['anal', 'anal'],
    ['ass', 'big-ass'],
    ['bdsm', 'bdsm'],
    ['blowjub', 'blowjob'],
    ['boobs', 'big-tits'],
    ['cumshots', 'cumshot'],
    ['hentai', 'hentai'],
    ['milf', 'milf'],
    ['oral', 'blowjob'],
]);

const NEKOBOT_TYPES = new Map([
    ['neko', 'hneko'],
    ['anal', 'anal'],
    ['ass', 'ass'],
    ['bdsm', 'gonewild'],
    ['boobs', 'boobs'],
    ['cosplay', 'hentai'],
    ['cumshots', 'paizuri'],
    ['feet', 'hmidriff'],
    ['femdom', 'gonewild'],
    ['furry', 'neko'],
    ['hentai', 'hentai'],
    ['milf', 'gonewild'],
    ['oral', 'anal'],
    ['pussy', 'pussy'],
    ['thighs', 'thigh'],
]);

const wetgifCategoryCache = new Map();
let wetgifCategoriesCache = null;

function normalizeType(type) {
    return String(type || '').toLowerCase();
}

async function fetchFromWaifuPics(type) {
    const providerType = WAIFU_TYPES.get(normalizeType(type));

    return fetchFromWaifuProvider(providerType, type);
}

async function fetchFromWaifuProvider(providerType, originalType = providerType) {

    if (!providerType) {
        throw new Error(`Nieobslugiwana kategoria NSFW z waifu.pics: "${originalType}".`);
    }

    const response = await axios.get(`https://api.waifu.pics/nsfw/${providerType}`, {
        timeout: 8000,
        validateStatus: () => true,
    });
    const imageUrl = response?.data?.url;

    if (!imageUrl || typeof imageUrl !== 'string') {
        throw new Error(`Brak poprawnego URL obrazka dla kategorii "${originalType}".`);
    }

    return {
        url: imageUrl,
        source: 'waifu.pics',
        type: providerType,
        raw: response.data,
    };
}

async function getWetgifCategoryId(slug) {
    if (wetgifCategoryCache.has(slug)) {
        return wetgifCategoryCache.get(slug);
    }

    const response = await axios.get(`https://wetgif.com/wp-json/wp/v2/categories?slug=${encodeURIComponent(slug)}&_fields=id,slug`, {
        timeout: 12000,
        validateStatus: () => true,
    });
    const categoryId = response?.data?.[0]?.id || null;
    wetgifCategoryCache.set(slug, categoryId);
    return categoryId;
}

async function getAllWetgifCategories() {
    if (wetgifCategoriesCache) {
        return wetgifCategoriesCache;
    }

    const categories = [];

    for (let page = 1; page <= 10; page++) {
        const response = await axios.get(
            `https://wetgif.com/wp-json/wp/v2/categories?per_page=100&page=${page}&_fields=id,slug,name,count`,
            {
                timeout: 12000,
                validateStatus: (status) => status < 500,
            },
        );

        if (response.status === 400 || !Array.isArray(response.data) || response.data.length === 0) {
            break;
        }

        categories.push(...response.data);
    }

    wetgifCategoriesCache = categories
        .filter((category) => category?.count > 0)
        .filter((category) => typeof category.slug === 'string' && category.slug.length > 0);

    return wetgifCategoriesCache;
}

function extractWetgifUrls(html) {
    return [...String(html || '').matchAll(/data-gif="([^"]+\.gif)"/gi)].map((match) => match[1]);
}

async function fetchFromWetgif(type) {
    const slug = WETGIF_TYPES.get(normalizeType(type));

    if (!slug) {
        throw new Error(`Nieobslugiwana kategoria NSFW z wetgif: "${type}".`);
    }

    const categoryId = await getWetgifCategoryId(slug);
    if (!categoryId) {
        throw new Error(`Nie znaleziono kategorii wetgif dla slug "${slug}".`);
    }

    const postsResponse = await axios.get(
        `https://wetgif.com/wp-json/wp/v2/posts?categories=${categoryId}&per_page=10&_fields=id,content`,
        {
            timeout: 12000,
            validateStatus: () => true,
        },
    );

    const posts = Array.isArray(postsResponse?.data) ? postsResponse.data : [];
    const gifUrls = posts.flatMap((post) => extractWetgifUrls(post?.content?.rendered));

    if (gifUrls.length === 0) {
        throw new Error(`Brak gifow wetgif dla kategorii "${type}".`);
    }

    const url = gifUrls[Math.floor(Math.random() * gifUrls.length)];
    return {
        url,
        source: 'wetgif',
        type: slug,
        raw: {
            categoryId,
            count: gifUrls.length,
        },
    };
}

async function fetchWetgifImageBySlug(slug) {
    const normalizedSlug = normalizeType(slug);
    const categoryId = await getWetgifCategoryId(normalizedSlug);

    if (!categoryId) {
        throw new Error(`Nie znaleziono kategorii wetgif dla slug "${normalizedSlug}".`);
    }

    const postsResponse = await axios.get(
        `https://wetgif.com/wp-json/wp/v2/posts?categories=${categoryId}&per_page=10&_fields=id,content`,
        {
            timeout: 12000,
            validateStatus: () => true,
        },
    );

    const posts = Array.isArray(postsResponse?.data) ? postsResponse.data : [];
    const gifUrls = posts.flatMap((post) => extractWetgifUrls(post?.content?.rendered));

    if (gifUrls.length === 0) {
        throw new Error(`Brak gifow wetgif dla slug "${normalizedSlug}".`);
    }

    const url = gifUrls[Math.floor(Math.random() * gifUrls.length)];
    return {
        url,
        source: 'wetgif',
        type: normalizedSlug,
        raw: {
            categoryId,
            count: gifUrls.length,
        },
    };
}

async function fetchFromNekobot(type) {
    const providerType = NEKOBOT_TYPES.get(normalizeType(type));

    if (!providerType) {
        throw new Error(`Nieobslugiwana kategoria NSFW z nekobot: "${type}".`);
    }

    const response = await axios.get(`https://nekobot.xyz/api/image?type=${encodeURIComponent(providerType)}`, {
        timeout: 12000,
        validateStatus: () => true,
    });
    const imageUrl = response?.data?.message;

    if (!response?.data?.success || !imageUrl || typeof imageUrl !== 'string') {
        throw new Error(`Brak poprawnego URL obrazka z nekobot dla kategorii "${type}".`);
    }

    return {
        url: imageUrl,
        source: 'nekobot',
        type: providerType,
        raw: response.data,
    };
}

async function fetchNsfwImage(type, options = {}) {
    const normalizedType = normalizeType(type);

    if (WAIFU_TYPES.has(normalizedType)) {
        return fetchFromWaifuPics(normalizedType);
    }

    if (WETGIF_TYPES.has(normalizedType)) {
        try {
            return await fetchFromWetgif(normalizedType);
        } catch {
            return fetchFromNekobot(normalizedType);
        }
    }

    if (NEKOBOT_TYPES.has(normalizedType)) {
        return fetchFromNekobot(normalizedType);
    }

    throw new Error(`Nieobslugiwana kategoria NSFW: "${type}".`);
}

module.exports = {
    fetchNsfwImage,
    fetchWetgifImageBySlug,
    getAllWetgifCategories,
};
