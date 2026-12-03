const instance = require('../config/instance');
const fs = require('fs');
const path = require('path');
const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
} = require('discord.js');
const { collectShardStats } = require('../utils/sharding');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');

const EMOJI_INFO = '<:information:1486065140880248903>';
const EMOJI_LINE = '<:forwardslash:1486065105140449402>';
const EMOJI_ARROW = '<a:strzalkaniebienka:1486064312786092163>';

const CATEGORY_EMOJIS = {
    konto: '<:osobaplusik:1498032822886076507>',
    odznaki: '<:gwiazda:1498033844152963132>',
    __root__: '<a:linie:1498032828149928036>',
    '4fun': '<:kicia:1498032829584642048>',
    nsfw: '<:18plus:1498033856832606278>',
    moderacja: '<:kdka:1498032826749288529>',
    muzyka: '<a:muzyka:1498032824199020594>',
    ustaw: '<:statystyka:1498032820604375110>',
    bot: '<:paw:1498033393777250536>',
};

const NAV_EMOJIS = {
    first: '<:szybkastrzala:1496117311428493473>',
    prev: '<a:lewastrzala:1496117942566391948>',
    stop: '<:czacha:1496117815449620530>',
    next: '<a:prawastrzala:1496117387945185474>',
    last: '<:szybkastrzala2:1496117345024868452>',
};

const MAIN_HELP_CATEGORY_KEYS = ['konto', 'odznaki', 'ustaw', 'bot', 'moderacja', 'muzyka'];
const EXTRA_HELP_CATEGORY_KEYS = ['__root__', '4fun', 'nsfw'];

const DEFAULTS = {
    footerButtons: {
        panel: 'Panel',
        support: 'Wsparcie',
        docs: 'Dokumentacja',
        invite: 'Dodaj bota',
    },
    categories: {
        home: 'Start',
        homeDescription: 'Ekran startowy',
        commandsDescription: 'Lista komend',
        emptyCategories: '_Brak kategorii do wyświetlenia_',
        emptyCommands: '_Brak komend do wyświetlenia_',
        unknown: 'Inne',
    },
    home: {
        title: '## {{infoEmoji}} Pomoc • {{botName}}',
        stats:
            '{{arrowEmoji}} **Komendy:** `{{totalCommands}}`\n' +
            '{{arrowEmoji}} **Serwery:** `{{servers}}`\n' +
            '{{arrowEmoji}} **Użytkownicy:** `{{users}}`',
        categoriesTitle: '### Kategorie',
    },
    category: {
        title: '## {{infoEmoji}} Pomoc • {{categoryLabel}}',
        page: '{{arrowEmoji}} Strona `{{page}}` z `{{totalPages}}`',
        line: '{{lineEmoji}} **{{mention}}** — {{description}}',
        noDescription: 'Brak opisu',
    },
    details: {
        title: '## {{infoEmoji}} Szczegóły komendy',
        command: '{{arrowEmoji}} **Komenda:** {{mention}}',
        usage: '{{arrowEmoji}} **Użycie:** `/{{path}}`',
        description: '{{lineEmoji}} **Opis:** {{description}}',
        argsTitle: '### Argumenty',
        argLine: '- `{{name}}`{{requiredText}} — {{description}}',
        required: ' *(wymagane)*',
        noDescription: 'Brak opisu',
    },
    search: {
        notFoundTitle: '## Nie znaleziono komendy',
        notFoundBody:
            'Nie udało się znaleźć komendy na podstawie: `{{query}}`.\n' +
            'Spróbuj np. `/pomoc moderacja` albo `/pomoc bot info`.',
    },
    menu: {
        placeholder: '{{botName}} • Pomoc',
        interactionError: 'Wystąpił błąd podczas obsługi menu pomocy.',
    },
};

const HELP_EMBED_LAYOUTS = {
    home(bot, text, context = {}) {
        return {
            color: context.accentColor,
            author: {
                name: stripHeading(text.title),
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
                url: `${instance.siteUrl}/`,
            },
            description: text.description,
            fields: text.fields || [],
            image: bot.config.embedImage,
        };
    },
    category(bot, text, context = {}) {
        return {
            color: context.accentColor,
            author: {
                name: stripHeading(text.title),
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
                url: `${instance.siteUrl}/`,
            },
            description: text.description,
            image: bot.config.embedImage,
        };
    },
    details(bot, text, context = {}) {
        return {
            color: context.accentColor,
            author: {
                name: stripHeading(text.title),
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
                url: `${instance.siteUrl}/`,
            },
            description: text.description,
            fields: text.fields || [],
            image: bot.config.embedImage,
        };
    },
    notFound(bot, text, context = {}) {
        return {
            color: parseHexColor(bot.config.errorColor || '#ED4245', 0xed4245),
            author: {
                name: stripHeading(text.title),
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
                url: `${instance.siteUrl}/`,
            },
            description: text.description,
            image: bot.config.embedImage,
        };
    },
};

function clamp(text, maxLen) {
    if (typeof text !== 'string') return '';
    if (text.length <= maxLen) return text;
    return `${text.slice(0, Math.max(0, maxLen - 1))}…`;
}

function formatCategoryLabel(name) {
    const raw = String(name || '').trim();
    if (!raw) return DEFAULTS.categories.unknown;
    return raw
        .split('-')
        .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
        .join(' ')
        .trim();
}

function parseHexColor(value, fallback = 0x5865f2) {
    const raw = String(value || '').trim();
    const match = raw.match(/^#?([0-9a-f]{6})$/i);
    if (!match) return fallback;
    return parseInt(match[1], 16);
}

function normalizeEmojiForOption(emoji) {
    if (!emoji) return undefined;
    if (typeof emoji === 'string') {
        const match = emoji.match(/^<a?:\w+:(\d+)>$/);
        if (match) return { id: match[1] };
        return { name: emoji };
    }
    return emoji;
}

function formatCategoryEntry(category) {
    if (!category) return null;

    const emoji =
        CATEGORY_EMOJIS[String(category.key || '').toLowerCase()] ||
        CATEGORY_EMOJIS[category.key] ||
        EMOJI_LINE;

    return `${emoji} **${category.label}**`;
}

function stripHeading(text) {
    return String(text || '')
        .replace(/^#+\s*/u, '')
        .trim();
}

function applyHelpEmbedLayout(bot, layout) {
    const embed = new EmbedBuilder()
        .setColor(layout.color)
        .setDescription(layout.description || 'Brak treści.');

    const safeTitle = stripHeading(layout.title);
    if (safeTitle) {
        embed.setTitle(safeTitle);
    }

    if (layout.image) {
        embed.setImage(layout.image);
    }

    if (layout.thumbnail) {
        embed.setThumbnail(layout.thumbnail);
    }

    if (layout.author?.name) {
        const author = { name: layout.author.name };
        if (layout.author.iconURL) author.iconURL = layout.author.iconURL;
        if (layout.author.url) author.url = layout.author.url;
        embed.setAuthor(author);
    }

    if (layout.footer?.text) {
        const footer = { text: layout.footer.text };
        if (layout.footer.iconURL) footer.iconURL = layout.footer.iconURL;
        embed.setFooter(footer);
    }

    for (const field of layout.fields || []) {
        if (!field?.name || !field?.value) continue;
        embed.addFields({ name: field.name, value: field.value, inline: Boolean(field.inline) });
    }

    return embed;
}

function buildHelpEmbed(bot, variant, text, context = {}) {
    const layoutBuilder = HELP_EMBED_LAYOUTS[variant];
    if (!layoutBuilder) {
        throw new Error(`Nieznany layout pomocy: ${variant}`);
    }

    return applyHelpEmbedLayout(bot, layoutBuilder(bot, text, context));
}

function buildFooterButtons(bot) {
    const messages = getCommandMessages(bot, 'pomoc', DEFAULTS);
    const inviteUrl = `https://discord.com/api/oauth2/authorize?client_id=${bot.user.id}&permissions=8&scope=bot%20applications.commands`;
    const dashboardUrl = `${instance.siteUrl}/dashboard`;
    const supportUrl = `${instance.supportUrl}`;
    const docsUrl = `${instance.docsUrl}`;

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(messages.footerButtons.panel).setURL(dashboardUrl),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(messages.footerButtons.support).setURL(supportUrl),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(messages.footerButtons.docs).setURL(docsUrl),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(messages.footerButtons.invite).setURL(inviteUrl),
    );
}

async function fetchApplicationCommands(bot) {
    try {
        const commands = await bot.application.commands.fetch();
        return new Map(Array.from(commands.values()).map((cmd) => [cmd.name, cmd]));
    } catch {
        return new Map();
    }
}

function flattenCommandJson(commandJson, commandId) {
    const base = String(commandJson?.name || '').trim();
    if (!base) return [];

    const id = commandId || '0';
    const mentionFor = (pathStr) => `</${pathStr}:${id}>`;
    const topDescription = commandJson?.description || 'Brak opisu';

    const options = Array.isArray(commandJson?.options) ? commandJson.options : [];
    if (options.length === 0) {
        return [{ mention: mentionFor(base), description: topDescription, path: base }];
    }

    const items = [];

    for (const opt of options) {
        if (!opt || typeof opt !== 'object') continue;

        if (opt.type === 1) {
            const pathStr = `${base} ${opt.name}`;
            items.push({
                mention: mentionFor(pathStr),
                description: opt.description || topDescription,
                path: pathStr,
            });
            continue;
        }

        if (opt.type === 2 && Array.isArray(opt.options)) {
            for (const sub of opt.options) {
                if (!sub || typeof sub !== 'object') continue;
                if (sub.type !== 1) continue;
                const pathStr = `${base} ${opt.name} ${sub.name}`;
                items.push({
                    mention: mentionFor(pathStr),
                    description: sub.description || opt.description || topDescription,
                    path: pathStr,
                });
            }
        }
    }

    if (items.length === 0) {
        return [{ mention: mentionFor(base), description: topDescription, path: base }];
    }

    items.sort((a, b) => a.path.localeCompare(b.path, 'pl'));
    return items;
}

function resolveCommandTarget(appCommands, query) {
    const raw = String(query || '').trim();
    if (!raw) return null;

    const cleaned = raw.replace(/^\/+/, '').replace(/\s+/g, ' ').trim();
    const parts = cleaned.split(' ').filter(Boolean);
    if (parts.length === 0) return null;

    const root = parts[0];
    const cmd = appCommands.get(root);
    if (!cmd) return null;

    const json = cmd.toJSON?.() || null;
    if (!json) return { cmd, json: null, path: root, id: cmd.id };

    if (parts.length === 1) return { cmd, json, path: root, id: cmd.id };

    const options = Array.isArray(json.options) ? json.options : [];
    const second = parts[1];
    const third = parts[2];

    const direct = options.find((opt) => opt?.type === 1 && opt.name === second);
    if (direct) {
        const pathStr = `${root} ${direct.name}`;
        return { cmd, json, path: pathStr, id: cmd.id, picked: direct };
    }

    const group = options.find((opt) => opt?.type === 2 && opt.name === second);
    if (group && third && Array.isArray(group.options)) {
        const sub = group.options.find((opt) => opt?.type === 1 && opt.name === third);
        if (sub) {
            const pathStr = `${root} ${group.name} ${sub.name}`;
            return { cmd, json, path: pathStr, id: cmd.id, picked: sub, pickedGroup: group };
        }
        const pathStr = `${root} ${group.name}`;
        return { cmd, json, path: pathStr, id: cmd.id, picked: group };
    }

    return { cmd, json, path: root, id: cmd.id };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('pomoc')
        .setDescription('Wyświetla interaktywną listę komend Ptaszunio.')
        .addStringOption((option) =>
            option
                .setName('komenda')
                .setDescription("Szukana komenda, np. 'moderacja' lub 'bot info'.")
                .setRequired(false),
        ),

    usage: '/pomoc [komenda]',
    examples: ['/pomoc', '/pomoc poziom'],
    detailedDescription: 'Interaktywne menu pomocy z kategoriami, stronami oraz szybkim wyszukiwaniem komendy.',

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'pomoc', DEFAULTS);
        await interaction.deferReply();
        const totalMembers = bot.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0) || 0;

        const botName = String(bot.config?.name || bot.user?.username || 'Ptaszunio');
        const accentColor = parseHexColor(bot.config.mainColor || '#5865f2', 0x5865f2);
        const appCommands = await fetchApplicationCommands(bot);

        const hiddenCategories = new Set(['devtools', 'zarządzaj-reklamą', 'zarzadzaj-reklama', 'builders']);
        const commandsDir = __dirname;
        const entries = fs.readdirSync(commandsDir, { withFileTypes: true });

        const extraRootCategories = ['moderacja', 'muzyka'];
        const categoryExtraCommands = {
            '4fun': ['reakcja'],
        };
        const movedFromRoot = new Set([
            ...extraRootCategories,
            ...Object.values(categoryExtraCommands).flat(),
        ]);

        const rootCommandNames = entries
            .filter((ent) => ent.isFile() && ent.name.endsWith('.js') && !ent.name.startsWith('_.') && !ent.name.startsWith('--'))
            .map((ent) => path.basename(ent.name, '.js'))
            .filter((name) => !movedFromRoot.has(name))
            .sort((a, b) => a.localeCompare(b, 'pl'));

        const folderNames = entries
            .filter((ent) => ent.isDirectory() && !ent.name.startsWith('--') && !hiddenCategories.has(ent.name.toLowerCase()))
            .map((ent) => ent.name)
            .sort((a, b) => a.localeCompare(b, 'pl'));

        const labelOverrides = {
            '4fun': '4FUN',
            konto: 'Konto',
            odznaki: 'Odznaki',
            ustaw: 'Ustaw',
            bot: 'Bot',
            moderacja: 'Moderacja',
            muzyka: 'Muzyka',
            nsfw: 'NSFW',
            __root__: 'Inne',
        };

        const availableCategoryKeys = [
            '__root__',
            ...folderNames,
            ...extraRootCategories.filter((key) => entries.some((ent) => ent.isFile() && ent.name === `${key}.js`)),
        ].map((k) => String(k));

        const preferredOrder = ['konto', 'odznaki', '__root__', '4fun', 'nsfw', 'ustaw', 'bot', 'moderacja', 'muzyka'];
        const orderedKeys = [
            ...preferredOrder.filter((k) => availableCategoryKeys.includes(k)),
            ...availableCategoryKeys.filter((k) => !preferredOrder.includes(k)).sort((a, b) => a.localeCompare(b, 'pl')),
        ];

        const categories = [{ key: 'home', label: messages.categories.home }]
            .concat(
                orderedKeys.map((key) => ({
                    key,
                    label: labelOverrides[String(key || '').toLowerCase()] || formatCategoryLabel(key),
                })),
            )
            .slice(0, 25);

        const selectOptions = categories.map((cat) => ({
            label: cat.label,
            value: cat.key,
            description: cat.key === 'home' ? messages.categories.homeDescription : messages.categories.commandsDescription,
            emoji: normalizeEmojiForOption(
                CATEGORY_EMOJIS[String(cat.key || '').toLowerCase()] ||
                    CATEGORY_EMOJIS[cat.key] ||
                    undefined,
            ),
        }));

        const buildHelpSelect = (disabled = false) =>
            new StringSelectMenuBuilder()
                .setCustomId('pt_help_category')
                .setPlaceholder(formatMessageTree(messages.menu.placeholder, { botName }))
                .setDisabled(disabled)
                .addOptions(selectOptions);

        const buildHomeView = async ({ disabled = false } = {}) => {
            let shardStats = null;
            try {
                shardStats = await collectShardStats(bot);
            } catch {
                shardStats = null;
            }

            const servers = shardStats?.guildCount ?? bot.guilds?.cache?.size ?? 0;
            const users = shardStats?.userCount ?? bot.users?.cache?.size ?? 0;

            const totalCommands = Array.from(appCommands.values()).length;
            const visibleCategories = categories.filter((c) => c.key !== 'home');
            const mainCategoryLines = visibleCategories
                .filter((category) => MAIN_HELP_CATEGORY_KEYS.includes(category.key))
                .map(formatCategoryEntry)
                .filter(Boolean);
            const extraCategoryLines = visibleCategories
                .filter(
                    (category) =>
                        EXTRA_HELP_CATEGORY_KEYS.includes(category.key) ||
                        (!MAIN_HELP_CATEGORY_KEYS.includes(category.key) &&
                            !EXTRA_HELP_CATEGORY_KEYS.includes(category.key)),
                )
                .map(formatCategoryEntry)
                .filter(Boolean);

            const statsText = formatMessageTree(messages.home.stats, {
                arrowEmoji: EMOJI_ARROW,
                totalCommands,
                servers,
                users,
                totalMembers,
            });

            const homeText = {
                title: formatMessageTree(messages.home.title, { infoEmoji: EMOJI_INFO, botName }),
                description: statsText,
                fields: [
                    {
                        name: '___Główne___',
                        value: mainCategoryLines.join('\n') || messages.categories.emptyCategories,
                        inline: true,
                    },
                    {
                        name: '___Extra___',
                        value: extraCategoryLines.join('\n') || messages.categories.emptyCategories,
                        inline: true,
                    },
                ],
            };
            const embed = buildHelpEmbed(bot, 'home', homeText, {
                accentColor,
            });

            return {
                embeds: [embed],
                components: [
                    new ActionRowBuilder().addComponents(buildHelpSelect(disabled)),
                    buildFooterButtons(bot),
                ],
            };
        };

        const pageSize = 10;

        const commandItemsByCategory = new Map();
        const getItemsForCategory = (categoryKey) => {
            if (commandItemsByCategory.has(categoryKey)) return commandItemsByCategory.get(categoryKey);

            let items = [];

            if (categoryKey === '__root__') {
                for (const name of rootCommandNames) {
                    const cmd = appCommands.get(name);
                    if (!cmd) continue;
                    const json = cmd.toJSON?.();
                    const flattened = flattenCommandJson(json, cmd.id);
                    items.push(...flattened);
                }
            } else if (categoryKey && categoryKey !== 'home') {
                const cmd = appCommands.get(categoryKey);
                if (cmd) {
                    const json = cmd.toJSON?.();
                    items = flattenCommandJson(json, cmd.id);
                }

                const extras = categoryExtraCommands[String(categoryKey || '').toLowerCase()] || [];
                for (const extraName of extras) {
                    const extra = appCommands.get(extraName);
                    if (!extra) continue;
                    const json = extra.toJSON?.();
                    items.push(...flattenCommandJson(json, extra.id));
                }
            }

            items.sort((a, b) => a.path.localeCompare(b.path, 'pl'));
            commandItemsByCategory.set(categoryKey, items);
            return items;
        };

        const buildCategoryView = (categoryKey, page, { disabled = false } = {}) => {
            const categoryLabel =
                categories.find((c) => c.key === categoryKey)?.label || formatCategoryLabel(categoryKey);

            const allItems = getItemsForCategory(categoryKey);
            const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
            const currentPage = Math.min(Math.max(0, page), totalPages - 1);
            const start = currentPage * pageSize;
            const visible = allItems.slice(start, start + pageSize);

            const list = visible.length
                ? visible
                      .map((it) =>
                          formatMessageTree(messages.category.line, {
                              lineEmoji: EMOJI_LINE,
                              mention: it.mention,
                              description: clamp(it.description || messages.category.noDescription, 250),
                          }),
                      )
                      .join('\n')
                : messages.categories.emptyCommands;

            const navRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`pt_help_page:first:${categoryKey}`)
                    .setEmoji(NAV_EMOJIS.first)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(disabled || currentPage === 0),
                new ButtonBuilder()
                    .setCustomId(`pt_help_page:prev:${categoryKey}`)
                    .setEmoji(NAV_EMOJIS.prev)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(disabled || currentPage === 0),
                new ButtonBuilder()
                    .setCustomId('pt_help_stop')
                    .setEmoji(NAV_EMOJIS.stop)
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(disabled),
                new ButtonBuilder()
                    .setCustomId(`pt_help_page:next:${categoryKey}`)
                    .setEmoji(NAV_EMOJIS.next)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(disabled || currentPage >= totalPages - 1),
                new ButtonBuilder()
                    .setCustomId(`pt_help_page:last:${categoryKey}`)
                    .setEmoji(NAV_EMOJIS.last)
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(disabled || currentPage >= totalPages - 1),
            );

            const categoryText = {
                title: formatMessageTree(messages.category.title, {
                    infoEmoji: EMOJI_INFO,
                    categoryLabel,
                }),
                description:
                    `${formatMessageTree(messages.category.page, {
                        arrowEmoji: EMOJI_ARROW,
                        page: currentPage + 1,
                        totalPages,
                    })}\n\n${list}`,
            };
            const embed = buildHelpEmbed(bot, 'category', categoryText, {
                accentColor,
            });

            return {
                view: {
                    embeds: [embed],
                    components: [navRow, new ActionRowBuilder().addComponents(buildHelpSelect(disabled)), buildFooterButtons(bot)],
                },
                currentPage,
                totalPages,
            };
        };

        const buildCommandDetailsView = (query) => {
            const resolved = resolveCommandTarget(appCommands, query);
            if (!resolved) {
                const notFoundText = {
                    title: messages.search.notFoundTitle,
                    description: formatMessageTree(messages.search.notFoundBody, {
                        query: String(query || '').trim(),
                    }),
                };
                const embed = buildHelpEmbed(bot, 'notFound', notFoundText, {
                    accentColor,
                });

                return {
                    embeds: [embed],
                    components: [new ActionRowBuilder().addComponents(buildHelpSelect(false)), buildFooterButtons(bot)],
                };
            }

            const mention = `</${resolved.path}:${resolved.id || '0'}>`;
            const picked = resolved.picked;
            const description =
                picked?.description ||
                resolved.json?.description ||
                resolved.cmd?.description ||
                messages.details.noDescription;

            const args =
                picked && Array.isArray(picked.options)
                    ? picked.options
                          .filter((opt) => opt && typeof opt === 'object' && ![1, 2].includes(opt.type))
                          .slice(0, 8)
                          .map((opt) =>
                              formatMessageTree(messages.details.argLine, {
                                  name: opt.name,
                                  requiredText: opt.required ? messages.details.required : '',
                                  description: clamp(opt.description || messages.details.noDescription, 120),
                              }),
                          )
                          .join('\n')
                    : '';

            const detailsText = {
                title: formatMessageTree(messages.details.title, { infoEmoji: EMOJI_INFO }),
                description:
                    `${formatMessageTree(messages.details.command, { arrowEmoji: EMOJI_ARROW, mention })}\n` +
                    `${formatMessageTree(messages.details.usage, { arrowEmoji: EMOJI_ARROW, path: resolved.path })}\n\n` +
                    `${formatMessageTree(messages.details.description, {
                        lineEmoji: EMOJI_LINE,
                        description: clamp(description, 400),
                    })}`,
                fields: args
                    ? [{ name: stripHeading(messages.details.argsTitle), value: args, inline: false }]
                    : [],
            };
            const embed = buildHelpEmbed(bot, 'details', detailsText, {
                accentColor,
            });

            return {
                embeds: [embed],
                components: [new ActionRowBuilder().addComponents(buildHelpSelect(false)), buildFooterButtons(bot)],
            };
        };

        const query = interaction.options.getString('komenda');

        const homeView = await buildHomeView();
        let currentCategory = 'home';
        let currentPage = 0;

        if (query) {
            currentCategory = 'home';
            await interaction.editReply({
                ...buildCommandDetailsView(query),
            });
        } else {
            await interaction.editReply({
                ...homeView,
            });
        }

        const message = await interaction.fetchReply().catch(() => null);
        if (!message || !interaction.channel) return;

        const collector = interaction.channel.createMessageComponentCollector({
            time: 600_000,
            filter: (i) =>
                i.message?.id === message.id &&
                i.user?.id === interaction.user.id &&
                (i.customId === 'pt_help_category' ||
                    i.customId === 'pt_help_stop' ||
                    i.customId.startsWith('pt_help_page:')),
        });

        collector.on('collect', async (i) => {
            try {
                if (i.isStringSelectMenu() && i.customId === 'pt_help_category') {
                    const selected = i.values?.[0] || 'home';
                    currentCategory = selected;
                    currentPage = 0;

                    if (selected === 'home') {
                        const nextHomeView = await buildHomeView();
                        await i.update(nextHomeView);
                        return;
                    }

                    const { view } = buildCategoryView(selected, 0);
                    await i.update(view);
                    return;
                }

                if (i.isButton() && i.customId === 'pt_help_stop') {
                    await i.deferUpdate().catch(() => null);
                    await i.message.delete().catch(() => null);
                    collector.stop('stopped');
                    return;
                }

                if (i.isButton() && i.customId.startsWith('pt_help_page:')) {
                    const [, action, categoryKey] = i.customId.split(':');
                    const key = categoryKey || currentCategory;
                    const allItems = getItemsForCategory(key);
                    const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));

                    if (action === 'first') currentPage = 0;
                    else if (action === 'prev') currentPage = Math.max(0, currentPage - 1);
                    else if (action === 'next') currentPage = Math.min(totalPages - 1, currentPage + 1);
                    else if (action === 'last') currentPage = totalPages - 1;

                    currentCategory = key;
                    const { view } = buildCategoryView(key, currentPage);
                    await i.update(view);
                }
            } catch (error) {
                if (error?.code === 10062 || error?.code === 40060) {
                    return;
                }

                console.error('Błąd w collectorze /pomoc:', error);
                if (!i.replied && !i.deferred) {
                    await i.reply({
                        flags: ['Ephemeral'],
                        content: messages.menu.interactionError,
                    }).catch(() => null);
                }
            }
        });

        collector.on('end', async () => {
            try {
                const endView =
                    currentCategory === 'home'
                        ? await buildHomeView({ disabled: true })
                        : buildCategoryView(currentCategory, currentPage, { disabled: true }).view;

                await interaction.editReply(endView).catch(() => null);
            } catch {
            }
        });
    },
};
