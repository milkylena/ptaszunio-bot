const env = (key, fallback = '') => {
    const value = process.env[key];
    return value === undefined || value === null || String(value).trim() === '' ? fallback : String(value).trim();
};

const list = (key) => env(key)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const stripSlash = (url) => String(url || '').replace(/\/+$/, '');

const instance = {
    get name() { return env('APP_NAME', 'Ptaszunio'); },
    get siteUrl() { return stripSlash(env('WEB_WWW_URL', `http://localhost:${env('WEB_PORT', '38765')}`)); },
    get siteHost() { return this.siteUrl.replace(/^https?:\/\//, ''); },
    get supportUrl() { return env('SUPPORT_INVITE_URL', this.siteUrl); },
    get helpdeskUrl() { return stripSlash(env('HELPDESK_URL', `${this.siteUrl}/support`)); },
    get docsUrl() { return stripSlash(env('DOCS_URL', this.siteUrl)); },
    get statusUrl() { return env('STATUS_URL'); },
    get donateUrl() { return env('DONATE_URL', `${this.siteUrl}/premium`); },
    get contactEmail() { return env('CONTACT_EMAIL'); },
    get githubUrl() { return env('GITHUB_URL'); },
    get aiGenerateUrl() { return env('AI_GENERATE_URL', 'http://127.0.0.1:11434/api/generate'); },
    get presenceApiUrl() { return stripSlash(env('PRESENCE_API_URL', 'https://api.lanyard.rest')); },
    get clientId() { return env('CLIENT_ID', env('DISCORD_CLIENT_ID')); },
    get inviteUrl() { return env('BOT_INVITE_URL', `https://discord.com/oauth2/authorize?client_id=${this.clientId}&permissions=8&scope=bot%20applications.commands`); },
    get voteUrl() { return env('VOTE_URL', `https://top.gg/bot/${this.clientId}/vote`); },
    get ownerIds() { return list('OWNER_IDS'); },
    get ownerId() { return this.ownerIds[0] || ''; },
    get alertUserIds() { return list('ALERT_USER_IDS').length ? list('ALERT_USER_IDS') : this.ownerIds; },
    get supportGuildId() { return env('SUPPORT_SERVER_ID', env('MAIN_GUILD_ID')); },
    get mainGuildId() { return env('MAIN_GUILD_ID', env('SUPPORT_SERVER_ID')); },
    get adsRoleId() { return env('ADS_ROLE_ID'); },
    get alertRoleId() { return env('ALERT_ROLE_ID'); },
    get staffRoleId() { return env('STAFF_ROLE_ID'); },
    get excludedCategoryIds() { return list('EXCLUDED_CATEGORY_IDS'); },
    get reviewsChannelId() { return env('REVIEWS_CHANNEL_ID'); },
    get notifyChannelId() { return env('NOTIF_CHANNEL_ID'); },
    get votesChannelId() { return env('VOTES_CHANNEL_ID'); },
    get statsChannelId() { return env('STATS_CHANNEL_ID'); },
    get surveyChannelId() { return env('SURVEY_CHANNEL_ID'); },
    get applicationsChannelId() { return env('APPLICATIONS_CHANNEL_ID'); },
    get supportTicketsChannelId() { return env('SUPPORT_TICKETS_CHANNEL_ID'); },
    get supportLogChannelId() { return env('SUPPORT_LOG_CHANNEL_ID'); },
    get welcomeChannelId() { return env('WELCOME_CHANNEL_ID'); },
    get moderationLogChannelId() { return env('MODERATION_LOG_CHANNEL_ID'); },
    get securityWebhookUrl() { return env('SECURITY_ALERTS_WEBHOOK_URL'); },
    get team() {
        const raw = env('TEAM_MEMBERS');
        if (!raw) return [];
        return raw.split(',').map((entry) => {
            const [userId, ...role] = entry.split(':');
            return { userId: userId.trim(), role: role.join(':').trim() || 'Team' };
        }).filter((member) => member.userId);
    },
    get links() {
        return {
            site: this.siteUrl,
            support: this.supportUrl,
            helpdesk: this.helpdeskUrl,
            docs: this.docsUrl,
            status: this.statusUrl,
            donate: this.donateUrl,
            github: this.githubUrl,
            catalog: `${this.siteUrl}/catalog`,
            invite: this.inviteUrl,
            vote: this.voteUrl,
            dashboard: `${this.siteUrl}/dashboard`,
        };
    },
};

module.exports = instance;
