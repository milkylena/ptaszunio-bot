const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
} = require('discord.js');
const fs = require('fs/promises');
const path = require('path');
const db = require('./mysql');

const logFilePath = path.join(__dirname, '../logs/gban_execution.log');

async function appendLog(bot, message, isError = false) {
    const timestamp = new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' });
    const logEntry = `[${timestamp}] ${message}\n`;

    try {
        await fs.appendFile(logFilePath, logEntry);

        if (bot.config?.logChannelId) {
            const logChannel = bot.channels.cache.get(bot.config.logChannelId);
            if (logChannel?.isTextBased()) {
                await logChannel.send({
                    content: `${isError ? '🔴' : '🟢'} \`\`\`log\n${message.slice(0, 1900)}\n\`\`\``,
                }).catch(() => null);
            }
        }
    } catch (error) {
        console.error('[GBAN INCIDENT] Log error:', error);
    }
}

function buildIncidentDescription(primaryUserTag, primaryUserId, relatedUserIds, reason, requestedBy) {
    const relatedUsersText = relatedUserIds.length > 0
        ? relatedUserIds.map((id) => `• <@${id}> (\`${id}\`)`).join('\n')
        : 'Brak dodatkowych kont wskazanych w zgłoszeniu.';

    return {
        summary:
            'Wykryto incydent bezpieczeństwa dotyczący użytkownika, którego aktywność może stanowić ryzyko dla społeczności korzystających z usługi Ptaszunio. To zgłoszenie ma charakter informacyjny i decyzyjny: właściciel serwera samodzielnie ocenia sytuację i podejmuje lokalną decyzję.',
        evidence:
            'Do zgłoszenia dołączono również konta powiązane lub osoby mogące współdziałać w tym samym incydencie. Nie stanowi to automatycznego przypisania odpowiedzialności, lecz wskazuje na potrzebę ostrożnej, indywidualnej oceny ryzyka.',
        targetBlock: `**Podmiot główny:** ${primaryUserTag}\n**ID:** \`${primaryUserId}\`\n**Zgłaszający:** ${requestedBy.tag}`,
        reasonBlock: reason,
        relatedUsersText,
    };
}

async function createIncidentNotificationWorkflow({
    bot,
    primaryUserId,
    primaryUserTag,
    relatedUserIds,
    reason,
    requestedBy,
}) {
    const guilds = Array.from(bot.guilds.cache.values());
    const stats = { sent: 0, failed: 0, skipped: 0 };
    const failedGuilds = [];
    const content = buildIncidentDescription(primaryUserTag, primaryUserId, relatedUserIds, reason, requestedBy);

    for (const guild of guilds) {
        try {
            const owner = await guild.fetchOwner().catch(() => null);
            if (!owner?.send) {
                stats.skipped++;
                continue;
            }

            const embed = new EmbedBuilder()
                .setColor(bot.config.mainColor || '#f59e0b')
                .setAuthor({ name: 'Zgłoszenie incydentu', iconURL: bot.user.displayAvatarURL() })
                .setDescription(content.summary)
                .addFields(
                    { name: '<a:strzalkaniebienka:1486064312786092163> Osoba zgłoszona', value: content.targetBlock, inline: false },
                    { name: '<a:strzalkaniebienka:1486064312786092163> Opis incydentu', value: content.reasonBlock.slice(0, 1024), inline: false },
                    {
                        name: '<a:strzalkaniebienka:1486064312786092163> Konta',
                        value: content.relatedUsersText.slice(0, 1024),
                        inline: false,
                    },
                    {
                        name: '<a:strzalkaniebienka:1486064312786092163> Dostępne działanie',
                        value:
                            'Jeżeli po własnej ocenie uznasz to za zasadne, możesz użyć przycisku poniżej, aby zbanować wskazane konta. Akcja dotyczy wyłącznie Twojego serwera.',
                        inline: false,
                    },
                )
                .setFooter({ text: `Serwer: ${guild.id}` })
                .setImage(bot.config.embedImage || null);
                
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`incidentban\u0000${guild.id}\u0000${primaryUserId}\u0000${relatedUserIds.join(',')}`)
                    .setLabel('Zbanuj wskazane konta')
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId(`incidentignore\u0000${guild.id}\u0000${primaryUserId}`)
                    .setLabel('Pozostaw bez akcji')
                    .setStyle(ButtonStyle.Secondary),
            );

            await owner.send({ embeds: [embed], components: [row] });
            stats.sent++;
        } catch (error) {
            stats.failed++;
            failedGuilds.push({ guildName: guild.name, error: error.message });
            await appendLog(bot, `Nie udało się wysłać incydentu do ownera ${guild.name} (${guild.id}): ${error.message}`, true);
        }
    }

    await appendLog(
        bot,
        `Rozesłano incydent dla ${primaryUserTag} (${primaryUserId}). Powiązane konta: ${relatedUserIds.length}. Sent=${stats.sent}, Failed=${stats.failed}, Skipped=${stats.skipped}`,
    );

    return { success: true, stats, failedGuilds };
}

async function createServiceBanRecords({ bot, targetUserIds, reason, requestedBy, scopeLabel }) {
    const uniqueUserIds = [...new Set(targetUserIds.filter(Boolean))];
    const savedUserIds = [];
    const skippedUserIds = [];

    for (const userId of uniqueUserIds) {
        const existingBan = await db.queryOne('SELECT userId FROM bans WHERE userId = ? AND banned = 1', [userId]);
        if (existingBan) {
            skippedUserIds.push(userId);
            continue;
        }

        await db.execute(
            'INSERT INTO bans (userId, banned, reason, bannedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE banned = 1, reason = VALUES(reason), bannedBy = VALUES(bannedBy), timestamp = VALUES(timestamp)',
            [userId, reason, requestedBy.id, Date.now()],
        );
        savedUserIds.push(userId);
    }

    await appendLog(
        bot,
        `Ban usługi Ptaszunio (${scopeLabel}) wykonany przez ${requestedBy.tag}. Dodane=${savedUserIds.length}, pominięte=${skippedUserIds.length}`,
    );

    return {
        success: true,
        savedUserIds,
        skippedUserIds,
    };
}

async function notifyUserAboutServiceBan({ bot, userId, reason, requestedBy }) {
    try {
        const user = await bot.users.fetch(userId).catch(() => null);
        if (!user) {
            return { success: false, error: 'Nie udało się pobrać użytkownika.' };
        }

        const embed = new EmbedBuilder()
            .setColor(bot.config.mainColor || '#EF4444')
            .setAuthor({ name: 'Informacja o blokadzie usługi Ptaszunio', iconURL: bot.user.displayAvatarURL() })
            .setDescription(
                'Twoje konto zostało objęte blokadą w usłudze Ptaszunio. Ograniczenie obejmuje funkcje bota oraz dostęp do elementów usługi, które wymagają aktywnego konta.',
            )
            .addFields(
                { name: '<a:strzalkaniebienka:1486064312786092163> Powód', value: String(reason || 'Nie podano powodu.').slice(0, 1024), inline: false },
                { name: '<a:strzalkaniebienka:1486064312786092163> Nadane przez', value: requestedBy?.tag || 'Zespół Ptaszunio', inline: true },
                { name: '<a:strzalkaniebienka:1486064312786092163> Data', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
            )
            .setImage(bot.config.embedImage || null);

        await user.send({ embeds: [embed] });
        await appendLog(bot, `Wysłano DM o banie usługi do ${user.tag} (${userId}).`);
        return { success: true };
    } catch (error) {
        await appendLog(bot, `Nie udało się wysłać DM o banie usługi do ${userId}: ${error.message}`, true);
        return { success: false, error: error.message };
    }
}

async function leaveGuildsOwnedByUser({ bot, userId, reason }) {
    const leftGuilds = [];
    const failedGuilds = [];

    for (const guild of bot.guilds.cache.values()) {
        if (guild.ownerId !== userId) continue;

        try {
            leftGuilds.push({ guildId: guild.id, guildName: guild.name });
            await guild.leave();
            await appendLog(
                bot,
                `Bot opuścił serwer ${guild.name} (${guild.id}) po banie usługi ownera ${userId}. Powód: ${reason}`,
            );
        } catch (error) {
            failedGuilds.push({ guildId: guild.id, guildName: guild.name, error: error.message });
            await appendLog(
                bot,
                `Błąd opuszczania serwera ${guild.name} (${guild.id}) po banie usługi ownera ${userId}: ${error.message}`,
                true,
            );
        }
    }

    return {
        leftGuilds,
        failedGuilds,
        leftCount: leftGuilds.length,
        failedCount: failedGuilds.length,
    };
}

module.exports = {
    appendLog,
    createIncidentNotificationWorkflow,
    createServiceBanRecords,
    notifyUserAboutServiceBan,
    leaveGuildsOwnedByUser,
};
