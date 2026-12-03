const instance = require('../config/instance');
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    InteractionContextType,
    SlashCommandBuilder,
} = require('discord.js');
const db = require('../utils/mysql');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');

const EMOJI_NO = '<:timer:1486065091135799478>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_CONTRIBUTER = '<:contributer:1486065139173294251>';
const EMOJI_ARTIST = '<:7888artist:1486065089403682938>';
const EMOJI_MENTION = '<:mention:1486065115890585671>';
const EMOJI_TIMER = '<:timer:1486065091135799478>';
const STRZALKA = '<a:strzalkaniebienka:1486064312786092163>';

const COOLDOWN_DURATION = 3 * 60 * 60 * 1000;
const DEV_BYPASS_USER_IDS = new Set(
    String(process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
);

const VOTE_COMMAND_DEFAULTS = {
    levelUp: {
        title: '## {{emojiContributor}} Awans na Poziom {{level}}!',
        body: '{{arrow}} Gratulacje, {{userMention}}! Osiągnąłeś nowy poziom: **{{level}}**!\n{{arrow}} Kontynuuj głosowanie, aby zdobywać kolejne poziomy!',
    },
    subcommands: {
        serwer: {
            successTitle: 'Głos na Serwer',
            successDescription:
                'Dziękujemy za oddanie głosu na **{{itemName}}**!\nTwój głos pomaga zwiększyć jego widoczność i wspiera społeczność. Posiada on już **{{updatedVotes}}** głosów.',
            alreadyVoted: 'Już zagłosowałeś na serwer **{{itemName}}**!',
        },
        bot: {
            successTitle: 'Głos na Bota',
            successDescription:
                'Dziękujemy za oddanie głosu na bota **{{itemName}}**!\nTwój głos pomaga zwiększyć jego widoczność i wspiera dewelopera.',
            alreadyVoted: 'Już zagłosowałeś na bota **{{itemName}}**!',
        },
    },
    errors: {
        nonBotMention: {
            title: '## {{emojiNo}} Błąd Walidacji',
            body: '{{arrow}} Wzmianka musi dotyczyć **bota**, a nie zwykłego użytkownika!',
        },
        notFound: {
            title: '## {{emojiNo}} Nie znaleziono w Bazie',
            body: '{{arrow}} Niestety, {{targetLabel}} **nie jest zarejestrowany** w naszej bazie reklam.\n{{arrow}} Upewnij się, że jest on prawidłowo dodany, zanim będziesz mógł na niego głosować.',
        },
        cooldown: {
            title: '## {{emojiNo}} Cooldown Aktywny',
            body: '{{arrow}} {{alreadyVotedMessage}}\n{{arrow}} Możesz zagłosować ponownie <t:{{cooldownEndTimestamp}}:R>.\n{{arrow}} Dziękujemy za cierpliwość!',
        },
        generic: {
            title: '## {{emojiNo}} Wystąpił Błąd',
            body: '{{arrow}} {{userMessage}}\n\n{{arrow}} **ID błędu:** {{errorId}}',
        },
    },
    log: {
        channelId: instance.votesChannelId,
        catalogUrl: `${instance.siteUrl}/catalog`,
        heroImageUrl:
            'https://i.imgur.com/nSx7wIl.png',
        title: '## Nowy głos na {{itemLabelLower}}!\n{{arrow}} **{{itemLabelCapitalized}}:** {{itemName}}\n{{arrow}} Chcesz zagłosować? Wejdź na stronę: [Ptaszunio]({{catalogUrl}})\n',
        body: '{{arrow}} <:booster:1486065134978728152> **ID {{itemLabelGenitive}}:** `{{itemId}}`\n{{arrow}} {{emojiMention}} **Głosujący:** `{{username}}` (`{{userId}}`)\n{{arrow}} {{emojiContributor}} **Łączna Liczba Głosów:** {{updatedVotes}}\n{{arrow}} {{emojiTimer}} **Następny głos możliwy:** <t:{{nextVoteTimestamp}}:R>',
        serverJoinButtonLabel: 'Dołącz do serwera',
        visitItemButtonLabel: 'Odwiedź Stronę {{itemLabelLower}}',
        itemPageUrl: `${instance.siteUrl}/{{itemRoute}}/{{itemId}}`,
    },
    success: {
        heroImageUrl:
            'https://i.imgur.com/nSx7wIl.png',
        title: '## {{successTitle}}',
        body: ' {{successDescription}}{{levelUpNotification}}\n\n{{emojiArtist}} **Typ Głosu:** {{itemTypeCapitalized}}\n{{emojiMention}} **Głosujący:** <@{{userId}}>\n{{emojiContributor}} **Łączna Liczba Głosów:** {{updatedVotes}}\n{{emojiTimer}} **Następny Głos:** Możesz zagłosować ponownie **<t:{{nextVoteTimestamp}}:R>**',
        buttons: {
            homeLabel: 'Odwiedź Stronę Główną',
            homeUrl: `${instance.siteUrl}/`,
            supportLabel: 'Wesprzyj Ptaszunio',
            supportUrl: `${instance.donateUrl}`,
            visitItemLabel: 'Odwiedź Stronę {{itemLabelLower}}',
            itemPageUrl: `${instance.siteUrl}/{{itemRoute}}/{{itemId}}`,
        },
    },
};

const VOTE_EMBED_LAYOUTS = {
    levelUp(bot, textBlock, context = {}) {
        return {
            color: bot.config.mainColor,
            author: {
                name: 'Awans poziomu',
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            },
            title: textBlock.title,
            description: textBlock.body,
        };
    },
    validationError(bot, textBlock) {
        return {
            color: bot.config.errorColor,
            title: textBlock.title,
            description: textBlock.body,
        };
    },
    notFound(bot, textBlock) {
        return {
            color: bot.config.errorColor,
            author: {
                name: 'Głosowanie',
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            },
            description: textBlock.body,
        };
    },
    cooldown(bot, textBlock) {
        return {
            color: bot.config.warningColor,
            title: textBlock.title,
            description: textBlock.body,
        };
    },
    success(bot, textBlock, context = {}) {
        return {
            color: bot.config.mainColor,
            author: {
                name: `Głos oddany na ${context.itemName || 'element'}`,
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
                url: `${instance.siteUrl}/`,
            },
            description: textBlock.body,
            image: textBlock.heroImageUrl || null,
        };
    },
    genericError(bot, textBlock) {
        return {
            color: bot.config.errorColor,
            author: {
                name: 'Wystąpił błąd',
                iconURL: 'https://cdn3.emoji.gg/emojis/184061-swirl.gif',
            },
            description: textBlock.body,
        };
    },
};

function buildTemplateVars(extra = {}) {
    return {
        emojiNo: EMOJI_NO,
        emojiYes: EMOJI_YES,
        emojiContributor: EMOJI_CONTRIBUTER,
        emojiArtist: EMOJI_ARTIST,
        emojiMention: EMOJI_MENTION,
        emojiTimer: EMOJI_TIMER,
        arrow: STRZALKA,
        ...extra,
    };
}

function stripMarkdownHeading(text) {
    return String(text || '')
        .replace(/^#+\s*/u, '')
        .trim();
}

function normalizeEmbedText(text) {
    const normalized = String(text || '').trim();
    return normalized.length > 0 ? normalized : null;
}

function createEmbed(bot, { color, title, description, image = null, thumbnail = null }) {
    const embed = new EmbedBuilder().setColor(color || bot.config.mainColor || '#904ebf');
    const safeTitle = normalizeEmbedText(stripMarkdownHeading(title));
    const safeDescription = normalizeEmbedText(description) || 'Brak treści.';

    if (safeTitle) {
        embed.setTitle(safeTitle);
    }

    embed.setDescription(safeDescription);

    if (image) {
        embed.setImage(image);
    }

    if (thumbnail) {
        embed.setThumbnail(thumbnail);
    }

    return embed;
}

function applyEmbedLayout(bot, layout) {
    const embed = createEmbed(bot, {
        color: layout.color,
        title: layout.title,
        description: layout.description,
        image: layout.image || null,
        thumbnail: layout.thumbnail || null,
    });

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

    return embed;
}

function buildVoteEmbed(bot, variant, textBlock, context = {}) {
    const layoutBuilder = VOTE_EMBED_LAYOUTS[variant];
    if (!layoutBuilder) {
        throw new Error(`Nieznany layout embeda: ${variant}`);
    }

    return applyEmbedLayout(bot, layoutBuilder(bot, textBlock, context));
}

function renderMessage(template, vars) {
    return formatMessageTree(template, buildTemplateVars(vars));
}

async function replyWithEmbed(interaction, embed, components = []) {
    return interaction.editReply({
        embeds: [embed],
        components,
    });
}

function getVoteMessages(bot) {
    return getCommandMessages(bot, 'głosuj', VOTE_COMMAND_DEFAULTS);
}

async function getUserExp(userId) {
    const data = await db.prepare('SELECT level, exp FROM user_levels WHERE userId = ?').get(userId);
    return data || { level: 0, exp: 0 };
}

async function addExp(userId, amount, botInstance, messages) {
    let { level, exp } = await getUserExp(userId);
    exp += amount;

    let levelUpMessage = '';
    let hasLeveledUp = false;

    while (true) {
        const nextLevelDef = botInstance.config.levels.find((l) => l.level === level + 1);
        if (nextLevelDef && exp >= nextLevelDef.exp_required) {
            level++;
            hasLeveledUp = true;
        } else {
            break;
        }
    }

    await db.execute(
        'INSERT INTO user_levels (userId, level, exp) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE level = VALUES(level), exp = VALUES(exp)',
        [userId, level, exp],
    );

    try {
        const { checkAndAwardQuestBadges } = require('../utils/badges');
        await checkAndAwardQuestBadges(userId, 'level', level);
    } catch (badgeError) {
        console.error('[BADGE] Error checking level badges:', badgeError);
    }

    if (hasLeveledUp) {
        levelUpMessage = `\n\n**GRATULACJE! Awansowałeś na POZIOM ${level}!**`;
        try {
            const user = await botInstance.users.fetch(userId);
            if (user) {
                const levelUpText = renderMessage(messages.levelUp, {
                    level,
                    userMention: user.toString(),
                });

                const levelUpEmbed = buildVoteEmbed(
                    botInstance,
                    'levelUp',
                    levelUpText,
                    { userTag: user.tag },
                );

                await user
                    .send({
                        embeds: [levelUpEmbed],
                    })
                    .catch((e) => console.warn(`Nie można wysłać DM o awansie do ${user.tag}: ${e.message}`));
            }
        } catch (e) {
            console.error(`Błąd przy wysyłaniu DM o awansie dla ${userId}:`, e);
        }
    }

    return levelUpMessage;
}

module.exports = {
    usage: '/głosuj',
    examples: ['/głosuj'],
    detailedDescription: 'Pozwala oddać głos na serwer i zdobyć nagrody.',
    data: new SlashCommandBuilder()
        .setName('głosuj')
        .setDescription('Zagłosuj na serwer lub bota, aby pomóc mu w rankingu!')
        .setContexts(InteractionContextType.Guild)
        .setDMPermission(false)
        .addSubcommand((subcommand) =>
            subcommand.setName('serwer').setDescription('Oddaj głos na aktualny serwer Discord.'),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('bot')
                .setDescription('Oddaj głos na konkretnego bota Discord.')
                .addUserOption((option) =>
                    option
                        .setName('bot')
                        .setDescription('Wzmianka bota, na którego chcesz zagłosować.')
                        .setRequired(true),
                ),
        ),

    async run(interaction, bot) {
        await interaction.deferReply();

        const messages = getVoteMessages(bot);
        const subcommand = interaction.options.getSubcommand();
        const userId = interaction.user.id;
        const guildId = interaction.guild.id;
        const bypassCooldown = DEV_BYPASS_USER_IDS.has(userId);

        let itemId;
        let itemType;
        let itemNameForMessage = '';
        let adTable = '';
        let idColumn = '';
        let adCheckStatement;
        let successMessageTemplate = null;
        let alreadyVotedMessage = '';

        if (subcommand === 'serwer') {
            itemId = guildId;
            itemType = 'serwer';
            itemNameForMessage = interaction.guild.name;
            adTable = 'ads';
            idColumn = 'id';
            adCheckStatement = (id) =>
                db.queryOne(`SELECT id, total_votes FROM ${adTable} WHERE ${idColumn} = ? AND category = 'serwery'`, [
                    id,
                ]);

            successMessageTemplate = messages.subcommands.serwer;
            const serverMessages = renderMessage(messages.subcommands.serwer, { itemName: itemNameForMessage });
            alreadyVotedMessage = serverMessages.alreadyVoted;
        } else if (subcommand === 'bot') {
            const mentionedBot = interaction.options.getUser('bot');

            if (!mentionedBot.bot) {
                const validationText = renderMessage(messages.errors.nonBotMention);
                const errorEmbed = buildVoteEmbed(
                    bot,
                    'validationError',
                    validationText,
                );

                return replyWithEmbed(interaction, errorEmbed);
            }

            itemId = mentionedBot.id;
            itemType = 'bot';
            itemNameForMessage = mentionedBot.username;
            adTable = 'ads_bot';
            idColumn = 'clientId';
            adCheckStatement = (id) =>
                db.queryOne(`SELECT clientId, total_votes FROM ${adTable} WHERE ${idColumn} = ?`, [id]);

            successMessageTemplate = messages.subcommands.bot;
            const botMessages = renderMessage(messages.subcommands.bot, { itemName: itemNameForMessage });
            alreadyVotedMessage = botMessages.alreadyVoted;
        }

        const existingAd = await adCheckStatement(itemId);

        if (!existingAd) {
            const notFoundText = renderMessage(messages.errors.notFound, {
                targetLabel: itemType === 'serwer' ? 'ten serwer' : 'ten bot',
            });
            const notFoundEmbed = buildVoteEmbed(
                bot,
                'notFound',
                notFoundText,
            );

            return replyWithEmbed(interaction, notFoundEmbed);
        }

        const currentTime = Date.now();
        const lastVote = bypassCooldown
            ? null
            : await db.queryOne(
                  'SELECT lastVoted FROM user_votes_cooldown WHERE userId = ? AND itemId = ? AND type = ?',
                  [userId, itemId, itemType],
              );

        if (lastVote && currentTime - lastVote.lastVoted < COOLDOWN_DURATION) {
            const cooldownEndTime = lastVote.lastVoted + COOLDOWN_DURATION;
            const cooldownEndTimestamp = Math.floor(cooldownEndTime / 1000);
            const cooldownText = renderMessage(messages.errors.cooldown, {
                alreadyVotedMessage,
                cooldownEndTimestamp,
            });
            const cooldownEmbed = buildVoteEmbed(
                bot,
                'cooldown',
                cooldownText,
            );

            return replyWithEmbed(interaction, cooldownEmbed);
        }

        try {
            await db.execute(
                `UPDATE ${adTable} SET total_votes = total_votes + 1, last_voted_timestamp = ? WHERE ${idColumn} = ?`,
                [currentTime, itemId],
            );
            if (!bypassCooldown) {
                await db.execute(
                    'INSERT INTO user_votes_cooldown (userId, itemId, type, lastVoted) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE lastVoted = VALUES(lastVoted)',
                    [userId, itemId, itemType, currentTime],
                );
            }
            await db.execute(
                'INSERT INTO user_votes (user_id, vote_type, target_id, voted_at) VALUES (?, ?, ?, ?)',
                [userId, itemType, itemId, new Date(currentTime)],
            );

            const row = await db.queryOne(`SELECT total_votes FROM ${adTable} WHERE ${idColumn} = ?`, [itemId]);
            const updatedVotes = row?.total_votes ?? 0;
            const nextVoteTime = currentTime + COOLDOWN_DURATION;
            const nextVoteTimestamp = Math.floor(nextVoteTime / 1000);

            const expGained = bot.config.expPerVote || 100;
            const levelUpNotification = await addExp(userId, expGained, bot, messages);

            try {
                const { checkAndAwardQuestBadges } = require('../utils/badges');
                const voteCountRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM user_votes_cooldown WHERE userId = ?',
                    [userId],
                );
                const totalUserVotes = voteCountRow?.count ?? 0;
                await checkAndAwardQuestBadges(userId, 'voting', totalUserVotes);
            } catch (badgeError) {
                console.error('[BADGE] Error checking voting badges in command:', badgeError);
            }

            const itemLabelLower = itemType === 'serwer' ? 'serwer' : 'bota';
            const itemLabelCapitalized = itemType === 'serwer' ? 'Serwer' : 'Bot';
            const itemLabelGenitive = itemType === 'serwer' ? 'Serwera' : 'Bota';
            const itemRoute = itemType === 'serwer' ? 'server' : 'bot';
            const successMessage = renderMessage(successMessageTemplate, {
                itemName: itemNameForMessage,
                updatedVotes,
            });
            const commonVars = buildTemplateVars({
                itemId,
                itemName: itemNameForMessage,
                itemLabelLower,
                itemLabelCapitalized,
                itemLabelGenitive,
                itemRoute,
                updatedVotes,
                userId,
                username: interaction.user.username,
                nextVoteTimestamp,
                successTitle: successMessage.successTitle,
                successDescription: successMessage.successDescription,
                levelUpNotification,
                itemTypeCapitalized: itemType.charAt(0).toUpperCase() + itemType.slice(1),
                catalogUrl: messages.log.catalogUrl,
            });

            const successText = renderMessage(messages.success, commonVars);
            const successEmbed = buildVoteEmbed(
                bot,
                'success',
                successText,
                {
                    itemId,
                    itemName: itemNameForMessage,
                    username: interaction.user.username,
                    authorIconURL:
                        itemType === 'serwer'
                            ? interaction.guild?.iconURL?.() || bot.user?.displayAvatarURL?.()
                            : interaction.options.getUser('bot')?.displayAvatarURL?.() || bot.user?.displayAvatarURL?.(),
                    authorUrl: `${instance.siteUrl}/${itemRoute}/${itemId}`,
                },
            );

            await replyWithEmbed(interaction, successEmbed);
        } catch (error) {
            await bot.logger.error(
                `Błąd podczas głosowania na ${itemType} ${itemId} przez ${userId}`,
                `Użytkownik: ${interaction.user.tag} (${userId})`,
                `Typ głosu: ${itemType}`,
                `ID przedmiotu: ${itemId}`,
                `Błąd: ${error.message}`,
                `Stack: ${error.stack}`,
            );

            const errorResponse = await bot.errorHandler.handleError('CMD_EXECUTION_FAILED', {
                command: 'głosuj',
                user: interaction.user.tag,
                guild: interaction.guild?.name || 'DM',
                itemType,
                itemId,
                error: error.message,
                stack: error.stack,
            });

            const errorText = renderMessage(messages.errors.generic, {
                userMessage: errorResponse.userMessage,
                errorId: errorResponse.id,
            });
            const errorEmbed = buildVoteEmbed(
                bot,
                'genericError',
                errorText,
            );

            return replyWithEmbed(interaction, errorEmbed);
        }
    },
};
