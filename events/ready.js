const instance = require('../config/instance');
const db = require('../utils/mysql');
const { EmbedBuilder, ActivityType, ChannelType } = require('discord.js');
const fs = require('fs');
const schedule = require('node-schedule');
const ChartGenerator = require('../utils/chartGenerator.js');
const path = require('path');
const { getLocalShardIds, getTotalShardCount } = require('../utils/sharding');
const { getWarsawDateString, getWarsawDayBounds } = require('../utils/time');
const { AutoPoster } = require("topgg-autoposter");

const STATS_RETENTION_DAYS = parseInt(process.env.STATS_RETENTION_DAYS || '180', 10);

const PREMIUM_AVATAR_URL = process.env.PREMIUM_AVATAR_URL || 'https://i.imgur.com/Xy5lMLv.png';
const PREMIUM_BANNER_URL = process.env.PREMIUM_BANNER_URL || 'https://i.imgur.com/TUoE5Zk.png';
const PREMIUM_NICK = process.env.PREMIUM_NICK || 'Ptaszunio Premium';

const BRANDING_COOLDOWN_HOURS = parseFloat(process.env.BRANDING_COOLDOWN_HOURS || '6');
const BRANDING_COOLDOWN_MS = Number.isFinite(BRANDING_COOLDOWN_HOURS)
    ? Math.max(0, Math.floor(BRANDING_COOLDOWN_HOURS * 60 * 60 * 1000))
    : 6 * 60 * 60 * 1000;
const brandingCooldownByGuild = new Map();
let brandingGlobalCooldownUntil = 0;

function isAvatarRateLimitError(error) {
    const msg = String(error?.message || '');
    return (
        msg.includes('AVATAR_RATE_LIMIT') ||
        /changing your avatar too fast/i.test(msg) ||
        /avatar.*rate.*limit/i.test(msg)
    );
}

function canAttemptBranding(guildId) {
    const now = Date.now();
    if (now < brandingGlobalCooldownUntil) return false;
    const until = brandingCooldownByGuild.get(guildId) || 0;
    return now >= until;
}

function markBrandingCooldown(guildId, error = null) {
    const until = Date.now() + BRANDING_COOLDOWN_MS;
    brandingCooldownByGuild.set(guildId, until);
    if (error && isAvatarRateLimitError(error)) {
        brandingGlobalCooldownUntil = Math.max(brandingGlobalCooldownUntil, until);
    }
}

function setupTopggPoster(bot) {
    const token = String(process.env.TOPGG_TOKEN || '').trim();
    if (!token) return null;

    const intervalMs = Math.max(900000, parseInt(process.env.TOPGG_INTERVAL_MS || '1800000', 10));
    const baseBackoffMs = Math.max(10000, parseInt(process.env.TOPGG_BACKOFF_BASE_MS || '60000', 10));
    const maxBackoffMs = Math.max(baseBackoffMs, parseInt(process.env.TOPGG_BACKOFF_MAX_MS || '1800000', 10));

    let consecutiveErrors = 0;
    let backoffTimer = null;
    const poster = AutoPoster(token, bot, { interval: intervalMs, postOnStart: true, startPosting: true });

    const scheduleRestart = (delayMs) => {
        if (backoffTimer) return;
        poster.stop();
        backoffTimer = setTimeout(() => {
            backoffTimer = null;
            poster.start();
        }, delayMs);
        backoffTimer.unref?.();
    };

    poster.on('posted', () => {
        consecutiveErrors = 0;
        bot.logger?.debug?.('Top.gg ・ posted');
    });

    poster.on('error', (err) => {
        const status = err?.status ?? err?.code ?? err?.response?.status;
        const msg = String(err?.message || '');

        if (status === 401 || status === 403 || /unauthorized|forbidden/i.test(msg)) {
            bot.logger?.warn?.('Top.gg ・ błąd autoryzacji (sprawdź TOPGG_TOKEN) — wyłączam autopost');
            poster.stop();
            return;
        }

        consecutiveErrors++;
        const exp = Math.min(consecutiveErrors - 1, 6);
        const jitter = Math.floor(Math.random() * 5000);
        const delayMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** exp) + jitter;

        bot.logger?.warn?.(`Top.gg ・ błąd (${status || 'unknown'}) — backoff ${Math.ceil(delayMs / 1000)}s`);
        scheduleRestart(delayMs);
    });

    return poster;
}

let chalk;
const today = new Date().toISOString().split('T')[0];
const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - i));
    return date.toISOString().split('T')[0];
});

async function applyGuildBranding(bot, guildId, forceReset = false) {
    try {
        const guild = bot.guilds.cache.get(guildId);
        if (!guild || !guild.members.me) return;

        if (forceReset) {
            await guild.members
                .editMe({
                    nick: null,
                    avatar: null,
                    banner: null,
                })
                .catch((e) => {
                    bot.logger.warn(`[BRANDING] Błąd przy resetowaniu brandingu na ${guild.name}: ${e.message}`);
                });
            bot.logger.info(`[BRANDING] Zresetowano branding na serwerze ${guild.name}`);
            return;
        }

        const customization = await db
            .prepare(
                'SELECT customBotName, customBotAvatarUrl, customBotBannerUrl FROM guilds WHERE guildId = ? AND ((customBotName IS NOT NULL AND customBotName != "") OR (customBotAvatarUrl IS NOT NULL AND customBotAvatarUrl != "") OR (customBotBannerUrl IS NOT NULL AND customBotBannerUrl != ""))',
            )
            .get(guildId);

        if (customization) {
            const editMeData = {};
            if (customization.customBotName) editMeData.nick = customization.customBotName;
            if (customization.customBotAvatarUrl) editMeData.avatar = customization.customBotAvatarUrl;
            if (customization.customBotBannerUrl) editMeData.banner = customization.customBotBannerUrl;

            if (Object.keys(editMeData).length > 0) {
                await guild.members.editMe(editMeData).catch((e) => {
                    bot.logger.warn(`[BRANDING] Błąd przy aplikowaniu customizacji na ${guild.name}: ${e.message}`);
                });
                bot.logger.info(`[BRANDING] Zastosowano customizację na serwerze ${guild.name}`);
            }
            return;
        }

        const hasPremium = await db
            .prepare(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
            )
            .get(guildId, Date.now());

        if (hasPremium) {
            if (!canAttemptBranding(guildId)) return;
            try {
                await guild.members.editMe({
                    nick: PREMIUM_NICK,
                    avatar: PREMIUM_AVATAR_URL,
                    banner: PREMIUM_BANNER_URL,
                });
                bot.logger.info(`[BRANDING] Zastosowano premium branding na serwerze ${guild.name}`);
                markBrandingCooldown(guildId);
            } catch (e) {
                bot.logger.warn(`[BRANDING] Błąd przy aplikowaniu premium brandingu na ${guild.name}: ${e.message}`);
                markBrandingCooldown(guildId, e);
            }
        } else {
            await guild.members
                .editMe({
                    nick: null,
                    avatar: null,
                    banner: null,
                })
                .catch((e) => {
                    bot.logger.warn(`[BRANDING] Błąd przy resetowaniu do domyślnego na ${guild.name}: ${e.message}`);
                });
        }
    } catch (error) {
        bot.logger.error(`[BRANDING] Błąd dla serwera ${guildId}:`, error);
    }
}

async function applyBotCustomizations(bot) {
    try {
        const customizations = await db
            .prepare(
                'SELECT guildId, customBotName, customBotAvatarUrl, customBotBannerUrl FROM guilds WHERE (customBotName IS NOT NULL AND customBotName != "") OR (customBotAvatarUrl IS NOT NULL AND customBotAvatarUrl != "") OR (customBotBannerUrl IS NOT NULL AND customBotBannerUrl != "")',
            )
            .all();

        const premiumGuilds = await db
            .prepare('SELECT guildId FROM premium WHERE (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)')
            .all(Date.now());
        const premiumGuildIds = new Set(premiumGuilds.map((g) => g.guildId));

        let appliedCount = 0;
        let premiumBrandingCount = 0;

        for (const cust of customizations) {
            try {
                const guild = bot.guilds.cache.get(cust.guildId);
                if (!guild || !guild.members.me) continue;

                const editMeData = {};
                if (cust.customBotName) {
                    editMeData.nick = cust.customBotName;
                }
                if (cust.customBotAvatarUrl) {
                    editMeData.avatar = cust.customBotAvatarUrl;
                }
                if (cust.customBotBannerUrl) {
                    editMeData.banner = cust.customBotBannerUrl;
                }

                if (Object.keys(editMeData).length > 0) {
                    await guild.members.editMe(editMeData).catch((e) => {
                        bot.logger.warn(
                            `[CUSTOMIZATION] Błąd przy customizacji profilu na serwerze ${guild.name}: ${e.message}`,
                        );
                    });
                    appliedCount++;
                }
            } catch (error) {
                bot.logger.error(`[CUSTOMIZATION] Błąd dla serwera ${cust.guildId}:`, error);
            }
        }

        const customizedGuildIds = new Set(customizations.map((c) => c.guildId));
        for (const premiumGuildId of premiumGuildIds) {
            if (customizedGuildIds.has(premiumGuildId)) continue;

            try {
                const guild = bot.guilds.cache.get(premiumGuildId);
                if (!guild || !guild.members.me) continue;
                if (!canAttemptBranding(premiumGuildId)) continue;

                try {
                    await guild.members.editMe({
                        nick: PREMIUM_NICK,
                        avatar: PREMIUM_AVATAR_URL,
                        banner: PREMIUM_BANNER_URL,
                    });
                    premiumBrandingCount++;
                    markBrandingCooldown(premiumGuildId);
                } catch (e) {
                    bot.logger.warn(
                        `[PREMIUM BRANDING] Błąd przy aplikowaniu premium brandingu na serwerze ${guild.name}: ${e.message}`,
                    );
                    markBrandingCooldown(premiumGuildId, e);
                }
            } catch (error) {
                bot.logger.error(`[PREMIUM BRANDING] Błąd dla serwera ${premiumGuildId}:`, error);
            }
        }

        if (appliedCount > 0) {
            bot.logger.debug(`[CUSTOMIZATION] Zastosowano ${appliedCount} customizacji użytkowników`);
        }
        if (premiumBrandingCount > 0) {
            bot.logger.debug(`[PREMIUM BRANDING] Zastosowano premium branding na ${premiumBrandingCount} serwerach`);
        }
    } catch (error) {
        bot.logger.error('[CUSTOMIZATION] Błąd podczas aplikowania customizacji:', error);
    }
}

async function initializeStatsTables(bot) {
    try {
        await db
            .prepare(
                `
            CREATE TABLE IF NOT EXISTS daily_stats (
                date VARCHAR(16) PRIMARY KEY,
                servers_joined INT DEFAULT 0,
                servers_left INT DEFAULT 0,
                members_joined_via_bot INT DEFAULT 0,
                commands_used INT DEFAULT 0,
                feedbacks_received INT DEFAULT 0,
                total_servers INT DEFAULT 0,
                total_members INT DEFAULT 0
            )
        `,
            )
            .run();

        await db
            .prepare(
                `
            CREATE TABLE IF NOT EXISTS guild_join_log (
                id INT AUTO_INCREMENT PRIMARY KEY,
                guild_id VARCHAR(64) NOT NULL,
                guild_name VARCHAR(255),
                member_count INT,
                joined_at BIGINT,
                left_at BIGINT,
                joined_via_bot TINYINT(1) DEFAULT 0
            )
        `,
            )
            .run();

        bot.logger.debug('Zainicjalizowano tabele statystyk');
    } catch (error) {
        console.error('Błąd przy inicjalizacji tabel statystyk:', error);
    }
}

async function initializeChangelogsTables(bot) {
    try {
        await db
            .prepare(
                `
            CREATE TABLE IF NOT EXISTS changelogs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                version VARCHAR(64) NOT NULL UNIQUE,
                title VARCHAR(255) NOT NULL,
                description TEXT,
                releaseDate BIGINT NOT NULL,
                category VARCHAR(64) DEFAULT 'Update',
                iconEmoji VARCHAR(10),
                isPublished TINYINT(1) DEFAULT 1,
                isHighlighted TINYINT(1) DEFAULT 0,
                createdAt BIGINT,
                updatedAt BIGINT,
                createdBy VARCHAR(64),
                INDEX(releaseDate DESC),
                INDEX(isPublished)
            )
        `,
            )
            .run();

        await db
            .prepare(
                `
            CREATE TABLE IF NOT EXISTS changelog_entries (
                id INT AUTO_INCREMENT PRIMARY KEY,
                changelogId INT NOT NULL,
                type VARCHAR(32) DEFAULT 'feature',
                text TEXT NOT NULL,
                icon VARCHAR(10),
                position INT DEFAULT 0,
                createdAt BIGINT,
                FOREIGN KEY (changelogId) REFERENCES changelogs(id) ON DELETE CASCADE,
                INDEX(changelogId),
                INDEX(position)
            )
        `,
            )
            .run();

        bot.logger.debug('Zainicjalizowano tabele changelogów');
    } catch (error) {
        console.error('Błąd przy inicjalizacji tabel changelogów:', error);
    }
}

async function initializeBioTables(bot) {
    try {
        await db
            .prepare(
                `
            CREATE TABLE IF NOT EXISTS user_bio_profiles (
                userId VARCHAR(64) PRIMARY KEY,
                slug VARCHAR(64) NOT NULL UNIQUE,
                displayName VARCHAR(64),
                headline VARCHAR(160),
                about TEXT,
                location VARCHAR(120),
                accentColor VARCHAR(16),
                backgroundUrl VARCHAR(255),
                musicUrl VARCHAR(255),
                socials TEXT,
                isPublic TINYINT(1) DEFAULT 1,
                createdAt BIGINT,
                updatedAt BIGINT,
                INDEX(slug)
            )
        `,
            )
            .run();

        bot.logger.debug('Zainicjalizowano tabele bio');
    } catch (error) {
        console.error('Błąd przy inicjalizacji tabel bio:', error);
    }
}

async function disablePremiumFeaturesForGuild(guildId) {
    try {
        await db.prepare('UPDATE anti_raid_config SET enabled = 0 WHERE guildId = ?').run(guildId);
    } catch {}

    try {
        await db.prepare('DELETE FROM log_settings WHERE guildId = ?').run(guildId);
    } catch {}

    try {
        await db.prepare('UPDATE guilds SET boostChannel = NULL, boostMessage = NULL WHERE guildId = ?').run(guildId);
    } catch {}

    try {
        await db
            .prepare(
                'UPDATE guilds SET customBotName = NULL, customBotAvatarUrl = NULL, customBotBannerUrl = NULL WHERE guildId = ?',
            )
            .run(guildId);
    } catch {}
}

async function checkExpiredPremiums(bot) {
    const now = Date.now();
    const expiredGuilds = await db
        .prepare('SELECT guildId FROM premium WHERE expiresAt IS NOT NULL AND expiresAt > 0 AND expiresAt <= ?')
        .all(now);

    for (const { guildId } of expiredGuilds) {
        try {
            const guild = await bot.guilds.fetch(guildId).catch(() => null);
            await db.prepare('DELETE FROM premium WHERE guildId = ?').run(guildId);

            await disablePremiumFeaturesForGuild(guildId);
            await applyGuildBranding(bot, guildId, true);

            if (guild) {
                await notifyOwner(guild, 'wygasło', bot);
                await logAction(`Status premium wygasł dla serwera ${guild.name} (${guildId}).`, bot);
            } else {
                await logAction(`Status premium wygasł dla serwera ${guildId}.`, bot);
            }
        } catch (error) {
            await logAction(`Błąd podczas usuwania wygasłego premium dla serwera ${guildId}: ${error.message}`, bot);
        }
    }
}

async function cleanupDeletedGuilds(bot) {
    try {
        bot.logger.debug('[CLEANUP] Sprawdzanie usuniętych serwerów w bazie danych...');

        const dbGuilds = await db.prepare('SELECT DISTINCT guildId FROM guilds').all();
        bot.logger.debug(`[CLEANUP] Znaleziono ${dbGuilds?.length || 0} serwerów w bazie danych`);

        if (!dbGuilds || dbGuilds.length === 0) {
            bot.logger.warn('[CLEANUP] Brak serwerów w bazie danych');
            await cleanupOrphanedAds(bot);
            return;
        }

        let deletedCount = 0;
        const deletedGuilds = [];

        for (const { guildId } of dbGuilds) {
            try {
                const guild = bot.guilds.cache.get(guildId);
                if (!guild) {
                    deletedGuilds.push(guildId);
                    deletedCount++;
                }
            } catch (error) {
                deletedGuilds.push(guildId);
                deletedCount++;
            }
        }

        bot.logger.debug(`[CLEANUP] Serwery w cache: ${bot.guilds.cache.size}, do usunięcia: ${deletedCount}`);

        if (deletedCount === 0) {
            bot.logger.debug('[CLEANUP] Wszystkie serwery w bazie istnieją');
            await cleanupOrphanedAds(bot);
            return;
        }

        bot.logger.warn(`[CLEANUP] Znaleziono ${deletedCount} usuniętych serwerów do wyczyszczenia`);

        for (const guildId of deletedGuilds) {
            try {
                const tablesToDelete = [
                    'guild_settings_log',
                    'daily_leaderboards',
                    'leaderboard_roles',
                    'user_message_stats',
                    'user_voice_stats',
                    'poll_votes',
                    'polls',
                    'bump_reminders',
                    'bump_settings',
                    'disboard_reminders',
                    'vote_reminders',
                    'proposals',
                    'proposal_votes',
                    'tickets',
                    'open_tickets',
                    'leaderboard_settings',
                    'voice_leaderboard_settings',
                    'voice_sessions',
                    'activity_channels',
                    'counting_state',
                    'last_letter_state',
                    'daily_questions_used',
                    'chat_activity_cooldown',
                    'guess_what_cooldown',
                    'this_or_that_cooldown',
                    'daily_vote_used',
                    'photo_of_day_used',
                    'complete_sentence_cooldown',
                    'topic_of_day_used',
                    'fact_of_day_used',
                    'leaderboard_settings',
                    'temp_bans',
                    'temp_mutes',
                    'autorole_settings',
                    'auto_moderation',
                    'custom_commands',
                    'ticket_settings',
                    'bump_reminders',
                    'bump_settings',
                    'adsCheck',
                    'adsCheck_bot',
                    'log_settings',
                    'verification_settings',
                    'report_settings',
                    'premium',
                    'links',
                    'guilds',
                ];

                try {
                    await db.prepare('DELETE FROM ad_changes_history WHERE adId = ?').run(guildId);
                } catch (e) {
                }

                try {
                    await db.prepare('DELETE FROM adReports WHERE adId = ?').run(guildId);
                } catch (e) {
                }

                try {
                    await db.prepare('DELETE FROM ads WHERE id = ?').run(guildId);
                } catch (e) {
                }

                try {
                    await db.prepare('DELETE FROM view_logs WHERE serverId = ?').run(guildId);
                } catch (e) {
                }

                try {
                    await db.prepare('DELETE FROM favorites WHERE serverId = ?').run(guildId);
                } catch (e) {
                }

                try {
                    await db.prepare('DELETE FROM server_statistics WHERE serverId = ?').run(guildId);
                } catch (e) {
                }

                let deletedTables = 0;
                for (const table of tablesToDelete) {
                    try {
                        await db.prepare(`DELETE FROM ${table} WHERE guildId = ?`).run(guildId);
                        deletedTables++;
                    } catch (e) {
                    }
                }

                bot.logger.debug(`[CLEANUP] Usunięto dane serwera ${guildId} z ${deletedTables} tabel`);
            } catch (error) {
                bot.logger.error(`[CLEANUP] Błąd podczas czyszczenia serwera ${guildId}: ${error.message}`);
            }
        }

        bot.logger.info(`[CLEANUP] ✅ Czyszczenie ukończone. Usunięto ${deletedCount} serwerów`);

        await logAction(`[AUTO-CLEANUP] Usunięto ${deletedCount} usuniętych serwerów z bazy danych`, bot);

        await cleanupOrphanedAds(bot);
    } catch (error) {
        bot.logger.error('[CLEANUP] Błąd podczas czyszczenia usuniętych serwerów:', error);
    }
}

async function cleanupOrphanedAds(bot) {
    try {
        bot.logger.debug('[CLEANUP-ADS] Sprawdzanie orphaned ads...');

        let adsGuilds;
        try {
            adsGuilds = await db.prepare('SELECT DISTINCT id FROM ads').all();
            bot.logger.debug(`[CLEANUP-ADS] Znaleziono ${adsGuilds?.length || 0} ogłoszeń w tabeli ads`);
        } catch (tableError) {
            bot.logger.warn(`[CLEANUP-ADS] Tabela ads nie istnieje lub błąd: ${tableError.message}`);
            return;
        }

        if (!adsGuilds || adsGuilds.length === 0) {
            bot.logger.debug('[CLEANUP-ADS] Brak ogłoszeń w ads');
            return;
        }

        let orphanedCount = 0;
        const orphanedGuilds = [];

        bot.logger.debug(`[CLEANUP-ADS] Sprawdzam ${adsGuilds.length} guildId z tabeli ads...`);
        for (const { id: guildId } of adsGuilds) {
            if (!bot.guilds.cache.has(guildId)) {
                orphanedGuilds.push(guildId);
                orphanedCount++;
                bot.logger.debug(`[CLEANUP-ADS] Znaleziono orphaned: ${guildId}`);
            }
        }

        bot.logger.debug(`[CLEANUP-ADS] Znaleziono ${orphanedCount} orphaned ads (z ${adsGuilds.length} total)`);

        if (orphanedCount === 0) {
            bot.logger.debug('[CLEANUP-ADS] Wszystkie serwery w ads istnieją');
            return;
        }

        bot.logger.warn(`[CLEANUP-ADS] Usuwam ${orphanedCount} orphaned ads:`);

        for (const guildId of orphanedGuilds) {
            try {
                let affectedRows = 0;

                try {
                    const result1 = await db.prepare('DELETE FROM ad_changes_history WHERE adId = ?').run(guildId);
                    if (result1?.changes > 0) {
                        affectedRows += result1.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result1.changes} z ad_changes_history`);
                    }
                } catch (e) {
                }

                try {
                    const result2 = await db.prepare('DELETE FROM adReports WHERE adId = ?').run(guildId);
                    if (result2?.changes > 0) {
                        affectedRows += result2.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result2.changes} z adReports`);
                    }
                } catch (e) {
                }

                try {
                    const result3 = await db.prepare('DELETE FROM view_logs WHERE serverId = ?').run(guildId);
                    if (result3?.changes > 0) {
                        affectedRows += result3.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result3.changes} z view_logs`);
                    }
                } catch (e) {
                }

                try {
                    const result4 = await db.prepare('DELETE FROM favorites WHERE serverId = ?').run(guildId);
                    if (result4?.changes > 0) {
                        affectedRows += result4.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result4.changes} z favorites`);
                    }
                } catch (e) {
                }

                try {
                    const result5 = await db.prepare('DELETE FROM server_statistics WHERE serverId = ?').run(guildId);
                    if (result5?.changes > 0) {
                        affectedRows += result5.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result5.changes} z server_statistics`);
                    }
                } catch (e) {
                }

                try {
                    const result6 = await db.prepare('DELETE FROM ads WHERE id = ?').run(guildId);
                    if (result6?.changes > 0) {
                        affectedRows += result6.changes;
                        bot.logger.debug(`[CLEANUP-ADS] ${guildId}: Usunięto ${result6.changes} z ads`);
                    }
                } catch (e) {
                    bot.logger.error(`[CLEANUP-ADS] Błąd przy usuwaniu z ads dla ${guildId}: ${e.message}`);
                }

                if (affectedRows > 0) {
                    bot.logger.info(`[CLEANUP-ADS] ✅ ${guildId}: Usunięto ${affectedRows} wierszy`);
                }
            } catch (error) {
                bot.logger.error(`[CLEANUP-ADS] Błąd przy czyszczeniu ad ${guildId}: ${error.message}`);
            }
        }

        bot.logger.info(`[CLEANUP-ADS] ✅ Czyszczenie orphaned ads ukończone. Usunięto ${orphanedCount}`);
        await logAction(`[AUTO-CLEANUP-ADS] Usunięto ${orphanedCount} orphaned ads z usuniętych serwerów`, bot);
    } catch (error) {
        bot.logger.error('[CLEANUP-ADS] Błąd podczas czyszczenia orphaned ads:', error);
    }
}

async function sendStatsEmbed(bot, stats, date) {
    try {
        const reportChannelId = instance.statsChannelId;
        const reportChannel =
            bot.channels.cache.get(reportChannelId) || (await bot.channels.fetch(reportChannelId).catch(() => null));

        if (!reportChannel) {
            bot.logger.info('Nie znaleziono kanału do raportów statystyk');
            return;
        }

        const netServerChange = (stats.servers_joined || 0) - (stats.servers_left || 0);
        const totalGuilds = bot.guilds.cache.size;
        const totalMembers = bot.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0);
        const weeklyStats = await db
            .prepare(
                `
            SELECT * FROM daily_stats 
            WHERE date IN (${last7Days.map(() => '?').join(',')})
            ORDER BY date
        `,
            )
            .all(...last7Days);

        const charts = await ChartGenerator.generateAllCharts(weeklyStats, today);

        const statsEmbed = new EmbedBuilder()
            .setTitle('📊 Dzienne Statystyki Bota')
            .setDescription(`**Podsumowanie aktywności za ${date}**`)
            .setColor('#4F46E5')
            .addFields(
                {
                    name: '<:Frame4:1375897592466116678> ___STATYSTYKI SERWERÓW___',
                    value: [
                        `<:reply:1423781278712594442> **Dołączono:** ${stats.servers_joined || 0} serwerów`,
                        `<:reply:1423781278712594442> **Opuszczono:** ${stats.servers_left || 0} serwerów`,
                        `<:reply:1423781278712594442> **Netto:** ${netServerChange} serwerów`,
                        `<:reply:1423781278712594442> **Łącznie:** ${totalGuilds} serwerów`,
                    ].join('\n'),
                    inline: false,
                },
                {
                    name: '<:Frame7:1375897750452965488> ___AKTYWNOŚĆ UŻYTKOWNIKÓW___',
                    value: [`<:reply:1423781278712594442> **Użyte komendy:** ${stats.commands_used || 0} razy`].join(
                        '\n',
                    ),
                    inline: false,
                },
            )
            .setImage(bot.config.embedImage)
            .setThumbnail(
                netServerChange > 0
                    ? 'https://emojigraph.org/media/facebook/up-arrow_2b06-fe0f.png'
                    : 'https://emojigraph.org/media/facebook/down-arrow_2b07-fe0f.png',
            );

        const attachments = [
            { attachment: charts.serverChart, name: `server_chart_${date}.png` },
            { attachment: charts.activityChart, name: `activity_chart_${date}.png` },
            { attachment: charts.pieChart, name: `pie_chart_${date}.png` },
        ];

        await reportChannel.send({
            embeds: [statsEmbed],
            files: attachments,
        });

        bot.logger.info(`Pomyślnie wysłano raport statystyk z 3 wykresami za ${date}`);
    } catch (error) {
        console.error('Błąd przy wysyłaniu embeda statystyk:', error);
        throw error;
    }
}

async function sendDailyStats(bot) {
    try {
        const today = new Date().toISOString().split('T')[0];

        bot.logger.info(`Rozpoczynanie codziennego raportu statystyk dla: ${today}`);

        let stats = await db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);

        if (!stats) {
            bot.logger.info(`Brak danych statystycznych dla dnia: ${today} - tworzę pusty wpis`);

            const totalGuilds = bot.guilds.cache.size;
            const totalMembers = bot.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0);

            await db
                .prepare(
                    `
                INSERT IGNORE INTO daily_stats 
                (date, servers_joined, servers_left, members_joined_via_bot, commands_used, 
                 feedbacks_received, total_servers, total_members)
                VALUES (?, 0, 0, 0, 0, 0, ?, ?)
            `,
                )
                .run(today, totalGuilds, totalMembers);

            stats = await db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);
        }

        await sendStatsEmbed(bot, stats, today);
    } catch (error) {
        console.error('Błąd przy wysyłaniu raportu statystyk:', error);
    }
}

function scheduleDailyStats(bot) {
    try {
        const statsJob = schedule.scheduleJob('0 0 * * *', async () => {
            const now = new Date();
            bot.logger.info(`WYKONANIE HARMONOGRAMU: Rozpoczynanie raportu (${now.toISOString()})`);

            try {
                await sendDailyStats(bot);
                bot.logger.info('HARMONOGRAM: Raport statystyk wykonany pomyślnie');
            } catch (error) {
                console.error('HARMONOGRAM: Błąd podczas wykonywania raportu:', error);
            }
        });

        if (!statsJob) {
            console.error('Nie udało się utworzyć harmonogramu');
            return null;
        }

        const nextExecution = statsJob.nextInvocation();
        bot.logger.debug(
            `[SCHEDULE] Codzienny raport statystyk aktywny\nNastepne wykonanie: ${nextExecution.toISOString()}`,
        );

        return statsJob;
    } catch (error) {
        console.error('Błąd przy planowaniu raportów statystyk:', error);
        return null;
    }
}

function logScheduleInfo(bot) {
    const now = new Date();
    const next2200 = new Date();
    next2200.setHours(22, 0, 0, 0);

    if (now > next2200) next2200.setDate(next2200.getDate() + 1);

    const timeUntilNext = next2200.getTime() - now.getTime();
    const hoursUntil = Math.floor(timeUntilNext / (1000 * 60 * 60));
    const minutesUntil = Math.floor((timeUntilNext % (1000 * 60 * 60)) / (1000 * 60));

    bot.logger.debug(
        `[SCHEDULE] Aktualny czas: ${now.toISOString()}\nNastepny raport: ${next2200.toISOString()}\nPozostaly czas: ${hoursUntil}h ${minutesUntil}m\nRaport obejmie dane z: ${now.toISOString().split('T')[0]}`,
    );
}

function setBotStatus(bot) {
    try {
                const activeShardIds = getLocalShardIds(bot);
                const shardCount = getTotalShardCount(bot);

        const shardLabel =
            activeShardIds.length <= 1
                ? `Shard #${activeShardIds[0] ?? 0}/${shardCount}`
                : `Shardy #${activeShardIds.join(',')}/${shardCount}`;

        const totalMembers = bot.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0) || 0;

        const avgMembersPerServer = bot.guilds.cache.size > 0 ? Math.round(totalMembers / bot.guilds.cache.size) : 0;

        const uptimeHours = Math.floor(bot.uptime / (1000 * 60 * 60));
        const uptimeDays = Math.floor(uptimeHours / 24);

        const statuses = [
            { name: `${instance.siteHost} • @${bot.user.username}`, type: ActivityType.Custom },
            { name: `/pomoc • @${bot.user.username}`, type: ActivityType.Custom },
            { name: `Wersja ${bot.config.version} • @${bot.user.username}`, type: ActivityType.Custom },
            { name: `${bot.guilds.cache.size} serwerów • @${bot.user.username}`, type: ActivityType.Custom },
            {
                name: `${totalMembers.toLocaleString()} użytkowników • @${bot.user.username}`,
                type: ActivityType.Custom,
            },
        ];

        const currentStatus = statuses[Math.floor(Math.random() * statuses.length)];

        bot.user.setPresence({
            activities: [currentStatus],
            status: 'idle',
            afk: false,
        });
    } catch (error) {
        bot.logger.error(chalk?.red('[STATUS_ERROR]') + ' Błąd podczas ustawiania statusu:', error);
    }
}

function isPrimaryShard(bot) {
    return getLocalShardIds(bot).includes(0);
}

async function backupDatabase(bot) {
    if (process.env.INTERNAL_DB_BACKUP_ENABLED === 'false') {
        bot.logger.info('[BACKUP] Wewnetrzny backup wylaczony przez INTERNAL_DB_BACKUP_ENABLED=false');
        return;
    }

    try {
        if (bot.backupManager && typeof bot.backupManager.createBackup === 'function') {
            await bot.backupManager.createBackup();
            return;
        }

        bot.logger.warn('[BACKUP] BackupManager niedostepny, pomijam backup wewnetrzny');
    } catch (error) {
        bot.logger.error(chalk?.red('[BACKUP_ERROR]') + ' Błąd podczas tworzenia backupu:', error);
    }
}

async function recordVoiceMinutes(guildId, userId, startTime, endTime) {
    if (!startTime || !endTime || endTime <= startTime) return;

    let cursor = new Date(startTime);

    while (cursor < endTime) {
        const dateStr = getWarsawDateString(cursor);
        const { end } = getWarsawDayBounds(dateStr);
        const segmentEnd = end < endTime ? end : endTime;
        const minutesToRecord = Math.floor((segmentEnd - cursor) / 60000);

        if (minutesToRecord > 0) {
            await db
                .prepare(
                    `
                INSERT INTO user_voice_stats (guildId, userId, date, voice_minutes, last_voice_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                    voice_minutes = voice_minutes + VALUES(voice_minutes),
                    last_voice_at = VALUES(last_voice_at)
            `,
                )
                .run(guildId, userId, dateStr, minutesToRecord);
        }

        cursor = segmentEnd;
    }
}

async function bootstrapVoiceSessions(bot) {
    const now = new Date();
    let created = 0;
    let closed = 0;

    for (const guild of bot.guilds.cache.values()) {
        const activeMap = new Map();
        const voiceChannels = guild.channels.cache.filter(
            (channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice,
        );

        for (const channel of voiceChannels.values()) {
            for (const member of channel.members.values()) {
                activeMap.set(member.id, channel.id);
            }
        }

        const openSessions = await db
            .prepare(
                `
            SELECT id, userId, channelId, joinTime
            FROM voice_sessions
            WHERE guildId = ? AND leaveTime IS NULL
        `,
            )
            .all(guild.id);

        for (const session of openSessions) {
            const activeChannelId = activeMap.get(session.userId);
            if (activeChannelId && activeChannelId === session.channelId) continue;

            await db
                .prepare(
                    `
                UPDATE voice_sessions
                SET leaveTime = ?, duration = 0
                WHERE id = ?
            `,
                )
                .run(now, session.id);

            closed++;
            bot.logger.info('[VOICE] Zamknieto sesje bez aktywnego uzytkownika (bez naliczania czasu)', {
                guildId: guild.id,
                userId: session.userId,
                channelId: session.channelId,
            });
        }

        for (const [userId, channelId] of activeMap.entries()) {
            const existing = openSessions.find(
                (session) => session.userId === userId && session.channelId === channelId,
            );

            if (!existing) {
                await db
                    .prepare(
                        `
                    INSERT INTO voice_sessions (userId, guildId, channelId, joinTime)
                    VALUES (?, ?, ?, ?)
                `,
                    )
                    .run(userId, guild.id, channelId, now);

                created++;
                bot.logger.info('[VOICE] Utworzono sesje dla aktywnego uzytkownika', {
                    guildId: guild.id,
                    userId,
                    channelId,
                });
            }
        }
    }

    bot.logger.debug('[VOICE] Bootstrap sesji glosowych zakonczony', { created, closed });
}

async function cleanupOldStats(bot) {
    const retentionDays =
        Number.isFinite(STATS_RETENTION_DAYS) && STATS_RETENTION_DAYS > 0 ? STATS_RETENTION_DAYS : 180;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - retentionDays);
    const cutoffDate = cutoff.toISOString().split('T')[0];

    try {
        const msgResult = await db.prepare('DELETE FROM user_message_stats WHERE date < ?').run(cutoffDate);

        const voiceResult = await db.prepare('DELETE FROM user_voice_stats WHERE date < ?').run(cutoffDate);

        const sessionsResult = await db
            .prepare('DELETE FROM voice_sessions WHERE leaveTime IS NOT NULL AND leaveTime < ?')
            .run(cutoff);

        bot.logger.debug('[STATS_CLEANUP] Usunieto stare dane statystyk', {
            retentionDays,
            cutoffDate,
            messageStats: msgResult?.affectedRows || 0,
            voiceStats: voiceResult?.affectedRows || 0,
            voiceSessions: sessionsResult?.affectedRows || 0,
        });
    } catch (error) {
        bot.logger.error('[STATS_CLEANUP] Blad podczas czyszczenia statystyk:', error);
    }
}

module.exports = {
    name: 'clientReady',
    once: true,
    execute: async (bot) => {
        const primaryShard = isPrimaryShard(bot);

        try {
            chalk = (await import('chalk')).default;
        } catch (e) {
            bot.logger.error("Błąd podczas ładowania modułu 'chalk'. Koloryzacja będzie niedostępna.", e);
            chalk = (text) => text;
        }
        require('../handlers/music.js')(bot);
        if (primaryShard) {
            await initializeStatsTables(bot);
            await initializeChangelogsTables(bot);
            await initializeBioTables(bot);
        }
        const statsJob = primaryShard ? scheduleDailyStats(bot) : null;
        if (primaryShard) {
            logScheduleInfo(bot);
        }

        const now = new Date();
        if (primaryShard && now.getHours() === 14 && now.getMinutes() <= 51) {
            bot.logger.info('Rozpoczynanie testowego raportu (start o ~22:00)');
            setTimeout(async () => {
                await sendDailyStats(bot);
            }, 10000);
        }

        if (primaryShard) {
            try {
                const setupWebApp = require('../src/web');
                const webResult = setupWebApp(bot);

                if (webResult && typeof webResult === 'object') {
                    const { app, httpServer, io, realtimeService } = webResult;
                    bot.webApp = app;
                    bot.httpServer = httpServer;
                    bot.io = io;
                    bot.realtimeService = realtimeService;
                }
            } catch (err) {
                bot.logger.error(`Błąd podczas inicjalizacji web serwera: ${err.message}`, err.stack);
            }
        }

        try {
            const row = await db
                .prepare('SELECT version FROM changelogs WHERE isPublished = 1 ORDER BY releaseDate DESC LIMIT 1')
                .get();
            if (row?.version) {
                bot.config.version = row.version;
            } else {
                bot.logger.warn(
                    `[READY] Brak opublikowanych changelogów w bazie — używam wersji z konfiguracji: ${bot.config.version}`,
                );
            }
        } catch (e) {
            bot.logger.warn(
                `[READY] Nie udało się pobrać wersji z bazy: ${e.message}. Używam wersji z konfiguracji: ${bot.config.version}`,
            );
        }

        try {
            setupTopggPoster(bot);
        } catch (e) {
            bot.logger?.warn?.(`Top.gg ・ nie udało się uruchomić autopostera: ${e.message}`);
        }

        const startupTime = Date.now();
        const totalUsers = bot.users.cache.size;
        const totalGuilds = bot.guilds.cache.size;

        const startupSummaryLines = [
            `${bot.user.tag} zostal uruchomiony`,
            `Total shards: ${getTotalShardCount(bot)}`,
            `Shardy procesu: ${getLocalShardIds(bot).join(', ')}`,
            `Serwery: ${totalGuilds}`,
            `Uzytkownicy: ${totalUsers}`,
            `Wersja: ${bot.config.version}`,
            `Ping: ${bot.ws.ping}ms`,
        ];
        bot.logger.ready(startupSummaryLines.join('\n'));

        if (primaryShard) {
            setTimeout(() => {
                bot.runManagedTask('bootstrapVoiceSessions', () => bootstrapVoiceSessions(bot), { preventOverlap: true }).catch(
                    (error) => {
                        bot.logger.error(chalk?.red('[VOICE_BOOTSTRAP] Błąd podczas bootstrapu sesji glosowych:'), error);
                    },
                );
            }, parseInt(process.env.VOICE_BOOTSTRAP_DELAY_MS || '15000', 10)).unref?.();
        }

        try {
            await applyBotCustomizations(bot);
        } catch (error) {
            bot.logger.error('[CUSTOMIZATION] Błąd podczas aplikowania customizacji:', error);
        }

        if (primaryShard) {
            bot.registerManagedInterval('checkExpiredPremiums', () => checkExpiredPremiums(bot), 5 * 60 * 1000, {
                runImmediately: true,
            });

            bot.registerManagedInterval('cleanupDeletedGuilds', () => cleanupDeletedGuilds(bot), 24 * 3600 * 1000, {
                runImmediately: true,
                preventOverlap: true,
            });
        }

        setBotStatus(bot);
        const statusInterval = bot.registerManagedInterval('setBotStatus', () => setBotStatus(bot), 300000);

        if (primaryShard) {
            bot.registerManagedInterval('backupDatabase', () => backupDatabase(bot), 24 * 3600 * 1000);

            bot.registerManagedInterval('cleanupOldStats', () => cleanupOldStats(bot), 24 * 3600 * 1000, {
                runImmediately: true,
                preventOverlap: true,
            });
        }

        if (primaryShard) {
            try {
                const dailyTasks = require('../handlers/dailyTasks');
                await dailyTasks.init(bot);
                bot.logger.debug('Daily tasks zostaly zainicjalizowane');
            } catch (error) {
                bot.logger.error(chalk.red('[INIT_ERROR]') + ' Błąd podczas inicjalizacji daily tasks:', error);
            }
        }

        try {
            const { restoreBumpReminders } = require('../handlers/bumpReminder');
            await restoreBumpReminders(bot);
        } catch (error) {
            bot.logger.error(chalk.red('[INIT_ERROR]') + ' Błąd podczas przywracania przypomnień o bumpach:', error);
        }

        if (primaryShard) {
            try {
                const LeaderboardHandler = require('../handlers/leaderboardHandler');
                bot.leaderboardHandler = new LeaderboardHandler(bot);
                bot.logger.debug('System codziennych topek zostal zainicjalizowany');
            } catch (error) {
                bot.logger.error(chalk.red('[INIT_ERROR]') + ' Błąd podczas inicjalizacji systemu topek:', error);
            }
        }

        bot.on('disconnect', () => {
            clearInterval(statusInterval);
            if (statsJob) statsJob.cancel();
            bot.logger.warn(' Zatrzymano rotację statusów i raporty statystyk (bot rozłączony)');
        });

        bot.on('reconnecting', () => {
            bot.logger.info(chalk.blue('[STATUS]') + ' Próba ponownego połączenia...');
        });

        try {
            const ActivityManager = require('../handlers/activities');
            bot.activityManager = new ActivityManager(bot);
        } catch (error) {
            bot.logger.error(chalk.red('[INIT_ERROR]') + ' Błąd podczas inicjalizacji ActivityManager:', error);
        }

        try {
            await require('../handlers/handler')(bot, chalk);
            bot.logger.debug('Komendy zostaly zarejestrowane');
        } catch (error) {
            bot.logger.error(chalk.red('[INIT_ERROR]') + ' Błąd podczas rejestracji komend:', error);
        }
    },
};

module.exports.sendDailyStats = sendDailyStats;

async function notifyOwner(guild, action, bot) {
    console.log(`📧 Powiadomienie dla właściciela ${guild.name}: premium ${action}`);
}

async function logAction(message, bot) {
    bot.logger?.info(message);
}
