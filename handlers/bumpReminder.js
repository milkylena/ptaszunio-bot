const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    MediaGalleryBuilder,
    ActionRowBuilder,
} = require('discord.js');
const db = require('../utils/mysql');
const { buildCompV2Components } = require('../utils/compv2syntax.js');
const { botBumpData } = require('../utils/bumpRuntime');
const bumpTimers = new Map();

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';

function getGuildLabel(bot, guildId) {
    const guild = bot?.guilds?.cache?.get?.(guildId);
    return guild?.name || String(guildId || 'Nieznany serwer');
}

function getUserLabel(bot, userId, resolvedUser = null) {
    const user = resolvedUser || bot?.users?.cache?.get?.(userId) || null;
    return user?.username || user?.tag || String(userId || 'Nieznany');
}

async function reminderStart(bot, message) {
    const guildHasPremium = !!(await db
        .prepare(
            'SELECT guildId FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
        )
        .get(message.guildId, Date.now()));

    const arr = Object.entries(botBumpData);
    for (const [botSaveID, botData] of arr) {
        let isBump = false;
        let userId = message.author.id;

        if (botSaveID === 'disboard') {
            const embed = message.embeds[0];
            isBump =
                embed &&
                (embed.data?.description?.includes('Podbito serwer!') ||
                    embed.description?.includes('Podbito serwer!'));
        }
        else if (botSaveID === 'ptaszunio') {
            const hasVoteConfirmation =
                message.content?.includes('Twój głos pomaga zwiększyć jego widoczność i wspiera społeczność.') ||
                message.components?.some((row) =>
                    row.components?.some((component) =>
                        component.data?.content?.includes('Twój głos pomaga zwiększyć jego widoczność i wspiera społeczność.'),
                    ),
                );

            const hasPtaszunioStructure = message.components?.some((row) =>
                row.components?.some((component) => {
                    const content = component.data?.content || '';
                    return content.includes('Twój głos pomaga zwiększyć jego widoczność i wspiera społeczność.');
                }),
            );

            isBump = hasVoteConfirmation || hasPtaszunioStructure;

            if (message.interactionMetadata) {
                userId = message.interactionMetadata.user.id;
            }
        }

        if (message.author.id === botData.id && isBump) {
            const guildId = message.guild.id;

            const settings = await db
                .prepare(
                    'SELECT channelId, roleId, bumpMessage, bumpColor FROM bump_settings WHERE guildId = ? AND bottype = ?',
                )
                .get(guildId, botSaveID);
            if (!settings || !settings.channelId) {
                bot.logger.debug(`[BUMP] Brak ustawień lub kanału dla gildii ${guildId} i bota ${botSaveID}`);
                return;
            }

            const channel = message.guild.channels.cache.get(settings.channelId);
            if (!channel) {
                bot.logger.error(`[BUMP] Kanał ${settings.channelId} nie znaleziony dla gildii ${guildId}`);
                return;
            }

            const key = `${botSaveID}/${botData.individual ? userId + '/' + guildId : guildId}`;

            if (bumpTimers.has(key)) {
                clearTimeout(bumpTimers.get(key));
                bumpTimers.delete(key);
            }

            const confirmContainer = new ContainerBuilder()
                .setAccentColor(parseInt((bot.config.mainColor || '#904EBF').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `## <:booster:1486065134978728152> Udało się!\nDziękujemy za bumpowanie serwera! Przypomnienie zostanie wysłane <t:${Math.floor(Date.now() / 1000) + botData.timeout * 60 * 60}:R>.`,
                    ),
                );

            if (bot.config.embedImage) {
                confirmContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(bot.config.embedImage)),
                );
            }

            await channel.send({ flags: ['IsComponentsV2'], components: [confirmContainer] }).catch((error) => {
                bot.logger.error(`[BUMP] Błąd wysyłania potwierdzenia dla gildii ${guildId}:`, {
                    message: error.message,
                    stack: error.stack,
                });
            });

            const reminderTime = Date.now() + botData.timeout * 60 * 60 * 1000;
            await db
                .prepare(
                    `
                INSERT INTO bump_reminders (guildId, botType, userId, reminderTime, channelId, messageContent, color, roleId)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    reminderTime = VALUES(reminderTime),
                    channelId = VALUES(channelId),
                    messageContent = VALUES(messageContent),
                    color = VALUES(color),
                    roleId = VALUES(roleId)
            `,
                )
                .run(
                    guildId,
                    botSaveID,
                    userId,
                    reminderTime,
                    settings.channelId,
                    settings.bumpMessage,
                    settings.bumpColor,
                    settings.roleId,
                );

            const timer = setTimeout(
                async () => {
                    await sendBumpReminder(bot, guildId, botSaveID, userId, settings);
                    bumpTimers.delete(key);

                    await db
                        .prepare('DELETE FROM bump_reminders WHERE guildId = ? AND botType = ? AND userId = ?')
                        .run(guildId, botSaveID, userId);
                },
                botData.timeout * 60 * 60 * 1000,
            );

            bumpTimers.set(key, timer);

            bot.logger.info(
                `Ustawiono Przypomnienie ・ ${getGuildLabel(bot, guildId)} ・ ${getUserLabel(bot, userId)}`,
            );
        }
    }
}

async function sendBumpReminder(bot, guildId, botType, userId, settings, message) {
    try {
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            bot.logger.warn(`[BUMP] Gildia ${guildId} nie znaleziona przy wysyłaniu przypomnienia`);
            return;
        }

        const channel = guild.channels.cache.get(settings.channelId);
        if (!channel) {
            bot.logger.warn(`[BUMP] Kanał ${settings.channelId} nie znaleziony w gildii ${guildId}`);
            return;
        }

        const user = await bot.users.fetch(userId).catch(() => null);
        const member = user ? guild.members.cache.get(userId) : null;
        const botData = botBumpData[botType];

        let components = [];
        const defaultMessage = `::embed<> [
Czas na bump!

Minęło **{{time}} godzin**. Użyj komendy {{cmd}} ({{bot}}) aby zagłosować na serwer.
Dziękujemy za twoje wsparcie dla serwera {{server}}!
]`;

        try {
            const bumpInterval = botData.timeout || 2;

            components = buildCompV2Components(settings.bumpMessage || defaultMessage, [
                { from: /{{user}}/gi, to: user ? `<@${userId}>` : 'Użytkownik', in: 'textDisplays' },
                {
                    from: /{{user\.display_name}}/gi,
                    to: member?.displayName || user?.username || 'Użytkownik',
                    in: ['mediaDescriptions', 'textDisplays'],
                },
                {
                    from: /{{user\.avatar}}/gi,
                    to: user?.displayAvatarURL({ size: 1024 }) || '',
                    in: ['url', 'textDisplays'],
                },
                {
                    from: /{{user\.avatar:static}}/gi,
                    to: user?.displayAvatarURL({ size: 1024, forceStatic: true }) || '',
                    in: ['url', 'textDisplays'],
                },
                {
                    from: /{{user\.name}}/gi,
                    to: user?.username || 'Użytkownik',
                    in: ['mediaDescriptions', 'textDisplays'],
                },
                {
                    from: /{{user\.id}}/gi,
                    to: userId,
                    in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                },
                { from: /{{member}}/gi, to: member ? `<@${userId}>` : 'Użytkownik', in: 'textDisplays' },
                {
                    from: /{{member\.name}}/gi,
                    to: member?.displayName || user?.username || 'Użytkownik',
                    in: ['mediaDescriptions', 'textDisplays'],
                },
                {
                    from: /{{member\.avatar}}/gi,
                    to: member?.displayAvatarURL({ size: 1024 }) || user?.displayAvatarURL({ size: 1024 }) || '',
                    in: ['url', 'textDisplays'],
                },
                {
                    from: /{{member\.avatar:static}}/gi,
                    to:
                        member?.displayAvatarURL({ size: 1024, forceStatic: true }) ||
                        user?.displayAvatarURL({ size: 1024, forceStatic: true }) ||
                        '',
                    in: ['url', 'textDisplays'],
                },
                { from: /{{server}}/gi, to: guild.name },
                {
                    from: /{{server\.id}}/gi,
                    to: guildId,
                    in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                },
                { from: /{{server\.icon}}/gi, to: guild.iconURL({ size: 1024 }) || '', in: 'url' },

                { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>` },
                { from: /{{bot}}/gi, to: `<@${botBumpData[botType].id}>` },
                { from: /{{time}}/g, to: bumpInterval.toString() },
                {
                    from: /{{role}}/gi,
                    to: settings.roleId
                        ? `<@&${settings.roleId}>`
                        : `\`${['нет пингва', 'ピンがありません', 'ping keinen gibt', 'ora ping', 'gan ping', 'no ping', 'bez pingu', 'NULL'][Math.floor(Math.random() * 8)]}\``,
                },
                { from: /{{cmd}}/g, to: botData.cmd },
                {
                    from: new RegExp(`{{cmd\\.(${Object.keys(botBumpData).join('|')})}}`, 'gi'),
                    to: (match, arg1) => botBumpData[arg1]?.cmd || '/bump',
                },
            ]);
        } catch (e) {
            bot.logger.error(`[BUMP] Błąd analizy składni CompV2 dla przypomnienia gildii ${guildId}:`, {
                message: e.message,
                stack: e.stack,
                template: settings.bumpMessage || defaultMessage,
            });
            components = [
                new TextDisplayBuilder().setContent(
                    `## ${EMOJI_NO} Błąd\nWystąpił problem z wiadomością przypomnienia.`,
                ),
            ];
        }

        const guildHasPremium = !!(await db
            .prepare(
                'SELECT guildId FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
            )
            .get(guildId, Date.now()));

        if (bot.config.embedImage && !guildHasPremium) {
            const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
            if (components.at(-1) instanceof ContainerBuilder) components.at(-1).addMediaGalleryComponents(sep);
            else components.push(sep);
        }

        await channel
            .send({
                flags: ['IsComponentsV2'],
                components: components,
                allowedMentions: { parse: [], users: [userId], roles: [settings.roleId].filter((x) => x) },
            })
            .catch((error) => {
                console.error(`[BUMP] Błąd wysyłania przypomnienia dla gildii ${guildId}:`, error);
            });

        bot.logger.info(
            `Wysłano Przypomnienie ・ ${getGuildLabel(bot, guildId)} ・ ${getUserLabel(bot, userId, user)}`,
        );
    } catch (error) {
        console.error(`[BUMP] Błąd podczas wysyłania przypomnienia:`, error);
    }
}

async function restoreBumpReminders(bot) {
    const reminders = await db.prepare('SELECT * FROM bump_reminders').all();

    for (const reminder of reminders) {
        const now = Date.now();
        const timeLeft = reminder.reminderTime - now;

        if (timeLeft <= 0) {
            sendBumpReminder(bot, reminder.guildId, reminder.botType, reminder.userId, {
                channelId: reminder.channelId,
                bumpMessage: reminder.messageContent,
                bumpColor: reminder.color,
                roleId: reminder.roleId,
            });

            await db
                .prepare('DELETE FROM bump_reminders WHERE guildId = ? AND botType = ? AND userId = ?')
                .run(reminder.guildId, reminder.botType, reminder.userId);
            bot.logger.info(
                `Usunięto Przypomnienie ・ ${getGuildLabel(bot, reminder.guildId)} ・ ${getUserLabel(
                    bot,
                    reminder.userId,
                )}`,
            );
        } else {
            const key = `${reminder.botType}/${botBumpData[reminder.botType].individual ? reminder.userId + '/' + reminder.guildId : reminder.guildId}`;

            const timer = setTimeout(async () => {
                await sendBumpReminder(bot, reminder.guildId, reminder.botType, reminder.userId, {
                    channelId: reminder.channelId,
                    bumpMessage: reminder.messageContent,
                    bumpColor: reminder.color,
                    roleId: reminder.roleId,
                });

                bumpTimers.delete(key);

                await db
                    .prepare('DELETE FROM bump_reminders WHERE guildId = ? AND botType = ? AND userId = ?')
                    .run(reminder.guildId, reminder.botType, reminder.userId);
                bot.logger.info(
                    `Usunięto Przypomnienie ・ ${getGuildLabel(bot, reminder.guildId)} ・ ${getUserLabel(
                        bot,
                        reminder.userId,
                    )}`,
                );
            }, timeLeft);

            bumpTimers.set(key, timer);
        }
    }

    bot.logger.debug(`[BUMP] Przywrocono ${reminders.length} przypomnien o bumpowaniu`);
}

module.exports = {
    reminderStart,
    restoreBumpReminders,
    bumpTimers,
};
