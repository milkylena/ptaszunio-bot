const instance = require('../config/instance');
const crypto = require('crypto');
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionsBitField,
} = require('discord.js');
const axios = require('axios');

const DOCS_SEARCH_BASE_URL = 'https://www.google.com/search?q=site%3Adiscord.js.org%2Fdocs%20';

function stripHeading(text) {
    return String(text || '')
        .replace(/^#+\s*/u, '')
        .trim();
}

function createEmbed(bot, { color, author, title, description, fields = [], image = null, footer = null }) {
    const embed = new EmbedBuilder().setColor(color || bot.config.mainColor || '#904ebf');

    const safeTitle = stripHeading(title);
    if (safeTitle) {
        embed.setTitle(safeTitle);
    }

    embed.setDescription(String(description || '').trim() || 'Brak treści.');

    if (author?.name) {
        const authorData = { name: author.name };
        if (author.iconURL) authorData.iconURL = author.iconURL;
        if (author.url) authorData.url = author.url;
        embed.setAuthor(authorData);
    }

    if (footer?.text) {
        const footerData = { text: footer.text };
        if (footer.iconURL) footerData.iconURL = footer.iconURL;
        embed.setFooter(footerData);
    }

    if (image) {
        embed.setImage(image);
    }

    for (const field of fields) {
        if (!field?.name || !field?.value) continue;
        embed.addFields({ name: field.name, value: field.value, inline: Boolean(field.inline) });
    }

    return embed;
}

function createSuccessEmbed(bot, authorName, description, fields = [], footer = null) {
    return createEmbed(bot, {
        color: bot.config.mainColor,
        author: {
            name: authorName,
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description,
        fields,
        image: bot.config.embedImage || null,
        footer,
    });
}

function createErrorEmbed(bot, description) {
    return createEmbed(bot, {
        color: bot.config.errorColor,
        author: {
            name: 'Wystąpił błąd',
            iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            url: `${instance.siteUrl}/`,
        },
        description,
    });
}

function escapeCodeBlock(text) {
    return String(text || '').replace(/```/g, '``\u200b`');
}

function boolOption(options, name, fallback = true) {
    const value = options.getString(name);
    if (value === null) return fallback;
    return value === 'true';
}

function generatePassword({
    length,
    allowLetters = true,
    allowNumbers = true,
    allowSymbols = true,
    upperOnly = false,
    lowerOnly = false,
}) {
    let chars = '';

    if (allowLetters) {
        if (upperOnly && !lowerOnly) chars += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        else if (lowerOnly && !upperOnly) chars += 'abcdefghijklmnopqrstuvwxyz';
        else chars += 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    }

    if (allowNumbers) chars += '0123456789';
    if (allowSymbols) chars += '!@#$%^&*()_+-=[]{}|;:,.<>?';

    if (!chars) return null;

    return Array.from({ length }, () => chars[crypto.randomInt(0, chars.length)]).join('');
}

async function geocodeLocation(query) {
    const response = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
        params: {
            name: query,
            count: 1,
            language: 'pl',
            format: 'json',
        },
        timeout: 10000,
    });

    return response.data?.results?.[0] || null;
}

async function fetchWeatherForecast(location) {
    const response = await axios.get('https://api.open-meteo.com/v1/forecast', {
        params: {
            latitude: location.latitude,
            longitude: location.longitude,
            current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code',
            timezone: 'auto',
        },
        timeout: 10000,
    });

    return response.data?.current || null;
}

function weatherCodeToText(code) {
    const map = {
        0: 'Bezchmurnie',
        1: 'Przeważnie bezchmurnie',
        2: 'Częściowe zachmurzenie',
        3: 'Pochmurno',
        45: 'Mgła',
        48: 'Osadzająca się mgła',
        51: 'Lekka mżawka',
        53: 'Umiarkowana mżawka',
        55: 'Silna mżawka',
        61: 'Lekki deszcz',
        63: 'Umiarkowany deszcz',
        65: 'Silny deszcz',
        71: 'Lekki śnieg',
        73: 'Umiarkowany śnieg',
        75: 'Silny śnieg',
        80: 'Przelotny lekki deszcz',
        81: 'Przelotny umiarkowany deszcz',
        82: 'Przelotny silny deszcz',
        95: 'Burza',
        96: 'Burza z lekkim gradem',
        99: 'Burza z silnym gradem',
    };

    return map[code] || `Kod pogody: ${code}`;
}

async function shortenUrl(link) {
    const providers = [
        {
            url: 'https://is.gd/create.php',
            params: { format: 'simple', url: link },
        },
        {
            url: 'https://tinyurl.com/api-create.php',
            params: { url: link },
        },
    ];

    let lastError = null;

    for (const provider of providers) {
        try {
            const response = await axios.get(provider.url, {
                params: provider.params,
                timeout: 10000,
                validateStatus: () => true,
            });

            const shortUrl = String(response.data || '').trim();
            if (response.status >= 200 && response.status < 300 && /^https?:\/\//i.test(shortUrl)) {
                return shortUrl;
            }

            lastError = new Error(`Provider ${provider.url} zwrócił ${response.status}: ${shortUrl.slice(0, 120)}`);
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError || new Error('Nie udało się skrócić linku.');
}

module.exports = {
    usage: '/narzędzia',
    examples: ['/narzędzia pogoda', '/narzędzia base64 zakoduj'],
    detailedDescription: 'Zestaw prostych narzędzi użytkowych.',
    data: new SlashCommandBuilder()
        .setName('narzędzia')
        .setDescription('Zestaw prostych narzędzi użytkowych.')
        .addSubcommandGroup((group) =>
            group
                .setName('base64')
                .setDescription('Kodowanie i dekodowanie base64.')
                .addSubcommand((sub) =>
                    sub
                        .setName('zakoduj')
                        .setDescription('Koduje tekst do base64.')
                        .addStringOption((option) =>
                            option.setName('tekst').setDescription('Tekst do zakodowania.').setRequired(true),
                        ),
                )
                .addSubcommand((sub) =>
                    sub
                        .setName('odkoduj')
                        .setDescription('Dekoduje tekst z base64.')
                        .addStringOption((option) =>
                            option.setName('tekst').setDescription('Tekst base64 do dekodowania.').setRequired(true),
                        ),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('pogoda')
                .setDescription('Pokazuje pogodę dla wybranej lokalizacji.')
                .addStringOption((option) =>
                    option.setName('lokalizacja').setDescription('Lokalizacja, np. Warszawa.').setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('generator-haseł')
                .setDescription('Generuje bezpieczne hasło.')
                .addIntegerOption((option) =>
                    option.setName('długość').setDescription('Długość hasła.').setRequired(true).setMinValue(4).setMaxValue(200),
                )
                .addStringOption((option) =>
                    option
                        .setName('litery')
                        .setDescription('Czy uwzględnić litery?')
                        .addChoices({ name: 'Tak', value: 'true' }, { name: 'Nie', value: 'false' }),
                )
                .addStringOption((option) =>
                    option
                        .setName('cyfry')
                        .setDescription('Czy uwzględnić cyfry?')
                        .addChoices({ name: 'Tak', value: 'true' }, { name: 'Nie', value: 'false' }),
                )
                .addStringOption((option) =>
                    option
                        .setName('symbole')
                        .setDescription('Czy uwzględnić symbole?')
                        .addChoices({ name: 'Tak', value: 'true' }, { name: 'Nie', value: 'false' }),
                )
                .addStringOption((option) =>
                    option
                        .setName('tylko-wielkie')
                        .setDescription('Tylko wielkie litery?')
                        .addChoices({ name: 'Tak', value: 'true' }, { name: 'Nie', value: 'false' }),
                )
                .addStringOption((option) =>
                    option
                        .setName('tylko-małe')
                        .setDescription('Tylko małe litery?')
                        .addChoices({ name: 'Tak', value: 'true' }, { name: 'Nie', value: 'false' }),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('dokumentacja')
                .setDescription('Tworzy szybkie wyszukiwanie w dokumentacji discord.js.')
                .addStringOption((option) =>
                    option.setName('zapytanie').setDescription('Fraza do wyszukania.').setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('ip')
                .setDescription('Sprawdza podstawowe informacje o adresie IP.')
                .addStringOption((option) =>
                    option.setName('adres').setDescription('Adres IP do sprawdzenia.').setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('tts')
                .setDescription('Wysyła wiadomość TTS.')
                .addStringOption((option) =>
                    option.setName('wiadomość').setDescription('Treść wiadomości TTS.').setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('minecraft')
                .setDescription('Pokazuje status serwera Minecraft.')
                .addStringOption((option) =>
                    option.setName('adres').setDescription('IP lub domena serwera.').setRequired(true),
                ),
        )
        .addSubcommand((sub) =>
            sub
                .setName('skróć')
                .setDescription('Skraca link.')
                .addStringOption((option) =>
                    option.setName('link').setDescription('Link do skrócenia.').setRequired(true),
                ),
        ),

    async run(interaction, bot) {
        const subcommandGroup = interaction.options.getSubcommandGroup(false);
        const subcommand = interaction.options.getSubcommand();

        try {
            if (subcommandGroup === 'base64' && subcommand === 'zakoduj') {
                const text = interaction.options.getString('tekst', true);
                const encoded = Buffer.from(text).toString('base64');
                const embed = createSuccessEmbed(
                    bot,
                    'Base64 Encode',
                    'Zakodowano tekst do base64.',
                    [
                        { name: 'Input', value: `\`\`\`\n${escapeCodeBlock(text).slice(0, 900)}\n\`\`\``, inline: false },
                        { name: 'Output', value: `\`\`\`\n${escapeCodeBlock(encoded).slice(0, 900)}\n\`\`\``, inline: false },
                    ],
                );
                return interaction.reply({ embeds: [embed] });
            }

            if (subcommandGroup === 'base64' && subcommand === 'odkoduj') {
                const text = interaction.options.getString('tekst', true);
                try {
                    const decoded = Buffer.from(text, 'base64').toString();
                    const embed = createSuccessEmbed(
                        bot,
                        'Base64 Decode',
                        'Zdekodowano tekst z base64.',
                        [
                            { name: 'Input', value: `\`\`\`\n${escapeCodeBlock(text).slice(0, 900)}\n\`\`\``, inline: false },
                            { name: 'Output', value: `\`\`\`\n${escapeCodeBlock(decoded).slice(0, 900)}\n\`\`\``, inline: false },
                        ],
                    );
                    return interaction.reply({ embeds: [embed] });
                } catch {
                    return interaction.reply({
                        embeds: [createErrorEmbed(bot, 'Nie udało się zdekodować tekstu. Upewnij się, że to poprawny base64.')],
                        ephemeral: true,
                    });
                }
            }

            if (subcommand === 'generator-haseł') {
                const password = generatePassword({
                    length: interaction.options.getInteger('długość', true),
                    allowLetters: boolOption(interaction.options, 'litery', true),
                    allowNumbers: boolOption(interaction.options, 'cyfry', true),
                    allowSymbols: boolOption(interaction.options, 'symbole', true),
                    upperOnly: boolOption(interaction.options, 'tylko-wielkie', false),
                    lowerOnly: boolOption(interaction.options, 'tylko-małe', false),
                });

                if (!password) {
                    return interaction.reply({
                        embeds: [createErrorEmbed(bot, 'Musisz zezwolić przynajmniej na jeden typ znaków.')],
                        ephemeral: true,
                    });
                }

                const embed = createSuccessEmbed(
                    bot,
                    'Generator Hasła',
                    'Wygenerowano nowe hasło.',
                    [{ name: 'Hasło', value: `||\`\`\`\n${password}\n\`\`\`||`, inline: false }],
                );
                return interaction.reply({ embeds: [embed], ephemeral: true });
            }

            if (subcommand === 'pogoda') {
                await interaction.deferReply();
                const locationQuery = interaction.options.getString('lokalizacja', true);
                const location = await geocodeLocation(locationQuery);

                if (!location) {
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, `Nie udało się znaleźć lokalizacji \`${locationQuery}\`.`)],
                    });
                }

                const current = await fetchWeatherForecast(location);
                if (!current) {
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, 'Nie udało się pobrać danych pogodowych.')],
                    });
                }

                const embed = createSuccessEmbed(
                    bot,
                    `Pogoda • ${location.name}`,
                    `${location.name}, ${location.country}${location.admin1 ? `, ${location.admin1}` : ''}`,
                    [
                        { name: 'Temperatura', value: `${current.temperature_2m}°C`, inline: true },
                        { name: 'Odczuwalna', value: `${current.apparent_temperature}°C`, inline: true },
                        { name: 'Wilgotność', value: `${current.relative_humidity_2m}%`, inline: true },
                        { name: 'Wiatr', value: `${current.wind_speed_10m} km/h`, inline: true },
                        { name: 'Pogoda', value: weatherCodeToText(current.weather_code), inline: true },
                    ],
                );
                return interaction.editReply({ embeds: [embed] });
            }

            if (subcommand === 'dokumentacja') {
                const query = interaction.options.getString('zapytanie', true);
                const searchUrl = `${DOCS_SEARCH_BASE_URL}${encodeURIComponent(query)}`;
                const embed = createSuccessEmbed(
                    bot,
                    'discord.js Docs',
                    `Przygotowano szybkie wyszukiwanie dokumentacji dla frazy: \`${query}\`.`,
                );
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Link)
                        .setLabel('Otwórz wyniki docs')
                        .setURL(searchUrl),
                );
                return interaction.reply({ embeds: [embed], components: [row] });
            }

            if (subcommand === 'ip') {
                await interaction.deferReply({ ephemeral: true });
                const ip = interaction.options.getString('adres', true);

                try {
                    const response = await axios.get(`http://ip-api.com/json/${encodeURIComponent(ip)}`, { timeout: 10000 });
                    const data = response.data;

                    if (data?.status === 'fail') {
                        return interaction.editReply({
                            embeds: [createErrorEmbed(bot, `Nie udało się sprawdzić IP: ${data.message || 'nieznany błąd'}.`)],
                        });
                    }

                    const embed = createSuccessEmbed(
                        bot,
                        `IP Lookup • ${data.query}`,
                        'Znaleziono informacje o adresie IP.',
                        [
                            { name: 'Kraj', value: data.country || 'Brak', inline: true },
                            { name: 'Region', value: data.regionName || 'Brak', inline: true },
                            { name: 'Miasto', value: data.city || 'Brak', inline: true },
                            { name: 'ZIP', value: data.zip || 'Brak', inline: true },
                            { name: 'ISP', value: data.isp || 'Brak', inline: true },
                            { name: 'Organizacja', value: data.org || 'Brak', inline: true },
                            { name: 'AS', value: data.as || 'Brak', inline: false },
                            { name: 'Koordynaty', value: `${data.lat ?? 'Brak'}, ${data.lon ?? 'Brak'}`, inline: false },
                        ],
                    );
                    return interaction.editReply({ embeds: [embed] });
                } catch {
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, 'Wystąpił błąd podczas sprawdzania adresu IP.')],
                    });
                }
            }

            if (subcommand === 'tts') {
                if (!interaction.member.permissions.has(PermissionsBitField.Flags.SendTTSMessages)) {
                    return interaction.reply({
                        embeds: [createErrorEmbed(bot, 'Nie masz uprawnień do wysyłania wiadomości TTS.')],
                        ephemeral: true,
                    });
                }

                const message = interaction.options.getString('wiadomość', true);
                return interaction.reply({ content: message, tts: true });
            }

            if (subcommand === 'minecraft') {
                await interaction.deferReply();
                const ip = interaction.options.getString('adres', true);

                try {
                    const response = await axios.get(`https://api.mcsrvstat.us/3/${encodeURIComponent(ip)}`, { timeout: 10000 });
                    const data = response.data;

                    if (!data?.online) {
                        return interaction.editReply({
                            embeds: [createErrorEmbed(bot, 'Serwer jest offline albo podany adres jest nieprawidłowy.')],
                        });
                    }

                    const embed = createSuccessEmbed(
                        bot,
                        `Minecraft • ${data.hostname || ip}`,
                        'Pobrano status serwera Minecraft.',
                        [
                            { name: 'IP', value: data.ip || ip, inline: true },
                            { name: 'Port', value: String(data.port || 'Brak'), inline: true },
                            { name: 'Wersja', value: data.version || 'Brak', inline: true },
                            { name: 'Online', value: String(data.players?.online ?? 0), inline: true },
                            { name: 'Max graczy', value: String(data.players?.max ?? 0), inline: true },
                            { name: 'MOTD', value: (data.motd?.clean?.join('\n') || 'Brak').slice(0, 1024), inline: false },
                        ],
                    );
                    return interaction.editReply({ embeds: [embed] });
                } catch {
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, 'Wystąpił błąd podczas pobierania statusu serwera Minecraft.')],
                    });
                }
            }

            if (subcommand === 'skróć') {
                await interaction.deferReply();
                let link = interaction.options.getString('link', true).trim();

                if (!/^https?:\/\//i.test(link)) {
                    link = `https://${link}`;
                }

                try {
                    new URL(link);
                } catch {
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, 'Podany link ma nieprawidłowy format.')],
                    });
                }

                try {
                    const shortUrl = await shortenUrl(link);

                    const embed = createSuccessEmbed(
                        bot,
                        'Skracacz Linków',
                        'Link został skrócony.',
                        [
                            { name: 'Oryginał', value: link.slice(0, 1024), inline: false },
                            { name: 'Skrócony', value: shortUrl.slice(0, 1024), inline: false },
                        ],
                    );
                    return interaction.editReply({ embeds: [embed] });
                } catch (error) {
                    console.error('[narzędzia skróć] Błąd skracania linku:', error);
                    return interaction.editReply({
                        embeds: [createErrorEmbed(bot, 'Nie udało się skrócić linku.')],
                    });
                }
            }

            return interaction.reply({
                embeds: [createErrorEmbed(bot, 'Ta subkomenda nie jest jeszcze obsługiwana.')],
                ephemeral: true,
            });
        } catch (error) {
            console.error('[narzędzia] Błąd:', error);
            const responder = interaction.deferred || interaction.replied ? 'editReply' : 'reply';
            return interaction[responder]({
                embeds: [createErrorEmbed(bot, 'Wystąpił błąd podczas wykonywania komendy narzędzia.')],
                ephemeral: true,
            }).catch(() => null);
        }
    },
};
