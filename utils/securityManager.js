const crypto = require('crypto');
const db = require('./mysql');

async function initializeSecurityTables() {
    return true;
}

async function generateCSRFToken(userId, sessionId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    try {
        await db.execute(`
            INSERT INTO csrf_tokens (token, userId, sessionId, expiresAt)
            VALUES (?, ?, ?, ?)
        `, [token, userId, sessionId, expiresAt.toISOString()]);

        await db.execute(`
            DELETE FROM csrf_tokens 
            WHERE userId = ? AND expiresAt < NOW()
        `, [userId]);

        return token;
    } catch (error) {
        console.error('[SECURITY] Błąd generowania CSRF tokenu:', error);
        return null;
    }
}

async function ensureCSRFToken(token, userId, sessionId) {
    try {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        await db.execute(`
            INSERT IGNORE INTO csrf_tokens (token, userId, sessionId, expiresAt)
            VALUES (?, ?, ?, ?)
        `, [token, userId, sessionId, expiresAt]);
        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd ensureCSRFToken:', error);
        return false;
    }
}

async function verifyCSRFToken(token, userId, sessionId) {
    try {
        const record = await db.queryOne(`
            SELECT * FROM csrf_tokens 
            WHERE token = ? AND userId = ? AND sessionId = ?
        `, [token, userId, sessionId]);

        if (!record) {
            return false;
        }

        if (record.used) return false;

        try {
            const expires = new Date(record.expiresAt);
            if (isNaN(expires.getTime())) {
                return false;
            }
            if (expires.getTime() <= Date.now()) return false;
        } catch (e) {
            return false;
        }

        await db.execute(`
            UPDATE csrf_tokens SET used = 1 WHERE id = ?
        `, [record.id]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd weryfikacji CSRF tokenu:', error);
        return false;
    }
}

function generateDeviceFingerprint(req) {
    const data = `${req.get('user-agent')}-${req.get('accept-language')}-${req.get('accept-encoding')}`;
    return crypto.createHash('sha256').update(data).digest('hex');
}

async function logSecurityEvent(userId, eventType, action, details = {}) {
    try {
        await db.execute(`
            INSERT INTO security_audit (userId, eventType, action, details, severity)
            VALUES (?, ?, ?, ?, ?)
        `, [
            userId,
            eventType,
            action,
            JSON.stringify(details),
            details.severity || 'info'
        ]);
    } catch (error) {
        console.error('[SECURITY] Błąd logowania zdarzenia:', error);
    }
}

async function logAttack(userId, attackType, reason, req, additionalData = {}) {
    try {
        const ipAddress = getClientIP(req);
        const deviceFingerprint = generateDeviceFingerprint(req);

        await db.execute(`
            INSERT INTO attack_log (userId, attackType, reason, ipAddress, userAgent, details)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            userId,
            attackType,
            reason,
            ipAddress,
            req.get('user-agent') || 'Unknown',
            JSON.stringify(additionalData)
        ]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd logowania ataku:', error);
        return false;
    }
}

function getClientIP(req) {
    return (
        req.headers['x-forwarded-for']?.split(',')[0].trim() ||
        req.headers['x-real-ip'] ||
        req.connection.remoteAddress ||
        req.socket.remoteAddress ||
        'Unknown'
    );
}

async function verifyUserIP(userId, ipAddress) {
    try {
        const trusted = await db.queryOne(`
            SELECT * FROM ip_whitelist 
            WHERE userId = ? AND ipAddress = ? AND trustLevel IN ('high', 'medium')
        `, [userId, ipAddress]);

        if (trusted) {
            await db.execute(
                'UPDATE ip_whitelist SET lastSeenAt = NOW() WHERE userId = ? AND ipAddress = ?',
                [userId, ipAddress]
            );
            return true;
        }

        return false;
    } catch (error) {
        console.error('[SECURITY] Błąd weryfikacji IP:', error);
        return false;
    }
}

async function addTrustedIP(userId, ipAddress, deviceFingerprint, trustLevel = 'medium') {
    try {
        await db.execute(
            'INSERT INTO ip_whitelist (userId, ipAddress, deviceFingerprint, trustLevel) VALUES (?, ?, ?, ?)',
            [userId, ipAddress, deviceFingerprint, trustLevel]
        );

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd dodawania IP do whitelisty:', error);
        return false;
    }
}

async function detectAnomaly(userId, req) {
    const ipAddress = getClientIP(req);
    const deviceFingerprint = generateDeviceFingerprint(req);

    try {
        const recentActivities = await db.query(`
            SELECT DISTINCT ipAddress, deviceFingerprint 
            FROM security_audit 
            WHERE userId = ? 
            ORDER BY timestamp DESC 
            LIMIT 5
        `, [userId]);

        const isNewIP = !recentActivities.some(a => a.ipAddress === ipAddress);
        const isNewDevice = !recentActivities.some(a => a.deviceFingerprint === deviceFingerprint);

        if (isNewIP && isNewDevice) {
            return {
                isAnomalous: true,
                reason: 'NEW_IP_AND_DEVICE',
                severity: 'high',
                details: { newIP: true, newDevice: true }
            };
        }

        if (isNewIP) {
            return {
                isAnomalous: true,
                reason: 'NEW_IP',
                severity: 'medium',
                details: { newIP: true, newDevice: false }
            };
        }

        return {
            isAnomalous: false,
            reason: 'NORMAL_ACTIVITY',
            severity: 'low'
        };
    } catch (error) {
        console.error('[SECURITY] Błąd detekcji anomalii:', error);
        return {
            isAnomalous: false,
            reason: 'ERROR',
            severity: 'low'
        };
    }
}

function checkPermissionChange(userId, guildId, oldPermissions, newPermissions) {
    const oldHasManageGuild = (parseInt(oldPermissions) & 0x20) === 0x20;
    const newHasManageGuild = (parseInt(newPermissions) & 0x20) === 0x20;

    if (oldHasManageGuild && !newHasManageGuild) {
        return {
            permissionChanged: true,
            lost: true,
            severity: 'critical'
        };
    }

    return {
        permissionChanged: false,
        lost: false,
        severity: 'low'
    };
}

async function invalidateUserSession(sessionId, userId) {
    try {
        await db.execute(`
            UPDATE session_security SET isValid = 0
            WHERE sessionId = ? AND userId = ?
        `, [sessionId, userId]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd invalida­cji sesji:', error);
        return false;
    }
}

async function recordSession(sessionId, userId, ipAddress, deviceFingerprint, userAgent) {
    try {
        await db.execute(`
            INSERT INTO session_security (sessionId, userId, ipAddress, deviceFingerprint, userAgent)
            VALUES (?, ?, ?, ?, ?)
        `, [sessionId, userId, ipAddress, deviceFingerprint, userAgent]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd nagrywania sesji:', error);
        return false;
    }
}

async function generate2FAChallenge(userId, guildId, operationType) {
    try {
        const code = crypto.randomBytes(3).toString('hex').toUpperCase();
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

        await db.execute(`
            INSERT INTO two_factor_challenges (userId, guildId, code, operationType, expiresAt)
            VALUES (?, ?, ?, ?, ?)
        `, [userId, guildId, code, operationType, expiresAt.toISOString()]);

        return code;
    } catch (error) {
        console.error('[SECURITY] Błąd generowania 2FA challenge:', error);
        return null;
    }
}

async function verify2FAChallenge(userId, code, operationType) {
    try {
        const challenge = await db.queryOne(`
            SELECT * FROM two_factor_challenges 
            WHERE userId = ? AND code = ? AND operationType = ?
            AND expiresAt > NOW() AND verified = 0 AND attempts < 3
        `, [userId, code, operationType]);

        if (!challenge) {
            await db.execute(`
                UPDATE two_factor_challenges 
                SET attempts = attempts + 1 
                WHERE userId = ? AND code = ?
            `, [userId, code]);
            return false;
        }

        await db.execute(`
            UPDATE two_factor_challenges SET verified = 1 WHERE id = ?
        `, [challenge.id]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd weryfikacji 2FA challenge:', error);
        return false;
    }
}

async function detectSuspiciousOperation(userId, req, operationType) {
    try {
        const ipAddress = getClientIP(req);
        const deviceFingerprint = generateDeviceFingerprint(req);

        const recentOps = await db.query(`
            SELECT * FROM security_audit 
            WHERE userId = ? AND timestamp > NOW() - INTERVAL 1 HOUR
            ORDER BY timestamp DESC
        `, [userId]);

        const recentMinute = await db.queryOne(
            'SELECT COUNT(*) as count FROM security_audit WHERE userId = ? AND timestamp > NOW() - INTERVAL 1 MINUTE',
            [userId]
        );

        if ((recentMinute?.count || 0) > 5) {
            return {
                suspicious: true,
                reason: 'RATE_SPIKE',
                severity: 'high',
                details: { recentOpsInMinute: recentMinute?.count || 0 }
            };
        }

        const hasNewIP = !recentOps.some(op => op.ipAddress === ipAddress);
        if (hasNewIP && ['SETTINGS_CHANGE', 'ADMIN_ACTION', 'GUILD_CONFIG'].includes(operationType)) {
            return {
                suspicious: true,
                reason: 'NEW_IP_SENSITIVE_OP',
                severity: 'high',
                details: { newIP: true, operationType }
            };
        }

        return { suspicious: false };
    } catch (error) {
        console.error('[SECURITY] Błąd detektowania podejrzanej operacji:', error);
        return { suspicious: false };
    }
}

async function logSensitiveOperation(userId, operationType, guildId, ipAddress, status = 'success', details = {}) {
    try {
        await db.execute(`
            INSERT INTO security_audit (userId, eventType, action, guildId, ipAddress, status, severity, details)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            userId,
            'SENSITIVE_OPERATION',
            operationType,
            guildId,
            ipAddress,
            status,
            details.severity || 'medium',
            JSON.stringify(details)
        ]);
    } catch (error) {
        console.error('[SECURITY] Błąd logowania operacji wrażliwej:', error);
    }
}

async function invalidateOtherSessions(userId, currentSessionId) {
    try {
        await db.execute(`
            UPDATE session_security SET isValid = 0
            WHERE userId = ? AND sessionId != ?
        `, [userId, currentSessionId]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd invalida­cji sesji:', error);
        return false;
    }
}

async function getSecurityReport(userId, days = 7) {
    try {
        const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const audit = await db.query(`
            SELECT * FROM security_audit 
            WHERE userId = ? AND timestamp > ?
            ORDER BY timestamp DESC
        `, [userId, startDate.toISOString()]);

        const attacks = await db.query(`
            SELECT * FROM attack_log 
            WHERE userId = ? AND timestamp > ?
            ORDER BY timestamp DESC
        `, [userId, startDate.toISOString()]);

        const ips = await db.query(`
            SELECT DISTINCT ipAddress FROM security_audit
            WHERE userId = ? AND timestamp > ?
        `, [userId, startDate.toISOString()]);

        return {
            auditCount: audit.length,
            attackCount: attacks.length,
            uniqueIPs: ips.length,
            audit,
            attacks,
            reportDate: new Date().toISOString()
        };
    } catch (error) {
        console.error('[SECURITY] Błąd pobierania raportu:', error);
        return null;
    }
}

async function cleanupOldRecords(daysToKeep = 30) {
    try {
        const cutoffDate = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000);

        await db.execute('DELETE FROM csrf_tokens WHERE expiresAt < ?', [cutoffDate.toISOString()]);
        await db.execute('DELETE FROM security_audit WHERE timestamp < ?', [cutoffDate.toISOString()]);
        await db.execute('DELETE FROM attack_log WHERE timestamp < ?', [cutoffDate.toISOString()]);

        return true;
    } catch (error) {
        console.error('[SECURITY] Błąd czyszczenia starych rekordów:', error);
        return false;
    }
}

module.exports = {
    initializeSecurityTables,
    generateCSRFToken,
    verifyCSRFToken,
    ensureCSRFToken,
    generateDeviceFingerprint,
    logSecurityEvent,
    logAttack,
    getClientIP,
    verifyUserIP,
    addTrustedIP,
    detectAnomaly,
    checkPermissionChange,
    invalidateUserSession,
    recordSession,
    getSecurityReport,
    cleanupOldRecords,
    generate2FAChallenge,
    verify2FAChallenge,
    detectSuspiciousOperation,
    logSensitiveOperation,
    invalidateOtherSessions
};
