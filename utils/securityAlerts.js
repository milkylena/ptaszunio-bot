const { EmbedBuilder, WebhookClient } = require('discord.js');

const SECURITY_WEBHOOK_URL = process.env.SECURITY_ALERTS_WEBHOOK_URL || '';

let alertBuffer = [];
const BUFFER_TIMEOUT = 5000;
let bufferTimer = null;

async function flushAlerts() {
    if (alertBuffer.length === 0) return;

    const embeds = alertBuffer.splice(0, 10);

    try {
        if (!SECURITY_WEBHOOK_URL) return;
        const webhook = new WebhookClient({ url: SECURITY_WEBHOOK_URL });

        for (const embed of embeds) {
            try {
                await webhook.send({ embeds: [embed] });
            } catch (error) {
                console.error('[ALERT] Błąd wysyłania alertu:', error);
            }
        }

        if (alertBuffer.length > 0) {
            bufferTimer = setTimeout(flushAlerts, 1000);
        }
    } catch (error) {
        console.error('[ALERT] Błąd flusowania alertów:', error);
    }
}

function queueAlert(embed) {
    alertBuffer.push(embed);

    if (alertBuffer.length >= 5) {
        if (bufferTimer) clearTimeout(bufferTimer);
        flushAlerts();
    } else if (!bufferTimer) {
        bufferTimer = setTimeout(flushAlerts, BUFFER_TIMEOUT);
    }
}

async function alertPermissionLost(userId, username, guildId, guildName) {
    const embed = new EmbedBuilder()
        .setTitle('⚠️ STRATA UPRAWNIEŃ')
        .setDescription(`Użytkownik stracił uprawnienia do zarządzania serwerem`)
        .setColor('#FF6B6B')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🖥️ Serwer', value: `${guildName} (${guildId})`, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '⚡ Akcja', value: 'Sesja będzie anulowana', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertNewIP(userId, username, ipAddress, deviceFingerprint, anomalyLevel = 'medium') {
    const colorMap = {
        low: '#4CAF50',
        medium: '#FF9800',
        high: '#FF6B6B',
        critical: '#9C27B0'
    };

    const emoji = anomalyLevel === 'high' ? '🔴' : anomalyLevel === 'critical' ? '🟣' : '🟠';

    const embed = new EmbedBuilder()
        .setTitle(`${emoji} NOWY ADRES IP WYKRYTY`)
        .setDescription(`Logowanie z nowego adresu IP`)
        .setColor(colorMap[anomalyLevel])
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '📱 Device Fingerprint', value: deviceFingerprint.substring(0, 16) + '...', inline: false },
            { name: '⚠️ Poziom anomalii', value: anomalyLevel.toUpperCase(), inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: true }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertCSRFAttack(userId, username, guildId, action, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🛡️ POTENCJALNY ATAK CSRF')
        .setDescription(`Nieważny token CSRF dla akcji`)
        .setColor('#FF6B6B')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🎯 Akcja', value: action, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '🖥️ ID Serwera', value: guildId, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertRateLimitExceeded(userId, username, endpoint, attempts, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🚫 PRZEKROCZENIE LIMITU ŻĄDAŃ')
        .setDescription(`Użytkownik wysyła zbyt wiele żądań`)
        .setColor('#FF9800')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🔗 Endpoint', value: endpoint, inline: true },
            { name: '📊 Liczba żądań', value: attempts.toString(), inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertUnauthorizedAccess(userId, username, guildId, action, reason, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🔐 PRÓBA NIEAUTORYZOWANEGO DOSTĘPU')
        .setDescription(`Użytkownik próbował wykonać nieautoryzowaną akcję`)
        .setColor('#9C27B0')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🎯 Akcja', value: action, inline: true },
            { name: '❌ Powód', value: reason, inline: false },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '🖥️ ID Serwera', value: guildId || 'N/A', inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSessionInvalidated(userId, username, reason, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🔓 SESJA ANULOWANA')
        .setDescription(`Sesja użytkownika została anulowana`)
        .setColor('#FF6B6B')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '❌ Powód', value: reason, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '📝 Akcja wymagana', value: 'Użytkownik musi się ponownie zalogować', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSettingsChange(userId, username, guildId, guildName, settingName, oldValue, newValue, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('⚙️ ZMIANA USTAWIEŃ')
        .setDescription(`Użytkownik zmienił ustawienia serwera`)
        .setColor('#4CAF50')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🖥️ Serwer', value: `${guildName} (${guildId})`, inline: true },
            { name: '⚙️ Ustawienie', value: settingName, inline: true },
            { name: '❌ Stara wartość', value: (oldValue || 'N/A').toString().substring(0, 100), inline: false },
            { name: '✅ Nowa wartość', value: (newValue || 'N/A').toString().substring(0, 100), inline: false },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: true }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSessionAnomaly(userId, username, anomalyType, details, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🔍 ANOMALIA SESJI WYKRYTA')
        .setDescription(`Podejrzana aktywność sesji`)
        .setColor('#FF9800')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🔎 Typ anomalii', value: anomalyType, inline: true },
            { name: '📝 Szczegóły', value: details.substring(0, 1024), inline: false },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: true }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSuspiciousActivity(userId, username, activityType, description, severity = 'medium', ipAddress) {
    const colorMap = {
        low: '#4CAF50',
        medium: '#FF9800',
        high: '#FF6B6B',
        critical: '#9C27B0'
    };

    const emojiMap = {
        low: '✅',
        medium: '⚠️',
        high: '🔴',
        critical: '🟣'
    };

    const embed = new EmbedBuilder()
        .setTitle(`${emojiMap[severity]} PODEJRZANA AKTYWNOŚĆ`)
        .setDescription(`Typ: ${activityType}`)
        .setColor(colorMap[severity])
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '⚠️ Waga', value: severity.toUpperCase(), inline: true },
            { name: '📝 Opis', value: description.substring(0, 1024), inline: false },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: true }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSensitiveOperationAttempt(userId, username, guildId, guildName, operationType, ipAddress, deviceFingerprint, verificationCodeSent = true) {
    const embed = new EmbedBuilder()
        .setTitle('🔐 PRÓBA OPERACJI WRAŻLIWEJ - 2FA WYMAGANE')
        .setDescription(`Użytkownik próbuje wykonać operację wrażliwą`)
        .setColor('#2196F3')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🖥️ Serwer', value: `${guildName} (${guildId})`, inline: true },
            { name: '🎯 Typ operacji', value: operationType.toUpperCase(), inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '📱 Fingerprint', value: deviceFingerprint.substring(0, 20) + '...', inline: true },
            { name: '✅ Status', value: verificationCodeSent ? '✅ Kod weryfikacji wysłany' : '❌ Brak kodu weryfikacji', inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '📝 Akcja wymagana', value: 'Użytkownik musi potwierdzić przy użyciu kodu 2FA', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertOperationBlocked(userId, username, guildId, operationType, reason, ipAddress, severity = 'high') {
    const colorMap = {
        medium: '#FF9800',
        high: '#FF6B6B',
        critical: '#9C27B0'
    };

    const emojiMap = {
        medium: '⚠️',
        high: '🔴',
        critical: '🟣'
    };

    const embed = new EmbedBuilder()
        .setTitle(`${emojiMap[severity]} OPERACJA ZABLOKOWANA`)
        .setDescription(`Operacja została zablokowana ze względu na podejrzaną aktywność`)
        .setColor(colorMap[severity])
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🖥️ ID Serwera', value: guildId, inline: true },
            { name: '🎯 Typ operacji', value: operationType.toUpperCase(), inline: true },
            { name: '❌ Powód blokady', value: reason, inline: false },
            { name: '⚠️ Waga', value: severity.toUpperCase(), inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '📝 Akcja wymagana', value: 'Sprawdzić log w panelu administracyjnym', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alert2FAFailure(userId, username, guildId, operationType, attemptNumber, maxAttempts, ipAddress) {
    const embed = new EmbedBuilder()
        .setTitle('🚨 NIEUDANA WERYFIKACJA 2FA')
        .setDescription(`Użytkownik podał błędny kod weryfikacji`)
        .setColor(attemptNumber >= maxAttempts ? '#9C27B0' : '#FF6B6B')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🎯 Operacja', value: operationType.toUpperCase(), inline: true },
            { name: '❌ Próba', value: `${attemptNumber}/${maxAttempts}`, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '📝 Status', value: attemptNumber >= maxAttempts ? '🔒 Operacja anulowana - limit prób wyczerpany' : '⚠️ Podaj poprawny kod', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertAccountLocked(userId, username, reason, durationMinutes) {
    const embed = new EmbedBuilder()
        .setTitle('🔒 KONTO ZABLOKOWANE')
        .setDescription(`Konto użytkownika zostało zablokowane z powodu podejrzanej aktywności`)
        .setColor('#9C27B0')
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '⏱️ Czas trwania', value: `${durationMinutes} minut`, inline: true },
            { name: '📋 Powód', value: reason, inline: false },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false },
            { name: '🔐 Status', value: 'Wymagana re-autentykacja', inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertAnomalousRequest(userId, username, anomalyType, severity, description, ipAddress) {
    const colorMap = {
        LOW: '#4CAF50',
        MEDIUM: '#FF9800',
        HIGH: '#FF6B6B',
        CRITICAL: '#9C27B0'
    };

    const emojiMap = {
        LOW: '🟢',
        MEDIUM: '🟠',
        HIGH: '🔴',
        CRITICAL: '🟣'
    };

    const embed = new EmbedBuilder()
        .setTitle(`${emojiMap[severity]} ANOMALIA W ŻĄDANIACH`)
        .setDescription(description)
        .setColor(colorMap[severity])
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '⚠️ Typ anomalii', value: anomalyType, inline: true },
            { name: '📊 Poważność', value: severity, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertSensitiveOperation(userId, username, guildId, operation, operationData, ipAddress, status) {
    const statusColor = status === 'SUCCESS' ? '#4CAF50' : '#FF6B6B';
    const statusEmoji = status === 'SUCCESS' ? '✅' : '⚠️';

    const operationDataStr = typeof operationData === 'string' 
        ? operationData 
        : JSON.stringify(operationData, null, 2).slice(0, 1024);

    const embed = new EmbedBuilder()
        .setTitle(`${statusEmoji} OPERACJA WRAŻLIWA`)
        .setDescription(`Użytkownik wykonał wrażliwą operację`)
        .setColor(statusColor)
        .addFields(
            { name: '👤 Użytkownik', value: `${username} (${userId})`, inline: true },
            { name: '🖥️ Serwer', value: `${guildId}`, inline: true },
            { name: '⚙️ Operacja', value: operation, inline: true },
            { name: '🌐 Adres IP', value: ipAddress, inline: true },
            { name: '📊 Status', value: status, inline: true },
            { name: '📝 Dane', value: `\`\`\`json\n${operationDataStr}\n\`\`\``, inline: false },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function alertThreatEvent(userId, username, eventType, severity, description, ipAddress) {
    const colorMap = {
        LOW: '#4CAF50',
        MEDIUM: '#FF9800',
        HIGH: '#FF6B6B',
        CRITICAL: '#9C27B0'
    };

    const emojiMap = {
        LOW: '🟢',
        MEDIUM: '🟠',
        HIGH: '🔴',
        CRITICAL: '🟣'
    };

    const embed = new EmbedBuilder()
        .setTitle(`${emojiMap[severity]} ZDARZENIE ZAGROŻENIA`)
        .setDescription(description)
        .setColor(colorMap[severity])
        .addFields(
            { name: '👤 Użytkownik', value: userId && username ? `${username} (${userId})` : 'Nieznany', inline: true },
            { name: '🚨 Typ zagrożenia', value: eventType, inline: true },
            { name: '📊 Poważność', value: severity, inline: true },
            { name: '🌐 Adres IP', value: ipAddress || 'Nieznany', inline: true },
            { name: '⏰ Czas', value: new Date().toLocaleString('pl-PL'), inline: false }
        )
        .setFooter({ text: 'PtaszunioBot Security System' })
        .setTimestamp();

    queueAlert(embed);
}

async function send(alertData) {
    const { type, severity = 'INFO', userId, username, guildId, ipAddress, ...rest } = alertData;

    try {
        switch (type) {
            case 'ACCOUNT_LOCKED':
                return await alertAccountLocked(userId, username, rest.reason, rest.durationMinutes);
            
            case 'ANOMALOUS_REQUEST':
            case 'CRITICAL_ANOMALY':
                return await alertAnomalousRequest(userId, username, rest.anomalyType || type, severity, rest.description, ipAddress);
            
            case 'SENSITIVE_OPERATION':
                return await alertSensitiveOperation(userId, username, guildId, rest.operation, rest.operationData, ipAddress, rest.status);
            
            case 'THREAT_EVENT':
            case 'INVALID_SIGNATURE':
            case 'RATE_LIMIT_EXCEEDED':
                return await alertThreatEvent(userId, username, rest.eventType || type, severity, rest.description, ipAddress);
            
            case 'PERMISSION_LOST':
                return await alertPermissionLost(userId, username, guildId, rest.guildName);
            
            default:
                console.log('[ALERT] Unknown alert type:', type);
        }
    } catch (error) {
        console.error('[ALERT] Error sending alert:', error);
    }
}

module.exports = {
    alertPermissionLost,
    alertNewIP,
    alertCSRFAttack,
    alertRateLimitExceeded,
    alertUnauthorizedAccess,
    alertSessionInvalidated,
    alertSettingsChange,
    alertSessionAnomaly,
    alertSuspiciousActivity,
    alertSensitiveOperationAttempt,
    alertOperationBlocked,
    alert2FAFailure,
    alertAccountLocked,
    alertAnomalousRequest,
    alertSensitiveOperation,
    alertThreatEvent,
    send,
    flushAlerts
};
