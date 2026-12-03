const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'security.log');

const WEBHOOK_URL = process.env.SECURITY_ALERTS_WEBHOOK_URL || process.env.WEBHOOK_URL || null;
const ADMIN_WEBHOOK_URL = process.env.ADMIN_ALERTS_WEBHOOK_URL || null;

const BATCH_WINDOW_MS = parseInt(process.env.SECURITY_WEBHOOK_BATCH_MS || '60000', 10);
const MAX_EMBEDS_PER_MESSAGE = 3;
const DEDUPE_COOLDOWN_MS = parseInt(process.env.SECURITY_WEBHOOK_DEDUPE_MS || String(10 * 60 * 1000), 10);
let webhookQueue = [];
let webhookTimer = null;
let webhookCooldownUntil = 0;
const lastSentMap = new Map();
function makeEventKey(obj) {
    const parts = [
        obj.kind || '',
        obj.type || '',
        obj.method || '',
        obj.path || '',
        obj.command || '',
        obj.userId || '',
        (obj.status || '')
    ];
    const keyStr = parts.join('|');

    let hash = 5381;
    for (let i = 0; i < keyStr.length; i++) {
        hash = ((hash << 5) + hash) + keyStr.charCodeAt(i);
        hash = hash & 0xffffffff;
    }

    const short = keyStr.length > 128 ? keyStr.slice(0, 128) : keyStr;
    return (hash >>> 0).toString(16) + ':' + short;
}

function ensureLogDir() {
    try {
        fs.mkdirSync(LOG_DIR, { recursive: true });
    } catch (e) {
    }
}

function redact(value, depth = 0) {
    if (depth > 5) return '[REDACTED]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.map(v => redact(v, depth + 1));
    if (typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) {
            const low = k.toLowerCase();
            if (low.includes('password') || low.includes('pass') || low.includes('token') || low.includes('authorization') || low.includes('secret')) {
                out[k] = '[REDACTED]';
            } else {
                try {
                    out[k] = redact(value[k], depth + 1);
                } catch (e) {
                    out[k] = '[REDACTED]';
                }
            }
        }
        return out;
    }
    try { return String(value); } catch { return '[REDACTED]'; }
}

function safeStringify(obj) {
    try {
        return JSON.stringify(obj);
    } catch (e) {
        try { return JSON.stringify(String(obj)); } catch { return '"[UNSERIALIZABLE]"'; }
    }
}

async function sendToWebhook(embeds) {
    if (!WEBHOOK_URL || !embeds.length) return;
    try {
        const fetchFn = globalThis.fetch || (await (async () => {
            try { return (await import('node-fetch')).default; } catch { try { return require('undici').request; } catch { return null; } }
        })());

        if (!fetchFn) return;

        if (webhookCooldownUntil && webhookCooldownUntil > Date.now()) return;

        for (let i = 0; i < embeds.length; i += MAX_EMBEDS_PER_MESSAGE) {
            const embedChunk = embeds.slice(i, i + MAX_EMBEDS_PER_MESSAGE);
            
            if (fetchFn.name === 'request' && typeof fetchFn === 'function' && !globalThis.fetch) {
                await fetchFn(WEBHOOK_URL, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ embeds: embedChunk })
                });
            } else {
                const resp = await fetchFn(WEBHOOK_URL, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ embeds: embedChunk })
                });
                
                try {
                    if (resp && resp.status === 429) {
                        const retryAfter = resp.headers && (resp.headers.get ? resp.headers.get('retry-after') : resp.headers['retry-after']);
                        const waitMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : 10000;
                        webhookCooldownUntil = Date.now() + waitMs;
                        console.warn('[securityLogger] Webhook rate-limited, cooling down for', waitMs, 'ms');
                        break;
                    }
                } catch (e) {
                }
            }
            
            if (i + MAX_EMBEDS_PER_MESSAGE < embeds.length) {
                await new Promise(resolve => setTimeout(resolve, 300));
            }
        }
    } catch (err) {
        console.error('[securityLogger] sendToWebhook error', err && err.message ? err.message : err);
    }
}

function scheduleWebhookFlush() {
    if (webhookTimer) return;
    webhookTimer = setTimeout(() => {
        webhookTimer = null;
        flushWebhookQueue().catch(err => console.error('[securityLogger] flush error', err));
    }, BATCH_WINDOW_MS);
}

async function flushWebhookQueue() {
    if (!webhookQueue.length) return;
    
    const items = webhookQueue.splice(0, webhookQueue.length);
    const embeds = [];
    
    const httpItems = items.filter(item => item.kind === 'http');
    const interactionItems = items.filter(item => item.kind === 'interaction');
    
    if (httpItems.length > 0) {
        const httpEmbeds = createHttpEmbeds(httpItems);
        embeds.push(...httpEmbeds);
    }
    
    if (interactionItems.length > 0) {
        const interactionEmbeds = createInteractionEmbeds(interactionItems);
        embeds.push(...interactionEmbeds);
    }
    
    if (embeds.length > 0) {
        await sendToWebhook(embeds);
        items.forEach(item => {
            if (item._dedupeKey) lastSentMap.set(item._dedupeKey, Date.now());
        });
    }
}

function createHttpEmbeds(httpItems) {
    const embeds = [];
    
    for (let i = 0; i < httpItems.length; i += 5) {
        const chunk = httpItems.slice(i, i + 5);
        const fields = [];
        
        chunk.forEach((item, index) => {
            const statusColor = getStatusColor(item.status);
            const methodBadge = `\`${item.method}\``;
            const statusBadge = `\`${item.status}\``;
            
            fields.push({
                name: `${methodBadge} ${item.path}`,
                value: [
                    `**User:** ${item.userId ? `<@${item.userId}>` : 'Unauthenticated'}`,
                    `**IP:** \`${item.ip}\``,
                    `**Status:** ${statusBadge} | **Duration:** ${item.duration}ms`,
                    `**Session:** \`${item.sessionId ? item.sessionId.slice(0, 12) + '...' : 'None'}\``,
                    `**Time:** ${new Date(item.timestamp).toLocaleString('pl-PL')}`,
                    `**Referer:** ${item.referer ? `\`${truncate(item.referer, 50)}\`` : 'None'}`
                ].join('\n'),
                inline: false
            });
        });
        
        embeds.push({
            title: `HTTP Requests • ${httpItems.length} total`,
            color: 0x3498db,
            fields: fields,
            timestamp: new Date().toISOString(),
            footer: { text: `Batch ${Math.floor(i/5) + 1} of ${Math.ceil(httpItems.length/5)}` }
        });
    }
    
    return embeds;
}

function createInteractionEmbeds(interactionItems) {
    const embeds = [];
    
    for (let i = 0; i < interactionItems.length; i += 5) {
        const chunk = interactionItems.slice(i, i + 5);
        const fields = [];
        
        chunk.forEach((item) => {
            const valueParts = [];
            
            if (item.userId) {
                valueParts.push(`**User:** <@${item.userId}>`);
            }
            
            if (item.command) {
                valueParts.push(`**Command:** \`/${item.command}\``);
            }
            
            if (item.contentSnippet) {
                valueParts.push(`**Content:** \`${truncate(item.contentSnippet, 80)}\``);
            }
            
            if (item.guildId) {
                valueParts.push(`**Guild:** \`${item.guildId}\``);
            }
            
            if (item.channelId) {
                valueParts.push(`**Channel:** \`${item.channelId}\``);
            }
            
            if (item.ip) {
                valueParts.push(`**IP:** \`${item.ip}\``);
            }
            
            valueParts.push(`**Time:** ${new Date(item.timestamp).toLocaleString('pl-PL')}`);
            
            fields.push({
                name: `${item.type || 'Interaction'} ${item.command ? `• /${item.command}` : ''}`,
                value: valueParts.join('\n'),
                inline: false
            });
        });
        
        embeds.push({
            title: `Interactions • ${interactionItems.length} total`,
            color: 0x9b59b6,
            fields: fields,
            timestamp: new Date().toISOString(),
            footer: { text: `Batch ${Math.floor(i/5) + 1} of ${Math.ceil(interactionItems.length/5)}` }
        });
    }
    
    return embeds;
}

function getStatusColor(status) {
    if (status >= 200 && status < 300) return 0x2ecc71;
    if (status >= 300 && status < 400) return 0xf39c12;
    if (status >= 400 && status < 500) return 0xe74c3c;
    if (status >= 500) return 0xc0392b;
    return 0x95a5a6;
}

function truncate(str, length) {
    if (!str) return '';
    return str.length > length ? str.substring(0, length - 3) + '...' : str;
}

const securityAudit = {
    requestLogger: function (req, res, next) {
        try {
            ensureLogDir();

            const start = Date.now();
            const ip = (req.headers['x-forwarded-for'] || req.ip || (req.connection && req.connection.remoteAddress) || 'unknown').toString().split(',')[0].trim();

            res.on('finish', () => {
                try {
                    const duration = Date.now() - start;
                    const status = res.statusCode || 0;
                    const isAuthenticated = typeof req.isAuthenticated === 'function' ? req.isAuthenticated() : !!(req.user || (req.session && req.session.userId));

                    const payload = {
                        type: 'http_request',
                        timestamp: new Date().toISOString(),
                        method: req.method,
                        path: req.originalUrl || req.url,
                        query: req.query || {},
                        params: req.params || {},
                        body: redact(req.body || {}),
                        ip,
                        user: req.user ? { id: req.user.id, username: req.user.username, roles: req.user.roles || null } : (req.session && req.session.userId ? { id: req.session.userId } : null),
                        sessionId: req.sessionID || null,
                        isAuthenticated,
                        userAgent: (req.get && req.get('User-Agent')) || req.headers['user-agent'] || null,
                        referer: (req.get && req.get('Referer')) || req.headers.referer || null,
                        headers: { host: req.headers.host, accept: req.headers.accept },
                        status,
                        duration
                    };

                    fs.appendFile(LOG_FILE, safeStringify(payload) + '\n', () => {});

                    const pathLower = (payload.path || '').toLowerCase();
                    const shouldWebhook = (req.method && req.method.toUpperCase() !== 'GET') || 
                                        (payload.status && payload.status >= 400) || 
                                        pathLower.startsWith('/dashboard') || 
                                        pathLower.startsWith('/login') || 
                                        (pathLower.includes('/auth')) || 
                                        (pathLower.includes('/admin')) || 
                                        (!payload.isAuthenticated && pathLower.startsWith('/dashboard'));

                    if (shouldWebhook) {
                        const queuedItem = {
                            kind: 'http',
                            method: payload.method,
                            path: payload.path,
                            ip: payload.ip,
                            userId: payload.user?.id || null,
                            sessionId: payload.sessionId || null,
                            status: payload.status,
                            duration: payload.duration,
                            userAgent: payload.userAgent,
                            referer: payload.referer,
                            timestamp: payload.timestamp
                        };

                        const isPriority = queuedItem.status && queuedItem.status >= 500;

                        const key = makeEventKey(queuedItem);
                        if (!isPriority && lastSentMap.has(key) && (Date.now() < (lastSentMap.get(key) + DEDUPE_COOLDOWN_MS))) {
                        } else {
                            queuedItem._dedupeKey = key;
                            webhookQueue.push(queuedItem);
                            if (isPriority) {
                                (async () => { try { await securityAudit.flushImmediately(); } catch (e) { console.error('[securityLogger] immediate flush error', e); } })();
                            } else {
                                scheduleWebhookFlush();
                            }
                        }
                    }
                } catch (err) {
                    console.error('[securityLogger] requestLogger.finish error', err);
                }
            });
        } catch (err) {
            console.error('[securityLogger] requestLogger error', err);
        }
        try { next(); } catch (e) { setImmediate(() => { throw e; }); }
    },

    logEvent: async function (event) {
        try {
            ensureLogDir();
            const payload = Object.assign({ timestamp: new Date().toISOString() }, event);
            fs.appendFile(LOG_FILE, safeStringify(payload) + '\n', () => {});
            
            const queued = Object.assign({ 
                kind: 'interaction', 
                type: payload.type || 'event' 
            }, payload);
            
            const key = makeEventKey(queued);
            const isPriority = (queued.severity && queued.severity === 'critical') || (queued.type === 'security' && queued.severity === 'critical');
            if (!isPriority && lastSentMap.has(key) && (Date.now() < (lastSentMap.get(key) + DEDUPE_COOLDOWN_MS))) {
            } else {
                queued._dedupeKey = key;
                webhookQueue.push(queued);
                if (isPriority) {
                    (async () => { try { await securityAudit.flushImmediately(); } catch (e) { console.error('[securityLogger] immediate flush error', e); } })();
                } else {
                    scheduleWebhookFlush();
                }
            }
            
        } catch (err) {
            console.error('[securityLogger] logEvent error', err);
        }
    },

    flushImmediately: async function() {
        if (webhookTimer) {
            clearTimeout(webhookTimer);
            webhookTimer = null;
        }
        await flushWebhookQueue();
    }
};

module.exports = securityAudit;
