const { ChannelType, PermissionsBitField } = require('discord.js');
const db = require('../utils/mysql');
const { getWarsawDateString, getWarsawDayBounds } = require('../utils/time');
const logsHandler = require('./logsHandler');

async function recordVoiceMinutes(guildId, userId, startTime, endTime) {
    if (!startTime || !endTime || endTime <= startTime) return;
    
    let cursor = new Date(startTime);

    while (cursor < endTime) {
        const dateStr = getWarsawDateString(cursor);
        const { end } = getWarsawDayBounds(dateStr);
        const segmentEnd = end < endTime ? end : endTime;
        const minutesToRecord = Math.floor((segmentEnd - cursor) / 60000);

        if (minutesToRecord > 0) {
            await db.prepare(`
                INSERT INTO user_voice_stats (guildId, userId, date, voice_minutes, last_voice_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                    voice_minutes = voice_minutes + VALUES(voice_minutes),
                    last_voice_at = VALUES(last_voice_at)
            `).run(guildId, userId, dateStr, minutesToRecord);
        }

        cursor = segmentEnd;
    }
}

function logVoice(bot, level, message, meta) {
    if (bot?.logger && typeof bot.logger[level] === 'function') {
        bot.logger[level](message, meta || undefined);
        return;
    }
    const prefix = level.toUpperCase();
    if (meta) {
        console.log(`[${prefix}] ${message}`, meta);
    } else {
        console.log(`[${prefix}] ${message}`);
    }
}

async function closeDanglingSessions(bot, guildId, userId, excludeChannelId, now, reason) {
    const openSessions = await db.prepare(`
        SELECT id, joinTime, channelId
        FROM voice_sessions
        WHERE userId = ? AND guildId = ? AND leaveTime IS NULL
    `).all(userId, guildId);

    for (const session of openSessions) {
        if (excludeChannelId && session.channelId === excludeChannelId) continue;
        const joinTime = new Date(session.joinTime);
        await recordVoiceMinutes(guildId, userId, joinTime, now);
        await db.prepare(`
            UPDATE voice_sessions
            SET leaveTime = ?, duration = ?
            WHERE id = ?
        `).run(now, Math.floor((now - joinTime) / 1000), session.id);

        logVoice(bot, 'warn', '[VOICE] Zamknieto wiszaca sesje glosowa', {
            guildId,
            userId,
            channelId: session.channelId,
            reason
        });
    }

    return openSessions;
}

module.exports = {
    name: 'voiceStateUpdate',
    once: false,

    async execute(oldState, newState, bot) {
        try {
            const guild = newState?.guild || oldState?.guild;
            if (!guild) {
                bot.logger.warn('[VOICE] Brak guild w voiceStateUpdate');
                return;
            }

            const settings = await db.prepare('SELECT autoVoiceChannel, autoVoiceName FROM guilds WHERE guildId = ?').get(guild.id);

            const member = newState?.member || oldState?.member || null;
            const userId = newState?.id || oldState?.id || member?.id || newState?.userId || oldState?.userId;
            if (!userId) {
                bot.logger.warn('[VOICE] Brak userId w voiceStateUpdate', {
                    guildId: guild.id,
                    newStateId: newState?.id,
                    oldStateId: oldState?.id
                });
                return;
            }

            logVoice(bot, 'debug', '[VOICE] Zdarzenie voiceStateUpdate', {
                guildId: guild.id,
                userId,
                oldChannelId: oldState?.channelId || null,
                newChannelId: newState?.channelId || null
            });

            const now = new Date();

            if (!oldState.channelId && newState.channelId) {
                const openSessions = await closeDanglingSessions(
                    bot,
                    guild.id,
                    userId,
                    newState.channelId,
                    now,
                    'join_without_leave'
                );

                const sameChannelSession = openSessions.find((s) => s.channelId === newState.channelId);
                if (sameChannelSession) {
                    logVoice(bot, 'warn', '[VOICE] Istnieje aktywna sesja dla tego samego kanalu, pomijam INSERT', {
                        guildId: guild.id,
                        userId,
                        channelId: newState.channelId
                    });
                } else {
                    await db.prepare(`
                        INSERT INTO voice_sessions (userId, guildId, channelId, joinTime)
                        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                    `).run(userId, guild.id, newState.channelId);

                    logVoice(bot, 'debug', '[VOICE] Start sesji glosowej', {
                        guildId: guild.id,
                        userId,
                        channelId: newState.channelId
                    });
                }
            }
            else if (oldState.channelId && !newState.channelId) {
                const session = await db.prepare(`
                    SELECT id, joinTime FROM voice_sessions
                    WHERE userId = ? AND guildId = ? AND channelId = ? AND leaveTime IS NULL
                    ORDER BY joinTime DESC LIMIT 1
                `).get(userId, guild.id, oldState.channelId);

                if (session) {
                    const joinTime = new Date(session.joinTime);
                    
                    await recordVoiceMinutes(guild.id, userId, joinTime, now);
                    
                    await db.prepare(`
                        UPDATE voice_sessions
                        SET leaveTime = CURRENT_TIMESTAMP, duration = ?
                        WHERE id = ?
                    `).run(Math.floor((now - joinTime) / 1000), session.id);

                    logVoice(bot, 'debug', '[VOICE] Koniec sesji glosowej', {
                        guildId: guild.id,
                        userId,
                        channelId: oldState.channelId
                    });
                }

                await closeDanglingSessions(bot, guild.id, userId, null, now, 'leave_cleanup');
            }
            else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
                const session = await db.prepare(`
                    SELECT id, joinTime FROM voice_sessions
                    WHERE userId = ? AND guildId = ? AND channelId = ? AND leaveTime IS NULL
                    ORDER BY joinTime DESC LIMIT 1
                `).get(userId, guild.id, oldState.channelId);

                if (session) {
                    const joinTime = new Date(session.joinTime);
                    
                    await recordVoiceMinutes(guild.id, userId, joinTime, now);
                    
                    await db.prepare(`
                        UPDATE voice_sessions
                        SET leaveTime = ?, duration = ?
                        WHERE id = ?
                    `).run(now, Math.floor((now - joinTime) / 1000), session.id);

                    logVoice(bot, 'debug', '[VOICE] Zmiana kanalu - zamknieto stara sesje', {
                        guildId: guild.id,
                        userId,
                        oldChannelId: oldState.channelId
                    });
                }

                await closeDanglingSessions(bot, guild.id, userId, oldState.channelId, now, 'move_cleanup');

                await db.prepare(`
                    INSERT INTO voice_sessions (userId, guildId, channelId, joinTime)
                    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                `).run(userId, guild.id, newState.channelId);

                logVoice(bot, 'debug', '[VOICE] Zmiana kanalu - start nowej sesji', {
                    guildId: guild.id,
                    userId,
                    newChannelId: newState.channelId
                });
            }
            
            if (!settings?.autoVoiceChannel) return;

            const creatorChannel = guild.channels.cache.get(settings.autoVoiceChannel);
            if (!creatorChannel) return;

            if (newState.channelId === creatorChannel.id && oldState.channelId !== creatorChannel.id) {
                const memberLocal = newState.member;
                const channelName = settings.autoVoiceName.replace(/{user}/gi, member.displayName);
                
                const newChannel = await guild.channels.create({
                    name: channelName,
                    type: ChannelType.GuildVoice,
                    parent: creatorChannel.parent,
                    permissionOverwrites: [
                        {
                            id: member.id,
                            allow: [
                                PermissionsBitField.Flags.ViewChannel,
                                PermissionsBitField.Flags.Connect,
                                PermissionsBitField.Flags.Speak,
                                PermissionsBitField.Flags.Stream,
                                PermissionsBitField.Flags.UseVAD,
                                PermissionsBitField.Flags.PrioritySpeaker,
                                PermissionsBitField.Flags.ManageChannels,
                                PermissionsBitField.Flags.MuteMembers,
                                PermissionsBitField.Flags.DeafenMembers,
                                PermissionsBitField.Flags.MoveMembers
                            ]
                        },
                        ...creatorChannel.permissionOverwrites.cache.map(overwrite => overwrite)
                    ]
                });

                await memberLocal.voice.setChannel(newChannel);

                bot.logger.info(`[AUTO-VOICE] Utworzono kanał ${newChannel.name} dla ${memberLocal.user.tag} z pełnymi permisjami`);
            }

            if (oldState.channelId && oldState.channelId !== creatorChannel.id && newState.channelId !== oldState.channelId) {
                const oldChannel = guild.channels.cache.get(oldState.channelId);
                
                if (oldChannel && oldChannel.parent === creatorChannel.parent && 
                    oldChannel.id !== creatorChannel.id && oldChannel.members.size === 0) {
                    
                    await oldChannel.delete();
                    bot.logger.info(`[AUTO-VOICE] Usunięto pusty kanał ${oldChannel.name}`);
                }
            }

                if (!newState.guild) return;

    const guildId = newState.guild.id;

    const memberForLog = newState.member || oldState.member || member;

    if (!oldState.channelId && newState.channelId) {
            logsHandler.execute({
                guildId: guild.id,
                type: 'voice_join',
                user: memberForLog,
                channel: newState.channel
            }, bot);
    }
    
    if (oldState.channelId && !newState.channelId) {
            logsHandler.execute({
                guildId: guild.id,
                type: 'voice_leave',
                user: memberForLog,
                channel: oldState.channel
            }, bot);
    }
    
    if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
            logsHandler.execute({
                guildId: guild.id,
                type: 'voice_move',
                user: memberForLog,
                extra: { oldChannel: oldState.channel, newChannel: newState.channel }
            }, bot);
    }
    
    if (oldState.streaming !== newState.streaming) {
        logsHandler.execute({
            guildId: guildId,
            type: 'voice_update',
            user: newState.member.user,
            channel: newState.channel,
            message: null,
            extra: {
                type: newState.streaming ? 'started_streaming' : 'stopped_streaming'
            }
        }, bot);
    }
    
    if (oldState.selfMute !== newState.selfMute || oldState.selfDeaf !== newState.selfDeaf) {
        const changes = [];
        if (oldState.selfMute !== newState.selfMute) changes.push(newState.selfMute ? 'Wyciszył się' : 'Odciszył się');
        if (oldState.selfDeaf !== newState.selfDeaf) changes.push(newState.selfDeaf ? 'Zdeafował się' : 'Odeafował się');
        
        if (changes.length > 0) {
            logsHandler.execute({
                guildId: guildId,
                type: 'voice_update',
                user: newState.member.user,
                channel: newState.channel,
                message: null,
                extra: {
                    type: 'self_status',
                    changes: changes
                }
            }, bot);      
        }
    }

        } catch (error) {
            bot.logger.error(`[AUTO-VOICE] Błąd obsługi kanałów głosowych: ${error.message}`);
        }
    },
};
