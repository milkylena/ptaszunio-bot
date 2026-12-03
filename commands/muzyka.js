const {
    ContainerBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    ThumbnailBuilder,
    SlashCommandBuilder,
} = require('discord.js');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_INFO = '<:information:1486065140880248903>';
const EMOJI_MUSIC = '<:contributer:1486065139173294251>';
const EMOJI_ARROW = '<a:strzalkaniebienka:1486064312786092163>';

const LOOP_LABELS = {
    off: 'Wyłączone',
    track: 'Utwór',
    queue: 'Kolejka',
};

const FILTER_CHOICES = {
    off: 'Wyłączone',
    nightcore: 'Nightcore',
    vaporwave: 'Vaporwave',
    karaoke: 'Karaoke',
    tremolo: 'Tremolo',
    vibrato: 'Vibrato',
    rotation: '8D',
    bassboost: 'Bassboost',
    lowpass: 'Low Pass',
};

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

function getAccent(bot, fallback) {
    return parseInt((bot?.config?.mainColor || fallback).replace(/^#/, ''), 16);
}

function truncate(value, max = 80) {
    if (!value) {
        return 'Brak danych';
    }

    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function getTrackArtwork(bot, track) {
    return (
        track?.info?.artworkUrl ||
        track?.info?.thumbnail ||
        bot?.config?.embedImage ||
        null
    );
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

function createProgressBar(currentMs, totalMs, size = 12) {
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

function createMusicContainer(bot, { title, lines = [], accent = '#904ebf', thumbnailUrl = null }) {
    const card = new ContainerBuilder().setAccentColor(getAccent(bot, accent));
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

function buildSimpleCard(bot, title, lines, accent = '#904ebf') {
    return createMusicContainer(bot, { title, lines, accent });
}

function formatMusicSearchError(error) {
    const message = String(error?.message || error || '').trim();

    if (/Unexpected token '<'|not valid JSON|<html/i.test(message)) {
        return 'Provider wyszukiwania muzyki zwrócił błędną odpowiedź zamiast danych audio. Spróbuj ponownie za chwilę albo użyj innego utworu/linku.';
    }

    if (/timed out|timeout|aborted due to timeout/i.test(message)) {
        return 'Wyszukiwanie lub połączenie z węzłem muzycznym przekroczyło limit czasu. Spróbuj ponownie za chwilę.';
    }

    if (/No available nodes|Lavalink/i.test(message)) {
        return 'Węzeł muzyczny jest chwilowo niedostępny. Spróbuj ponownie za chwilę.';
    }

    return message || 'Wystąpił nieznany błąd podczas wyszukiwania utworu.';
}

function replyWithComponents(interaction, components, options = {}) {
    const payload = {
        flags: ['IsComponentsV2'],
        components: Array.isArray(components) ? components : [components],
    };

    if (options.ephemeral) {
        payload.ephemeral = true;
    }

    return interaction.reply(payload);
}

function editWithComponents(interaction, components, options = {}) {
    return interaction.editReply({
        flags: ['IsComponentsV2'],
        components: Array.isArray(components) ? components : [components],
        ...(options.ephemeral ? { ephemeral: true } : {}),
    });
}

function buildAddedTrackCard(bot, player, track, voiceChannel) {
    const queueSize = player?.queue?.length || 0;

    return createMusicContainer(bot, {
        title: `${EMOJI_MUSIC} Dodano do kolejki`,
        accent: '#22C55E',
        thumbnailUrl: getTrackArtwork(bot, track),
        lines: [
            `### ${truncate(track?.info?.title || 'Nieznany utwór', 64)}`,
            `${EMOJI_ARROW} \`${formatTrackDuration(track?.info?.duration)}\` • ${formatRequester(track)}`,
            `${EMOJI_ARROW} Kanał: <#${voiceChannel.id}>`,
            `${EMOJI_ARROW} W kolejce po tym utworze: **${queueSize}**`,
        ],
    });
}

function buildAddedPlaylistCard(bot, result, voiceChannel) {
    return createMusicContainer(bot, {
        title: `${EMOJI_MUSIC} Dodano playlistę`,
        accent: '#22C55E',
        thumbnailUrl: result?.playlist?.thumbnail || result?.tracks?.[0]?.info?.artworkUrl || bot?.config?.embedImage || null,
        lines: [
            `### ${truncate(result?.playlist?.name || 'Bez nazwy', 64)}`,
            `${EMOJI_ARROW} Utwory: **${result?.tracks?.length || 0}**`,
            `${EMOJI_ARROW} Kanał: <#${voiceChannel.id}>`,
            `${EMOJI_ARROW} Start odtwarzania nastąpi automatycznie, jeśli nic jeszcze nie gra.`,
        ],
    });
}

function buildQueueCards(bot, guild, player) {
    const currentTrack = player?.queue?.current || null;
    const queuedTracks = Array.isArray(player?.queue?.tracks) ? [...player.queue.tracks] : [];
    const queueDuration = queuedTracks.reduce((sum, track) => sum + (track?.info?.duration || 0), 0);
    const currentDuration = currentTrack?.info?.duration || 0;
    const currentPosition = Number.isFinite(player?.position) ? player.position : 0;

    const statusCard = createMusicContainer(bot, {
        title: 'Teraz Odtwarzane',
        accent: '#F43F5E',
        thumbnailUrl: getTrackArtwork(bot, currentTrack),
        lines: [
            currentTrack ? `### ${truncate(currentTrack.info.title, 64)}` : '### Nic teraz nie gra',
            currentTrack
                ? `${createProgressBar(currentPosition, currentDuration)} \`${formatTrackDuration(currentPosition)} / ${formatTrackDuration(currentDuration)}\``
                : `${EMOJI_ARROW} Dodaj utwór komendą **/muzyka odtwórz**.`,
            `${EMOJI_ARROW} Kanał: ${player?.voiceChannelId ? `<#${player.voiceChannelId}>` : 'Brak'}`,
            `${EMOJI_ARROW} Pętla: **${LOOP_LABELS[player?.repeatMode] || 'Wyłączone'}**`,
            `${EMOJI_ARROW} Głośność: **${player?.volume ?? 100}%**`,
            `${EMOJI_ARROW} Zostań: **${player?.getData('stayInChannel') ? 'Tak' : 'Nie'}**`,
            `${EMOJI_ARROW} Filtry: **${formatActiveFilters(player)}**`,
            currentTrack ? `${EMOJI_ARROW} Dodał(a): ${formatRequester(currentTrack)}` : null,
        ],
    });

    const queuePreview = queuedTracks
        .slice(0, 8)
        .map((track, index) => `\`${index + 1}.\` **${truncate(track?.info?.title || 'Nieznany utwór', 52)}** • \`${formatTrackDuration(track?.info?.duration)}\``);

    const queueCard = createMusicContainer(bot, {
        title: `${EMOJI_MUSIC} Kolejka • ${guild.name}`,
        accent: '#8B5CF6',
        lines: [
            `${EMOJI_ARROW} Oczekujące utwory: **${queuedTracks.length}**`,
            `${EMOJI_ARROW} Łączny czas kolejki: **${formatTrackDuration(queueDuration)}**`,
            queuedTracks.length ? '' : `${EMOJI_ARROW} Po aktualnym utworze nie ma nic więcej w kolejce.`,
            ...queuePreview,
            queuedTracks.length > 8 ? `${EMOJI_ARROW} I jeszcze **${queuedTracks.length - 8}** kolejnych utworów...` : null,
        ],
    });

    return [statusCard, queueCard];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('muzyka')
        .setDescription('Odtwarza muzykę przez Lavalink')
        .addSubcommand(sub => sub
            .setName('odtwórz')
            .setDescription('Odtwarza utwór')
            .addStringOption(opt => opt
                .setName('url')
                .setDescription('Tytuł piosenki lub link')
                .setRequired(true)
            )
        )
        .addSubcommand(sub => sub.setName('zatrzymaj').setDescription('Zatrzymuje muzykę'))
        .addSubcommand(sub => sub.setName('pomiń').setDescription('Pomija utwór'))
        .addSubcommand(sub => sub.setName('wstrzymaj').setDescription('Wstrzymuje odtwarzanie'))
        .addSubcommand(sub => sub.setName('wznów').setDescription('Wznawia odtwarzanie'))
        .addSubcommand(sub => sub.setName('kolejka').setDescription('Pokazuje kolejkę'))
        .addSubcommand(sub => sub
            .setName('zapetl')
            .setDescription('Ustawia zapętlanie odtwarzania')
            .addStringOption(opt => opt
                .setName('tryb')
                .setDescription('Tryb zapętlania')
                .setRequired(true)
                .addChoices(
                    { name: 'Wyłącz', value: 'off' },
                    { name: 'Utwór', value: 'track' },
                    { name: 'Kolejka', value: 'queue' },
                )
            )
        )
        .addSubcommand(sub => sub
            .setName('zostan')
            .setDescription('Ustawia, czy bot ma zostać na kanale po końcu kolejki')
            .addBooleanOption(opt => opt
                .setName('stan')
                .setDescription('Włącz lub wyłącz pozostawanie na kanale')
                .setRequired(true)
            )
        )
        .addSubcommand(sub => sub
            .setName('glosnosc')
            .setDescription('Ustawia głośność odtwarzacza')
            .addIntegerOption(opt => opt
                .setName('procent')
                .setDescription('Poziom głośności w procentach')
                .setRequired(true)
                .setMinValue(0)
                .setMaxValue(200)
            )
        )
        .addSubcommand(sub => sub
            .setName('filtry')
            .setDescription('Ustawia filtr audio')
            .addStringOption(opt => opt
                .setName('filtr')
                .setDescription('Wybierz filtr audio')
                .setRequired(true)
                .addChoices(
                    { name: 'Wyłącz wszystkie', value: 'off' },
                    { name: 'Nightcore', value: 'nightcore' },
                    { name: 'Vaporwave', value: 'vaporwave' },
                    { name: 'Karaoke', value: 'karaoke' },
                    { name: 'Tremolo', value: 'tremolo' },
                    { name: 'Vibrato', value: 'vibrato' },
                    { name: '8D', value: 'rotation' },
                    { name: 'Bassboost', value: 'bassboost' },
                    { name: 'Low Pass', value: 'lowpass' },
                )
            )
        ),

    async run(interaction, client) {
        const { member, guild, channel, options } = interaction;
        const voiceChannel = member.voice.channel;
        const sub = options.getSubcommand();

        if (!client.lavalink) {
            return replyWithComponents(interaction, buildSimpleCard(client, 'Muzyka niedostępna', [
                `${EMOJI_ARROW} Moduł muzyki nie został jeszcze zainicjalizowany.`,
            ], '#FF000D'), { ephemeral: true });
        }

        if (!client.lavalink.useable) {
            return replyWithComponents(interaction, buildSimpleCard(client, 'Lavalink niedostępny', [
                `${EMOJI_ARROW} Połączenie z węzłem muzycznym nie jest jeszcze gotowe.`,
                `${EMOJI_ARROW} Spróbuj ponownie za chwilę.`,
            ], '#FF000D'), { ephemeral: true });
        }

        if (sub !== 'kolejka' && !voiceChannel) {
            return replyWithComponents(interaction, buildSimpleCard(client, 'Brak kanału głosowego', [
                `${EMOJI_ARROW} Dołącz do kanału głosowego, aby sterować muzyką.`,
            ], '#F59E0B'), { ephemeral: true });
        }

        let player = client.lavalink.players.get(guild.id);

        switch (sub) {
            case 'odtwórz': {
                await interaction.deferReply();
                const query = options.getString('url');
                let createdPlayer = false;
                const hadCurrentTrack = Boolean(player?.queue?.current);
                const wasPlaying = Boolean(player?.playing);
                const wasPaused = Boolean(player?.paused);

                try {
                    if (!player) {
                        player = await client.lavalink.createPlayer({
                            guildId: guild.id,
                            voiceChannelId: voiceChannel.id,
                            textChannelId: channel.id,
                            selfDeaf: true,
                        });
                        createdPlayer = true;
                        await player.connect();
                        player.setData('stayInChannel', false);
                    } else if (player.voiceChannelId !== voiceChannel.id) {
                        await player.changeVoiceState({
                            voiceChannelId: voiceChannel.id,
                            selfDeaf: true,
                        });
                    } else if (!player.connected) {
                        await player.connect();
                    }

                    const result = await player.search({
                        query,
                        source: 'ytsearch',
                    }, interaction.user);

                    if (!result.tracks.length) {
                        return editWithComponents(interaction, buildSimpleCard(client, `${EMOJI_NO} Nic nie znaleziono`, [
                            `${EMOJI_ARROW} Nie udało się znaleźć wyniku dla zapytania: **${query}**`,
                        ], '#FF000D'));
                    }

                    let responseCard;
                    let responseTrack = null;

                    if (result.loadType === 'playlist') {
                        player.queue.add(result.tracks);
                        responseCard = buildAddedPlaylistCard(client, result, voiceChannel);
                        responseTrack = result.tracks[0] || null;
                    } else {
                        const track = result.tracks[0];
                        player.queue.add(track);
                        responseCard = buildAddedTrackCard(client, player, track, voiceChannel);
                        responseTrack = track;
                    }

                    const shouldStartImmediately = !hadCurrentTrack && !wasPlaying && !wasPaused;
                    const musicControls = client.musicControls;
                    const canRenderMusicCard = responseTrack && musicControls?.buildMusicCardAttachment && musicControls?.createMusicActionRow;

                    if (shouldStartImmediately && canRenderMusicCard) {
                        player.setData('music_skipNextTrackStartCard', true);
                    }

                    if (!player.playing && !player.paused) {
                        await player.play();
                    }

                    if (canRenderMusicCard) {
                        try {
                            const attachment = await musicControls.buildMusicCardAttachment(responseTrack);
                            await interaction.editReply({
                                files: [attachment],
                                components: [musicControls.createMusicActionRow()],
                            });
                            break;
                        } catch (cardError) {
                            console.error('Błąd generowania karty w /muzyka odtwórz:', cardError);
                            if (shouldStartImmediately) {
                                player.setData('music_skipNextTrackStartCard', false);
                            }
                        }
                    }

                    await editWithComponents(interaction, responseCard);
                } catch (error) {
                    if (createdPlayer && player) {
                        await player.destroy().catch(() => null);
                    }

                    return editWithComponents(interaction, buildSimpleCard(client, 'Nie udało się odtworzyć utworu', [
                        `${EMOJI_ARROW} ${formatMusicSearchError(error)}`,
                        `${EMOJI_ARROW} Zapytanie: **${truncate(query, 70)}**`,
                    ], '#FF000D'));
                }
                break;
            }

            case 'zatrzymaj':
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Obecnie nic nie gra.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                await player.destroy();
                await replyWithComponents(interaction, buildSimpleCard(client, 'Odtwarzanie zatrzymane', [
                    `${EMOJI_ARROW} Opróżniono odtwarzacz i rozłączono bota z kanału głosowego.`,
                ], '#22C55E'));
                break;

            case 'pomiń':
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Obecnie nic nie gra.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                if (!player.playing && !player.queue?.current) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Nie ma aktualnie odtwarzanego utworu.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                await player.skip(0, false);

                await replyWithComponents(interaction, buildSimpleCard(client, 'Utwór pominięty', [
                    `${EMOJI_ARROW} Odtwarzacz przeszedł do następnej pozycji w kolejce.`,
                ], '#22C55E'));
                break;

            case 'wstrzymaj':
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Obecnie nic nie gra.`,
                    ], '#FF000D'), { ephemeral: true });
                }
                if (player.paused) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Już wstrzymane', [
                        `${EMOJI_ARROW} Odtwarzanie jest już wstrzymane.`,
                    ], '#F59E0B'), { ephemeral: true });
                }
                await player.pause();
                await replyWithComponents(interaction, buildSimpleCard(client, 'Odtwarzanie wstrzymane', [
                    `${EMOJI_ARROW} Muzyka została chwilowo zatrzymana.`,
                ], '#22C55E'));
                break;

            case 'wznów':
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Obecnie nic nie gra.`,
                    ], '#FF000D'), { ephemeral: true });
                }
                if (!player.paused) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Już odtwarza', [
                        `${EMOJI_ARROW} Odtwarzanie już trwa.`,
                    ], '#F59E0B'), { ephemeral: true });
                }
                await player.resume();
                await replyWithComponents(interaction, buildSimpleCard(client, 'Odtwarzanie wznowione', [
                    `${EMOJI_ARROW} Muzyka ponownie gra na kanale głosowym.`,
                ], '#22C55E'));
                break;

            case 'kolejka': {
                const hasCurrentTrack = Boolean(player?.queue?.current);
                const hasQueuedTracks = Boolean(player?.queue?.tracks?.length);

                if (!player || (!hasCurrentTrack && !hasQueuedTracks)) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Kolejka jest pusta', [
                        `${EMOJI_ARROW} Dodaj utwór komendą **/muzyka odtwórz**.`,
                    ], '#F59E0B'), { ephemeral: true });
                }

                await replyWithComponents(interaction, buildQueueCards(client, guild, player));
                break;
            }

            case 'zapetl': {
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Najpierw uruchom muzykę komendą **/muzyka odtwórz**.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                const mode = options.getString('tryb', true);
                await player.setRepeatMode(mode);

                await replyWithComponents(interaction, buildSimpleCard(client, 'Tryb zapętlania ustawiony', [
                    `${EMOJI_ARROW} Nowy tryb: **${LOOP_LABELS[mode] || mode}**`,
                ], '#22C55E'));
                break;
            }

            case 'zostan': {
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Najpierw uruchom muzykę komendą **/muzyka odtwórz**.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                const state = options.getBoolean('stan', true);
                player.setData('stayInChannel', state);

                if (state) {
                    const pendingDestroy = player.getData('music_destroyTimeout');
                    if (pendingDestroy) {
                        clearTimeout(pendingDestroy);
                        player.setData('music_destroyTimeout', null);
                    }
                }

                await replyWithComponents(interaction, buildSimpleCard(client, `${state ? EMOJI_YES : EMOJI_INFO} Tryb zostania zaktualizowany`, [
                    `${EMOJI_ARROW} Bot ${state ? 'zostanie na kanale i nie wyjdzie po końcu kolejki.' : 'wyjdzie po końcu kolejki, jeśli nic nowego nie zostanie dodane.'}`,
                ], '#22C55E'));
                break;
            }

            case 'glosnosc': {
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Najpierw uruchom muzykę komendą **/muzyka odtwórz**.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                const percent = options.getInteger('procent', true);
                await player.setVolume(percent);

                await replyWithComponents(interaction, buildSimpleCard(client, 'Głośność ustawiona', [
                    `${EMOJI_ARROW} Nowa głośność: **${percent}%**`,
                ], '#22C55E'));
                break;
            }

            case 'filtry': {
                if (!player) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Brak odtwarzania', [
                        `${EMOJI_ARROW} Najpierw uruchom muzykę komendą **/muzyka odtwórz**.`,
                    ], '#FF000D'), { ephemeral: true });
                }

                const filter = options.getString('filtr', true);

                try {
                    await applyNamedFilter(player, filter);
                } catch (error) {
                    return replyWithComponents(interaction, buildSimpleCard(client, 'Filtr niedostępny', [
                        `${EMOJI_ARROW} Nie udało się zastosować filtra **${FILTER_CHOICES[filter] || filter}**.`,
                        `${EMOJI_ARROW} ${error.message || 'Node Lavalink nie obsługuje tego efektu.'}`,
                    ], '#FF000D'), { ephemeral: true });
                }

                await replyWithComponents(interaction, buildSimpleCard(client, 'Filtr zaktualizowany', [
                    `${EMOJI_ARROW} Aktywny filtr: **${FILTER_CHOICES[filter] || filter}**`,
                    `${EMOJI_ARROW} Wszystkie aktywne filtry: **${formatActiveFilters(player)}**`,
                ], '#22C55E'));
                break;
            }
        }
    },
};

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
        .map(([key]) => FILTER_CHOICES[key] || key);

    if (Array.isArray(player?.filterManager?.equalizerBands) && player.filterManager.equalizerBands.length > 0) {
        active.push(FILTER_CHOICES.bassboost);
    }

    if (!active.length) {
        return 'Brak';
    }

    return [...new Set(active)].join(', ');
}
