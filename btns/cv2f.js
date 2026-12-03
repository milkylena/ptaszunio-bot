const instance = require('../config/instance');
const {
    GuildMember,
    ContainerBuilder,
    ChannelType,
    MediaGalleryBuilder,
    OverwriteType,
    ButtonStyle,
} = require('discord.js');
const crypto = require('crypto');
const discordHtmlTranscripts = require('discord-html-transcripts');
const builders = require('@discordjs/builders');
const { createCompV2OnSyntax } = require('../utils/compv2syntax');
const db = require('../utils/mysql');

let ensureTicketInfraPromise = null;
async function ensureTicketInfra() {
    if (ensureTicketInfraPromise) return ensureTicketInfraPromise;
    ensureTicketInfraPromise = (async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS ticket_settings (
                guildId VARCHAR(64) PRIMARY KEY,
                transcriptChannelId VARCHAR(64) NULL,
                claimEnabled TINYINT(1) DEFAULT 1,
                createdAt BIGINT NULL,
                updatedAt BIGINT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS ticket_transcripts (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                transcriptToken VARCHAR(96) UNIQUE,
                guildId VARCHAR(64) NOT NULL,
                tid VARCHAR(64) NOT NULL,
                channelId VARCHAR(64) NOT NULL,
                authorId VARCHAR(64) NULL,
                closedById VARCHAR(64) NULL,
                participantIds TEXT,
                htmlContent LONGTEXT,
                createdAt BIGINT,
                INDEX idx_token (transcriptToken),
                INDEX idx_guild_tid (guildId, tid)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
    })();
    return ensureTicketInfraPromise;
}

function parseRoleMentionsToIds(mentionsRaw) {
    if (!mentionsRaw) return [];
    const matches = String(mentionsRaw).match(/<@&(\d+)>/g) || [];
    return matches.map((m) => m.replace('<@&', '').replace('>', ''));
}

function hasTicketSupportAccess(member, ticketRow) {
    if (!member || !ticketRow) return false;
    if (member.permissions?.has('ManageChannels')) return true;

    const roleIds = parseRoleMentionsToIds(ticketRow.mentions);
    if (!roleIds.length) return false;
    return roleIds.some((id) => member.roles?.cache?.has(id));
}

function escapeHtml(input) {
    return String(input || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

async function buildTicketTranscriptHtml(channel) {
    const attachment = await discordHtmlTranscripts.createTranscript(channel, {
        limit: -1,
        saveImages: true,
        returnType: 'buffer',
        poweredBy: false,
        fileName: `${channel.name}-transkrypcja`,
    });

    if (!attachment) return null;
    const transcriptBuffer = Buffer.isBuffer(attachment)
        ? attachment
        : Buffer.isBuffer(attachment?.attachment)
            ? attachment.attachment
            : Buffer.from(attachment?.attachment || '');
    return transcriptBuffer.toString('utf8');
}

module.exports = {
    async run(interaction, bot, ...args) {
        await ensureTicketInfra();

        if (!interaction.member || !(interaction.member instanceof GuildMember))
            return interaction.reply({
                content: 'Nie mam dostępu do wykonania żadnej czynności. Czy jestem w dobrym miejscu?',
                flags: ['Ephemeral'],
            });

        await interaction.deferReply({ flags: ['Ephemeral'] });

        const guildHasPremium = !!(await db.queryOne('SELECT guildId FROM premium WHERE guildId = ?', [
            interaction.guildId,
        ]));
        async function manageRoles(action, roles) {
            let uroles = interaction.member.roles;

            const initialRoles = uroles.cache.map((role) => role.id);

            switch (action) {
                case 'ar':
                    const rolesToAdd = roles.filter((role) => !uroles.cache.has(role));
                    if (rolesToAdd.length > 0) {
                        uroles = (await uroles.add(rolesToAdd)).roles;
                    }
                    break;

                case 'rr':
                    const rolesToRemove = roles.filter((role) => uroles.cache.has(role));
                    if (rolesToRemove.length > 0) {
                        uroles = (await uroles.remove(rolesToRemove)).roles;
                    }
                    break;

                case 'sr':
                    for (const rl of roles) {
                        if (uroles.cache.has(rl)) {
                            uroles = (await uroles.remove(rl)).roles;
                        } else {
                            uroles = (await uroles.add(rl)).roles;
                        }
                    }
                    break;

                case 'tr':
                    const rolesToToggle = roles.filter((role) => uroles.cache.has(role));
                    if (rolesToToggle.length === roles.length) {
                        uroles = (await uroles.remove(rolesToToggle)).roles;
                    } else {
                        uroles = (await uroles.add(roles)).roles;
                    }
                    break;

                case 'er':
                    const rta = [],
                        rtr = [];
                    for (const rl of roles) {
                        if (rl.startsWith('+') && !uroles.cache.has(rl.slice(1))) rta.push(rl.slice(1));
                        else if (rl.startsWith('-') && uroles.cache.has(rl.slice(1))) rtr.push(rl.slice(1));
                    }
                    if (rta.length) uroles = (await uroles.add(rta)).roles;
                    if (rtr.length) uroles = (await uroles.remove(rtr)).roles;
            }

            const newRoles = uroles.cache.map((role) => role.id);
            const addedRoles = newRoles.filter((role) => !initialRoles.includes(role));
            const removedRoles = initialRoles.filter((role) => !newRoles.includes(role));

            return { addedRoles, removedRoles };
        }

        switch (args[0]) {
            case 'ar':
            case 'rr':
            case 'sr':
            case 'tr':
            case 'er': {
                const { addedRoles, removedRoles } = await manageRoles(args[0], args.slice(1));
                if (addedRoles.length === 0 && removedRoles.length === 0) {
                    interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            (() => {
                                const cont = new ContainerBuilder().addTextDisplayComponents((text) =>
                                    text.setContent(
                                        '**Funkcja wykonana poprawnie!** Żadne role nie zostały zmienione.',
                                    ),
                                );
                                if (!guildHasPremium)
                                    cont.addMediaGalleryComponents((media) =>
                                        media.addItems((item) => item.setURL(bot.config.embedImage)),
                                    );
                                return cont;
                            })(),
                        ],
                    });
                    break;
                }
                interaction.editReply({
                    flags: ['IsComponentsV2'],
                    components: [
                        (() => {
                            const cont = new ContainerBuilder().addTextDisplayComponents(
                                (text) => text.setContent('# Role pomyślnie zmienione!'),
                                (text) =>
                                    text.setContent(
                                        `## Dodane role\n${addedRoles.length ? addedRoles.map((r) => `<@&${r}>`).join('\n') : 'Brak'}`,
                                    ),
                                (text) =>
                                    text.setContent(
                                        `## Usunięte role\n${removedRoles.length ? removedRoles.map((r) => `<@&${r}>`).join('\n') : 'Brak'}`,
                                    ),
                            );
                            if (!guildHasPremium)
                                cont.addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                );
                            return cont;
                        })(),
                    ],
                });
                break;
            }

            case 'copy':
                break;

            case 'fwd':
                break;
            case 'ct': {
                const _ctTid = `${interaction.guildId}-${args[1]}`;
                const data = await db.queryOne('SELECT * FROM tickets WHERE tid = ?', [_ctTid]);
                if (!data) {
                    console.warn('[TICKET_CT] Panel NOT FOUND in DB. tid=%s', _ctTid);
                    interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder()
                                .addTextDisplayComponents((text) =>
                                    text.setContent(
                                        `# Oops! Znaleziono błąd!\nPanel ticketu \`${args[1]}\` nie istnieje w tym serwerze. Może został usunięty — utwórz nowy panel przez dashboard lub komendę.\n-# Serwer: ${interaction.guildId}`,
                                    ),
                                )
                                .addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                ),
                        ],
                    });
                    break;
                }

                const existingTicket = await db.queryOne(
                    'SELECT channelId FROM open_tickets WHERE tid = ? AND author = ?',
                    [_ctTid, interaction.user.id],
                );
                if (existingTicket) {
                    interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder()
                                .addTextDisplayComponents((text) =>
                                    text.setContent(
                                        `# Masz już otwarty ticket tego typu!\nTwój ticket: <#${existingTicket.channelId}>`,
                                    ),
                                )
                                .addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                ),
                        ],
                    });
                    break;
                }

                const tickets = await db.query('SELECT tid FROM tickets WHERE tid LIKE ?', [
                    interaction.guildId + '-%',
                ]);
                if (tickets.length > 4 && !guildHasPremium) {
                    interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder()
                                .addTextDisplayComponents((text) =>
                                    text.setContent(
                                        '# Oops! Osiągnięto limit ticketów!\nTen serwer osiągnął limit 5 ticketów. Aby zwiększyć limit do 15, wykup premium!',
                                    ),
                                )
                                .addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                ),
                        ],
                    });
                    break;
                }

                const cperms = ['AttachFiles', 'EmbedLinks', 'AddReactions'].filter((p, i) => data.cperms & (1 << i));
                const creationparams = {
                    name: data.channelsyntxname.replace(/{{user}}/g, interaction.user.username),
                    type: ChannelType.GuildText,
                    permissionOverwrites: [
                        {
                            id: interaction.guild.roles.everyone,
                            deny: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'],
                        },
                        {
                            id: interaction.user.id,
                            allow: ['ViewChannel', 'SendMessages', 'ReadMessageHistory', ...cperms],
                        },
                        ...(data.mentions
                            ? data.mentions.split(', ').map((mention) => ({
                                  id: mention.replace(/^<@&?/, '').replace(/>$/g, ''),
                                  type: mention.startsWith('<@&') ? OverwriteType.Role : OverwriteType.Member,
                                  allow: [
                                      'ViewChannel',
                                      'SendMessages',
                                      'ReadMessageHistory',
                                      'AttachFiles',
                                      'EmbedLinks',
                                      'AddReactions',
                                  ],
                              }))
                            : []),
                    ],
                };
                if (data.category) creationparams.parent = data.category;

                const channel = await interaction.guild.channels.create(creationparams);

                let comps;
                try {
                    comps = createCompV2OnSyntax(data.startmessage, [
                        { from: /{{user}}/gi, to: `<@${interaction.user.id}>`, in: 'textDisplays' },
                        {
                            from: /{{user\.display_name}}/gi,
                            to: interaction.user.displayName,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{user\.avatar}}/gi,
                            to: interaction.user.displayAvatarURL({ size: 1024 }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{user\.avatar:static}}/gi,
                            to: interaction.user.displayAvatarURL({ size: 1024, forceStatic: true }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{user\.name}}/gi,
                            to: interaction.user.username,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{user\.id}}/gi,
                            to: interaction.user.id,
                            in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                        },
                        { from: /{{member}}/gi, to: `<@${interaction.user.id}>`, in: 'textDisplays' },
                        {
                            from: /{{member\.name}}/gi,
                            to: interaction.member.displayName,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{member\.avatar}}/gi,
                            to: interaction.member.displayAvatarURL({ size: 1024 }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{member\.avatar:static}}/gi,
                            to: interaction.member.displayAvatarURL({ size: 1024, forceStatic: true }),
                            in: ['url', 'textDisplays'],
                        },
                        { from: /{{server}}/gi, to: interaction.guild.name },
                        {
                            from: /{{server\.id}}/gi,
                            to: interaction.guild.id,
                            in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                        },
                        { from: /{{server\.icon}}/gi, to: interaction.guild.iconURL({ size: 1024 }), in: 'url' },
                    ]);
                } catch (error) {
                    console.error('[TICKET_CT] Invalid startmessage syntax for tid=%s, using fallback.', _ctTid, error);
                    const fallbackSyntax =
                        '::container<> [\n# Nowy ticket\nWitaj {{user}}! Opisz swój problem, a administracja wkrótce się odezwie.\n]';
                    comps = createCompV2OnSyntax(fallbackSyntax, [
                        { from: /{{user}}/gi, to: `<@${interaction.user.id}>`, in: 'textDisplays' },
                    ]);

                    await db
                        .execute('UPDATE tickets SET startmessage = ? WHERE tid = ?', [fallbackSyntax, _ctTid])
                        .catch((repairError) => {
                            console.error('[TICKET_CT] Failed to auto-repair startmessage for tid=%s', _ctTid, repairError);
                        });
                }

                if (bot.config.embedImage && !guildHasPremium) {
                    const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                    if (comps.length > 0 && comps[comps.length - 1] instanceof ContainerBuilder) {
                        comps[comps.length - 1].addMediaGalleryComponents(sep);
                    } else {
                        comps.push(sep);
                    }
                }

                let controlContainer = null;

                if (comps.length > 0 && comps[comps.length - 1] instanceof ContainerBuilder) {
                    controlContainer = comps[comps.length - 1];
                    controlContainer
                        .addSectionComponents((section) =>
                            section
                                .addTextDisplayComponents((text) => text.setContent('Otwórz panel obsługi'))
                                .setButtonAccessory((btn) =>
                                    btn
                                        .setCustomId('cv2f\u0000op')
                                        .setStyle(ButtonStyle.Secondary)
                                        .setLabel('Panel obsługi'),
                                ),
                        );
                } else {
                    controlContainer = new ContainerBuilder()
                        .setAccentColor(0x5865f2)
                        .addSectionComponents((section) =>
                            section
                                .addTextDisplayComponents((text) => text.setContent('Otwórz panel obsługi'))
                                .setButtonAccessory((btn) =>
                                    btn
                                        .setCustomId('cv2f\u0000op')
                                        .setStyle(ButtonStyle.Secondary)
                                        .setLabel('Panel obsługi'),
                                ),
                        );
                    comps.push(controlContainer);
                }

                await channel.send({
                    flags: ['IsComponentsV2'],
                    components: comps,
                });

                await db.execute('INSERT INTO open_tickets (tid, channelId, author) VALUES (?, ?, ?)', [
                    _ctTid,
                    channel.id,
                    interaction.user.id,
                ]);

                await db
                    .execute('UPDATE open_tickets SET addedUsers = ? WHERE channelId = ?', [
                        JSON.stringify({ creatorId: String(interaction.user.id) }),
                        channel.id,
                    ])
                    .catch((metaErr) => console.warn('[TICKET_CT] Failed to persist creatorId metadata:', metaErr?.message || metaErr));

                if (data.mentions) {
                    await channel
                        .send({
                            content: data.mentions,
                        })
                        .then((msg) => {
                            if (msg.deletable) setTimeout(() => msg.delete().catch(() => {}), 1000);
                        });
                }

                await interaction.editReply({
                    flags: ['IsComponentsV2'],
                    components: [
                        (() => {
                            const cont = new ContainerBuilder().addSectionComponents((section) =>
                                section
                                    .addTextDisplayComponents((text) =>
                                        text.setContent(`# Utworzono kanał ticketu!\nKanał: <#${channel.id}>`),
                                    )
                                    .setButtonAccessory((btn) =>
                                        btn
                                            .setStyle(ButtonStyle.Link)
                                            .setLabel('Zaprowadź mnie tam!')
                                            .setURL(channel.url),
                                    ),
                            );
                            if (!guildHasPremium)
                                cont.addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                );
                            return cont;
                        })(),
                    ],
                });
                break;
            }

            case 'op': {
                const open = await db.queryOne('SELECT tid, author FROM open_tickets WHERE channelId = ?', [interaction.channelId]);
                if (!open) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xff5555).addTextDisplayComponents((text) =>
                                text.setContent('# Brak ticketu\nTen kanał nie jest aktywnym ticketem.'),
                            ),
                        ],
                    });
                    break;
                }

                const ticket = await db.queryOne('SELECT mentions FROM tickets WHERE tid = ?', [open.tid]);
                if (!hasTicketSupportAccess(interaction.member, ticket)) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xff5555).addTextDisplayComponents((text) =>
                                text.setContent('# Brak dostępu\nPanel obsługi jest dostępny tylko dla ról obsługi ticketu.'),
                            ),
                        ],
                    });
                    break;
                }

                const cfg =
                    (await db.queryOne('SELECT claimEnabled FROM ticket_settings WHERE guildId = ?', [interaction.guildId])) ||
                    {};
                const claimEnabled = cfg.claimEnabled !== 0;

                await interaction.editReply({
                    flags: ['IsComponentsV2', 'Ephemeral'],
                    components: [
                        new ContainerBuilder()
                            .setAccentColor(0x5865f2)
                            .addTextDisplayComponents((text) =>
                                text.setContent('# Panel obsługi ticketu\nWybierz akcję dla bieżącego zgłoszenia.\n'),
                            )
                            .addSectionComponents(
                                (section) =>
                                    section
                                        .addTextDisplayComponents((text) => text.setContent('Przejmij ticket'))
                                        .setButtonAccessory((btn) =>
                                            btn
                                                .setCustomId('cv2f\u0000claim')
                                                .setStyle(ButtonStyle.Secondary)
                                                .setLabel('Przejmij')
                                                .setDisabled(!claimEnabled),
                                        ),
                                (section) =>
                                    section
                                        .addTextDisplayComponents((text) => text.setContent('Zamknij ticket i utwórz transkrypcję'))
                                        .setButtonAccessory((btn) =>
                                            btn
                                                .setCustomId('cv2f\u0000clt')
                                                .setStyle(ButtonStyle.Danger)
                                                .setLabel('Zamknij'),
                                        ),
                            )
                            .addMediaGalleryComponents((media) =>
                                media.addItems((item) => item.setURL(bot.config.embedImage)),
                            ),
                    ],
                });
                break;
            }

            case 'claim': {
                const open = await db.queryOne('SELECT tid, author, addedUsers FROM open_tickets WHERE channelId = ?', [
                    interaction.channelId,
                ]);
                if (!open) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xff5555).addTextDisplayComponents((text) =>
                                text.setContent('# Brak ticketu\nTen kanał nie jest aktywnym ticketem.'),
                            ),
                        ],
                    });
                    break;
                }

                const ticket = await db.queryOne('SELECT mentions FROM tickets WHERE tid = ?', [open.tid]);
                if (!hasTicketSupportAccess(interaction.member, ticket)) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xff5555).addTextDisplayComponents((text) =>
                                text.setContent('# Brak dostępu\nNie możesz przejąć tego ticketu.'),
                            ),
                        ],
                    });
                    break;
                }

                const cfg =
                    (await db.queryOne('SELECT claimEnabled FROM ticket_settings WHERE guildId = ?', [interaction.guildId])) ||
                    {};
                if (cfg.claimEnabled === 0) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xffcc66).addTextDisplayComponents((text) =>
                                text.setContent('# Przejmowanie wyłączone\nAdministrator wyłączył przejmowanie ticketów.'),
                            ),
                        ],
                    });
                    break;
                }

                let meta = {};
                try {
                    meta = JSON.parse(open.addedUsers || '{}');
                } catch {
                    meta = {};
                }

                if (meta.claimedBy && meta.claimedBy !== interaction.user.id) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xffcc66).addTextDisplayComponents((text) =>
                                text.setContent(`# Ticket już przejęty\nTicket jest już przejęty przez <@${meta.claimedBy}>.`),
                            ),
                        ],
                    });
                    break;
                }

                meta.claimedBy = interaction.user.id;
                meta.claimedAt = Date.now();
                await db.execute('UPDATE open_tickets SET addedUsers = ? WHERE channelId = ?', [
                    JSON.stringify(meta),
                    interaction.channelId,
                ]);

                await interaction.channel.send({
                    flags: ['IsComponentsV2'],
                    components: [
                        new ContainerBuilder().setAccentColor(0x4caf50).addTextDisplayComponents((text) =>
                            text.setContent(`## Ticket został przejęty przez <@${interaction.user.id}>.`),
                        )
                        .addMediaGalleryComponents((media) =>
                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                        ),
                    ],
                });
                await interaction.editReply({
                    flags: ['IsComponentsV2', 'Ephemeral'],
                    components: [
                        new ContainerBuilder().setAccentColor(0x4caf50).addTextDisplayComponents((text) =>
                            text.setContent('# Przejęto ticket.'),
                        )
                        .addMediaGalleryComponents((media) =>
                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                        ),
                    ],
                });
                break;
            }

            case 'clt': {
                const data = await db.queryOne('SELECT * FROM open_tickets WHERE channelId = ?', [interaction.channelId]);
                if (!data) {
                    interaction.editReply({
                        flags: ['IsComponentsV2'],
                        components: [
                            new ContainerBuilder()
                                .addTextDisplayComponents((text) =>
                                    text.setContent(
                                        '# Oops! Znaleziono błąd!\nTen kanał nie jest zarejestrowany jako ticket. Jeśli uważasz, że to błąd, skontaktuj się z administratorem serwera lub zgłoś ten błąd na serwerze wsparcia.',
                                    ),
                                )
                                .addMediaGalleryComponents((media) =>
                                    media.addItems((item) => item.setURL(bot.config.embedImage)),
                                ),
                        ],
                    });
                    break;
                }

                const ticket = await db.queryOne('SELECT mentions FROM tickets WHERE tid = ?', [data.tid]);
                if (!hasTicketSupportAccess(interaction.member, ticket)) {
                    await interaction.editReply({
                        flags: ['IsComponentsV2', 'Ephemeral'],
                        components: [
                            new ContainerBuilder().setAccentColor(0xff5555).addTextDisplayComponents((text) =>
                                text.setContent('# Nie możesz zamknąć tego ticketu.'),
                            )
                            .addMediaGalleryComponents((media) =>
                                media.addItems((item) => item.setURL(bot.config.embedImage)),
                            ),
                        ],
                    });
                    break;
                }

                const ticketCfg =
                    (await db.queryOne('SELECT transcriptChannelId FROM ticket_settings WHERE guildId = ?', [
                        interaction.guildId,
                    ])) || {};

                const transcriptHtml = await buildTicketTranscriptHtml(interaction.channel).catch((e) => {
                    console.error('[TICKET_TRANSCRIPT] build failed', e);
                    return null;
                });

                let creatorId = null;
                try {
                    const meta = JSON.parse(data.addedUsers || '{}');
                    if (meta && typeof meta.creatorId === 'string' && /^\d{17,20}$/.test(meta.creatorId)) {
                        creatorId = meta.creatorId;
                    }
                } catch {}
                if (!creatorId) {
                    const legacy = String(data.author || '').trim();
                    if (/^\d{17,20}$/.test(legacy)) creatorId = legacy;
                }
                const creatorDisplay = creatorId ? `<@${creatorId}>` : 'ID autora: nieznane';

                let transcriptUrl = null;
                if (transcriptHtml) {
                    const token = crypto.randomBytes(24).toString('hex');

                    const participantIds = new Set([String(data.author || ''), String(interaction.user.id || '')]);
                    try {
                        const msgs = await interaction.channel.messages.fetch({ limit: 200 });
                        for (const m of msgs.values()) {
                            if (m.author?.id) participantIds.add(String(m.author.id));
                        }
                    } catch {}

                    await db.execute(
                        `INSERT INTO ticket_transcripts (transcriptToken, guildId, tid, channelId, authorId, closedById, participantIds, htmlContent, createdAt)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            token,
                            interaction.guildId,
                            data.tid,
                            interaction.channelId,
                            creatorId,
                            String(interaction.user.id),
                            JSON.stringify(Array.from(participantIds).filter(Boolean)),
                            transcriptHtml,
                            Date.now(),
                        ],
                    ).catch((e) => console.error('[TICKET_TRANSCRIPT] db insert failed', e));

                    transcriptUrl = `${instance.siteUrl}/support/ticket-transcript/${token}`;
                }

                if (transcriptHtml && ticketCfg.transcriptChannelId) {
                    const transcriptChannel = interaction.guild.channels.cache.get(ticketCfg.transcriptChannelId);
                    if (transcriptChannel) {
                        await transcriptChannel
                            .send({
                                flags: ['IsComponentsV2'],
                                components: [
                                    new ContainerBuilder().setAccentColor(0x5865f2).addTextDisplayComponents((text) =>
                                        text.setContent(
                                            `## Transkrypcja ticketu\nKanał: #${interaction.channel?.name || 'nieznany'} (${interaction.channelId})\nAutor: ${creatorDisplay}\nZamknięte przez: <@${interaction.user.id}>\n${transcriptUrl ? `Link: ${transcriptUrl}` : 'Brak linku transkrypcji.'}`,
                                        ),
                                    )
                                    .addMediaGalleryComponents((media) =>
                                        media.addItems((item) => item.setURL(bot.config.embedImage)),
                                    ),
                                ],
                            })
                            .catch((e) => console.error('[TICKET_TRANSCRIPT] send failed', e));
                    }
                }

                if (creatorId) {
                    try {
                        const authorUser = await bot.users.fetch(creatorId);
                        if (authorUser) {
                            await authorUser.send({
                                flags: ['IsComponentsV2'],
                                components: [
                                    new ContainerBuilder()
                                        .setAccentColor(0x5865f2)
                                        .addTextDisplayComponents((text) =>
                                            text.setContent(
                                                `# Twój ticket został zamknięty\nSerwer: **${interaction.guild?.name || 'Nieznany serwer'}**\nZamknięte przez: <@${interaction.user.id}>\n${transcriptUrl ? `Transkrypcja: ${transcriptUrl}` : 'Transkrypcja nie została wygenerowana.'}`,
                                            ),
                                        )
                                        .addMediaGalleryComponents((media) =>
                                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                                        ),
                                ],
                            });
                        }
                    } catch (dmError) {
                        console.warn('[TICKET_DM] Nie udało się wysłać DM do autora ticketu:', dmError?.message || dmError);
                    }
                }

                await interaction.editReply({
                    flags: ['IsComponentsV2', 'Ephemeral'],
                    components: [
                        new ContainerBuilder().setAccentColor(0xff8844).addTextDisplayComponents((text) =>
                            text.setContent(
                                `# Za chwilę ticket zostanie usunięty.${transcriptUrl ? `\nTranskrypcja: ${transcriptUrl}` : ''}`,
                            ),
                        )
                        .addMediaGalleryComponents((media) =>
                            media.addItems((item) => item.setURL(bot.config.embedImage)),
                        ),
                    ],
                });
                setTimeout(async () => {
                    if (interaction.channel.deletable) await interaction.channel.delete('Ticket closed');
                    await db.execute('DELETE FROM open_tickets WHERE channelId = ?', [interaction.channelId]);
                }, 5000);
                break;
            }
        }

    },
};
