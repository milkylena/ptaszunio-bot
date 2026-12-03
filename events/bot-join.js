const instance = require('../config/instance');
const db = require('../utils/mysql');
const { EmbedBuilder, PermissionsBitField, ChannelSelectMenuBuilder, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, GatewayIntentBits, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder, SectionBuilder } = require("discord.js"); 
const fs = require('fs/promises'); 
const path = require('path'); 
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';

const logFilePath = path.join(__dirname, '../logs/gban_system.log');

async function logGbanEvent(message, client) { 
    const timestamp = new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' });
    const logEntry = `[${timestamp}] [BOT-JOIN] ${message}\n`;
    
    try {
        await fs.appendFile(logFilePath, logEntry); 
    } catch (error) {
        console.error('Błąd zapisu do pliku logów gban:', error);
    }

    if (client.config && client.config.logChannelId) {
        try {
            const logChannel = await client.channels.fetch(client.config.logChannelId).catch(() => null);
            if (logChannel && logChannel.isTextBased()) {
                const maxLength = 1950;
                if (logEntry.length > maxLength) {
                    for (let i = 0; i < logEntry.length; i += maxLength) {
                        const chunk = logEntry.substring(i, Math.min(logEntry.length, i + maxLength));
                        await logChannel.send({ content: `\`\`\`log\n${chunk}\n\`\`\`` }).catch(console.error);
                    }
                } else {
                    await logChannel.send({ content: `\`\`\`log\n${logEntry}\n\`\`\`` }).catch(console.error);
                }
            } else if (logChannel === null) {
                 console.warn(`[BOT-JOIN] Kanał logów (${client.config.logChannelId}) nie znaleziony.`);
            }
        } catch (error) {
            console.error('Błąd podczas wysyłania logu gban na kanał Discord:', error);
        }
    }
    client.logger.info(logEntry.trim()); 
}

async function setAdChannelInDb(guildId, channelId) {
    try {
        await db.prepare("INSERT INTO guilds (guildId, channel) VALUES (?, ?) ON DUPLICATE KEY UPDATE channel = VALUES(channel)").run(guildId, channelId);
        return true;
    } catch (error) {
        console.error(`[DB] Błąd zapisu kanału reklamowego dla ${guildId}:`, error);
        return false;
    }
}

async function addDefaultServerAd(guildId, adContent, adShortDescription, userId) {
    try {
        const existingAd = await db.prepare('SELECT 1 FROM ads WHERE id = ?').get(guildId);

        if (existingAd) {
            return { success: false, message: 'Reklama dla tego serwera już istnieje w bazie głównej.' };
        }
        
        await db.prepare(
            `INSERT INTO ads (id, content, userId, category, short_description, wyslana, total_votes) VALUES (?, ?, ?, ?, ?, 0, 0)`
        ).run(guildId, adContent, userId, 'serwery', adShortDescription);

        return { success: true };
    } catch (error) {
        console.error(`[DB] Błąd dodawania domyślnej reklamy dla ${guildId}:`, error);
        return { success: false, message: `Błąd dodawania domyślnej reklamy: ${error.message}` };
    }
}

async function createInfoChannel(guild, client) {
    try {
        const channel = await guild.channels.create({
            name: 'ξ💬〢 ptaszunio・info',
            type: ChannelType.GuildText,
            topic: "Informacje o bocie Ptaszunio i jak go używać.",
            permissionOverwrites: [
                {
                    id: guild.id,
                    allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ReadMessageHistory],
                    deny: [PermissionsBitField.Flags.SendMessages]
                },
                {
                    id: guild.client.user.id,
                    allow: [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks, PermissionsBitField.Flags.ViewChannel]
                }
            ]
        });

        const infoEmbeds = [
            new EmbedBuilder()
                .setImage(client.config.embedImage)
                .setDescription('Bot Ptaszunio został właśnie dodany do Twojego serwera!\n\nNa tym kanale znajdziesz wszystkie informacje potrzebne do czerpania pełni korzyści z naszego bota.'),

            new EmbedBuilder()
                .setDescription('1. **Wpisz `/pomoc`** - Wyświetli listę dostępnych komend\n2. **Otwórz dashboard** - Tam znajdziesz większość ustawień i konfiguracji funkcji\n3. **Czytaj opisy** - Komendy to tylko część możliwości bota')
                .addFields(
                    { name: 'Polecenia', value: 'Wszystkie polecenia zaczynają się na `/`', inline: false },
                    { name: 'Konfiguracja', value: `Większość funkcji bota ustawisz na dashboardzie: [${instance.siteHost}/dashboard](${instance.siteUrl}/dashboard)`, inline: false },
                ),

            new EmbedBuilder()
                .setDescription(`Chcesz dowiedzieć się więcej?\n\n[Pełna Dokumentacja](${instance.docsUrl}) - Najdrobniejsze szczegóły\n[Otwórz Dashboard](${instance.siteUrl}/dashboard) - Dashboard do konfiguracji.\n[Serwer Wsparcia](${instance.supportUrl}) - Serwer Wsparcia Ptaszunio`)
                .addFields(
                    { name: 'Główna Strona', value: `[${instance.siteHost}](${instance.siteUrl}/)`, inline: false }
                ),
        ];

        for (const embed of infoEmbeds) {
            await channel.send({ embeds: [embed] }).catch(e => console.error('Błąd wysyłania info embed:', e));
        }

        return { success: true, channel };
    } catch (error) {
        console.error(`[createInfoChannel] Błąd przy tworzeniu kanału info na serwerze ${guild.name}:`, error);
        return { success: false, error: error.message };
    }
}

function getAvailableTextChannels(guild) {
    if (!guild || typeof guild.channels === 'undefined') {
        console.error('[getAvailableTextChannels] Błąd: Obiekt guild jest undefined lub nieprawidłowy.');
        return [];
    }

    const availableChannels = guild.channels.cache
        .filter(ch => 
            ch.type === ChannelType.GuildText &&
            ch.permissionsFor(guild.roles.everyone).has([
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.ReadMessageHistory
            ])
        )
        .sort((a, b) => a.position - b.position)
        .first(10);

    return availableChannels;
}

module.exports = {
    name: "guildCreate", 
    once: false,
    async execute(guild, client) { 
        try { 
            
            if (!guild || !guild.id || !guild.ownerId) { 
                console.warn(`[EVENT guildCreate] Otrzymano zdarzenie guildCreate bez pełnych danych serwera (ID lub ownerId).`);
                return; 
            }
            client.logger.info(`[EVENT guildCreate] Bot próbuje dołączyć do serwera: ${guild.name || 'Nieznana nazwa'} (ID: ${guild.id}), Właściciel ID: ${guild.ownerId}`);

            const today = new Date().toISOString().split('T')[0];
            
            await db.prepare(`
                INSERT INTO guild_join_log (guild_id, guild_name, member_count, joined_at, joined_via_bot)
                VALUES (?, ?, ?, ?, ?)
            `).run(guild.id, guild.name, guild.memberCount, Date.now(), 0);

            const existing = await db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);
            if (existing) {
                await db.prepare('UPDATE daily_stats SET servers_joined = servers_joined + 1 WHERE date = ?').run(today);
            } else {
                await db.prepare(`
                    INSERT INTO daily_stats (date, servers_joined, servers_left, members_joined_via_bot, total_servers)
                    VALUES (?, 1, 0, 0, ?)
                `).run(today, client.guilds.cache.size);
            }
            
            const ownerGbanEntry = await db.prepare('SELECT userId, reason FROM bans WHERE userId = ? AND banned = 1').get(guild.ownerId);
            if (ownerGbanEntry) {
                const ownerUser = await client.users.fetch(guild.ownerId).catch(() => ({ tag: `ID: ${guild.ownerId}` }));
                await logGbanEvent(`Bot próbował dołączyć do serwera "${guild.name}" (${guild.id}), którego właścicielem jest globalnie zbanowany użytkownik ${ownerUser.tag}. Powód bana: ${ownerGbanEntry.reason || 'Nie podano'}. Bot opuszcza serwer.`, client);
                
                if (ownerUser && typeof ownerUser.send === 'function') {
                    const leaveEmbed = new EmbedBuilder()
                        .setColor(client.config.errorColor || '#EF4444')
                        .setImage(client.config.embedImage) 
                        .setTitle('🚫 Odmowa Dołączenia Bota Ptaszunio')
                        .setDescription(`Witaj ${ownerUser.username || 'Właścicielu Serwera'},\n\nNiestety, bot Ptaszunio nie może pozostać na Twoim serwerze **${guild.name}**, ponieważ Twoje konto (\`${ownerUser.tag}\`) jest objęte globalnym banem na naszej platformie.\n\n**Powód bana:** ${ownerGbanEntry.reason || 'Nie określono'}.\n\nJeśli uważasz, że to pomyłka, skontaktuj się z naszą administracją na serwerze wsparcia.`)
                    try {
                        await ownerUser.send({ embeds: [leaveEmbed] });
                    } catch (dmError) {
                        await logGbanEvent(`Nie udało się wysłać DM do zbanowanego właściciela ${ownerUser.tag} (${guild.ownerId}) serwera ${guild.name}. Błąd: ${dmError.message}`, client);
                    }
                }
                
                await guild.leave().catch(e => console.error(`[guildCreate] Błąd podczas próby opuszczenia serwera ${guild.name} po wykryciu bana właściciela:`, e));
                client.logger.info(`[guildCreate] Bot opuścił serwer "${guild.name}" (${guild.id}) z powodu globalnego bana właściciela.`);
                return; 
            }
            client.logger.info(`[EVENT guildCreate] Bot poprawnie dołączył do serwera: ${guild.name} (ID: ${guild.id})`);
            
            try {
                const owner = await guild.fetchOwner().catch(() => null);
                if (owner && typeof owner.user.send === 'function') {
                    
                    const welcomeEmbed = new EmbedBuilder()
                        .setImage(client.config.embedImage)
                        .setColor('#0900af')
                        .setAuthor({ name: 'Dziękujemy za dodanie bota Ptaszunio', iconURL: 'https://cdn3.emoji.gg/emojis/784724-bluemoon.png', url: `${instance.siteUrl}/`}) 
                        .addFields(
                            {
                                name: '<a:prawastrzala:1496117387945185474> Dashboard',
                                value: `Zarządzaj swoim serwerem, przeglądaj statystyki i konfiguruj większość funkcji bota.\n[Otwórz Dashboard](${instance.siteUrl}/dashboard)`,
                                inline: false
                            },
                            {
                                name: '<a:prawastrzala:1496117387945185474> Dokumentacja',
                                value: `Zapoznaj się z pełną dokumentacją i wszystkimi dostępnymi komendami.\n[Przeczytaj Dokumentację](${instance.docsUrl})`,
                                inline: false
                            }
                        );

                    try {
                        await owner.user.send({ embeds: [welcomeEmbed] });
                        client.logger.info(`[guildCreate] Wysłano powitalną wiadomość do właściciela ${owner.user.tag} serwera ${guild.name}.`);
                    } catch (dmError) {
                        client.logger.warn(`[guildCreate] Nie udało się wysłać powitalnej wiadomości do właściciela ${owner.user.tag}. Błąd: ${dmError.message}`);
                    }
                }
            } catch (ownerMessageError) {
                console.error(`[guildCreate] Błąd podczas wysyłania wiadomości do właściciela serwera ${guild.name}:`, ownerMessageError);
            }
            
            try {
                await db.prepare("INSERT IGNORE INTO guilds (guildId, invite) VALUES (?, NULL)").run(guild.id);
                client.logger.info(`[DB guildCreate] Zainicjowano serwer ${guild.id} w tabeli guilds (zaproszenie: NULL).`);
            } catch (dbInsertError) {
                 console.error(`[DB guildCreate] Błąd podczas inicjalizacji serwera ${guild.id} w tabeli guilds:`, dbInsertError);
            }
            
            let invite = null;
            try {
                const botMember = guild.members.me || (await guild.members.fetch(client.user.id).catch(() => null));
                if (botMember) {
                    const targetChannel = guild.channels.cache.find(
                        (ch) => ch.isTextBased() && ch.permissionsFor(botMember).has([PermissionsBitField.Flags.CreateInstantInvite, PermissionsBitField.Flags.ViewChannel])
                    ) || guild.systemChannel; 

                    if (targetChannel) {
                        invite = await targetChannel.createInvite({ maxAge: 0, maxUses: 0, reason: "Automatyczne zaproszenie po dołączeniu bota Ptaszunio" }).catch(e => {
                            console.warn(`Nie udało się stworzyć zaproszenia dla serwera ${guild.name} (${guild.id}) na kanale ${targetChannel.name}: ${e.message}`);
                            return null;
                        });
                    } else {
                        console.warn(`Nie znaleziono odpowiedniego kanału do stworzenia zaproszenia na serwerze ${guild.name} (${guild.id})`);
                    }
                } else {
                     console.warn(`Nie udało się pobrać obiektu bota jako członka na serwerze ${guild.name} (${guild.id})`);
                }
            } catch (inviteError) {
                console.error(`Błąd podczas próby stworzenia zaproszenia dla serwera ${guild.name} (${guild.id}):`, inviteError);
            }
      
            let inviteURL = null;
            try {
                const botMember = guild.members.me || (await guild.members.fetch(client.user.id).catch(() => null));
                if (botMember) {
                    const targetChannel = guild.channels.cache.find(
                        (ch) => ch.isTextBased() && ch.permissionsFor(botMember).has([PermissionsBitField.Flags.CreateInstantInvite, PermissionsBitField.Flags.ViewChannel])
                    ) || guild.systemChannel;

                    if (targetChannel && targetChannel.permissionsFor(botMember).has(PermissionsBitField.Flags.CreateInstantInvite)) {
                        const invite = await targetChannel.createInvite({ maxAge: 0, maxUses: 0, reason: "Automatyczne zaproszenie po dołączeniu bota Ptaszunio" }).catch(e => {
                            console.warn(`Nie udało się stworzyć zaproszenia dla serwera ${guild.name} (${guild.id}) na kanale ${targetChannel.name}: ${e.message}`);
                            return null;
                        });
                        if (invite) inviteURL = invite.url;
                    } else {
                        console.warn(`[guildCreate] Nie znaleziono odpowiedniego kanału lub bot nie ma permisji do tworzenia zaproszeń na serwerze ${guild.name} (${guild.id})`);
                    }
                } else {
                    console.warn(`Nie udało się pobrać obiektu bota jako członka na serwerze ${guild.name} (${guild.id})`);
                }
            } catch (inviteError) {
                console.error(`Błąd podczas próby stworzenia zaproszenia dla serwera ${guild.name} (${guild.id}):`, inviteError);
            }            
            
            let notificationChannel = null;
            try {
                if (client?.channels?.fetch && client.config?.joinChannel) {
                    notificationChannel = client.channels.cache.get(client.config.joinChannel)
                        || await client.channels.fetch(client.config.joinChannel).catch(() => null);

                    if (!notificationChannel?.isTextBased?.()) {
                        console.warn(`[guildCreate] Kanał powiadomień (${client.config.joinChannel}) nie jest tekstowy.`);
                        notificationChannel = null;
                    } else {
                        const perms = notificationChannel.permissionsFor(client.user?.id);
                        if (!perms?.has(['SendMessages', 'ViewChannel', 'EmbedLinks'])) {
                            console.warn(`[guildCreate] Bot nie ma wymaganych uprawnień na kanale powiadomień.`);
                            notificationChannel = null;
                        }
                    }
                } else {
                    console.warn(`[guildCreate] client.channels lub joinChannel nie są dostępne. Pomijam wysyłanie powiadomienia.`);
                }
            } catch (err) {
                console.error(`[guildCreate] Błąd przy przygotowaniu kanału powiadomień:`, err);
                notificationChannel = null;
            }

            if (notificationChannel) {
                const owner = await guild.fetchOwner().catch(() => null);
                const ownerTag = owner ? owner.user.tag : 'Nieznany';
                const ownerCreationDate = owner ? `<t:${Math.floor(owner.user.createdTimestamp / 1000)}:D>` : 'N/A';

                const memberCountBots = guild.members.cache.filter(m => m.user.bot).size;
                const memberCountUsers = guild.memberCount - memberCountBots;

                const channelsCount = guild.channels.cache.size;
                const textChannelsCount = guild.channels.cache.filter(c => c.type === ChannelType.GuildText).size;
                const voiceChannelsCount = guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice).size;
                const categoryChannelsCount = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory).size;

                const boostLevel = guild.premiumTier;
                const boostCount = guild.premiumSubscriptionCount || 0;

                const creationTimestamp = Math.floor(guild.createdTimestamp / 1000);

                const container = new ContainerBuilder()
                    .setAccentColor(parseInt((client.config.successColor || '#57F287').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`# Bot Dołączył do Nowego Serwera!\n\n- <:wifilovepurple:1449099851923984424> **Nowy Serwer:** ${guild.name}\n- <a:purpleribbon:1449123587918139402> **ID Serwera:** \`${guild.id}\`\n- <:lavenderstar:1449099854411464756> **Data Utworzenia Serwera:** <t:${creationTimestamp}:D> (<t:${creationTimestamp}:R>)`)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Właściciel Serwera\n- <:tiktokpurple:1449099856000843927> **Tag:** \`${ownerTag}\`\n- <:lavenderstar:1449099854411464756> **ID:** \`${guild.ownerId}\`\n- <:pixelheartpurple:1449123584462033037> **Konto Utworzone:** ${ownerCreationDate}`)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Statystyki Członków\n- <a:purplepresent:1449123585909067989> **Całkowita liczba:** \`${guild.memberCount}\`\n- <:pixelheartpurple:1449123584462033037> **Użytkownicy:** \`${memberCountUsers}\`\n- <a:purpleribbon:1449123587918139402> **Boty:** \`${memberCountBots}\``)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Statystyki Kanałów\n- <:lavenderstar:1449099854411464756> **Całkowita liczba:** \`${channelsCount}\`\n- <:onegradient:1449099857523511378> **Tekstowe:** \`${textChannelsCount}\`\n- <:twogradient:1449099859151032380> **Głosowe:** \`${voiceChannelsCount}\`\n- <:three:1449099860300267652> **Kategorie:** \`${categoryChannelsCount}\``)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Statystyki Boostów\n- <:wifilovepurple:1449099851923984424> **Poziom Boostów:** \`${boostLevel}\`\n- <:tiktokpurple:1449099856000843927> **Liczba Boostów:** \`${boostCount}\``)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Link do Serwera\n${inviteURL ? `[Kliknij tutaj, aby dołączyć do serwera!](${inviteURL})` : "`Nie udało się wygenerować zaproszenia.`"}`)
                    )
                    .addSeparatorComponents((sep) => sep.setSpacing(1))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(`## Boty na Serwerze\n\`${guild.members.cache.filter(m => m.user.bot).map(b => b.user.tag).join(', ') || 'Brak botów'}\``)
                    )
                    .addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(client.config.embedImage || null)));

                await notificationChannel.send({
                    flags: ['IsComponentsV2'],
                    components: [container]
                }).catch(e => {
                    console.error(`[guildCreate] Błąd przy wysyłaniu container powitalnego do kanału powiadomień:`, e);
                });

                client.logger.info(`[guildCreate] Wysłano powiadomienie o dołączeniu do serwera ${guild.name} na kanał ${notificationChannel.name}.`);
            }

        } catch (error) {
            console.error(`[EVENT guildCreate] Krytyczny błąd dla serwera ${guild?.name || 'Nieznany'} (ID: ${guild?.id || 'Nieznane'}):`, error, error.stack);
        }
    }
};
