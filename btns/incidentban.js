const { EmbedBuilder, PermissionsBitField } = require('discord.js');
const db = require('../utils/mysql');
const { appendLog } = require('../utils/gbanRateLimiter');

function parseRelatedIds(raw) {
    if (!raw) return [];
    return raw.split(',').map((id) => id.trim()).filter(Boolean);
}

async function banUserIfPresent(guild, userId, reason) {
    try {
        let wasBanned = false;
        try {
            await guild.bans.fetch(userId);
            wasBanned = true;
        } catch {}

        if (wasBanned) {
            await guild.bans.remove(userId).catch(() => {});
        }

        await guild.bans.create(userId, { reason });

        let isBanned = false;
        try {
            await guild.bans.fetch(userId);
            isBanned = true;
        } catch {}

        if (isBanned) {
            return { status: 'banned', userId };
        } else {
            return { status: 'failed', userId, reason: 'Ban nie został potwierdzony przez Discord API.' };
        }
    } catch (error) {
        return { status: 'failed', userId, reason: error.message };
    }
}

module.exports = {
    name: 'incidentban',
    async run(interaction, bot, guildId, primaryUserId, relatedRaw) {

        console.log(`[BAN DEBUG] Otrzymano żądanie bana: userId=${primaryUserId}, guildId=${guildId}`);
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            console.log(`[BAN DEBUG] Bot nie jest na serwerze guildId=${guildId}`);
            return interaction.reply({ content: 'Nie znaleziono serwera docelowego.', flags: ['Ephemeral'] });
        }
        console.log(`[BAN DEBUG] Banowanie na serwerze: guildId=${guild.id}, guildName=${guild.name}`);

        if (guild.ownerId !== interaction.user.id) {
            return interaction.reply({ content: 'Tę decyzję może podjąć wyłącznie właściciel serwera.', flags: ['Ephemeral'] });
        }

        const botMember = guild.members.me || (await guild.members.fetch(bot.user.id).catch(() => null));
        if (!botMember?.permissions.has(PermissionsBitField.Flags.BanMembers)) {
            return interaction.reply({ content: 'Bot nie ma uprawnienia BanMembers na tym serwerze.', flags: ['Ephemeral'] });
        }

        await interaction.deferReply({ flags: ['Ephemeral'] });
        await interaction.editReply({ content: '⏳ Przetwarzanie żądania, proszę czekać...' });

        const relatedIds = parseRelatedIds(relatedRaw);
        const targetIds = [...new Set([primaryUserId, ...relatedIds])];
        const results = [];

        for (const userId of targetIds) {
            try {
                console.log(`[BAN DEBUG] Próba bana userId=${userId} na guildId=${guild.id}`);
                let wasBanned = false;
                try {
                    await guild.bans.fetch(userId);
                    wasBanned = true;
                } catch {}

                if (wasBanned) {
                    console.log(`[BAN DEBUG] User był już zbanowany, próbuję unban userId=${userId}`);
                    await guild.bans.remove(userId).catch((e) => console.log(`[BAN DEBUG] Błąd unban:`, e));
                }

                console.log(`[BAN DEBUG] Banowanie userId=${userId}...`);
                await guild.bans.create(userId, { reason: `Lokalny ban po zgłoszeniu incydentu bezpieczeństwa zatwierdzonym przez właściciela serwera ${interaction.user.tag}` });
                console.log(`[BAN DEBUG] Ban create zakończony dla userId=${userId}`);

                let isBanned = false;
                try {
                    await guild.bans.fetch(userId);
                    isBanned = true;
                } catch {}

                if (isBanned) {
                    console.log(`[BAN DEBUG] Ban potwierdzony przez Discord API dla userId=${userId}`);
                    results.push({ status: 'banned', userId });
                    await db.execute(
                        'INSERT INTO bans (userId, banned, reason, bannedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE banned = 1, reason = VALUES(reason), bannedBy = VALUES(bannedBy), timestamp = VALUES(timestamp)',
                        [
                            userId,
                            `Lokalna decyzja właściciela serwera ${guild.name} po zgłoszeniu incydentu bezpieczeństwa.`,
                            interaction.user.id,
                            Date.now(),
                        ],
                    );
                } else {
                    console.log(`[BAN DEBUG] Ban NIE został potwierdzony przez Discord API dla userId=${userId}`);
                    results.push({ status: 'failed', userId, reason: 'Ban nie został potwierdzony przez Discord API.' });
                }
            } catch (error) {
                console.log(`[BAN DEBUG] Błąd podczas banowania userId=${userId}:`, error);
                results.push({ status: 'failed', userId, reason: error.message });
            }
        }

        const banned = results.filter((item) => item.status === 'banned');
        const skipped = results.filter((item) => item.status === 'skipped');
        const failed = results.filter((item) => item.status === 'failed');

        const embed = new EmbedBuilder()
            .setColor(bot.config.mainColor || '#10B981')
            .setTitle('Decyzja wykonana')
            .addFields(
                { name: 'Zbanowane konta', value: banned.length > 0 ? banned.map((item) => `• ${item.userId}`).join('\n') : 'Brak', inline: false },
                { name: 'Błędy', value: failed.length > 0 ? failed.map((item) => `• ${item.userId}: ${item.reason}`).join('\n') : 'Brak', inline: false },
            )
            .setImage(bot.config.embedImage || null);

        if (failed.length > 0) {
            for (const fail of failed) {
                await appendLog(bot, `[BAN ERROR] ${fail.userId}: ${fail.reason}`, true);
            }
        }

        await appendLog(
            bot,
            `Owner ${interaction.user.tag} (${interaction.user.id}) zatwierdził lokalny ban na ${guild.name} (${guild.id}) dla ${targetIds.length} kont. Sukces=${banned.length}, skipped=${skipped.length}, failed=${failed.length}`,
        );

        await interaction.editReply({ content: null, embeds: [embed] });
    },
};
