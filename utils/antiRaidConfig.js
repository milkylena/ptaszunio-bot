const db = require('./mysql');

const configCache = new Map();
const CACHE_TTL = 5 * 60 * 1000;
let ensureAntiRaidColumnsPromise = null;

async function ensureAntiRaidColumns() {
  if (ensureAntiRaidColumnsPromise) return ensureAntiRaidColumnsPromise;
  ensureAntiRaidColumnsPromise = (async () => {
    if (typeof db.ensureColumns !== 'function') return;
    await db.ensureColumns('anti_raid_config', [
      { name: 'detect_mention_spam', definition: 'TINYINT(1) DEFAULT 1' },
    ]);
  })();
  return ensureAntiRaidColumnsPromise;
}

async function getAntiRaidConfig(guildId) {
  await ensureAntiRaidColumns();
  if (configCache.has(guildId)) {
    const cached = configCache.get(guildId);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.config;
    }
  }

  try {
    const row = await db.queryOne(
      'SELECT * FROM anti_raid_config WHERE guildId = ?',
      [guildId]
    );

    if (!row) {
      await db.execute(
        `INSERT INTO anti_raid_config (
          guildId, enabled, thresholds_config, whitelisted_users, 
          whitelisted_roles, exempt_channels, action_type
        ) VALUES (?, 0, ?, '[]', '[]', '[]', 'notify')`,
        [guildId, JSON.stringify(getDefaultThresholds())]
      );
      return getDefaultConfig();
    }

    const config = {
      enabled: row.enabled,
      detections: {
        member_joins: row.detect_member_joins,
        channel_creates: row.detect_channel_creates,
        channel_deletes: row.detect_channel_deletes,
        role_creates: row.detect_role_creates,
        role_deletes: row.detect_role_deletes,
        mass_bans: row.detect_mass_bans,
        mass_kicks: row.detect_mass_kicks,
        bulk_deletes: row.detect_bulk_deletes,
        mention_spam: row.detect_mention_spam,
        channel_updates: row.detect_channel_updates,
        guild_updates: row.detect_guild_updates
      },
      actions: {
        type: row.action_type || 'notify',
        kick_after_threshold: row.action_kick_after_threshold,
        ban_after_threshold: row.action_ban_after_threshold,
        remove_roles: row.action_remove_roles
      },
      thresholds: getDefaultThresholds(),
      whitelisted_users: [],
      whitelisted_roles: [],
      exempt_channels: [],
      logs_channel_id: row.logs_channel_id,
      notify_owner: row.notify_owner,
      notify_admins: row.notify_admins
    };

    if (row.thresholds_config) {
      if (typeof row.thresholds_config === 'object') {
        config.thresholds = row.thresholds_config;
      } else if (typeof row.thresholds_config === 'string' && row.thresholds_config.trim()) {
        try {
          config.thresholds = JSON.parse(row.thresholds_config);
        } catch (e) {
          console.error('[ANTI_RAID_CONFIG] Invalid thresholds JSON:', e);
        }
      }
    }

    config.whitelisted_users = [];
    if (row.whitelisted_users) {
      if (Array.isArray(row.whitelisted_users)) {
        config.whitelisted_users = row.whitelisted_users;
      } else if (typeof row.whitelisted_users === 'string' && row.whitelisted_users.trim()) {
        try {
          config.whitelisted_users = JSON.parse(row.whitelisted_users);
        } catch (e) {
          console.error('[ANTI_RAID_CONFIG] Invalid whitelisted_users JSON:', e);
        }
      }
    }

    config.whitelisted_roles = [];
    if (row.whitelisted_roles) {
      if (Array.isArray(row.whitelisted_roles)) {
        config.whitelisted_roles = row.whitelisted_roles;
      } else if (typeof row.whitelisted_roles === 'string' && row.whitelisted_roles.trim()) {
        try {
          config.whitelisted_roles = JSON.parse(row.whitelisted_roles);
        } catch (e) {
          console.error('[ANTI_RAID_CONFIG] Invalid whitelisted_roles JSON:', e);
        }
      }
    }

    config.exempt_channels = [];
    if (row.exempt_channels) {
      if (Array.isArray(row.exempt_channels)) {
        config.exempt_channels = row.exempt_channels;
      } else if (typeof row.exempt_channels === 'string' && row.exempt_channels.trim()) {
        try {
          config.exempt_channels = JSON.parse(row.exempt_channels);
        } catch (e) {
          console.error('[ANTI_RAID_CONFIG] Invalid exempt_channels JSON:', e);
        }
      }
    }

    configCache.set(guildId, { config, timestamp: Date.now() });

    return config;
  } catch (error) {
    console.error('[ANTI_RAID_CONFIG] Error fetching config:', error);
    return getDefaultConfig();
  }
}

function getDefaultThresholds() {
  return {
    joins: { count: 15, timeWindow: 60 },
    channel_creates: { count: 5, timeWindow: 30 },
    channel_deletes: { count: 5, timeWindow: 30 },
    role_creates: { count: 5, timeWindow: 30 },
    role_deletes: { count: 5, timeWindow: 30 },
    bans: { count: 3, timeWindow: 60 },
    kicks: { count: 3, timeWindow: 60 },
    bulk_deletes: { count: 10, timeWindow: 30 },
    mention_spam: { count: 3, timeWindow: 15, mentionLimit: 8 },
    channel_updates: { count: 5, timeWindow: 30 },
    guild_updates: { count: 1, timeWindow: 30 }
  };
}

function getDefaultConfig() {
  return {
    enabled: false,
    detections: {
      member_joins: true,
      channel_creates: true,
      channel_deletes: true,
      role_creates: true,
      role_deletes: true,
      mass_bans: true,
      mass_kicks: true,
      bulk_deletes: true,
      mention_spam: true,
      channel_updates: true,
      guild_updates: true
    },
    actions: {
      type: 'notify',
      kick_after_threshold: true,
      ban_after_threshold: false,
      remove_roles: false
    },
    thresholds: getDefaultThresholds(),
    whitelisted_users: [],
    whitelisted_roles: [],
    exempt_channels: [],
    logs_channel_id: null,
    notify_owner: true,
    notify_admins: true
  };
}

async function isUserWhitelisted(guildId, userId, roleIds = []) {
  try {
    const config = await getAntiRaidConfig(guildId);

    if (!userId) return false;

    if (config.whitelisted_users.includes(userId)) {
      return true;
    }

    if (Array.isArray(roleIds)) {
      for (const roleId of roleIds) {
        if (config.whitelisted_roles.includes(roleId)) {
          return true;
        }
      }
    }

    return false;
  } catch (error) {
    console.error('[ANTI_RAID_CONFIG] Error checking whitelist:', error);
    return false;
  }
}

async function getThreshold(guildId, actionType) {
  const config = await getAntiRaidConfig(guildId);
  return config.thresholds[actionType] || getDefaultThresholds()[actionType];
}

function invalidateCache(guildId) {
  configCache.delete(guildId);
}

async function logIncident(
  guildId,
  incident_type,
  executor_id,
  executor_name,
  description,
  affected_count = 1,
  action_taken = 'notify',
  severity = 'medium'
) {
  try {
    await db.execute(
      `INSERT INTO anti_raid_incidents 
       (guildId, incident_type, executor_id, executor_name, description, affected_count, action_taken, auto_triggered, severity, detected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, NOW())`,
      [guildId, incident_type, executor_id, executor_name, description, affected_count, action_taken, severity]
    );

    await db.execute(
      `UPDATE anti_raid_config SET 
       total_incidents = total_incidents + 1,
       incidents_this_week = incidents_this_week + 1,
       last_incident_at = NOW()
       WHERE guildId = ?`,
      [guildId]
    );

    invalidateCache(guildId);
  } catch (error) {
    console.error('[ANTI_RAID_CONFIG] Error logging incident:', error);
  }
}

async function isDetectionEnabled(guildId, detectionType) {
  const config = await getAntiRaidConfig(guildId);
  return config.enabled && (config.detections[detectionType] !== false);
}

module.exports = {
  getAntiRaidConfig,
  getDefaultConfig,
  getDefaultThresholds,
  isUserWhitelisted,
  getThreshold,
  invalidateCache,
  logIncident,
  isDetectionEnabled
};
