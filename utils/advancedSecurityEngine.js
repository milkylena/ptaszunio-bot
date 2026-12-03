const crypto = require('crypto');
const db = require('./mysql');
const { EmbedBuilder, WebhookClient } = require('discord.js');

const SECURITY_WEBHOOK_URL = process.env.SECURITY_ALERTS_WEBHOOK_URL || '';

async function initializeAdvancedSecurityTables() {
    return true;
}

async function getIPGeolocation(ipAddress) {
    try {
        const cached = await db.queryOne('SELECT * FROM geo_ip_cache WHERE ipAddress = ?', [ipAddress]);
        if (cached && (Date.now() - new Date(cached.cachedAt).getTime()) < 30 * 24 * 60 * 60 * 1000) {
            return cached;
        }

        const response = await fetch(`https://ip-api.com/json/${ipAddress}?fields=status,country,city,lat,lon,isp,proxy`);
        const data = await response.json();

        if (data.status === 'success') {
            await db.execute(`
                INSERT INTO geo_ip_cache 
                (ipAddress, country, city, latitude, longitude, isp, isProxy)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    country = VALUES(country),
                    city = VALUES(city),
                    latitude = VALUES(latitude),
                    longitude = VALUES(longitude),
                    isp = VALUES(isp),
                    isProxy = VALUES(isProxy),
                    cachedAt = CURRENT_TIMESTAMP
            `, [ipAddress, data.country, data.city, data.lat, data.lon, data.isp, data.proxy ? 1 : 0]);

            return data;
        }

        return null;
    } catch (error) {
        console.error('[GEO] Błąd pobierania geolokacji:', error);
        return null;
    }
}

async function detectGeoAnomaly(userId, newIP) {
    try {
        const newGeo = await getIPGeolocation(newIP);
        if (!newGeo) return null;

        const lastSession = await db.queryOne(`
            SELECT s.ipAddress, g.country, g.city, g.latitude, g.longitude, s.lastActivityAt
            FROM session_security s
            LEFT JOIN geo_ip_cache g ON s.ipAddress = g.ipAddress
            WHERE s.userId = ? AND s.isValid = 1
            ORDER BY s.lastActivityAt DESC
            LIMIT 1
        `, [userId]);

        if (!lastSession || !lastSession.country) {
            return null;
        }

        if (lastSession.country !== newGeo.country) {
            const timeDiff = Date.now() - new Date(lastSession.lastActivityAt).getTime();
            const hoursAgo = timeDiff / (1000 * 60 * 60);

            const distance = calculateDistance(
                lastSession.latitude, lastSession.longitude,
                newGeo.lat, newGeo.lon
            );
            const speedRequired = distance / hoursAgo;

            const isImpossible = speedRequired > 900;

            if (isImpossible && hoursAgo < 24) {
                await db.execute(`
                    INSERT INTO geo_anomalies 
                    (userId, previousCountry, previousCity, newCountry, newCity, timeDifference, impossibleTravel)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `, [userId, lastSession.country, lastSession.city, newGeo.country, newGeo.city, hoursAgo, 1]);

                return {
                    type: 'IMPOSSIBLE_TRAVEL',
                    severity: 'critical',
                    details: `Logowanie z ${newGeo.country} (${newGeo.city}) zaraz po sesji w ${lastSession.country} (${lastSession.city}). Wymagana prędkość: ${speedRequired.toFixed(0)} km/h!`
                };
            } else if (lastSession.country !== newGeo.country) {
                await db.execute(`
                    INSERT INTO geo_anomalies 
                    (userId, previousCountry, previousCity, newCountry, newCity, timeDifference, impossibleTravel)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `, [userId, lastSession.country, lastSession.city, newGeo.country, newGeo.city, hoursAgo, 0]);

                return {
                    type: 'GEO_CHANGE',
                    severity: 'high',
                    details: `Logowanie z nowego kraju: ${newGeo.country} (${newGeo.city}). Poprzednia sesja: ${lastSession.country} (${lastSession.city})`
                };
            }
        }

        return null;
    } catch (error) {
        console.error('[GEO] Błąd detekcji anomalii:', error);
        return null;
    }
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

async function detectBruteForceAttempt(userId, attemptType, ipAddress) {
    try {
        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
        const failedAttempts = await db.queryOne(`
            SELECT COUNT(*) as count FROM brute_force_attempts 
            WHERE userId = ? AND attemptType = ? AND timestamp > ? AND success = 0
        `, [userId, attemptType, fiveMinutesAgo.toISOString()]);
        const failedCount = failedAttempts?.count || 0;

        if (failedCount >= 5) {
            await db.execute(`
                INSERT INTO attack_log 
                (userId, attackType, reason, ipAddress, guildId, isBlocked)
                VALUES (?, ?, ?, ?, ?, ?)
            `, [userId, 'BRUTE_FORCE', `${failedCount} nieudanych prób ${attemptType}`, ipAddress, null, 1]);

            return {
                blocked: true,
                reason: 'Zbyt wiele nieudanych prób. Konto tymczasowo zablokowane.',
                severity: 'critical'
            };
        }

        return { blocked: false };
    } catch (error) {
        console.error('[BRUTE_FORCE] Błąd:', error);
        return { blocked: false };
    }
}

async function logBruteForceAttempt(userId, attemptType, ipAddress, success) {
    try {
        await db.execute(`
            INSERT INTO brute_force_attempts 
            (userId, attemptType, ipAddress, success)
            VALUES (?, ?, ?, ?)
        `, [userId, attemptType, ipAddress, success ? 1 : 0]);
    } catch (error) {
        console.error('[BRUTE_FORCE] Błąd logowania:', error);
    }
}

async function addTrustedDevice(userId, deviceFingerprint, deviceName, ipAddress) {
    try {
        const trustedUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

        await db.execute(`
            INSERT INTO trusted_devices 
            (userId, deviceFingerprint, deviceName, ipAddress, trustedUntil)
            VALUES (?, ?, ?, ?, ?)
        `, [userId, deviceFingerprint, deviceName, ipAddress, trustedUntil.toISOString()]);

        return true;
    } catch (error) {
        console.error('[TRUSTED_DEVICE] Błąd dodawania:', error);
        return false;
    }
}

async function isTrustedDevice(userId, deviceFingerprint) {
    try {
        const device = await db.queryOne(`
            SELECT * FROM trusted_devices 
            WHERE userId = ? AND deviceFingerprint = ? AND isActive = 1 AND trustedUntil > CURRENT_TIMESTAMP
        `, [userId, deviceFingerprint]);

        if (device) {
            await db.execute('UPDATE trusted_devices SET lastSeenAt = CURRENT_TIMESTAMP WHERE id = ?', [device.id]);
            return true;
        }

        return false;
    } catch (error) {
        console.error('[TRUSTED_DEVICE] Błąd sprawdzania:', error);
        return false;
    }
}

async function revokeTrustedDevice(userId, deviceFingerprint) {
    try {
        await db.execute(`
            UPDATE trusted_devices 
            SET isActive = 0 
            WHERE userId = ? AND deviceFingerprint = ?
        `, [userId, deviceFingerprint]);
        return true;
    } catch (error) {
        console.error('[TRUSTED_DEVICE] Błąd unieważniania:', error);
        return false;
    }
}

async function logoutOtherSessions(userId, currentIP) {
    try {
        const sessions = await db.query(`
            SELECT sessionId FROM session_security 
            WHERE userId = ? AND ipAddress != ? AND isValid = 1
        `, [userId, currentIP]);

        for (const session of sessions) {
            await db.execute('UPDATE session_security SET isValid = 0 WHERE sessionId = ?', [session.sessionId]);
        }

        return sessions.length;
    } catch (error) {
        console.error('[SESSION] Błąd wylogowywania sesji:', error);
        return 0;
    }
}

async function alertGeoAnomaly(userId, username, anomaly, ipAddress, newGeo) {
    try {
        const colors = {
            'IMPOSSIBLE_TRAVEL': '#9C27B0',
            'GEO_CHANGE': '#FF6B6B'
        };

        const embed = new EmbedBuilder()
            .setTitle(`🌍 ANOMALIA GEOLOKACJI - ${anomaly.type}`)
            .setDescription(anomaly.details)
            .setColor(colors[anomaly.type])
            .addFields(
                { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
                { name: '🌐 Lokalizacja', value: `${newGeo.country}, ${newGeo.city}`, inline: true },
                { name: '🔗 ISP', value: newGeo.isp || 'Brak danych', inline: true },
                { name: '⚠️ Proxy/VPN', value: newGeo.isProxy ? '✅ WYKRYTO' : '❌ Nie', inline: true },
                { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
                { name: '📋 Akcja', value: 'Wymagana weryfikacja 2FA + Email', inline: false }
            )
            .setFooter({ text: 'Advanced Security Engine' })
            .setTimestamp();

        if (!SECURITY_WEBHOOK_URL) return;
        const webhook = new WebhookClient({ url: SECURITY_WEBHOOK_URL });
        await webhook.send({ embeds: [embed] });
    } catch (error) {
        console.error('[ALERT] Błąd wysyłania alertu:', error);
    }
}

async function alertBruteForceAttempt(userId, username, attemptType, failedCount, ipAddress) {
    try {
        const embed = new EmbedBuilder()
            .setTitle('🔓 BRUTE FORCE ATAK WYKRYTY')
            .setDescription(`Wielokrotne nieudane próby logowania`)
            .setColor('#9C27B0')
            .addFields(
                { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
                { name: '🎯 Typ ataku', value: attemptType, inline: true },
                { name: '📊 Liczba prób', value: failedCount.toString(), inline: true },
                { name: '🌐 Adres IP', value: ipAddress, inline: true },
                { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
                { name: '🛡️ Akcja', value: 'Konto zablokowane na 15 minut', inline: false }
            )
            .setFooter({ text: 'Advanced Security Engine' })
            .setTimestamp();

        if (!SECURITY_WEBHOOK_URL) return;
        const webhook = new WebhookClient({ url: SECURITY_WEBHOOK_URL });
        await webhook.send({ embeds: [embed] });
    } catch (error) {
        console.error('[ALERT] Błąd wysyłania alertu:', error);
    }
}

async function alertNewDeviceOperation(userId, username, operationType, ipAddress, guildName) {
    try {
        const embed = new EmbedBuilder()
            .setTitle('🖥️ OPERACJA Z NOWEGO URZĄDZENIA')
            .setDescription(`Wykryto operację z nieznanego urządzenia`)
            .setColor('#FF9800')
            .addFields(
                { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
                { name: '⚙️ Operacja', value: operationType, inline: true },
                { name: '🖥️ Serwer', value: guildName, inline: true },
                { name: '🌐 Adres IP', value: ipAddress, inline: true },
                { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
                { name: '✅ Akcja', value: 'Wymagana weryfikacja 2FA', inline: false }
            )
            .setFooter({ text: 'Advanced Security Engine' })
            .setTimestamp();

        if (!SECURITY_WEBHOOK_URL) return;
        const webhook = new WebhookClient({ url: SECURITY_WEBHOOK_URL });
        await webhook.send({ embeds: [embed] });
    } catch (error) {
        console.error('[ALERT] Błąd wysyłania alertu:', error);
    }
}

async function logSensitiveOperation(userId, guildId, operationType, operationDetails) {
    try {
        await db.execute(`
            INSERT INTO sensitive_operations 
            (userId, guildId, operationType, operationDetails)
            VALUES (?, ?, ?, ?)
        `, [userId, guildId, operationType, JSON.stringify(operationDetails)]);
    } catch (error) {
        console.error('[SENSITIVE_OP] Błąd logowania:', error);
    }
}

async function getPendingOperations(userId) {
    try {
        return await db.query(`
            SELECT * FROM sensitive_operations 
            WHERE userId = ? AND requiresVerification = 1 AND verified = 0
            ORDER BY timestamp DESC
            LIMIT 10
        `, [userId]);
    } catch (error) {
        console.error('[SENSITIVE_OP] Błąd pobierania:', error);
        return [];
    }
}

async function verifyOperation(operationId, verificationMethod) {
    try {
        await db.execute(`
            UPDATE sensitive_operations 
            SET verified = 1, verificationMethod = ?, verifiedAt = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [verificationMethod, operationId]);
        return true;
    } catch (error) {
        console.error('[SENSITIVE_OP] Błąd weryfikacji:', error);
        return false;
    }
}

async function getActiveSessions(userId) {
    try {
        return await db.query(`
            SELECT id, ipAddress, userAgent, createdAt, lastActivityAt FROM session_security 
            WHERE userId = ? AND isValid = 1
            ORDER BY lastActivityAt DESC
        `, [userId]);
    } catch (error) {
        console.error('[SESSION] Błąd pobierania sesji:', error);
        return [];
    }
}

module.exports = {
    initializeAdvancedSecurityTables,
    getIPGeolocation,
    detectGeoAnomaly,
    detectBruteForceAttempt,
    logBruteForceAttempt,
    addTrustedDevice,
    isTrustedDevice,
    revokeTrustedDevice,
    logoutOtherSessions,
    alertGeoAnomaly,
    alertBruteForceAttempt,
    alertNewDeviceOperation,
    logSensitiveOperation,
    getPendingOperations,
    verifyOperation,
    getActiveSessions,
    calculateDistance
};
