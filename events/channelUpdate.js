const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const db = require('../utils/mysql');
const antiRaid = require('../utils/antiRaid');

async function logToChannel(bot, type, message, details = {}) {
    try {
        const jsonReplacer = (key, value) => (typeof value === 'bigint' ? value.toString() : value);
        const embed = new EmbedBuilder()
            .setColor(type === 'error' ? '#ff0000' : type === 'warn' ? '#ffff00' : '#00ff00')
            .setImage(bot.config.embedImage)
            .setDescription(
                '# ```📊 Ptaszunio × REKLAMY```\n' +
                `- \`✅\` **Log: \`${message}\`.**`
            );
        if (Object.keys(details).length > 0) {
            embed.addFields({ name: 'Szczegóły', value: `\`\`\`json\n${JSON.stringify(details, jsonReplacer, 2)}\`\`\`` });
        }
        const channel = bot.channels.cache.get(bot.config.logChannelId);
        if (channel) await channel.send({ embeds: [embed] });
    } catch (err) {
        bot.logger.error('Błąd podczas wysyłania loga do kanału:', err);
    }
}

const logsHandler = require('./logsHandler');

const lastReset = new Map();

function hasPermissionChanges(oldChannel, newChannel) {
    const oldPerms = oldChannel.permissionOverwrites.cache;
    const newPerms = newChannel.permissionOverwrites.cache;

    if (oldPerms.size !== newPerms.size) return true;
    for (const [id, oldOverwrite] of oldPerms) {
        const newOverwrite = newPerms.get(id);
        if (!newOverwrite) return true;
        if (!oldOverwrite.allow.equals(newOverwrite.allow)) return true;
        if (!oldOverwrite.deny.equals(newOverwrite.deny)) return true;
    }
    return false;
}

module.exports = {
    name: 'channelUpdate',
    once: false,
    async execute(oldChannel, newChannel, bot) {
        try {
            const changes = [];
            if (oldChannel.name !== newChannel.name) changes.push(`Nazwa: "${oldChannel.name}" → "${newChannel.name}"`);
            if (oldChannel.topic !== newChannel.topic) changes.push('Zmieniono temat');
            if (hasPermissionChanges(oldChannel, newChannel)) changes.push('Zmieniono uprawnienia');

            let executor = 'System';
            try {
                const audit = await newChannel.guild.fetchAuditLogs({ type: 11, limit: 1 });
                const entry = audit.entries.first();
                if (entry && Date.now() - entry.createdTimestamp < 5000) {
                    executor = entry.executor;
                }
            } catch (err) {
                bot.logger.warn(`[CHANNEL_UPDATE] Nie udało się pobrać moderatora: ${err.message}`);
            }

            if (changes.length > 0) {
                logsHandler.execute({
                    guildId: oldChannel.guild.id,
                    type: 'channel_update',
                    user: executor,
                    channel: newChannel,
                    extra: { changes }
                }, bot);

                try {
                    await antiRaid.handleChannelUpdate(oldChannel, newChannel, bot, executor);
                } catch (err) {
                    bot.logger?.error?.(`[ANTI_RAID] Error in handleChannelUpdate: ${err.message}`);
                }
            }

            const adChannels = new Set(
                (await db.prepare('SELECT channel FROM guilds WHERE channel IS NOT NULL').all()).map(r => r.channel)
            );
            if (!adChannels.has(newChannel.id)) return;

            const now = Date.now();
            if (lastReset.has(newChannel.id) && now - lastReset.get(newChannel.id) < 10000) return;
            lastReset.set(newChannel.id, now);

            bot.logger.info(`[REKLAMY] Sprawdzam uprawnienia kanału reklamowego ${newChannel.id}`);

            const desiredPermissions = {
                [newChannel.guild.roles.everyone.id]: {
                    SendMessages: false,
                    AddReactions: false,
                    UseExternalEmojis: false,
                    EmbedLinks: false,
                    AttachFiles: false
                },
                [bot.user.id]: {
                    SendMessages: true,
                    ManageMessages: true,
                    ViewChannel: true
                }
            };

            let changesMade = false;
            const permissionOverwrites = newChannel.permissionOverwrites.cache;

            for (const [id, perms] of Object.entries(desiredPermissions)) {
                const current = permissionOverwrites.get(id);
                const allowFlags = [];
                const denyFlags = [];
                for (const [permName, value] of Object.entries(perms)) {
                    const flag = PermissionFlagsBits[permName];
                    if (!flag) continue;
                    if (value) allowFlags.push(flag);
                    else denyFlags.push(flag);
                }

                let needsUpdate = !current || !current.allow.has(allowFlags) || !current.deny.has(denyFlags);
                if (needsUpdate) {
                    await newChannel.permissionOverwrites.edit(id, { allow: allowFlags, deny: denyFlags });
                    changesMade = true;
                }
            }

            if (changesMade) {
            }
        } catch (err) {
            bot.logger.error(`[CHANNEL_UPDATE] Błąd dla kanału ${newChannel.id}: ${err.message}`);
            await logToChannel(bot, 'error', `Błąd przywracania permisji w kanale reklamowym ${newChannel.id}`, {
                error: err.message
            });
        }
    }
};
