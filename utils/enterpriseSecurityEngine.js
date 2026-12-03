const db = require('./mysql');
const crypto = require('crypto');
const securityAlerts = require('./securityAlerts');

async function initializeEnterpriseTables() {
    return true;
}

async function lockUserAccount(userId, reason, durationMinutes = 30) {
    try {
        const unlockCode = crypto.randomBytes(32).toString('hex');
        const unlockedAt = new Date(Date.now() + durationMinutes * 60 * 1000);

        await db.execute(`
            INSERT INTO account_lockouts 
            (userId, reason, unlockCode, isActive, unlockedAt)
            VALUES (?, ?, ?, 1, ?)
        `, [userId, reason, unlockCode, unlockedAt.toISOString()]);

        console.warn(`[ENTERPRISE] Account locked for user ${userId}: ${reason}`);
        
        securityAlerts.send({
            type: 'ACCOUNT_LOCKED',
            severity: 'HIGH',
            userId,
            reason,
            durationMinutes
        });

        return { locked: true, reason, unlockCode };
    } catch (error) {
        console.error('[ENTERPRISE] Error locking account:', error);
        return { locked: false };
    }
}

async function isAccountLocked(userId) {
    try {
        const lockRecord = await db.queryOne(`
            SELECT * FROM account_lockouts 
            WHERE userId = ? AND isActive = 1 
            ORDER BY lockedAt DESC 
            LIMIT 1
        `, [userId]);

        if (!lockRecord) return { locked: false };

        if (lockRecord.unlockedAt && new Date(lockRecord.unlockedAt) < new Date()) {
            await db.execute(`
                UPDATE account_lockouts 
                SET isActive = 0, unlockedAt = CURRENT_TIMESTAMP 
                WHERE id = ?
            `, [lockRecord.id]);
            return { locked: false };
        }

        return {
            locked: true,
            reason: lockRecord.reason,
            unlockedAt: lockRecord.unlockedAt,
            remainingMinutes: Math.ceil((new Date(lockRecord.unlockedAt) - new Date()) / 60000)
        };
    } catch (error) {
        console.error('[ENTERPRISE] Error checking account lock:', error);
        return { locked: false };
    }
}

async function unlockUserAccount(userId, unlockCode) {
    try {
        const lockRecord = await db.queryOne(`
            SELECT * FROM account_lockouts 
            WHERE userId = ? AND unlockCode = ? AND isActive = 1
        `, [userId, unlockCode]);

        if (!lockRecord) {
            return { success: false, error: 'Invalid unlock code' };
        }

        await db.execute(`
            UPDATE account_lockouts 
            SET isActive = 0 
            WHERE id = ?
        `, [lockRecord.id]);

        console.log(`[ENTERPRISE] Account unlocked for user ${userId}`);
        return { success: true };
    } catch (error) {
        console.error('[ENTERPRISE] Error unlocking account:', error);
        return { success: false, error: error.message };
    }
}

async function detectAnomalousRequest(userId, endpoint, method, ipAddress, userAgent, deviceFingerprint) {
    try {
        const anomalies = [];

        const recentRequests = await db.query(`
            SELECT ipAddress, endpoint, timestamp FROM anomalous_requests 
            WHERE userId = ? 
            ORDER BY timestamp DESC 
            LIMIT 20
        `, [userId]);

        const requestsLast5Min = recentRequests.filter(r => {
            const diff = (new Date() - new Date(r.timestamp)) / 1000 / 60;
            return diff < 5;
        });

        if (requestsLast5Min.length > 15) {
            anomalies.push({
                type: 'REQUEST_FLOOD',
                severity: 'HIGH',
                description: `Detected ${requestsLast5Min.length} requests in 5 minutes`
            });
        }

        const previousIPs = [...new Set(recentRequests.map(r => r.ipAddress))];
        if (previousIPs.length > 0 && !previousIPs.includes(ipAddress)) {
            anomalies.push({
                type: 'IP_CHANGE',
                severity: 'MEDIUM',
                description: `New IP address detected: ${ipAddress}`
            });
        }

        const suspiciousPatterns = [
            'eval',
            'exec',
            'system',
            'shell',
            'admin',
            'sql',
            'injection'
        ];

        if (suspiciousPatterns.some(pattern => endpoint.toLowerCase().includes(pattern))) {
            anomalies.push({
                type: 'SUSPICIOUS_ENDPOINT',
                severity: 'CRITICAL',
                description: `Suspicious endpoint requested: ${endpoint}`
            });
        }

        const uniqueEndpoints = [...new Set(recentRequests.map(r => r.endpoint))];
        if (uniqueEndpoints.length > 30) {
            anomalies.push({
                type: 'ENDPOINT_ENUMERATION',
                severity: 'HIGH',
                description: `Excessive endpoint scanning detected`
            });
        }

        if (anomalies.length > 0) {
            for (const anomaly of anomalies) {
                await db.execute(`
                    INSERT INTO anomalous_requests 
                    (userId, ipAddress, endpoint, method, anomalyType, severity, description)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `, [userId, ipAddress, endpoint, method, anomaly.type, anomaly.severity, anomaly.description]);
            }

            console.warn(`[ENTERPRISE] Anomalous requests detected for user ${userId}:`, anomalies);
        }

        return anomalies;
    } catch (error) {
        console.error('[ENTERPRISE] Error detecting anomalous requests:', error);
        return [];
    }
}

async function logSensitiveOperation(userId, guildId, operation, operationData, ipAddress, status = 'SUCCESS') {
    try {
        await db.execute(`
            INSERT INTO sensitive_operations_audit 
            (userId, guildId, operation, operationData, ipAddress, status)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            userId,
            guildId,
            operation,
            JSON.stringify(operationData || {}),
            ipAddress,
            status
        ]);

        securityAlerts.send({
            type: 'SENSITIVE_OPERATION',
            severity: status === 'SUCCESS' ? 'INFO' : 'WARNING',
            userId,
            guildId,
            operation,
            operationData,
            ipAddress,
            status
        });

        return true;
    } catch (error) {
        console.error('[ENTERPRISE] Error logging sensitive operation:', error);
        return false;
    }
}

async function trackFailedOperation(userId, guildId, operation, ipAddress, userAgent, deviceFingerprint, reason) {
    try {
        await db.execute(`
            INSERT INTO failed_operations 
            (userId, guildId, operation, ipAddress, userAgent, reason, deviceFingerprint)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [userId, guildId, operation, ipAddress, userAgent, reason, deviceFingerprint]);

        const failedCount = await db.queryOne(
            'SELECT COUNT(*) as count FROM failed_operations WHERE userId = ? AND guildId = ? AND timestamp > NOW() - INTERVAL 1 HOUR',
            [userId, guildId]
        );
        const failedTotal = failedCount?.count || 0;

        if (failedTotal > 10) {
            await lockUserAccount(userId, `Too many failed attempts on guild ${guildId}`, 30);
            return { shouldLock: true, failedCount: failedTotal };
        }

        return { shouldLock: false, failedCount: failedTotal };
    } catch (error) {
        console.error('[ENTERPRISE] Error tracking failed operation:', error);
        return { shouldLock: false, failedCount: 0 };
    }
}

async function generateRequestSignature(userId, sessionId) {
    try {
        const requestId = `${userId}-${sessionId}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
        const signature = crypto.createHash('sha256')
            .update(`${requestId}${process.env.SESSION_SECRET || 'secret'}`)
            .digest('hex');

        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

        await db.execute(`
            INSERT INTO request_signatures 
            (requestId, userId, sessionId, signature, expiresAt)
            VALUES (?, ?, ?, ?, ?)
        `, [requestId, userId, sessionId, signature, expiresAt.toISOString()]);

        return { requestId, signature };
    } catch (error) {
        console.error('[ENTERPRISE] Error generating request signature:', error);
        return null;
    }
}

async function verifyRequestSignature(requestId, signature, userId) {
    try {
        const record = await db.queryOne(`
            SELECT * FROM request_signatures 
            WHERE requestId = ? AND userId = ?
        `, [requestId, userId]);

        if (!record) {
            return { valid: false, error: 'Signature not found' };
        }

        if (new Date(record.expiresAt) < new Date()) {
            return { valid: false, error: 'Signature expired' };
        }

        if (record.isUsed) {
            return { valid: false, error: 'Signature already used' };
        }

        if (record.signature !== signature) {
            return { valid: false, error: 'Invalid signature' };
        }

        await db.execute(`
            UPDATE request_signatures 
            SET isUsed = 1, usedAt = CURRENT_TIMESTAMP 
            WHERE id = ?
        `, [record.id]);

        return { valid: true };
    } catch (error) {
        console.error('[ENTERPRISE] Error verifying request signature:', error);
        return { valid: false, error: error.message };
    }
}

async function trustDevice(userId, deviceFingerprint, deviceName, ipAddress) {
    try {
        const trustCode = crypto.randomBytes(16).toString('hex');

        await db.execute(`
            INSERT INTO trusted_devices 
            (userId, deviceFingerprint, deviceName, ipAddress, trustCode, isTrusted)
            VALUES (?, ?, ?, ?, ?, 0)
            ON DUPLICATE KEY UPDATE
                userId = VALUES(userId),
                deviceName = VALUES(deviceName),
                ipAddress = VALUES(ipAddress),
                trustCode = VALUES(trustCode),
                isTrusted = 0,
                lastUsedAt = CURRENT_TIMESTAMP
        `, [userId, deviceFingerprint, deviceName, ipAddress, trustCode]);

        return { success: true, trustCode };
    } catch (error) {
        console.error('[ENTERPRISE] Error trusting device:', error);
        return { success: false };
    }
}

async function isDeviceTrusted(userId, deviceFingerprint) {
    try {
        const device = await db.queryOne(`
            SELECT isTrusted FROM trusted_devices 
            WHERE userId = ? AND deviceFingerprint = ?
        `, [userId, deviceFingerprint]);

        return device ? device.isTrusted === 1 : false;
    } catch (error) {
        console.error('[ENTERPRISE] Error verifying device trust:', error);
        return false;
    }
}

async function recordThreatEvent(userId, eventType, severity, description, ipAddress = null) {
    try {
        await db.execute(`
            INSERT INTO threat_events 
            (userId, eventType, severity, description, ipAddress)
            VALUES (?, ?, ?, ?, ?)
        `, [userId, eventType, severity, description, ipAddress]);

        securityAlerts.send({
            type: 'THREAT_EVENT',
            severity,
            userId,
            eventType,
            description,
            ipAddress
        });

        return true;
    } catch (error) {
        console.error('[ENTERPRISE] Error recording threat event:', error);
        return false;
    }
}

async function calculateThreatLevel(userId) {
    try {
        const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

        const threatEvents = await db.query(`
            SELECT severity FROM threat_events 
            WHERE userId = ? AND timestamp > ?
        `, [userId, last24h]);

        if (threatEvents.length === 0) return 'LOW';

        const criticalCount = threatEvents.filter(e => e.severity === 'CRITICAL').length;
        const highCount = threatEvents.filter(e => e.severity === 'HIGH').length;

        if (criticalCount > 0) return 'CRITICAL';
        if (criticalCount > 0 || highCount > 3) return 'HIGH';
        if (highCount > 0) return 'MEDIUM';
        
        return 'LOW';
    } catch (error) {
        console.error('[ENTERPRISE] Error calculating threat level:', error);
        return 'UNKNOWN';
    }
}

async function cleanupOldData() {
    try {
        const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

        await db.execute(
            'DELETE FROM account_lockouts WHERE lockedAt < ? AND isActive = 0',
            [oneMonthAgo]
        );

        await db.execute('DELETE FROM failed_operations WHERE attemptedAt < ?', [oneMonthAgo]);

        await db.execute('DELETE FROM anomalous_requests WHERE timestamp < ?', [oneMonthAgo]);

        await db.execute('DELETE FROM request_signatures WHERE expiresAt < CURRENT_TIMESTAMP');

        await db.execute('DELETE FROM threat_events WHERE timestamp < ?', [oneMonthAgo]);

        console.log('[ENTERPRISE] Cleanup completed');
        return true;
    } catch (error) {
        console.error('[ENTERPRISE] Error cleaning up data:', error);
        return false;
    }
}

module.exports = {
    initializeEnterpriseTables,
    lockUserAccount,
    isAccountLocked,
    unlockUserAccount,
    detectAnomalousRequest,
    logSensitiveOperation,
    trackFailedOperation,
    generateRequestSignature,
    verifyRequestSignature,
    trustDevice,
    isDeviceTrusted,
    recordThreatEvent,
    calculateThreatLevel,
    cleanupOldData
};
