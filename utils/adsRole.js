const instance = require('../config/instance');
const db = require('./mysql');

const ADS_SUPPORT_GUILD_ID = instance.supportGuildId;
const ADS_ROLE_ID = instance.adsRoleId;

async function hasAdsRecord(userId) {
    if (!userId) return false;

    const row = await db.queryOne('SELECT 1 FROM ads WHERE userId = ? LIMIT 1', [userId]);
    return !!row;
}

async function assignAdsRoleIfEligible(member, bot) {
    if (!member || member.user?.bot) {
        return { eligible: false, assigned: false, reason: 'not_supported_member' };
    }

    if (member.guild.id !== ADS_SUPPORT_GUILD_ID) {
        return { eligible: false, assigned: false, reason: 'wrong_guild' };
    }

    if (member.roles.cache.has(ADS_ROLE_ID)) {
        return { eligible: true, assigned: false, reason: 'already_has_role' };
    }

    const role = member.guild.roles.cache.get(ADS_ROLE_ID);
    if (!role) {
        return { eligible: false, assigned: false, reason: 'role_missing' };
    }

    if (!role.editable) {
        return { eligible: false, assigned: false, reason: 'role_not_editable' };
    }

    const eligible = await hasAdsRecord(member.user.id);
    if (!eligible) {
        return { eligible: false, assigned: false, reason: 'no_ads_record' };
    }

    await member.roles.add(ADS_ROLE_ID);
    bot?.logger?.info?.(
        `[ADS_ROLE] Automatycznie nadano rolę reklam ${member.user.tag} (${member.user.id}) na serwerze ${member.guild.id}`,
    );

    return { eligible: true, assigned: true, reason: 'assigned' };
}

module.exports = {
    ADS_SUPPORT_GUILD_ID,
    ADS_ROLE_ID,
    hasAdsRecord,
    assignAdsRoleIfEligible,
};
