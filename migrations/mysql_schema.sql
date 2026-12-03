CREATE TABLE IF NOT EXISTS guilds (
    guildId VARCHAR(64) PRIMARY KEY,
    prefix VARCHAR(32),
    channel VARCHAR(64),
    adMessageId VARCHAR(64),
    ad TEXT,
    invite TEXT,
    gban TEXT,
    proposalChannel VARCHAR(64),
    proposalMessage TEXT,
    proposalColor VARCHAR(32),
    welcomeChannel VARCHAR(64),
    welcomeColor VARCHAR(32),
    goodbyeColor VARCHAR(32),
    goodbyeChannel VARCHAR(64),
    welcomeMessage TEXT,
    goodbyeMessage TEXT,
    statsChannel VARCHAR(64),
    statsType VARCHAR(32),
    statsNameFormat VARCHAR(255),
    logsChannel VARCHAR(64),
    partnerships_channel VARCHAR(64),
    partnerships_message TEXT,
    partnerships_color VARCHAR(32),
    partnerships_role VARCHAR(64),
    partnerships_stats_voice_channel VARCHAR(64),
    partnerships_stats_voice_format VARCHAR(100) DEFAULT '👥 Partnerstwa: {{total}} (dzisiaj: {{today}})',
    boostMessage TEXT,
    boostChannel VARCHAR(64),
    autoVoiceChannel VARCHAR(64),
    autoVoiceName VARCHAR(255),
    autoroleId VARCHAR(64),
    customBotName VARCHAR(32),
    customBotAvatarUrl TEXT,
    customBotAvatarBase64 LONGTEXT,
    customBotBannerUrl TEXT,
    customBotBannerBase64 LONGTEXT,
    customizations_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    welcome_dm_enabled TINYINT(1) DEFAULT 1,
    auto_link_download_enabled TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS verification_settings (
    guildId VARCHAR(64) PRIMARY KEY,
    enabled TINYINT(1) DEFAULT 0,
    channel_id VARCHAR(64),
    role_id VARCHAR(64),
    remove_role_id VARCHAR(64),
    method VARCHAR(32) DEFAULT 'captcha',
    compv2_message TEXT,
    message_id VARCHAR(64),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS log_settings (
    guildId VARCHAR(64) PRIMARY KEY,
    message_delete TINYINT(1) DEFAULT 1,
    message_edit TINYINT(1) DEFAULT 1,
    message_bulk_delete TINYINT(1) DEFAULT 1,
    member_join TINYINT(1) DEFAULT 1,
    member_leave TINYINT(1) DEFAULT 1,
    member_ban TINYINT(1) DEFAULT 1,
    member_unban TINYINT(1) DEFAULT 1,
    member_update TINYINT(1) DEFAULT 1,
    channel_create TINYINT(1) DEFAULT 1,
    channel_delete TINYINT(1) DEFAULT 1,
    channel_update TINYINT(1) DEFAULT 1,
    role_create TINYINT(1) DEFAULT 1,
    role_delete TINYINT(1) DEFAULT 1,
    role_update TINYINT(1) DEFAULT 1,
    guild_update TINYINT(1) DEFAULT 1,
    emoji_update TINYINT(1) DEFAULT 1,
    voice_join TINYINT(1) DEFAULT 1,
    voice_leave TINYINT(1) DEFAULT 1,
    voice_move TINYINT(1) DEFAULT 1,
    invites TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    reporter_id VARCHAR(64) NOT NULL,
    verifier_id VARCHAR(64),
    status VARCHAR(16) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    verified_at DATETIME,
    evidence_urls TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS report_settings (
    guild_id VARCHAR(64) PRIMARY KEY,
    verify_channel_id VARCHAR(64),
    announcement_channel_id VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS daily_stats (
    date VARCHAR(16) PRIMARY KEY,
    servers_joined INT DEFAULT 0,
    servers_left INT DEFAULT 0,
    members_joined_via_bot INT DEFAULT 0,
    commands_used INT DEFAULT 0,
    feedbacks_received INT DEFAULT 0,
    total_servers INT DEFAULT 0,
    total_members INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guild_join_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guild_id VARCHAR(64) NOT NULL,
    guild_name VARCHAR(255),
    member_count INT,
    joined_at BIGINT,
    left_at BIGINT,
    joined_via_bot TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pet_accessories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(64) NOT NULL,
    price INT NOT NULL,
    rarity VARCHAR(32) DEFAULT 'common',
    effect TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_pets (
    user_id VARCHAR(64) PRIMARY KEY,
    guild_id VARCHAR(64) NOT NULL,
    pet_name VARCHAR(255) DEFAULT 'Ptaszunio',
    pet_level INT DEFAULT 1,
    pet_exp INT DEFAULT 0,
    pet_happiness INT DEFAULT 50,
    pet_hunger INT DEFAULT 50,
    pet_energy INT DEFAULT 50,
    pet_cleanliness INT DEFAULT 50,
    pet_evolution_stage INT DEFAULT 0,
    pet_color VARCHAR(32) DEFAULT '#1E90FF',
    pet_accessory VARCHAR(255) DEFAULT NULL,
    last_fed DATETIME,
    last_cleaned DATETIME,
    last_played DATETIME,
    total_messages INT DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pet_user_activity (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guild_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    messages_today INT DEFAULT 0,
    voice_time_today INT DEFAULT 0,
    last_activity_date DATE DEFAULT (CURRENT_DATE)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pet_shop (
    id INT AUTO_INCREMENT PRIMARY KEY,
    item_name VARCHAR(255) NOT NULL,
    item_type VARCHAR(32) NOT NULL,
    item_price INT NOT NULL,
    item_effect TEXT NOT NULL,
    rarity VARCHAR(32) DEFAULT 'common'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_economy (
    user_id VARCHAR(64) PRIMARY KEY,
    balance INT DEFAULT 0,
    daily_streak INT DEFAULT 0,
    last_daily DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reviews (
    reviewId VARCHAR(64) PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    userName VARCHAR(255),
    itemId VARCHAR(64) NOT NULL,
    itemType VARCHAR(64) NOT NULL,
    rating INT NOT NULL,
    comment TEXT NOT NULL,
    createdAt BIGINT NOT NULL,
    replies TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_reviews (
    reviewId VARCHAR(64) PRIMARY KEY,
    messageId VARCHAR(64) UNIQUE,
    userId VARCHAR(64) NOT NULL,
    userName VARCHAR(255),
    userAvatarURL TEXT,
    guildId VARCHAR(64),
    guildName VARCHAR(255),
    guildIconURL TEXT,
    reviewContent TEXT NOT NULL,
    timestamp BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alerts (
    alertId VARCHAR(64) PRIMARY KEY,
    content TEXT,
    color VARCHAR(32),
    timestamp BIGINT,
    sentCount INT,
    failedCount INT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bump_reminders (
    guildId VARCHAR(64) NOT NULL,
    botType VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    reminderTime BIGINT,
    channelId VARCHAR(64),
    messageContent TEXT,
    color VARCHAR(32),
    roleId VARCHAR(64),
    PRIMARY KEY (guildId, botType, userId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bump_settings (
    guildId VARCHAR(64) NOT NULL,
    bottype VARCHAR(64) NOT NULL,
    channelId VARCHAR(64),
    roleId VARCHAR(64),
    bumpMessage TEXT,
    bumpColor VARCHAR(32),
    PRIMARY KEY (guildId, bottype)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invites (
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64) NOT NULL,
    inviterId VARCHAR(64),
    inviteCount INT DEFAULT 0,
    PRIMARY KEY (userId, guildId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS premium (
    guildId VARCHAR(64) PRIMARY KEY,
    premium VARCHAR(32),
    expiresAt BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bans (
    userId VARCHAR(64) PRIMARY KEY,
    banned TINYINT(1) DEFAULT 1,
    reason TEXT,
    bannedBy VARCHAR(64),
    timestamp BIGINT,
    unbanReason TEXT,
    unbannedBy VARCHAR(64),
    unbanTimestamp BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS blocked_ips (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ipAddress VARCHAR(64) NOT NULL UNIQUE,
    blocked TINYINT(1) DEFAULT 1,
    reason TEXT,
    blockedBy VARCHAR(64),
    timestamp BIGINT,
    unblockReason TEXT,
    unblockedBy VARCHAR(64),
    unblockTimestamp BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS adsCheck (
    guildId VARCHAR(64) PRIMARY KEY,
    content TEXT,
    user VARCHAR(64),
    color VARCHAR(32),
    image TEXT,
    category VARCHAR(64),
    short_description TEXT,
    customLink TEXT,
    createdAt BIGINT DEFAULT 0,
    status VARCHAR(16) DEFAULT 'pending',
    suspicionScore INT DEFAULT 0,
    wyslana INT UNSIGNED DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ads (
    userId VARCHAR(64),
    id VARCHAR(64) PRIMARY KEY,
    content TEXT,
    wyslana INT UNSIGNED DEFAULT 0,
    color VARCHAR(32),
    image TEXT,
    category VARCHAR(64),
    customLink TEXT,
    short_description TEXT,
    tags TEXT,
    last_voted_timestamp BIGINT DEFAULT 0,
    total_votes INT DEFAULT 0,
    last_sent BIGINT DEFAULT 0,
    nsfw TINYINT(1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS adsCheck_bot (
    guildId VARCHAR(64) NOT NULL,
    clientId VARCHAR(64) NOT NULL,
    content TEXT,
    user VARCHAR(64),
    image TEXT,
    color VARCHAR(32),
    invite TEXT,
    customLink TEXT,
    short_description TEXT,
    createdAt BIGINT DEFAULT 0,
    status VARCHAR(16) DEFAULT 'pending',
    suspicionScore INT DEFAULT 0,
    wyslana INT UNSIGNED DEFAULT 0,
    PRIMARY KEY (guildId, clientId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ads_bot (
    userId VARCHAR(64),
    id VARCHAR(64) NOT NULL,
    clientId VARCHAR(64) NOT NULL,
    content TEXT,
    wyslana INT UNSIGNED DEFAULT 0,
    color VARCHAR(32),
    image TEXT,
    customLink TEXT,
    invite TEXT,
    total_votes INT DEFAULT 0,
    last_voted_timestamp BIGINT DEFAULT 0,
    short_description TEXT,
    last_sent BIGINT DEFAULT 0,
    nsfw TINYINT(1),
    PRIMARY KEY (id, clientId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE adsCheck MODIFY wyslana INT UNSIGNED DEFAULT 0;
ALTER TABLE ads MODIFY wyslana INT UNSIGNED DEFAULT 0;
ALTER TABLE adsCheck_bot MODIFY wyslana INT UNSIGNED DEFAULT 0;
ALTER TABLE ads_bot MODIFY wyslana INT UNSIGNED DEFAULT 0;

CREATE TABLE IF NOT EXISTS adReports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    adId VARCHAR(64) NOT NULL,
    reporterId VARCHAR(64) NOT NULL,
    reason VARCHAR(255) NOT NULL,
    description TEXT,
    createdAt BIGINT DEFAULT 0,
    status VARCHAR(16) DEFAULT 'pending',
    reviewedBy VARCHAR(64),
    reviewedAt BIGINT,
    INDEX idx_ad (adId),
    INDEX idx_reporter (reporterId),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS favorites (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    serverId VARCHAR(64) NOT NULL,
    addedAt BIGINT DEFAULT 0,
    UNIQUE KEY unique_user_server (userId, serverId),
    INDEX idx_user (userId),
    INDEX idx_server (serverId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS view_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    serverId VARCHAR(64) NOT NULL,
    userId VARCHAR(64),
    ipAddress VARCHAR(45),
    country VARCHAR(2),
    userAgent TEXT,
    referer TEXT,
    viewedAt BIGINT DEFAULT 0,
    action VARCHAR(32) DEFAULT 'view',
    INDEX idx_server (serverId),
    INDEX idx_user (userId),
    INDEX idx_date (viewedAt),
    INDEX idx_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ad_changes_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    adId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    field VARCHAR(64) NOT NULL,
    oldValue LONGTEXT,
    newValue LONGTEXT,
    changedAt BIGINT DEFAULT 0,
    INDEX idx_ad (adId),
    INDEX idx_user (userId),
    INDEX idx_date (changedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS comment_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    commentId VARCHAR(64) NOT NULL,
    reporterId VARCHAR(64) NOT NULL,
    reason VARCHAR(255) NOT NULL,
    description TEXT,
    status VARCHAR(16) DEFAULT 'pending',
    reportedAt BIGINT DEFAULT 0,
    reviewedBy VARCHAR(64),
    reviewedAt BIGINT,
    INDEX idx_comment (commentId),
    INDEX idx_reporter (reporterId),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS spam_detection_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    commentId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    spamScore DECIMAL(5, 2) DEFAULT 0,
    reason VARCHAR(255),
    action VARCHAR(32) DEFAULT 'none',
    detectedAt BIGINT DEFAULT 0,
    INDEX idx_comment (commentId),
    INDEX idx_user (userId),
    INDEX idx_score (spamScore)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS server_statistics (
    id INT AUTO_INCREMENT PRIMARY KEY,
    serverId VARCHAR(64) NOT NULL,
    viewCount INT DEFAULT 0,
    clickCount INT DEFAULT 0,
    favoriteCount INT DEFAULT 0,
    date DATE DEFAULT (CURRENT_DATE),
    UNIQUE KEY unique_server_date (serverId, date),
    INDEX idx_server (serverId),
    INDEX idx_date (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS adNum (
    id VARCHAR(64) PRIMARY KEY,
    num INT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS referrals (
    referrerId VARCHAR(64) PRIMARY KEY,
    referralCode VARCHAR(64) UNIQUE NOT NULL,
    points INT NOT NULL DEFAULT 0,
    referredGuildsCount INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS autowiadomosci (
    guildId VARCHAR(64) NOT NULL,
    channelId VARCHAR(64) NOT NULL,
    time VARCHAR(64) NOT NULL,
    message TEXT NOT NULL,
    createdBy VARCHAR(64) NOT NULL,
    createdAt BIGINT NOT NULL,
    PRIMARY KEY (guildId, channelId, time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bug_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    guild_id VARCHAR(64) NOT NULL,
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    message_id VARCHAR(64),
    tracking_message_id VARCHAR(64),
    status VARCHAR(32) DEFAULT 'pending',
    created_at BIGINT,
    updated_at BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS referred_guilds (
    guildId VARCHAR(64) PRIMARY KEY,
    referrerId VARCHAR(64) NOT NULL,
    joinedAt BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS command_categories (
    categoryId VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    emoji VARCHAR(64),
    sortOrder INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bot_commands (
    commandId VARCHAR(64) PRIMARY KEY,
    categoryId VARCHAR(64) NOT NULL,
    description TEXT NOT NULL,
    `usage` TEXT,
    `permissions` TEXT,
    isPremium TINYINT(1) DEFAULT 0,
    isHidden TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS links (
    guildId VARCHAR(64) PRIMARY KEY,
    link TEXT,
    descr TEXT,
    background TEXT,
    color VARCHAR(32),
    autorecredit TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS badges (
    badgeId VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    emoji VARCHAR(64),
    tier INT DEFAULT 1,
    category VARCHAR(64) DEFAULT 'Ogolna',
    isSecret TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS docs_categories (
    categoryId VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    emoji VARCHAR(64),
    sortOrder INT DEFAULT 0,
    description TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS docs_articles (
    articleId VARCHAR(64) PRIMARY KEY,
    categoryId VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    lastEditedBy VARCHAR(64),
    lastEditedAt BIGINT DEFAULT 0,
    views INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_levels (
    userId VARCHAR(64) PRIMARY KEY,
    level INT NOT NULL DEFAULT 0,
    exp INT NOT NULL DEFAULT 0,
    termsAcceptedAt BIGINT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guild_level_settings (
    guildId VARCHAR(64) PRIMARY KEY,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    xp_min INT NOT NULL DEFAULT 15,
    xp_max INT NOT NULL DEFAULT 30,
    cooldown_seconds INT NOT NULL DEFAULT 60,
    announce_enabled TINYINT(1) NOT NULL DEFAULT 1,
    announce_channel_id VARCHAR(64),
    message_mode VARCHAR(16) NOT NULL DEFAULT 'text',
    message_template TEXT,
    image_background_url TEXT,
    image_overlay_color VARCHAR(16) DEFAULT '#000000',
    image_overlay_opacity INT NOT NULL DEFAULT 45,
    image_text_color VARCHAR(16) DEFAULT '#ffffff',
    image_accent_color VARCHAR(16) DEFAULT '#ffd166',
    image_text_x INT NOT NULL DEFAULT 180,
    image_text_y INT NOT NULL DEFAULT 150,
    image_avatar_size INT NOT NULL DEFAULT 112,
    image_title_size INT NOT NULL DEFAULT 44,
    image_subtitle_size INT NOT NULL DEFAULT 28,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_guild_level_settings_guild
        FOREIGN KEY (guildId) REFERENCES guilds(guildId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guild_user_levels (
    guildId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    level INT NOT NULL DEFAULT 0,
    exp INT NOT NULL DEFAULT 0,
    total_xp BIGINT NOT NULL DEFAULT 0,
    messages_count BIGINT NOT NULL DEFAULT 0,
    last_message_at BIGINT NOT NULL DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (guildId, userId),
    INDEX idx_guild_user_levels_rank (guildId, level, total_xp),
    CONSTRAINT fk_guild_user_levels_guild
        FOREIGN KEY (guildId) REFERENCES guilds(guildId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guild_level_roles (
    guildId VARCHAR(64) NOT NULL,
    level INT NOT NULL,
    roleId VARCHAR(64) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guildId, level),
    UNIQUE KEY uniq_guild_level_role (guildId, roleId),
    CONSTRAINT fk_guild_level_roles_guild
        FOREIGN KEY (guildId) REFERENCES guilds(guildId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_badges (
    userId VARCHAR(64) NOT NULL,
    badgeId VARCHAR(64) NOT NULL,
    awardedBy VARCHAR(64),
    awardedAt BIGINT DEFAULT 0,
    PRIMARY KEY (userId, badgeId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_votes_cooldown (
    userId VARCHAR(64) NOT NULL,
    itemId VARCHAR(64) NOT NULL,
    type VARCHAR(32) NOT NULL,
    lastVoted BIGINT NOT NULL,
    PRIMARY KEY (userId, itemId, type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS command_usage (
    userId VARCHAR(64) PRIMARY KEY,
    usage_count INT DEFAULT 0,
    last_used BIGINT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS proposals (
    proposalId VARCHAR(64) PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    channelId VARCHAR(64) NOT NULL,
    messageId VARCHAR(64) NOT NULL,
    authorId VARCHAR(64) NOT NULL,
    content TEXT NOT NULL,
    imageUrl TEXT,
    createdAt BIGINT NOT NULL,
    votesFor INT DEFAULT 0,
    votesAgainst INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS partnerships (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64),
    userId VARCHAR(64),
    inviteLink TEXT,
    timestamp BIGINT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS proposal_votes (
    proposalId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    voteType VARCHAR(16) NOT NULL,
    PRIMARY KEY (proposalId, userId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS vote_reminders (
    userId VARCHAR(64) PRIMARY KEY,
    remindersEnabled TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS disboard_reminders (
    guildId VARCHAR(64) PRIMARY KEY,
    channelId VARCHAR(64) NOT NULL,
    reminderMessage TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tickets (
    tid VARCHAR(64) PRIMARY KEY,
    mentions TEXT NOT NULL,
    cperms INT NOT NULL,
    startmessage TEXT NOT NULL,
    channelsyntxname VARCHAR(255) NOT NULL,
    category VARCHAR(64),
    color INT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS open_tickets (
    tid VARCHAR(64) NOT NULL,
    channelId VARCHAR(64) PRIMARY KEY,
    author BIGINT NOT NULL,
    addedUsers TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS leaderboard_settings (
    guildId VARCHAR(64) PRIMARY KEY,
    channel_id VARCHAR(64),
    enabled TINYINT(1) DEFAULT 0,
    daily_role_id VARCHAR(64),
    daily_2nd_role_id VARCHAR(64),
    daily_3rd_role_id VARCHAR(64),
    weekly_role_id VARCHAR(64),
    weekly_2nd_role_id VARCHAR(64),
    weekly_3rd_role_id VARCHAR(64),
    monthly_role_id VARCHAR(64),
    monthly_2nd_role_id VARCHAR(64),
    monthly_3rd_role_id VARCHAR(64),
    yearly_role_id VARCHAR(64),
    yearly_2nd_role_id VARCHAR(64),
    yearly_3rd_role_id VARCHAR(64),
    message_template TEXT,
    voice_channel_id VARCHAR(64),
    voice_enabled TINYINT(1) DEFAULT 0,
    voice_daily_role_id VARCHAR(64),
    voice_weekly_role_id VARCHAR(64),
    voice_monthly_role_id VARCHAR(64),
    voice_yearly_role_id VARCHAR(64),
    voice_message_template TEXT,
    voice_daily_2nd_role_id VARCHAR(64),
    voice_daily_3rd_role_id VARCHAR(64),
    voice_weekly_2nd_role_id VARCHAR(64),
    voice_weekly_3rd_role_id VARCHAR(64),
    voice_monthly_2nd_role_id VARCHAR(64),
    voice_monthly_3rd_role_id VARCHAR(64),
    voice_yearly_2nd_role_id VARCHAR(64),
    voice_yearly_3rd_role_id VARCHAR(64),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_message_stats (
    guildId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    message_count INT DEFAULT 0,
    last_message_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guildId, userId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS daily_leaderboards (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    date VARCHAR(32) NOT NULL,
    leaderboard_data TEXT NOT NULL,
    total_messages INT DEFAULT 0,
    message_id VARCHAR(64),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_daily_leaderboards (guildId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS leaderboard_roles (
    guildId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    role_type VARCHAR(32) NOT NULL,
    role_id VARCHAR(64) NOT NULL,
    awarded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    period VARCHAR(32) NOT NULL,
    PRIMARY KEY (guildId, userId, role_type, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS voice_leaderboard_settings (
    guildId VARCHAR(64) PRIMARY KEY,
    channel_id VARCHAR(64),
    enabled TINYINT(1) DEFAULT 0,
    daily_role_id VARCHAR(64),
    daily_2nd_role_id VARCHAR(64),
    daily_3rd_role_id VARCHAR(64),
    weekly_role_id VARCHAR(64),
    weekly_2nd_role_id VARCHAR(64),
    weekly_3rd_role_id VARCHAR(64),
    monthly_role_id VARCHAR(64),
    monthly_2nd_role_id VARCHAR(64),
    monthly_3rd_role_id VARCHAR(64),
    yearly_role_id VARCHAR(64),
    yearly_2nd_role_id VARCHAR(64),
    yearly_3rd_role_id VARCHAR(64),
    message_template TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS voice_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64) NOT NULL,
    channelId VARCHAR(64) NOT NULL,
    joinTime DATETIME NOT NULL,
    leaveTime DATETIME,
    duration INT,
    last_agg_at DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity_channels (
    channelId VARCHAR(64) PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    activityType VARCHAR(64) NOT NULL,
    settings TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS counting_state (
    channelId VARCHAR(64) PRIMARY KEY,
    currentNumber INT DEFAULT 0,
    lastUserId VARCHAR(64),
    lastMessageId VARCHAR(64),
    resetCount INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS last_letter_state (
    channelId VARCHAR(64) PRIMARY KEY,
    lastWord VARCHAR(255),
    lastUserId VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS daily_questions_used (
    questionId VARCHAR(64) PRIMARY KEY,
    usedAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS chat_activity_cooldown (
    channelId VARCHAR(64) PRIMARY KEY,
    lastActivity DATETIME DEFAULT CURRENT_TIMESTAMP,
    cooldownUntil DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS guess_what_cooldown (
    channelId VARCHAR(64) PRIMARY KEY,
    lastGameAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS this_or_that_cooldown (
    channelId VARCHAR(64) PRIMARY KEY,
    lastPollAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS daily_vote_used (
    channelId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    usedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (channelId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS photo_of_day_used (
    channelId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    usedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (channelId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS complete_sentence_cooldown (
    channelId VARCHAR(64) PRIMARY KEY,
    lastGameAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS topic_of_day_used (
    channelId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    usedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (channelId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fact_of_day_used (
    channelId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    usedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (channelId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS polls (
    id VARCHAR(64) PRIMARY KEY,
    guild_id VARCHAR(64) NOT NULL,
    channel_id VARCHAR(64) NOT NULL,
    message_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    question TEXT NOT NULL,
    options TEXT NOT NULL,
    anonymous TINYINT(1) DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME,
    status VARCHAR(16) DEFAULT 'active'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poll_votes (
    poll_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    option_index INT NOT NULL,
    voted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (poll_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_voice_stats (
    guildId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    date VARCHAR(16) NOT NULL,
    voice_minutes INT DEFAULT 0,
    last_voice_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (guildId, userId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS api_access_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    action TEXT NOT NULL,
    status VARCHAR(64),
    ipAddress VARCHAR(64),
    timestamp BIGINT DEFAULT 0,
    details TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS csrf_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    token VARCHAR(128) UNIQUE NOT NULL,
    userId VARCHAR(64) NOT NULL,
    sessionId VARCHAR(128) NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME NOT NULL,
    used TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS security_audit (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    eventType VARCHAR(64) NOT NULL,
    action VARCHAR(128),
    guildId VARCHAR(64),
    ipAddress VARCHAR(64),
    userAgent TEXT,
    deviceFingerprint VARCHAR(128),
    status VARCHAR(64),
    severity VARCHAR(32),
    details TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attack_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    attackType VARCHAR(64) NOT NULL,
    reason TEXT,
    ipAddress VARCHAR(64),
    userAgent TEXT,
    guildId VARCHAR(64),
    details TEXT,
    isBlocked TINYINT(1) DEFAULT 1,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ip_whitelist (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    ipAddress VARCHAR(64) NOT NULL,
    deviceFingerprint VARCHAR(128),
    addedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    lastSeenAt DATETIME,
    trustLevel VARCHAR(16) DEFAULT 'medium'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS session_security (
    id INT AUTO_INCREMENT PRIMARY KEY,
    sessionId VARCHAR(128) UNIQUE NOT NULL,
    userId VARCHAR(64) NOT NULL,
    ipAddress VARCHAR(64) NOT NULL,
    deviceFingerprint VARCHAR(128) NOT NULL,
    userAgent TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    lastActivityAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    isValid TINYINT(1) DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS two_factor_challenges (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    code VARCHAR(64) UNIQUE NOT NULL,
    operationType VARCHAR(64),
    verified TINYINT(1) DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME NOT NULL,
    attempts INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS account_lockouts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    reason TEXT,
    lockedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    unlockedAt DATETIME,
    isActive TINYINT(1) DEFAULT 1,
    unlockCode VARCHAR(128),
    attemptCount INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS failed_operations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    operation VARCHAR(128) NOT NULL,
    ipAddress VARCHAR(64),
    userAgent TEXT,
    reason TEXT,
    attemptedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    deviceFingerprint VARCHAR(128)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS anomalous_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    ipAddress VARCHAR(64),
    endpoint TEXT NOT NULL,
    method VARCHAR(16),
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    anomalyType VARCHAR(64),
    severity VARCHAR(32),
    description TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS request_signatures (
    id INT AUTO_INCREMENT PRIMARY KEY,
    requestId VARCHAR(128) UNIQUE NOT NULL,
    userId VARCHAR(64) NOT NULL,
    sessionId VARCHAR(128),
    signature VARCHAR(128) NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    expiresAt DATETIME,
    isUsed TINYINT(1) DEFAULT 0,
    usedAt DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sensitive_operations_audit (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    operation VARCHAR(128) NOT NULL,
    operationData TEXT,
    ipAddress VARCHAR(64),
    status VARCHAR(32),
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    webhook_alerted TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS trusted_devices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    deviceFingerprint VARCHAR(128) NOT NULL,
    deviceName VARCHAR(255),
    ipAddress VARCHAR(64),
    trustedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    lastUsedAt DATETIME,
    trustCode VARCHAR(128),
    isTrusted TINYINT(1) DEFAULT 0,
    lastSeenAt DATETIME,
    addedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    trustedUntil DATETIME,
    isActive TINYINT(1) DEFAULT 1,
    UNIQUE KEY uq_trusted_device (userId, deviceFingerprint)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS threat_events (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64),
    eventType VARCHAR(64) NOT NULL,
    severity VARCHAR(32),
    description TEXT,
    ipAddress VARCHAR(64),
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    alerted TINYINT(1) DEFAULT 0,
    alertedAt DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS geo_ip_cache (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ipAddress VARCHAR(64) UNIQUE NOT NULL,
    country VARCHAR(128),
    city VARCHAR(128),
    latitude DOUBLE,
    longitude DOUBLE,
    isp VARCHAR(255),
    isVPN TINYINT(1) DEFAULT 0,
    isProxy TINYINT(1) DEFAULT 0,
    isTor TINYINT(1) DEFAULT 0,
    cachedAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS brute_force_attempts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    attemptType VARCHAR(64) NOT NULL,
    ipAddress VARCHAR(64),
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    success TINYINT(1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS geo_anomalies (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    previousCountry VARCHAR(128),
    previousCity VARCHAR(128),
    newCountry VARCHAR(128),
    newCity VARCHAR(128),
    timeDifference INT,
    impossibleTravel TINYINT(1),
    detectedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    acknowledged TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sensitive_operations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    operationType VARCHAR(128) NOT NULL,
    operationDetails TEXT,
    requiresVerification TINYINT(1) DEFAULT 1,
    verified TINYINT(1) DEFAULT 0,
    verificationMethod VARCHAR(64),
    verifiedAt DATETIME,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS konkurss (
    id VARCHAR(64) PRIMARY KEY,
    guild_id VARCHAR(64),
    channel_id VARCHAR(64),
    message_id VARCHAR(64),
    host_id VARCHAR(64),
    prize TEXT,
    winner_count INT,
    ends_at DATETIME,
    requirements TEXT,
    ended TINYINT(1) DEFAULT 0,
    winners TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS konkurs_entries (
    konkurs_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    entered_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (konkurs_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reactions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId VARCHAR(64) NOT NULL,
    guildId VARCHAR(64),
    reaction VARCHAR(64) NOT NULL,
    targetUserId VARCHAR(64) NOT NULL,
    timestamp BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ad_categories (
    name VARCHAR(64) PRIMARY KEY,
    display_name VARCHAR(128),
    description TEXT,
    isActive TINYINT(1) DEFAULT 1,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS blacklist_domains (
    domain VARCHAR(255) PRIMARY KEY,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


CREATE TABLE IF NOT EXISTS anti_raid_config (
    guildId VARCHAR(64) PRIMARY KEY,
    enabled TINYINT(1) DEFAULT 0,
    
    detect_member_joins TINYINT(1) DEFAULT 1,
    detect_channel_creates TINYINT(1) DEFAULT 1,
    detect_channel_deletes TINYINT(1) DEFAULT 1,
    detect_role_creates TINYINT(1) DEFAULT 1,
    detect_role_deletes TINYINT(1) DEFAULT 1,
    detect_mass_bans TINYINT(1) DEFAULT 1,
    detect_mass_kicks TINYINT(1) DEFAULT 1,
    detect_bulk_deletes TINYINT(1) DEFAULT 1,
    detect_mention_spam TINYINT(1) DEFAULT 1,
    detect_channel_updates TINYINT(1) DEFAULT 1,
    detect_guild_updates TINYINT(1) DEFAULT 1,
    
    action_type VARCHAR(32) DEFAULT 'notify',
    action_kick_after_threshold TINYINT(1) DEFAULT 1,
    action_ban_after_threshold TINYINT(1) DEFAULT 0,
    action_remove_roles TINYINT(1) DEFAULT 0,
    
    thresholds_config LONGTEXT,
    
    whitelisted_users JSON,
    whitelisted_roles JSON,
    
    exempt_channels JSON,
    
    logs_channel_id VARCHAR(64),
    notify_owner TINYINT(1) DEFAULT 1,
    notify_admins TINYINT(1) DEFAULT 1,
    
    total_incidents INT DEFAULT 0,
    incidents_this_week INT DEFAULT 0,
    last_incident_at DATETIME,
    last_checked_at DATETIME,
    
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    updated_by VARCHAR(64),
    
    INDEX idx_enabled (enabled),
    INDEX idx_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS anti_raid_incidents (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    incident_type VARCHAR(64) NOT NULL,
    executor_id VARCHAR(64),
    executor_name VARCHAR(255),
    description TEXT,
    affected_count INT DEFAULT 1,
    action_taken VARCHAR(32),
    auto_triggered TINYINT(1) DEFAULT 1,
    severity VARCHAR(32) DEFAULT 'medium',
    detected_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME,
    resolved TINYINT(1) DEFAULT 0,
    
    INDEX idx_guild (guildId),
    INDEX idx_executor (executor_id),
    INDEX idx_type (incident_type),
    INDEX idx_detected (detected_at),
    INDEX idx_resolved (resolved)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS anti_raid_audit_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    action VARCHAR(128) NOT NULL,
    administrator_id VARCHAR(64),
    details LONGTEXT,
    ip_address VARCHAR(64),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    INDEX idx_guild (guildId),
    INDEX idx_admin (administrator_id),
    INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS anti_raid_whitelist (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    user_id VARCHAR(64),
    role_id VARCHAR(64),
    reason TEXT,
    reason_code VARCHAR(32),
    added_by VARCHAR(64),
    expires_at DATETIME,
    permanent TINYINT(1) DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    UNIQUE KEY uq_guild_user (guildId, user_id),
    INDEX idx_guild (guildId),
    INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX idx_ads_userId ON ads(userId);
CREATE INDEX idx_ads_wyslana ON ads(wyslana);
CREATE INDEX idx_ads_last_sent ON ads(last_sent);
CREATE INDEX idx_ads_total_votes ON ads(total_votes);
CREATE INDEX idx_ads_bot_userId ON ads_bot(userId);
CREATE INDEX idx_ads_bot_clientId ON ads_bot(clientId);
ALTER TABLE ads_bot ADD COLUMN IF NOT EXISTS tags VARCHAR(500) DEFAULT NULL;
ALTER TABLE adsCheck_bot ADD COLUMN IF NOT EXISTS tags VARCHAR(500) DEFAULT NULL;
CREATE INDEX idx_reviews_userId ON reviews(userId);
CREATE INDEX idx_reviews_itemId ON reviews(itemId);
CREATE INDEX idx_guilds_prefix ON guilds(prefix);
CREATE INDEX idx_bans_userId ON bans(userId);
CREATE INDEX idx_audit_userId ON security_audit(userId);
CREATE INDEX idx_attack_userId ON attack_log(userId);
CREATE INDEX idx_ip_whitelist_userId ON ip_whitelist(userId);
CREATE INDEX idx_lockout_userId ON account_lockouts(userId);
CREATE INDEX idx_failed_userId ON failed_operations(userId);
CREATE INDEX idx_anomaly_userId ON anomalous_requests(userId);
CREATE INDEX idx_signature_userId ON request_signatures(userId);
CREATE INDEX idx_audit_userId_ops ON sensitive_operations_audit(userId);
CREATE INDEX idx_trusted_userId ON trusted_devices(userId);
CREATE INDEX idx_threat_userId ON threat_events(userId);
CREATE INDEX idx_brute_force_userId ON brute_force_attempts(userId);
CREATE INDEX idx_brute_force_ip ON brute_force_attempts(ipAddress);
CREATE INDEX idx_trusted_devices_userId ON trusted_devices(userId);
CREATE INDEX idx_geo_anomalies_userId ON geo_anomalies(userId);
CREATE INDEX idx_sensitive_ops_userId ON sensitive_operations(userId);

INSERT IGNORE INTO pet_shop (item_name, item_type, item_price, item_effect, rarity) VALUES
('Ziarenka slonecznika', 'food', 10, '{"hunger": 15, "happiness": 5}', 'common'),
('Orzechy wloskie', 'food', 20, '{"hunger": 25, "happiness": 10}', 'common'),
('Jablko', 'food', 15, '{"hunger": 20, "happiness": 8, "energy": 5}', 'common'),
('Miod', 'food', 30, '{"hunger": 10, "happiness": 20, "energy": 10}', 'rare'),
('Zlote ziarenko', 'food', 50, '{"hunger": 30, "happiness": 15, "energy": 20}', 'epic'),
('Dzwoneczek', 'toy', 25, '{"happiness": 15, "energy": -5}', 'common'),
('Lusterko', 'toy', 35, '{"happiness": 20, "cleanliness": -3}', 'common'),
('Hustawka', 'toy', 60, '{"happiness": 25, "energy": -10}', 'rare'),
('Drabinka', 'toy', 45, '{"happiness": 18, "energy": -8}', 'common'),
('Czapeczka', 'accessory', 100, '{"happiness": 10}', 'rare'),
('Muszka', 'accessory', 150, '{"happiness": 15}', 'epic'),
('Zlota obroza', 'accessory', 200, '{"happiness": 20}', 'legendary');

INSERT IGNORE INTO pet_accessories (name, type, price, rarity, effect) VALUES
('Zlota Korona', 'crown', 500, 'legendary', '{"happiness": 10}'),
('Czerwona Muszka', 'bowtie', 150, 'rare', '{"happiness": 5}'),
('Niebieski Szalik', 'scarf', 200, 'rare', '{"happiness": 7}'),
('Okulary Przeciwsloneczne', 'glasses', 100, 'common', '{"happiness": 3}'),
('Czapka Bejsbolowka', 'hat', 120, 'common', '{"happiness": 4}');

INSERT IGNORE INTO adNum (id, num) VALUES ('default', 0);

CREATE TABLE IF NOT EXISTS guild_settings_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    setting VARCHAR(255) NOT NULL,
    oldValue LONGTEXT,
    newValue LONGTEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    modifiedBy VARCHAR(64),
    
    INDEX idx_guildId (guildId),
    INDEX idx_timestamp (timestamp),
    INDEX idx_setting (setting),
    INDEX idx_guild_date (guildId, timestamp),
    CONSTRAINT fk_guild_settings_log 
        FOREIGN KEY (guildId) REFERENCES guilds(guildId) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS web_user_sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    session_id VARCHAR(255) UNIQUE NOT NULL,
    username VARCHAR(255),
    avatar_url TEXT,
    ip_address VARCHAR(45),
    user_agent TEXT,
    login_timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    logout_timestamp DATETIME NULL,
    session_duration_seconds INT DEFAULT 0,
    
    INDEX idx_user_id (user_id),
    INDEX idx_session_id (session_id),
    INDEX idx_login_timestamp (login_timestamp),
    INDEX idx_active_sessions (logout_timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS web_user_page_stats (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    page_path VARCHAR(255) NOT NULL,
    page_title VARCHAR(255),
    view_count INT DEFAULT 1,
    total_time_seconds INT DEFAULT 0,
    date DATE NOT NULL,
    hour INT,
    
    UNIQUE KEY unique_user_page_hour (user_id, page_path, date, hour),
    INDEX idx_user_id (user_id),
    INDEX idx_page_path (page_path),
    INDEX idx_date (date),
    INDEX idx_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS custom_short_links (
    id INT AUTO_INCREMENT PRIMARY KEY,
    guildId VARCHAR(64) NOT NULL,
    userId VARCHAR(64) NOT NULL,
    slug VARCHAR(64) NOT NULL UNIQUE,
    target_url TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    clicks INT DEFAULT 0,
    is_active TINYINT(1) DEFAULT 1,
    
    INDEX idx_guild (guildId),
    INDEX idx_user (userId),
    INDEX idx_slug (slug),
    INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
