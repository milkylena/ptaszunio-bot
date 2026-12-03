const axios = require('axios');
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    AttachmentBuilder,
} = require('discord.js');
const { LavalinkManager } = require('lavalink-client');
const { PappuZydenMusicCard } = require('zydenmusiccard');

const EMOJI_ARROW = '<a:strzalkaniebienka:1486064312786092163>';
const DEFAULT_DESTROY_AFTER_MS = 30000;
const LAVALINK_VOICE_PACKET_TYPES = new Set(['VOICE_STATE_UPDATE', 'VOICE_SERVER_UPDATE']);
const LAVALINK_PACKET_RETRY_DELAY_MS = 2500;
const MUSIC_FILTER_CHOICES = {
    off: 'Wyłącz wszystkie',
    nightcore: 'Nightcore',
    vaporwave: 'Vaporwave',
    karaoke: 'Karaoke',
    tremolo: 'Tremolo',
    vibrato: 'Vibrato',
    rotation: '8D',
    bassboost: 'Bassboost',
    lowpass: 'Low Pass',
};

function getAccent(client, fallback) {
    return parseInt((client?.config?.mainColor || fallback).replace(/^#/, ''), 16);
}

function formatTrackDuration(durationMs) {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
        return 'LIVE';
    }

    const totalSeconds = Math.floor(durationMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
    }

    return [minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

function truncate(value, max = 80) {
    if (!value) {
        return 'Brak danych';
    }

    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function getTrackArtwork(client, track) {
    return track?.info?.artworkUrl || track?.info?.thumbnail || client?.config?.embedImage || null;
}

function formatRequester(track) {
    const requester = track?.requester;
    if (!requester) {
        return 'Nieznany użytkownik';
    }

    if (typeof requester === 'string') {
        return requester;
    }

    if (requester.toString && requester.toString() !== '[object Object]') {
        return requester.toString();
    }

    return requester.username || requester.tag || 'Nieznany użytkownik';
}

function createProgressBar(currentMs, totalMs, size = 14) {
    if (!Number.isFinite(totalMs) || totalMs <= 0) {
        return '`LIVE STREAM`';
    }

    const safeCurrent = Math.max(0, Math.min(currentMs || 0, totalMs));
    const ratio = totalMs === 0 ? 0 : safeCurrent / totalMs;
    const pointerIndex = Math.min(size - 1, Math.max(0, Math.round(ratio * (size - 1))));

    const bar = Array.from({ length: size }, (_, index) => {
        if (index === pointerIndex) {
            return '◉';
        }

        return index < pointerIndex ? '▬' : '─';
    }).join('');

    return `\`${bar}\``;
}

function createMusicContainer(client, { title, lines = [], accent = '#904ebf', thumbnailUrl = null }) {
    const card = new ContainerBuilder().setAccentColor(getAccent(client, accent));
    const content = [`## ${title}`, ...lines].filter(Boolean).join('\n');

    if (thumbnailUrl) {
        card.addSectionComponents(
            new SectionBuilder()
                .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnailUrl))
                .addTextDisplayComponents(new TextDisplayBuilder().setContent(content)),
        );
    } else {
        card.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
    }

    return card;
}

function createMusicActionRow() {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('music_action_select')
            .setPlaceholder('Wybierz akcję muzyczną')
            .addOptions(
                {
                    label: 'Tekst piosenki',
                    value: 'lyrics',
                    description: 'Pokaż pełny tekst tylko dla mnie',
                },
                {
                    label: 'Zmień filtr',
                    value: 'filters',
                    description: 'Otwórz menu filtrów audio',
                },
                {
                    label: 'Status kolejki',
                    value: 'queue',
                    description: 'Pokaż szybki status odtwarzacza',
                },
            ),
    );
}

async function buildMusicCardAttachment(client, track) {
    const card = new PappuZydenMusicCard()
        .setName(truncate(track?.info?.title || 'Nieznany utwór', 60))
        .setAuthor(truncate(track?.info?.author || 'Nieznany autor', 40))
        .setColor('auto')
        .setTheme('dynamic')
        .setBrightness(100)
        .setThumbnail(getTrackArtwork(client, track));

    const buffer = await card.build();
    return new AttachmentBuilder(buffer, { name: 'musicard.png' });
}

function createFilterActionRow() {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId('music_filter_select')
            .setPlaceholder('Wybierz filtr audio')
            .addOptions(
                ...Object.entries(MUSIC_FILTER_CHOICES).map(([value, label]) => ({
                    label,
                    value,
                })),
            ),
    );
}

function clearPendingDestroy(player) {
    const timeout = player.getData('music_destroyTimeout');
    if (timeout) {
        clearTimeout(timeout);
        player.setData('music_destroyTimeout', null);
    }

    const internalQueueEmpty = player.getData('internal_queueempty');
    if (internalQueueEmpty) {
        clearTimeout(internalQueueEmpty);
        player.setData('internal_queueempty', undefined);
    }
}

function sanitizeTrackName(value) {
    return String(value || '')
        .replace(/\s*\([^)]*(official|audio|video|lyrics?|visualizer|sped up|slowed|remix)[^)]*\)/gi, '')
        .replace(/\s*\[[^\]]*(official|audio|video|lyrics?|visualizer|sped up|slowed|remix)[^\]]*\]/gi, '')
        .replace(/\s*[-|/]\s*(official|audio|video|lyrics?|visualizer).*$/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeArtistName(value) {
    return sanitizeTrackName(value)
        .replace(/\s*(feat\.?|ft\.?|x|&)\s+.*$/i, '')
        .replace(/\s*,\s*.*$/, '')
        .trim();
}

function normalizeTitleName(value) {
    return sanitizeTrackName(value)
        .replace(/\s*(feat\.?|ft\.?)\s+.*$/i, '')
        .replace(/\s*-\s*.*$/, (match) => (/(remix|version|edit|live)/i.test(match) ? match : ''))
        .trim();
}

function buildLyricsQueries(track) {
    const rawTitle = sanitizeTrackName(track?.info?.title);
    const rawArtist = sanitizeTrackName(track?.info?.author);
    const normalizedTitle = normalizeTitleName(rawTitle);
    const normalizedArtist = normalizeArtistName(rawArtist);
    const variants = [
        { title: rawTitle, artist: rawArtist },
        { title: normalizedTitle, artist: rawArtist },
        { title: rawTitle, artist: normalizedArtist },
        { title: normalizedTitle, artist: normalizedArtist },
    ];

    return variants.filter((query, index, array) => {
        if (!query.title || !query.artist) {
            return false;
        }

        return array.findIndex((item) => item.title === query.title && item.artist === query.artist) === index;
    });
}

function normalizeLyrics(lyrics) {
    const normalized = String(lyrics || '')
        .replace(/\r/g, '')
        .replace(/\[\d{2}:\d{2}(?:\.\d{1,3})?\]/g, '')
        .trim();

    if (!normalized) {
        return null;
    }

    return normalized
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n');
}

function splitLyricsIntoChunks(lyrics, maxLength = 3200) {
    const normalized = normalizeLyrics(lyrics);
    if (!normalized) {
        return [];
    }

    const lines = normalized.split('\n');
    const chunks = [];
    let currentChunk = '';

    for (const line of lines) {
        const nextValue = currentChunk ? `${currentChunk}\n${line}` : line;

        if (nextValue.length <= maxLength) {
            currentChunk = nextValue;
            continue;
        }

        if (currentChunk) {
            chunks.push(currentChunk);
        }

        if (line.length <= maxLength) {
            currentChunk = line;
            continue;
        }

        let remaining = line;
        while (remaining.length > maxLength) {
            chunks.push(remaining.slice(0, maxLength));
            remaining = remaining.slice(maxLength);
        }
        currentChunk = remaining;
    }

    if (currentChunk) {
        chunks.push(currentChunk);
    }

    return chunks;
}

function formatLyricsChunkForDisplay(chunk) {
    return String(chunk || '')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
}

function createLyricsCards(client, track, lyricsResult) {
    const chunks = lyricsResult?.lyrics ? splitLyricsIntoChunks(lyricsResult.lyrics, 2200) : [];
    if (!chunks.length) {
        return [];
    }

    const thumbnailUrl = getTrackArtwork(client, track);

    return chunks.map((chunk, index) =>
        createMusicContainer(client, {
            title: chunks.length > 1 ? `Tekst Piosenki ${index + 1}/${chunks.length}` : 'Tekst Piosenki',
            accent: index === 0 ? '#F97316' : '#FB7185',
            thumbnailUrl: index === 0 ? thumbnailUrl : null,
            lines: [
                index === 0 ? `### ${truncate(track?.info?.title || 'Nieznany utwór', 56)}` : null,
                index === 0 ? `${EMOJI_ARROW} **Artysta:** ${truncate(track?.info?.author || 'Nieznany autor', 40)}` : null,
                index === 0 ? `${EMOJI_ARROW} **Źródło:** ${lyricsResult.source}` : null,
                index === 0 ? `${EMOJI_ARROW} **Długość:** \`${formatTrackDuration(track?.info?.duration)}\`` : null,
                index === 0 ? '' : null,
                formatLyricsChunkForDisplay(chunk),
            ],
        }),
    );
}

async function applyNamedFilter(player, filter) {
    if (filter === 'off') {
        await player.filterManager.clearEQ();
        await player.filterManager.resetFilters();
        return;
    }

    await player.filterManager.clearEQ();
    await player.filterManager.resetFilters();

    switch (filter) {
        case 'nightcore':
            await player.filterManager.toggleNightcore();
            return;
        case 'vaporwave':
            await player.filterManager.toggleVaporwave();
            return;
        case 'karaoke':
            await player.filterManager.toggleKaraoke();
            return;
        case 'tremolo':
            await player.filterManager.toggleTremolo();
            return;
        case 'vibrato':
            await player.filterManager.toggleVibrato();
            return;
        case 'rotation':
            await player.filterManager.toggleRotation();
            return;
        case 'bassboost':
            await player.filterManager.setEQPreset('BassboostMedium');
            return;
        case 'lowpass':
            await player.filterManager.toggleLowPass();
            return;
        default:
            throw new Error('Nieznany filtr.');
    }
}

function formatActiveFilters(player) {
    const filters = player?.filterManager?.filters || {};
    const hiddenFilters = new Set(['lavalinkFilterPlugin', 'lavalinkLavaDspxPlugin', 'audioOutput']);
    const active = Object.entries(filters)
        .filter(([key, enabled]) => Boolean(enabled) && !hiddenFilters.has(key))
        .map(([key]) => MUSIC_FILTER_CHOICES[key] || key);

    if (Array.isArray(player?.filterManager?.equalizerBands) && player.filterManager.equalizerBands.length > 0) {
        active.push(MUSIC_FILTER_CHOICES.bassboost);
    }

    return active.length ? [...new Set(active)].join(', ') : 'Brak';
}

function createEphemeralCard(client, title, lines, accent = '#904ebf') {
    return {
        flags: ['IsComponentsV2', 'Ephemeral'],
        components: [createMusicContainer(client, { title, lines, accent })],
    };
}

function isLavalinkVoicePacket(packet) {
    return Boolean(packet?.t && LAVALINK_VOICE_PACKET_TYPES.has(packet.t) && packet?.d?.guild_id);
}

function isLavalinkWarmupError(error) {
    const message = String(error?.message || error || '');
    return /not ready or not up to date/i.test(message);
}

async function fetchLyricsFromLrclib(query, durationMs) {
    const durationSeconds = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : undefined;

    const requests = [
        axios.get('https://lrclib.net/api/get', {
            params: {
                track_name: query.title,
                artist_name: query.artist,
                duration: durationSeconds,
            },
            timeout: 7000,
        }),
        axios.get('https://lrclib.net/api/search', {
            params: {
                track_name: query.title,
                artist_name: query.artist,
            },
            timeout: 7000,
        }),
    ];

    for (const request of requests) {
        try {
            const response = await request;
            const payloads = Array.isArray(response.data) ? response.data : [response.data];

            for (const item of payloads) {
                const lyrics = normalizeLyrics(item?.plainLyrics || item?.syncedLyrics);
                if (lyrics) {
                    return { source: 'LRCLIB', lyrics };
                }
            }
        } catch {
            continue;
        }
    }

    return null;
}

async function fetchLyricsFromLyricsOvh(query) {
    try {
        const response = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(query.artist)}/${encodeURIComponent(query.title)}`, {
            timeout: 7000,
        });

        const lyrics = normalizeLyrics(response?.data?.lyrics);
        if (lyrics) {
            return { source: 'lyrics.ovh', lyrics };
        }
    } catch {}

    try {
        const suggestResponse = await axios.get(`https://api.lyrics.ovh/suggest/${encodeURIComponent(`${query.artist} ${query.title}`)}`, {
            timeout: 7000,
        });

        const candidates = Array.isArray(suggestResponse?.data?.data) ? suggestResponse.data.data.slice(0, 3) : [];
        for (const candidate of candidates) {
            const artist = sanitizeTrackName(candidate?.artist?.name);
            const title = sanitizeTrackName(candidate?.title);

            if (!artist || !title) {
                continue;
            }

            try {
                const response = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`, {
                    timeout: 7000,
                });
                const lyrics = normalizeLyrics(response?.data?.lyrics);
                if (lyrics) {
                    return { source: 'lyrics.ovh', lyrics };
                }
            } catch {
                continue;
            }
        }
    } catch {}

    return null;
}

async function fetchLyrics(track) {
    const queries = buildLyricsQueries(track);

    if (!queries.length) {
        return null;
    }

    for (const query of queries) {
        const result = await fetchLyricsFromLrclib(query, track?.info?.duration);
        if (result) {
            return result;
        }
    }

    for (const query of queries) {
        const result = await fetchLyricsFromLyricsOvh(query);
        if (result) {
            return result;
        }
    }

    return null;
}

module.exports = async (client) => {
    console.log('🎵 Inicjalizacja Lavalink...');
    if (!client.__lavalinkPendingVoicePackets) {
        client.__lavalinkPendingVoicePackets = new Map();
    }
    if (!client.__lavalinkPendingVoiceRetryTimer) {
        client.__lavalinkPendingVoiceRetryTimer = null;
    }

    const schedulePendingVoiceRetry = () => {
        if (client.__lavalinkPendingVoiceRetryTimer) {
            return;
        }

        client.__lavalinkPendingVoiceRetryTimer = setTimeout(() => {
            client.__lavalinkPendingVoiceRetryTimer = null;
            flushPendingVoicePackets().catch(() => null);
        }, LAVALINK_PACKET_RETRY_DELAY_MS);
    };

    const flushPendingVoicePackets = async () => {
        if (!client.lavalink?.initiated || !client.lavalink?.useable) {
            return;
        }

        const pendingEntries = Array.from(client.__lavalinkPendingVoicePackets.entries());
        if (!pendingEntries.length) {
            return;
        }

        for (const [guildId, payload] of pendingEntries) {
            const packets = [];
            if (payload.voiceState) packets.push(payload.voiceState);
            if (payload.voiceServer) packets.push(payload.voiceServer);

            let flushed = true;
            for (const packet of packets) {
                try {
                    await client.lavalink.sendRawData(packet);
                } catch (error) {
                    flushed = false;
                    if (isLavalinkWarmupError(error)) {
                        schedulePendingVoiceRetry();
                    } else {
                        console.error(`❌ Błąd przekazywania pakietu do Lavalink: ${error.message}`);
                    }
                    break;
                }
            }

            if (flushed) {
                client.__lavalinkPendingVoicePackets.delete(guildId);
            }
        }
    };

    client.musicControls = {
        fetchLyrics,
        splitLyricsIntoChunks,
        createLyricsCards: (track, lyricsResult) => createLyricsCards(client, track, lyricsResult),
        applyNamedFilter,
        formatActiveFilters,
        filterChoices: MUSIC_FILTER_CHOICES,
        createMusicActionRow,
        createFilterActionRow,
        buildMusicCardAttachment: (track) => buildMusicCardAttachment(client, track),
        createMusicContainer: (title, lines, accent = '#904ebf', thumbnailUrl = null) =>
            createMusicContainer(client, { title, lines, accent, thumbnailUrl }),
        createEphemeralCard: (title, lines, accent = '#904ebf') => createEphemeralCard(client, title, lines, accent),
    };

    client.lavalink = new LavalinkManager({
        nodes: [
            {
                id: 'main',
                host: 'sg1-nodelink.nyxbot.app',
                port: 3000,
                authorization: 'nyxbot.app/support',
                secure: false,
                retryAmount: 5,
                retryDelay: 10000,
            },
        ],
        sendToShard: (guildId, payload) => {
            const guild = client.guilds.cache.get(guildId);
            if (guild) guild.shard.send(payload);
        },
        autoSkip: true,
        client: {
            id: client.user?.id || process.env.CLIENT_ID,
            username: client.user?.username || 'MusicBot',
        },
        playerOptions: {
            defaultSearchPlatform: 'ytsearch',
            onDisconnect: {
                autoReconnect: true,
                destroyPlayer: false,
            },
            onEmptyQueue: {},
        },
    });

    client.lavalink.on('trackStart', async (player, track) => {
        clearPendingDestroy(player);

        if (player.getData('music_skipNextTrackStartCard')) {
            player.setData('music_skipNextTrackStartCard', false);
            return;
        }

        const channel = client.channels.cache.get(player.textChannelId);
        if (!channel) {
            return;
        }

        try {
            const attachment = await buildMusicCardAttachment(client, track);
            await channel.send({
                files: [attachment],
                components: [createMusicActionRow()],
            });
        } catch (error) {
            console.error('Błąd generowania karty muzyki:', error);
            channel.send({
                flags: ['IsComponentsV2'],
                components: [
                    createMusicContainer(client, {
                        title: 'Teraz Odtwarzane',
                        accent: '#22C55E',
                        thumbnailUrl: getTrackArtwork(client, track),
                        lines: [
                            `### ${truncate(track?.info?.title || 'Nieznany utwór', 60)}`,
                            `${EMOJI_ARROW} Długość: \`${formatTrackDuration(track?.info?.duration)}\``,
                            `${EMOJI_ARROW} Autor: **${truncate(track?.info?.author || 'Nieznany autor', 40)}**`,
                            `${EMOJI_ARROW} Dodał(a): ${formatRequester(track)}`,
                            `${EMOJI_ARROW} Kanał: ${player.voiceChannelId ? `<#${player.voiceChannelId}>` : 'Brak'}`,
                            `${EMOJI_ARROW} Filtry: **${formatActiveFilters(player)}**`,
                            `${EMOJI_ARROW} Użyj menu poniżej, jeśli chcesz tekst piosenki albo zmienić filtr.`,
                        ],
                    }),
                    createMusicActionRow(),
                ],
            }).catch(() => null);
        }
    });

    client.lavalink.on('queueEnd', (player) => {
        const channel = client.channels.cache.get(player.textChannelId);
        const stayInChannel = Boolean(player.getData('stayInChannel'));

        clearPendingDestroy(player);

        if (channel) {
            channel.send({
                flags: ['IsComponentsV2'],
                components: [
                    createMusicContainer(client, {
                        title: 'Koniec Kolejki',
                        accent: '#F59E0B',
                        lines: [
                            `${EMOJI_ARROW} Wszystkie utwory zostały już odtworzone.`,
                            stayInChannel
                                ? `${EMOJI_ARROW} Bot zostaje na kanale i czeka na kolejne utwory.`
                                : `${EMOJI_ARROW} Jeśli nic nowego nie wpadnie, wyjdę z kanału za **30 sekund**.`,
                        ],
                    }),
                ],
            }).catch(() => null);
        }

        if (!stayInChannel) {
            const destroyTimeout = setTimeout(() => {
                if (!player.queue.current && !player.playing) {
                    player.destroy().catch(() => null);
                }
            }, DEFAULT_DESTROY_AFTER_MS);

            player.setData('music_destroyTimeout', destroyTimeout);
        }
    });

    client.lavalink.nodeManager.on('connect', (node) => {
        console.log(`✅ Połączono z Lavalink: ${node.id}`);
        setTimeout(() => {
            flushPendingVoicePackets().catch(() => null);
        }, 1500);
    });

    client.lavalink.nodeManager.on('error', (node, error) => {
        console.error(`❌ Błąd Lavalink: ${error.message}`);
    });

    if (!client.__lavalinkRawHandlerBound) {
        client.on('raw', (packet) => {
            if (!isLavalinkVoicePacket(packet)) {
                return;
            }

            const guildId = packet.d.guild_id;
            const existing = client.__lavalinkPendingVoicePackets.get(guildId) || {};

            if (packet.t === 'VOICE_STATE_UPDATE') {
                existing.voiceState = packet;
            } else if (packet.t === 'VOICE_SERVER_UPDATE') {
                existing.voiceServer = packet;
            }

            client.__lavalinkPendingVoicePackets.set(guildId, existing);

            if (!client.lavalink?.initiated || !client.lavalink?.useable) {
                return;
            }

            flushPendingVoicePackets().catch(() => null);
        });
        client.__lavalinkRawHandlerBound = true;
    }

    const initializeLavalink = () => {
        if (!client.user || client.lavalink.initiated) {
            return;
        }

        client.lavalink.init({
            id: client.user.id,
            username: client.user.username,
        });

        setTimeout(() => {
            flushPendingVoicePackets().catch(() => null);
        }, 2000);
    };

    if (client.user) {
        initializeLavalink();
        return;
    }

    client.once('ready', initializeLavalink);
};
