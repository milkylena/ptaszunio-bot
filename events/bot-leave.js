const db = require('../utils/mysql');
const {
    EmbedBuilder,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
} = require('discord.js');

async function resolveGuildOwnerUser(guild, client) {
    if (!guild?.ownerId) {
        return null;
    }

    const ownerMember = await guild.fetchOwner().catch(() => null);
    if (ownerMember?.user) {
        return ownerMember.user;
    }

    return client?.users?.fetch ? client.users.fetch(guild.ownerId).catch(() => null) : null;
}

const guildDeleteCache = {
    processed: new Map(),
    CACHE_TTL: 30 * 60 * 1000,
};

function cleanOldCacheEntries() {
    const now = Date.now();
    for (const [key, timestamp] of guildDeleteCache.processed) {
        if (now - timestamp > guildDeleteCache.CACHE_TTL) {
            guildDeleteCache.processed.delete(key);
            console.log(`[guildDelete] Usunięto z cache: ${key} (stary wpis)`);
        }
    }
}

setInterval(cleanOldCacheEntries, 5 * 60 * 1000);

module.exports = {
    name: 'guildDelete',
    once: false,
    async execute(guild, client) {
        try {
            if (!guild || !guild.id) {
                console.warn(`[EVENT guildDelete] Otrzymano zdarzenie guildDelete bez poprawnego obiektu guild.`);
                return;
            }

            const isClientReady =
                typeof client?.isReady === 'function' ? client.isReady() : Boolean(client?.readyTimestamp);
            if (!isClientReady) {
                console.debug(
                    `[EVENT guildDelete] Pomijam zdarzenie dla ${guild.id} przed clientReady (ochrona przed ghost event przy starcie).`,
                );
                return;
            }

            const guildId = guild.id;
            const now = Date.now();

            const cacheKey = `guildDelete:${guildId}`;
            if (guildDeleteCache.processed.has(cacheKey)) {
                console.log(`[EVENT guildDelete] Pomijam już przetworzone usunięcie serwera ${guildId}`);
                return;
            }

            guildDeleteCache.processed.set(cacheKey, Date.now());

            if (guildDeleteCache.processed.size > 1000) {
                const entries = Array.from(guildDeleteCache.processed.entries())
                    .sort((a, b) => a[1] - b[1])
                    .slice(100);
                guildDeleteCache.processed = new Map(entries);
            }

            console.log(
                `[EVENT guildDelete] Bot został usunięty z serwera: ${guild.name || 'Nieznana nazwa'} (ID: ${guildId})`,
            );

            if (client.guilds.cache.has(guildId)) {
                console.log(
                    `[EVENT guildDelete] Serwer ${guildId} NADAL istnieje w cache bota. To może być fałszywy event.`,
                );

                setTimeout(() => {
                    if (client.guilds.cache.has(guildId)) {
                        console.log(
                            `[EVENT guildDelete] Serwer ${guildId} nadal istnieje po 5s. IGNORUJĘ usuwanie z bazy.`,
                        );
                        guildDeleteCache.processed.delete(cacheKey);
                    } else {
                        console.log(
                            `[EVENT guildDelete] Serwer ${guildId} został usunięty podczas oczekiwania. Przetwarzam...`,
                        );
                        this.processGuildDeletion(guild, client);
                    }
                }, 5000);
                return;
            }

            await this.processGuildDeletion(guild, client);
        } catch (error) {
            console.error(`[EVENT guildDelete] Błąd podczas przetwarzania zdarzenia guildDelete:`, error);
        }
    },

    async processGuildDeletion(guild, client) {
        const guildId = guild.id;

        console.log(`[PROCESS guildDelete] Przetwarzam usunięcie serwera ${guildId}`);

        const today = new Date().toISOString().split('T')[0];

        await db
            .prepare(
                `
            UPDATE guild_join_log 
            SET left_at = ?, member_count = ?
            WHERE guild_id = ? AND left_at IS NULL
        `,
            )
            .run(Date.now(), guild.memberCount || 0, guildId);

        const existing = await db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);
        if (existing) {
            await db.prepare('UPDATE daily_stats SET servers_left = servers_left + 1 WHERE date = ?').run(today);
        } else {
            await db
                .prepare(
                    `
                INSERT INTO daily_stats (date, servers_joined, servers_left, members_joined_via_bot, total_servers)
                VALUES (?, 0, 1, 0, ?)
            `,
                )
                .run(today, client.guilds.cache.size);
        }

        try {
            await db.prepare('DELETE FROM guilds WHERE guildId = ?').run(guildId);
            await db.prepare('DELETE FROM adsCheck WHERE guildId = ?').run(guildId);
            await db.prepare('DELETE FROM ads WHERE id = ?').run(guildId);
            await db.prepare('DELETE FROM premium WHERE guildId = ?').run(guildId);
            console.log(`[DB guildDelete] Usunięto wpisy dla serwera ${guildId} z bazy danych.`);
        } catch (dbError) {
            console.error(`[DB guildDelete] Błąd podczas usuwania danych dla serwera ${guildId}:`, dbError);
        }

        let notificationChannel = null;
        try {
            if (client?.channels?.fetch && client.config?.leaveChannel) {
                notificationChannel =
                    client.channels.cache.get(client.config.leaveChannel) ||
                    (await client.channels.fetch(client.config.leaveChannel).catch(() => null));

                if (!notificationChannel?.isTextBased?.()) {
                    console.warn(`[guildDelete] Kanał powiadomień (${client.config.leaveChannel}) nie jest tekstowy.`);
                    notificationChannel = null;
                } else {
                    const perms = notificationChannel.permissionsFor(client.user?.id);
                    if (!perms?.has(['SendMessages', 'ViewChannel', 'EmbedLinks'])) {
                        console.warn(`[guildDelete] Bot nie ma wymaganych uprawnień na kanale powiadomień.`);
                        notificationChannel = null;
                    }
                }
            } else {
                console.warn(
                    `[guildDelete] client.channels lub leaveChannel nie są dostępne. Pomijam wysyłanie powiadomienia.`,
                );
            }
        } catch (err) {
            console.error(`[guildDelete] Błąd przy przygotowaniu kanału powiadomień:`, err);
            notificationChannel = null;
        }

        if (notificationChannel) {
            const container = new ContainerBuilder()
                .setAccentColor(parseInt((client.config?.errorColor || '#FF0000').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `# Bot Został Usunięty z Serwera!\n\n- <:lavenderstar:1449099854411464756> **Nazwa Serwera:** ${guild.name || 'Nieznana Nazwa'}\n- <:wifilovepurple:1449099851923984424> **ID Serwera:** \`${guild.id}\`\n- <a:purpleribbon:1449123587918139402> **Liczba Członków:** ${guild.memberCount || 'N/A'}`,
                    ),
                )
                .addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(client.config.embedImage || null)),
                );

            await notificationChannel
                .send({
                    flags: ['IsComponentsV2'],
                    components: [container],
                })
                .catch((e) => {
                    console.error(`[guildDelete] Błąd przy wysyłaniu container usunięcia:`, e);
                });

            console.log(
                `[guildDelete] Wysłano powiadomienie o opuszczeniu serwera ${guild.name || guild.id} na kanał ${notificationChannel.name}.`,
            );
        }

        try {
            const ownerUser = await resolveGuildOwnerUser(guild, client);

            if (ownerUser) {
                const dmChannel = await ownerUser.createDM().catch(() => null);

                if (dmChannel) {
                    const container = new ContainerBuilder()
                        .setAccentColor(parseInt('#150195'.replace(/^#/, ''), 16))
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `# Zostałem Wyrzucony.. <a:serducho:1498046503514673384>\n\nWłaśnie opuściłem Twój serwer **${guild.name}**. Moja deweloperka chce poznać powód Twojej decyzji, aby mnie ulepszyć.`,
                            ),
                            new TextDisplayBuilder().setContent(
                                `**<a:prawastrzala:1496117387945185474> Dlaczego to ważne?**\nTwoja opinia pomoże nam ulepszyć mnie dla innych użytkowników.`,
                            ),
                            new TextDisplayBuilder().setContent(
                                `**<a:prawastrzala:1496117387945185474> Co możemy poprawić?**\nKliknij przycisk poniżej, aby wypełnić krótką ankietę.`,
                            ),
                        )
                        .addSeparatorComponents((sep) => sep.setSpacing(1))
                        .addActionRowComponents((row) =>
                            row.addComponents(
                                new ButtonBuilder()
                                    .setCustomId(`feedback_modal_${guild.id}`)
                                    .setLabel('Wypełnij ankietę')
                                    .setStyle(ButtonStyle.Primary),
                            ),
                        );

                    await dmChannel
                        .send({
                            flags: ['IsComponentsV2'],
                            components: [container],
                        })
                        .catch((e) => {
                            console.error(`[guildDelete] Błąd przy wysyłaniu wiadomości DM do właściciela:`, e);
                        });

                    console.log(
                        `[guildDelete] Wysłano prośbę o feedback do właściciela serwera ${guild.name} (${ownerUser.tag})`,
                    );
                } else {
                    console.warn(
                        `[guildDelete] Nie udało się utworzyć kanału DM z właścicielem serwera ${guild.name || guild.id}`,
                    );
                }
            } else {
                console.warn(
                    `[guildDelete] Nie udało się pobrać właściciela serwera ${guild.name || guild.id} (ownerId: ${guild.ownerId || 'brak'})`,
                );
            }
        } catch (dmError) {
            console.error(`[guildDelete] Błąd podczas próby wysłania wiadomości DM:`, dmError);
        }
    },
};
