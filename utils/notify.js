const instance = require('../config/instance');
const { EmbedBuilder, ChannelType } = require('discord.js');
const fs = require('fs/promises');
const path = require('path');

const logFilePath = path.join(__dirname, '../logs/ad_changes.log');
const { createLiveEmoji } = require('./emoji');
const EMOJI_NO = createLiveEmoji(process.env, 'NO', '<a:No:1376280947669864479>');
const EMOJI_YES = createLiveEmoji(process.env, 'YES', '<a:check_yes:1376280971141447882>');
const EMOJI_WARN = createLiveEmoji(process.env, 'WARN', '<a:load:1378118923412574218>');
const EMOJI_INFO = createLiveEmoji(process.env, 'INFO', '<:information:1378118904140005588>');

const kanalreklam = instance.notifyChannelId;

async function logAction(message, bot, logType = 'ad_changes') {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] ${message}\n`;

    try {
        await fs.appendFile(logFilePath, logMessage);
        if (bot.config.logChannelId) {
            const logChannel = bot.channels.cache.get(bot.config.logChannelId);
            if (logChannel) {
                await logChannel.send({ content: `\`\`\`${logMessage.trim()}\`\`\`` });
            }
        }
    } catch (error) {
        console.error('Błąd podczas logowania:', error);
    }
}

async function notifyOwner(guild, action, details, bot, verifier = null) {
    if (!guild || !guild.ownerId) return;

    let owner = await guild.fetchOwner().catch(() => null);

    if (!owner?.user && bot?.users?.fetch) {
        const ownerUser = await bot.users.fetch(guild.ownerId).catch(async (err) => {
            await logAction(
                `Nie udało się pobrać właściciela serwera ${guild.name} (${guild.id}): ${err.message}`,
                bot,
            );
            return null;
        });

        if (ownerUser) {
            owner = {
                user: ownerUser,
                send: (...args) => ownerUser.send(...args),
            };
        }
    }

    if (!owner) {
        await logAction(`Nie powiadomiono właściciela serwera ${guild.name} (${guild.id}): Właściciel nie znaleziony lub niedostępny.`, bot);
        return;
    }

    let embedColor;
    let emoji;
    let descriptionText;

    switch (action) {
        case 'zaakceptowano':
        case 'dodano':
        case 'zastąpiono':
            embedColor = bot.config.mainColor || '#904ebf';
            emoji = EMOJI_YES;
            descriptionText = `Twoja reklama dla serwera **${guild.name}** została **${action}**!`;
            break;
        case 'odrzucono':
        case 'usunięto':
            embedColor = bot.config.errorColor || '#ff000d';
            emoji = EMOJI_NO;
            descriptionText = `Twoja reklama dla serwera **${guild.name}** została **${action}**!`;
            break;
        default:
            embedColor = bot.config.infoColor || '#0099ff';
            emoji = EMOJI_INFO;
            descriptionText = `Aktualizacja statusu reklamy dla serwera **${guild.name}**: ${action}.`;
    }

    const embed = new EmbedBuilder()
        .setURL(`${instance.supportUrl}`)
        .setAuthor({
            name: owner.user.tag,
            iconURL: owner.user.displayAvatarURL({ dynamic: true })
        })
        .setTitle(`[Status Reklamy] Twoja reklama została sprawdzona.`)
        .setColor('#24292e')
        .setImage(bot.config.embedImage)
        .setDescription(descriptionText)

    if (details.reason) {
        embed.addFields({ 
            name: 'Powód Wykonanej Akcji', 
            value: action.includes('odrzucono') || action.includes('usunięto') 
                ? `\`\`\`diff\n- ${details.reason}\n\`\`\`` 
                : details.reason 
        });
    }

    if (guild.iconURL()) {
        embed.setThumbnail(guild.iconURL());
    } else {
        embed.setThumbnail(bot.user.displayAvatarURL());
    }

    try {
        await owner.send({ embeds: [embed] });
        await logAction(`Powiadomiono właściciela ${owner.user.tag} serwera ${guild.name} (${guild.id}) o ${action} reklamy.`, bot);
    } catch (error) {
        await logAction(`Nie udało się wysłać DM do właściciela ${owner.user.tag} serwera ${guild.name} (${guild.id}): ${error.message}`, bot);
    }
}

async function notifySupport(category, entityId, action, details, bot, admin) {
    if (!kanalreklam) {
        await logAction(`Nie skonfigurowano kanału supportu (supportChannelId) dla powiadomienia o ${action} reklamy (${entityId}).`, bot);
        return;
    }

    const supportChannel = bot.channels.cache.get(kanalreklam);
    if (!supportChannel || supportChannel.type !== ChannelType.GuildText) {
        await logAction(`Kanał supportu (${kanalreklam}) nie istnieje lub nie jest kanałem tekstowym.`, bot);
        return;
    }

    const permissions = supportChannel.permissionsFor(bot.user.id);
    if (!permissions.has(['SendMessages', 'EmbedLinks', 'ViewChannel'])) {
        await logAction(`Bot nie ma uprawnień do wysyłania wiadomości w kanale supportu (${kanalreklam}).`, bot);
        return;
    }

    let color, description;
    const r_url = `${instance.siteUrl}/${category === 'serwery' ? 'server' : 'bot'}/${entityId}`

switch (action) {
    case 'dodano':
        color = bot.config.mainColor || '#24292e';
        description = [
            `[\`${entityId}\`](${r_url}) - Reklama ${category === 'boty' ? 'bota' : 'serwera'} została dodana.`,
        ].join("\n");
        break;

    case 'zastąpiono':
        color = bot.config.mainColor || '#24292e';
        description = [
            `[\`${entityId}\`](${r_url}) - Reklama ${category === 'boty' ? 'bota' : 'serwera'} została zastąpiona.`,
        ].join("\n");
        break;

    case 'usunięto':
        color = bot.config.errorColor || '#ff000d';
        description = [
            `[\`${entityId}\`](${r_url}) - Reklama ${category === 'boty' ? 'bota' : 'serwera'} została usunięta.`,
            `- Powód: \`\`\`${details.reason || 'Brak'}\`\`\``,
        ].join("\n");
        break;

    case 'odrzucono':
        color = bot.config.errorColor || '#ff000d';
        description = [
            `[\`${entityId}\`](${r_url}) - Reklama ${category === 'boty' ? 'bota' : 'serwera'} została odrzucona.`,
            `- Powód: \`\`\`${details.reason || 'Brak'}\`\`\``,
        ].join("\n");
        break;

    default:
        description = [
            `[\`${entityId}\`](${r_url}) - Reklama ${category === 'boty' ? 'bota' : 'serwera'} została zaktualizowana.`,
        ].join("\n");
}

    let reporterUser = null;
    if (details.submitterUserId) {
        try {
            reporterUser = await bot.users.fetch(details.submitterUserId);
        } catch (err) {
            await logAction(`Nie udało się pobrać zgłaszającego (${details.submitterUserId}): ${err.message}`, bot);
        }
    }

    const embed = new EmbedBuilder()
        .setURL(`${instance.siteUrl}/${category === 'serwery' ? 'server' : 'bot'}/${entityId}`)
        .setTitle(`[Status Reklam] Nowa reklama została sprawdzona.`)
        .setColor('#24292e')
        .setImage(bot.config.embedImage)
        .setDescription(description)
        .setFooter({
        text: `Weryfikator: ${admin.tag}`, 
        iconURL: admin.displayAvatarURL({ dynamic: true })
        });

            if (reporterUser) {
        embed.setAuthor({
            name: reporterUser.tag,
            iconURL: reporterUser.displayAvatarURL({ dynamic: true })
        });
    }

    try {
        await supportChannel.send({ embeds: [embed] });
        await logAction(`Wysłano powiadomienie do kanału supportu o ${action} reklamy (${entityId}).`, bot);
    } catch (error) {
        await logAction(`Błąd wysyłania powiadomienia do kanału supportu (${kanalreklam}): ${error.message}`, bot);
    }
}

module.exports = { 
    logAction, 
    notifyOwner, 
    notifySupport, 
};
