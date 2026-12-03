const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SlashCommandBuilder,
    PermissionsBitField,
} = require('discord.js');
const ms = require('ms');
const db = require('../utils/mysql');
const { requiresApproval, createPendingAction, updatePendingActionExtraData } = require('../utils/moderationApproval');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_INFO = '<:topggDotPurple:1381737706878537858>';
const EMOJI_YES_BLUE = '<a:niebienkicheck:1486061970548457693> ';
const EMOJI_SHIELD = '<:shield:1486065112426221618>';
const EMOJI_INFO_BLUE = '<:information:1486065140880248903>';
const EMOJI_CZAS = '<:timer:1486065091135799478>';

const DEFAULTS = {
    cards: {
        limitReachedTitle: '## {{emojiNo}} Limit osiągnięty',
        limitReachedBody:
            '<a:strzalkaniebienka:1486064312786092163>  Masz limit dla {{label}}: **{{maxActions}}** akcji / **{{windowMinutes}}** min.',
        noPermissionTitle: '## {{emojiNo}} Brak uprawnień',
        noPermissionBody:
            '<a:strzalkaniebienka:1486064312786092163>  Nie masz dostępu do {{label}} użytkowników. Właściciel serwera musi nadać Ci permisję w Dashboardzie.',
        invalidUser: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nieprawidłowy użytkownik. Podaj mention lub ID.',
        clearNoPerm: '## {{emojiNo}} Brak uprawnień\n<a:strzalkaniebienka:1486064312786092163>  Musisz mieć uprawnienie **Zarządzanie wiadomościami**.',
        clearBotNoPerm: '## {{emojiNo}} Brak uprawnień bota\n<a:strzalkaniebienka:1486064312786092163>  Bot potrzebuje uprawnienia **Zarządzanie wiadomościami** w tym kanale.',
        clearBotRestriction: '## {{emojiInfoBlue}} Ograniczenie\n<a:strzalkaniebienka:1486064312786092163>  Nie usuwam własnych wiadomości.',
        clearNoMessagesUser: '## {{emojiInfoBlue}} Brak wiadomości\n<a:strzalkaniebienka:1486064312786092163>  Nie znaleziono wiadomości do usunięcia od tego użytkownika.',
        clearNoMessages: '## {{emojiInfoBlue}} Brak wiadomości\n<a:strzalkaniebienka:1486064312786092163>  Nie znaleziono wiadomości do usunięcia.',
        clearFailed: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie udało się usunąć wiadomości. Upewnij się, że są nowsze niż 14 dni.',
        clearSuccessTitle: '## {{emojiYes}} Usunięto wiadomości',
        clearDeleted: '<a:strzalkaniebienka:1486064312786092163>  **Usunięto:** {{count}} {{label}}',
        clearChannel: '<a:strzalkaniebienka:1486064312786092163>  **Kanał:** <#{{channelId}}>',
        clearReason: '<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}',
        clearUser: '<a:strzalkaniebienka:1486064312786092163>  **Użytkownik:** <@{{userId}}>',
        pendingTitle: '## {{emojiTime}} Akcja oczekuje na zatwierdzenie',
        pendingBody:
            '<a:strzalkaniebienka:1486064312786092163> **{{actionLabel}}** użytkownika **{{userTag}}**.\n<a:strzalkaniebienka:1486064312786092163> **Powód:** {{reason}}',
        pendingUserDm:
            '## {{emojiInfoBlue}} Sprawa oczekuje na weryfikację\n<a:strzalkaniebienka:1486064312786092163> Na serwerze **{{guildName}}** złożono wobec Ciebie wniosek o akcję: **{{actionLabel}}**.\n\n<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}',
        pendingApproverDm:
            '## {{emojiInfoBlue}} Akcja moderacyjna do zatwierdzenia\n<a:strzalkaniebienka:1486064312786092163>  **Serwer:** {{guildName}}\n<a:strzalkaniebienka:1486064312786092163>  **Akcja:** {{actionLabel}}\n<a:strzalkaniebienka:1486064312786092163>  **Użytkownik:** {{targetTag}} (`{{targetId}}`)\n<a:strzalkaniebienka:1486064312786092163>  **Moderator:** {{moderatorTag}}\n<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}',
        selfKick: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyrzucić samego siebie.',
        botKick: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyrzucić bota.',
        notOnServer: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Użytkownik nie jest na tym serwerze.',
        higherRoleKick: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyrzucić użytkownika z wyższą lub równą rolą.',
        notKickable: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie mogę wyrzucić tego użytkownika.',
        kickDmTitle: '## <:shield:1486065112426221618> Zostałeś wyrzucony\nZostałeś wyrzucony z serwera **{{guildName}}**.',
        kickDmBody: '**Powód:** {{reason}}\n**Moderator:** {{moderatorTag}}',
        kickSuccessTitle: '## {{emojiShield}} Użytkownik wyrzucony\n**{{userTag}}** został wyrzucony z serwera.',
        modBody: '<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}\n<a:strzalkaniebienka:1486064312786092163>  **Moderator:** {{moderatorTag}}',
        kickError: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Wystąpił błąd podczas wyrzucania użytkownika.',
        selfBan: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz zbanować samego siebie.',
        botBan: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz zbanować bota.',
        higherRoleBan: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz zbanować użytkownika z wyższą lub równą rolą.',
        banDmTitle: '## <:shield:1486065112426221618> Zostałeś zbanowany\nZostałeś zbanowany na serwerze **{{guildName}}**.',
        banDmBody: '**Powód:** {{reason}}\n**Usunięte wiadomości:** {{deleteDays}} dni\n**Moderator:** {{moderatorTag}}',
        banSuccessTitle: '## {{emojiShield}} Użytkownik zbanowany\n**{{userTag}}** został zbanowany na serwerze.',
        banSuccessBody: '<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}\n<a:strzalkaniebienka:1486064312786092163>  **Usunięte wiadomości:** {{deleteDays}} dni\n<a:strzalkaniebienka:1486064312786092163>  **Moderator:** {{moderatorTag}}',
        banError: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Wystąpił błąd podczas banowania użytkownika.',
        unbanNotBanned: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Ten użytkownik nie jest zbanowany na tym serwerze.',
        unbanSuccessTitle: '## {{emojiShield}} Użytkownik odbanowany\n<a:strzalkaniebienka:1486064312786092163>  **{{userTag}}** został odbanowany na serwerze.',
        unbanError: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Wystąpił błąd podczas odbanowywania użytkownika.',
        selfMute: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyciszyć samego siebie.',
        botMute: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyciszyć bota.',
        higherRoleMute: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie możesz wyciszyć użytkownika z wyższą lub równą rolą.',
        notMutable: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nie mogę wyciszyć tego użytkownika.',
        invalidTime: '## {{emojiNo}} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nieprawidłowy format czasu. Użyj np. 1h, 30m, 1d.',
        muteDmTitle: '## <:shield:1486065112426221618> Zostałeś wyciszony\n<a:strzalkaniebienka:1486064312786092163>  Zostałeś wyciszony na serwerze **{{guildName}}**.',
        muteDmBody: '<a:strzalkaniebienka:1486064312786092163>  **Czas:** {{duration}}\n<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}\n<a:strzalkaniebienka:1486064312786092163>  **Moderator:** {{moderatorTag}}',
        muteSuccessTitle: '## {{emojiShield}} Użytkownik wyciszony\n**{{userTag}}** został wyciszony na serwerze.',
        muteSuccessBody: '<a:strzalkaniebienka:1486064312786092163>  **Czas:** {{duration}}\n<a:strzalkaniebienka:1486064312786092163>  **Powód:** {{reason}}\n<a:strzalkaniebienka:1486064312786092163>  **Moderator:** {{moderatorTag}}',
        muteError: '## {{emojiNo}} Błąd\nWystąpił błąd podczas wyciszania użytkownika.',
        logTitle: '## {{emojiShield}} {{actionLabel}}\n**Użytkownik:** <@{{userId}}> (`{{userId}}`)',
        logBody: '<a:strzalkaniebienka:1486064312786092163> **Moderator:** <@{{moderatorId}}> (`{{moderatorId}}`)\n<a:strzalkaniebienka:1486064312786092163> **Powód:** {{reason}}{{extraText}}',
    },
    buttons: {
        approve: 'Zatwierdź',
        reject: 'Odrzuć z powodem',
    },
};

function getModerationMessages(bot) {
    return getCommandMessages(bot, 'moderacja', DEFAULTS);
}

function createModerationCard(bot, content, accent) {
    return new ContainerBuilder()
        .setAccentColor(parseInt((bot?.config?.mainColor || accent).replace(/^#/, ''), 16))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
}

function parseJsonList(value) {
    try {
        const parsed = value ? JSON.parse(value) : [];
        return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
        return [];
    }
}

function parseRoleLimits(value) {
    try {
        const parsed = value ? JSON.parse(value) : [];
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((item) => ({
                roleId: String(item?.roleId || '').trim(),
                maxActions: Number.parseInt(item?.maxActions, 10),
                windowMinutes: Number.parseInt(item?.windowMinutes, 10),
            }))
            .filter(
                (item) =>
                    /^\d{17,20}$/.test(item.roleId) &&
                    Number.isFinite(item.maxActions) &&
                    item.maxActions > 0 &&
                    Number.isFinite(item.windowMinutes) &&
                    item.windowMinutes > 0,
            );
    } catch {
        return [];
    }
}

function pluralizePl(value, one, few, many) {
    const n = Math.abs(Number(value) || 0);
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (n === 1) return one;
    if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
    return many;
}

function formatDurationPl(msValue) {
    const totalSeconds = Math.max(1, Math.floor((Number(msValue) || 0) / 1000));

    if (totalSeconds < 60) {
        return `${totalSeconds} ${pluralizePl(totalSeconds, 'sekunda', 'sekundy', 'sekund')}`;
    }

    const totalMinutes = Math.floor(totalSeconds / 60);
    if (totalMinutes < 60) {
        return `${totalMinutes} ${pluralizePl(totalMinutes, 'minuta', 'minuty', 'minut')}`;
    }

    const totalHours = Math.floor(totalMinutes / 60);
    if (totalHours < 24) {
        return `${totalHours} ${pluralizePl(totalHours, 'godzina', 'godziny', 'godzin')}`;
    }

    const totalDays = Math.floor(totalHours / 24);
    return `${totalDays} ${pluralizePl(totalDays, 'dzien', 'dni', 'dni')}`;
}

async function ensureModerationActionLogsTable() {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_moderation_action_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            guildId VARCHAR(64) NOT NULL,
            userId VARCHAR(64) NOT NULL,
            action VARCHAR(32) NOT NULL,
            createdAt BIGINT NOT NULL,
            INDEX idx_guild_user_action_time (guildId, userId, action, createdAt)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
}

async function getModerationPermissionsConfig(guildId) {
    try {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS guild_moderation_permissions (
                guildId VARCHAR(64) PRIMARY KEY,
                kick_role_ids TEXT,
                ban_role_ids TEXT,
                mute_role_ids TEXT,
                unban_role_ids TEXT,
                kick_role_limits_json LONGTEXT,
                ban_role_limits_json LONGTEXT,
                mute_role_limits_json LONGTEXT,
                unban_role_limits_json LONGTEXT,
                createdAt BIGINT,
                updatedAt BIGINT
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        await db.ensureColumns('guild_moderation_permissions', [
            { name: 'kick_role_limits_json', definition: 'LONGTEXT NULL' },
            { name: 'ban_role_limits_json', definition: 'LONGTEXT NULL' },
            { name: 'mute_role_limits_json', definition: 'LONGTEXT NULL' },
            { name: 'unban_role_limits_json', definition: 'LONGTEXT NULL' },
            { name: 'moderation_log_channel_id', definition: 'VARCHAR(64) NULL' },
        ]);

        await ensureModerationActionLogsTable();

        const row = await db.queryOne('SELECT * FROM guild_moderation_permissions WHERE guildId = ?', [guildId]);
        return {
            kick_role_ids: parseJsonList(row?.kick_role_ids),
            ban_role_ids: parseJsonList(row?.ban_role_ids),
            mute_role_ids: parseJsonList(row?.mute_role_ids),
            unban_role_ids: parseJsonList(row?.unban_role_ids),
            kick_role_limits: parseRoleLimits(row?.kick_role_limits_json),
            ban_role_limits: parseRoleLimits(row?.ban_role_limits_json),
            mute_role_limits: parseRoleLimits(row?.mute_role_limits_json),
            unban_role_limits: parseRoleLimits(row?.unban_role_limits_json),
            moderation_log_channel_id: row?.moderation_log_channel_id || null,
        };
    } catch {
        return {
            kick_role_ids: [],
            kick_role_limits: [],
            ban_role_ids: [],
            ban_role_limits: [],
            mute_role_ids: [],
            mute_role_limits: [],
            unban_role_ids: [],
            unban_role_limits: [],
            moderation_log_channel_id: null,
        };
    }
}

async function isWithinRoleLimit(guildId, userId, action, memberRoleIds, limits) {
    const applicableLimits = (Array.isArray(limits) ? limits : []).filter((limit) =>
        memberRoleIds.includes(limit.roleId),
    );
    if (!applicableLimits.length) {
        return { allowed: true, exceeded: null };
    }

    for (const limit of applicableLimits) {
        const windowMs = limit.windowMinutes * 60 * 1000;
        const since = Date.now() - windowMs;
        const row = await db.queryOne(
            `SELECT COUNT(*) AS c
             FROM guild_moderation_action_logs
             WHERE guildId = ? AND userId = ? AND action = ? AND createdAt >= ?`,
            [guildId, userId, action, since],
        );

        const used = Number(row?.c || 0);
        if (used >= limit.maxActions) {
            return { allowed: false, exceeded: limit };
        }
    }

    return { allowed: true, exceeded: null };
}

async function logModerationAction(guildId, userId, action) {
    await ensureModerationActionLogsTable();
    await db.execute(
        'INSERT INTO guild_moderation_action_logs (guildId, userId, action, createdAt) VALUES (?, ?, ?, ?)',
        [guildId, userId, action, Date.now()],
    );
}

async function ensureModerationPermission(interaction, bot, action) {
    const messages = getModerationMessages(bot);
    if (interaction.user.id === interaction.guild.ownerId) {
        return true;
    }

    const map = {
        kick: { roleKey: 'kick_role_ids', limitKey: 'kick_role_limits', label: 'wyrzucania' },
        ban: { roleKey: 'ban_role_ids', limitKey: 'ban_role_limits', label: 'banowania' },
        mute: { roleKey: 'mute_role_ids', limitKey: 'mute_role_limits', label: 'wyciszania' },
        unban: { roleKey: 'unban_role_ids', limitKey: 'unban_role_limits', label: 'odbanowywania' },
    };

    const conf = map[action];
    if (!conf) return false;

    const settings = await getModerationPermissionsConfig(interaction.guild.id);
    const allowedRoles = new Set(settings[conf.roleKey] || []);

    const memberRoleIds = interaction.member?.roles?.cache ? [...interaction.member.roles.cache.keys()] : [];

    const hasRoleAccess = memberRoleIds.some((roleId) => allowedRoles.has(roleId));

    if (hasRoleAccess) {
        const limitCheck = await isWithinRoleLimit(
            interaction.guild.id,
            interaction.user.id,
            action,
            memberRoleIds,
            settings[conf.limitKey],
        );

        if (limitCheck.allowed) {
            return true;
        }

        const reached = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${formatMessageTree(messages.cards.limitReachedTitle, { emojiNo: EMOJI_NO })}\n${formatMessageTree(messages.cards.limitReachedBody, {
                        label: conf.label,
                        maxActions: limitCheck.exceeded.maxActions,
                        windowMinutes: limitCheck.exceeded.windowMinutes,
                    })}`,
                ),
            );

        await interaction.reply({ flags: ['IsComponentsV2'], components: [reached], ephemeral: true });
        return false;
    }

    const noPerm = new ContainerBuilder()
        .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `${formatMessageTree(messages.cards.noPermissionTitle, { emojiNo: EMOJI_NO })}\n${formatMessageTree(messages.cards.noPermissionBody, {
                    label: conf.label,
                })}`,
            ),
        );

    await interaction.reply({ flags: ['IsComponentsV2'], components: [noPerm], ephemeral: true });
    return false;
}

async function sendModerationChannelLog(interaction, bot, action, targetUser, reason, extraText = '') {
    try {
        const messages = getModerationMessages(bot);
        const settings = await getModerationPermissionsConfig(interaction.guild.id);
        const channelId = String(settings?.moderation_log_channel_id || '').trim();
        if (!/^\d{17,20}$/.test(channelId)) return;

        const channel = interaction.guild.channels.cache.get(channelId);
        if (!channel || typeof channel.send !== 'function') return;

        const actionLabelMap = {
            kick: 'Wyrzucenie',
            ban: 'Ban',
            mute: 'Wyciszenie',
            unban: 'Unban',
        };
        const actionLabel = actionLabelMap[action] || action;

        const logCard = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.logTitle, {
                        emojiShield: EMOJI_SHIELD,
                        actionLabel,
                        userId: targetUser.id,
                    }),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.logBody, {
                        moderatorId: interaction.user.id,
                        reason,
                        extraText: extraText ? `\n${extraText}` : '',
                    }),
                ),
            );

        await channel.send({ flags: ['IsComponentsV2'], components: [logCard] });
    } catch {
    }
}

module.exports = {
    usage: '/moderacja wyrzuć użytkownik:@user powód:"Powód"',
    examples: [
        '/moderacja wyrzuć użytkownik:@User powód:"Spam"',
        '/moderacja zbanuj użytkownik:123456789 powód:"Troll" dni:7',
        '/moderacja wycisz użytkownik:@User czas:1h powód:"Flood"',
        '/moderacja odbanuj użytkownik:123456789 powód:"Odwołanie bana"',
        '/moderacja usuń ilość:20',
        '/moderacja usuń ilość:50 użytkownik:@User',
    ],
    detailedDescription:
        'Komendy moderacyjne: wyrzuć, zbanuj, odbanuj, wycisz oraz usuń wiadomości z pełną walidacją.',
    data: new SlashCommandBuilder()
        .setName('moderacja')
        .setDescription('Komendy moderacyjne')
        .addSubcommand((subcommand) =>
            subcommand
                .setName('wyrzuć')
                .setDescription('Wyrzuć użytkownika z serwera')
                .addStringOption((option) =>
                    option.setName('użytkownik').setDescription('Użytkownik (mention lub ID)').setRequired(true),
                )
                .addStringOption((option) =>
                    option.setName('powód').setDescription('Powód wyrzucenia').setRequired(false).setMaxLength(512),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('zbanuj')
                .setDescription('Zbanuj użytkownika na serwerze')
                .addStringOption((option) =>
                    option.setName('użytkownik').setDescription('Użytkownik (mention lub ID)').setRequired(true),
                )
                .addStringOption((option) =>
                    option.setName('powód').setDescription('Powód bana').setRequired(false).setMaxLength(512),
                )
                .addIntegerOption((option) =>
                    option
                        .setName('dni')
                        .setDescription('Dni wiadomości do usunięcia (0-7)')
                        .setRequired(false)
                        .setMinValue(0)
                        .setMaxValue(7),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('wycisz')
                .setDescription('Wycisz użytkownika na serwerze')
                .addStringOption((option) =>
                    option.setName('użytkownik').setDescription('Użytkownik (mention lub ID)').setRequired(true),
                )
                .addStringOption((option) =>
                    option.setName('czas').setDescription('Czas wyciszenia (np. 1h, 30m, 1d)').setRequired(true),
                )
                .addStringOption((option) =>
                    option.setName('powód').setDescription('Powód wyciszenia').setRequired(false).setMaxLength(512),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('odbanuj')
                .setDescription('Odbanuj użytkownika na serwerze')
                .addStringOption((option) =>
                    option.setName('użytkownik').setDescription('Użytkownik (mention lub ID)').setRequired(true),
                )
                .addStringOption((option) =>
                    option.setName('powód').setDescription('Powód odbanowania').setRequired(false).setMaxLength(512),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('usuń')
                .setDescription('Usuń wiadomości z kanału')
                .addIntegerOption((option) =>
                    option
                        .setName('ilość')
                        .setDescription('Ile wiadomości usunąć (1-100)')
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(100),
                )
                .addStringOption((option) =>
                    option
                        .setName('użytkownik')
                        .setDescription('Usuń tylko wiadomości wybranego użytkownika (mention lub ID)')
                        .setRequired(false),
                )
                .addStringOption((option) =>
                    option.setName('powód').setDescription('Powód usunięcia').setRequired(false).setMaxLength(512),
                ),
        ),

    async run(interaction, bot) {
        const subcommand = interaction.options.getSubcommand();
        const reason = interaction.options.getString('powód') || 'Nie podano powodu';

        if (subcommand === 'usuń') {
            const amount = interaction.options.getInteger('ilość');
            const userFilter = interaction.options.getString('użytkownik');
            await handleClear(interaction, bot, amount, reason, userFilter);
            return;
        }

        const userInput = interaction.options.getString('użytkownik');

        if (subcommand === 'odbanuj') {
            await handleUnban(interaction, bot, userInput, reason);
            return;
        }

        let targetUser;
        try {
            const userId = userInput.replace(/[<@!>]/g, '');
            targetUser = await bot.users.fetch(userId);
        } catch (error) {
            const errorMsg = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        `## ${EMOJI_NO} Błąd\n<a:strzalkaniebienka:1486064312786092163>  Nieprawidłowy użytkownik. Podaj mention lub ID.`,
                    ),
                );
            return interaction.reply({ flags: ['IsComponentsV2'], components: [errorMsg], ephemeral: true });
        }

        if (subcommand === 'wyrzuć') {
            await handleKick(interaction, bot, targetUser, reason);
        } else if (subcommand === 'zbanuj') {
            const deleteDays = interaction.options.getInteger('dni') || 0;
            await handleBan(interaction, bot, targetUser, reason, deleteDays);
        } else if (subcommand === 'wycisz') {
            const timeString = interaction.options.getString('czas');
            await handleMute(interaction, bot, targetUser, reason, timeString);
        }
    },
};

const ACTION_LABELS = {
    kick: 'Wyrzucenie',
    ban: 'Zbanowanie',
    mute: 'Wyciszenie',
    unban: 'Odbanowanie',
};

async function handleClear(interaction, bot, amount, reason, userFilter) {
    const messages = getModerationMessages(bot);
    const member = interaction.member;
    if (!member?.permissions?.has(PermissionsBitField.Flags.ManageMessages)) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.clearNoPerm, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    const channel = interaction.channel;
    const botMember = interaction.guild.members.me;
    const botPerms = channel?.permissionsFor(botMember);
    if (!botPerms?.has(PermissionsBitField.Flags.ManageMessages)) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.clearBotNoPerm, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: false });

    let deletedCount = 0;
    let targetUserId = null;
    if (userFilter) {
        targetUserId = userFilter.replace(/[<@!>]/g, '');
    }

    try {
        if (targetUserId) {
            if (targetUserId === bot.user.id) {
                const error = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            formatMessageTree(messages.cards.clearBotRestriction, { emojiInfoBlue: EMOJI_INFO_BLUE }),
                        ),
                    );
                return interaction.editReply({ flags: ['IsComponentsV2'], components: [error] });
            }
            const fetched = await channel.messages.fetch({ limit: 100 });
            const filtered = fetched
                .filter((msg) => !msg.pinned && msg.author?.id === targetUserId)
                .first(amount);
            if (!filtered.length) {
                const empty = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            formatMessageTree(messages.cards.clearNoMessagesUser, { emojiInfoBlue: EMOJI_INFO_BLUE }),
                        ),
                    );
                return interaction.editReply({ flags: ['IsComponentsV2'], components: [empty] });
            }
            const deleted = await channel.bulkDelete(filtered, true);
            deletedCount = deleted?.size || 0;
        } else {
            const fetched = await channel.messages.fetch({ limit: Math.min(100, amount + 10) });
            const filtered = fetched
                .filter((msg) => !msg.pinned && msg.author?.id !== bot.user.id)
                .first(amount);
            if (!filtered.length) {
                const empty = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            formatMessageTree(messages.cards.clearNoMessages, { emojiInfoBlue: EMOJI_INFO_BLUE }),
                        ),
                    );
                return interaction.editReply({ flags: ['IsComponentsV2'], components: [empty] });
            }
            const deleted = await channel.bulkDelete(filtered, true);
            deletedCount = deleted?.size || 0;
        }
    } catch (error) {
        const fail = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.clearFailed, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.editReply({ flags: ['IsComponentsV2'], components: [fail] });
    }

    const infoLines = [
        formatMessageTree(messages.cards.clearDeleted, {
            count: deletedCount,
            label: pluralizePl(deletedCount, 'wiadomość', 'wiadomości', 'wiadomości'),
        }),
        formatMessageTree(messages.cards.clearChannel, { channelId: channel.id }),
        formatMessageTree(messages.cards.clearReason, { reason }),
    ];
    if (targetUserId) {
        infoLines.splice(1, 0, formatMessageTree(messages.cards.clearUser, { userId: targetUserId }));
    }

    const success = new ContainerBuilder()
        .setAccentColor(parseInt((bot?.config?.mainColor || '#22C55E').replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`${formatMessageTree(messages.cards.clearSuccessTitle, { emojiYes: EMOJI_YES })}\n${infoLines.join('\n')}`),
        );

    await interaction.editReply({ flags: ['IsComponentsV2'], components: [success] });
}

function hasApprovalBypass(interaction, approvalConf) {
    if (interaction.user.id === interaction.guild.ownerId) {
        return true;
    }

    const approverRoleIds = Array.isArray(approvalConf?.approver_role_ids)
        ? approvalConf.approver_role_ids.map((id) => String(id))
        : [];

    if (!approverRoleIds.length) {
        return false;
    }

    const memberRoleIds = interaction.member?.roles?.cache ? [...interaction.member.roles.cache.keys()] : [];
    return memberRoleIds.some((roleId) => approverRoleIds.includes(String(roleId)));
}

async function handlePendingModAction(
    interaction,
    bot,
    targetUser,
    targetMember,
    action,
    reason,
    approvalConf,
    extraData,
) {
    const messages = getModerationMessages(bot);
    let tempMuteApplied = false;
    const approverRoleIds = Array.isArray(approvalConf?.approver_role_ids)
        ? approvalConf.approver_role_ids.map((id) => String(id))
        : [];

    if (action === 'mute' && targetMember?.moderatable) {
        try {
            await targetMember.timeout(extraData.duration, reason);
            tempMuteApplied = true;
        } catch {
        }
    } else if ((action === 'kick' || action === 'ban') && targetMember?.moderatable) {
        const tempDuration = 28 * 24 * 60 * 60 * 1000;
        try {
            await targetMember.timeout(
                tempDuration,
                'Oczekiwanie na zatwierdzenie akcji moderacyjnej przez wyższą rangę',
            );
            tempMuteApplied = true;
        } catch {
        }
    }

    const pendingId = await createPendingAction(
        interaction.guild.id,
        targetUser.id,
        interaction.user.id,
        action,
        reason,
        { ...extraData, tempMuteApplied, approverRoleIds },
    );

    const pendingMsg = new ContainerBuilder()
        .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.pendingTitle, { emojiTime: EMOJI_CZAS })),
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                formatMessageTree(messages.cards.pendingBody, {
                    actionLabel: ACTION_LABELS[action],
                    userTag: targetUser.tag,
                    reason,
                }),
            ),
        );
    await interaction.reply({ flags: ['IsComponentsV2'], components: [pendingMsg] });

    try {
        const replyMessage = await interaction.fetchReply();
        await updatePendingActionExtraData(pendingId, {
            sourceChannelId: replyMessage.channelId,
            sourceMessageId: replyMessage.id,
        });
    } catch {
    }

    try {
        const targetDm = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.pendingUserDm, {
                        emojiInfoBlue: EMOJI_INFO_BLUE,
                        guildName: interaction.guild.name,
                        actionLabel: ACTION_LABELS[action],
                        reason,
                    }),
                ),
            );
        await targetUser.send({ flags: ['IsComponentsV2'], components: [targetDm] });
    } catch {
    }

    const alreadyNotified = new Set();
    const guildMembers = await interaction.guild.members.fetch().catch(() => null);

    if (guildMembers) {
        for (const [memberId, member] of guildMembers) {
            const memberRoleIds = member?.roles?.cache ? [...member.roles.cache.keys()].map(String) : [];
            const isApprover = memberRoleIds.some((roleId) => approverRoleIds.includes(roleId));
            if (!isApprover || alreadyNotified.has(memberId) || member.user?.bot) continue;
            alreadyNotified.add(memberId);

            try {
                const approveBtn = new ButtonBuilder()
                    .setCustomId(`modapprove_${pendingId}`)
                    .setLabel(messages.buttons.approve)
                    .setStyle(ButtonStyle.Success)
                    .setEmoji(`${EMOJI_SHIELD}`);

                const rejectBtn = new ButtonBuilder()
                    .setCustomId(`modreject_${pendingId}`)
                    .setLabel(messages.buttons.reject)
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji(`${EMOJI_NO}`);

                const approverDm = new ContainerBuilder()
                    .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            formatMessageTree(messages.cards.pendingApproverDm, {
                                emojiInfoBlue: EMOJI_INFO_BLUE,
                                guildName: interaction.guild.name,
                                actionLabel: ACTION_LABELS[action],
                                targetTag: targetUser.tag,
                                targetId: targetUser.id,
                                moderatorTag: interaction.user.tag,
                                reason,
                            }),
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder())
                    .addActionRowComponents(new ActionRowBuilder().addComponents(approveBtn, rejectBtn));

                await member.send({ flags: ['IsComponentsV2'], components: [approverDm] });
            } catch {
            }
        }
    }
}

async function handleKick(interaction, bot, targetUser, reason) {
    const messages = getModerationMessages(bot);
    if (!(await ensureModerationPermission(interaction, bot, 'kick'))) return;

    if (targetUser.id === interaction.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.selfKick, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (targetUser.id === bot.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.botKick, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    const targetMember = interaction.guild.members.cache.get(targetUser.id);
    if (!targetMember) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.notOnServer, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (
        targetMember.roles.highest.position >= interaction.member.roles.highest.position &&
        interaction.user.id !== interaction.guild.ownerId
    ) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.higherRoleKick, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (!targetMember.kickable) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.notKickable, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    const kickApprovalConf = await requiresApproval(interaction.guild.id, 'kick');
    if (kickApprovalConf && !hasApprovalBypass(interaction, kickApprovalConf)) {
        return await handlePendingModAction(
            interaction,
            bot,
            targetUser,
            targetMember,
            'kick',
            reason,
            kickApprovalConf,
            {},
        );
    }

    try {
        try {
            const dmEmbed = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.kickDmTitle, { guildName: interaction.guild.name }),
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.kickDmBody, { reason, moderatorTag: interaction.user.tag })),
                );
            await targetUser.send({ flags: ['IsComponentsV2'], components: [dmEmbed] });
        } catch (dmError) {
        }

        await targetMember.kick(reason);

        const success = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.kickSuccessTitle, {
                        emojiShield: EMOJI_SHIELD,
                        userTag: targetUser.tag,
                    }),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.modBody, { reason, moderatorTag: interaction.user.tag }),
                ),
            );

        await interaction.reply({ flags: ['IsComponentsV2'], components: [success] });
        await logModerationAction(interaction.guild.id, interaction.user.id, 'kick');
        await sendModerationChannelLog(interaction, bot, 'kick', targetUser, reason);
    } catch (error) {
        bot.logger?.error?.('Błąd wyrzucania użytkownika:', error);
        const err = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.kickError, { emojiNo: EMOJI_NO }),
                ),
            );
        await interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
    }
}

async function handleBan(interaction, bot, targetUser, reason, deleteDays) {
    const messages = getModerationMessages(bot);
    if (!(await ensureModerationPermission(interaction, bot, 'ban'))) return;

    if (targetUser.id === interaction.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.selfBan, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (targetUser.id === bot.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.botBan, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    const targetMember = interaction.guild.members.cache.get(targetUser.id);
    if (targetMember) {
        if (
            targetMember.roles.highest.position >= interaction.member.roles.highest.position &&
            interaction.user.id !== interaction.guild.ownerId
        ) {
            const error = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.higherRoleBan, { emojiNo: EMOJI_NO }),
                    ),
                );
            return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
        }
    }

    const banApprovalConf = await requiresApproval(interaction.guild.id, 'ban');
    if (banApprovalConf && !hasApprovalBypass(interaction, banApprovalConf)) {
        return await handlePendingModAction(
            interaction,
            bot,
            targetUser,
            targetMember || null,
            'ban',
            reason,
            banApprovalConf,
            { deleteDays },
        );
    }

    try {
        try {
            const dmEmbed = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.banDmTitle, { guildName: interaction.guild.name }),
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.banDmBody, {
                            reason,
                            deleteDays,
                            moderatorTag: interaction.user.tag,
                        }),
                    ),
                );
            await targetUser.send({ flags: ['IsComponentsV2'], components: [dmEmbed] });
        } catch (dmError) {
        }

        await interaction.guild.members.ban(targetUser, {
            reason: reason,
            deleteMessageDays: deleteDays,
        });

        const success = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.banSuccessTitle, {
                        emojiShield: EMOJI_SHIELD,
                        userTag: targetUser.tag,
                    }),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.banSuccessBody, {
                        reason,
                        deleteDays,
                        moderatorTag: interaction.user.tag,
                    }),
                ),
            );

        await interaction.reply({ flags: ['IsComponentsV2'], components: [success] });
        await logModerationAction(interaction.guild.id, interaction.user.id, 'ban');
        await sendModerationChannelLog(
            interaction,
            bot,
            'ban',
            targetUser,
            reason,
            `<a:strzalkaniebienka:1486064312786092163> **Usunięte wiadomości:** ${deleteDays} dni`,
        );
    } catch (error) {
        bot.logger?.error?.('Błąd banowania użytkownika:', error);
        const err = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.banError, { emojiNo: EMOJI_NO }),
                ),
            );
        await interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
    }
}

async function handleUnban(interaction, bot, userInput, reason) {
    const messages = getModerationMessages(bot);
    if (!(await ensureModerationPermission(interaction, bot, 'unban'))) return;

    const userId = userInput.replace(/[<@!>]/g, '').trim();
    if (!/^\d{17,20}$/.test(userId)) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.invalidUser, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    try {
        const banEntry = await interaction.guild.bans.fetch(userId).catch(() => null);
        if (!banEntry) {
            const error = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.unbanNotBanned, { emojiNo: EMOJI_NO }),
                    ),
                );
            return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
        }

        const unbanApprovalConf = await requiresApproval(interaction.guild.id, 'unban');
        if (unbanApprovalConf && !hasApprovalBypass(interaction, unbanApprovalConf)) {
            const bannedUser = banEntry.user;
            return await handlePendingModAction(
                interaction,
                bot,
                bannedUser,
                null,
                'unban',
                reason,
                unbanApprovalConf,
                { userId },
            );
        }

        await interaction.guild.members.unban(userId, reason);

        const displayUser = banEntry.user?.tag || `ID: ${userId}`;
        const success = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.unbanSuccessTitle, {
                        emojiShield: EMOJI_SHIELD,
                        userTag: displayUser,
                    }),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.modBody, { reason, moderatorTag: interaction.user.tag }),
                ),
            );

        await interaction.reply({ flags: ['IsComponentsV2'], components: [success] });
        await logModerationAction(interaction.guild.id, interaction.user.id, 'unban');
        await sendModerationChannelLog(interaction, bot, 'unban', { id: userId }, reason);
    } catch (error) {
        bot.logger?.error?.('Błąd odbanowywania użytkownika:', error);
        const err = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.unbanError, { emojiNo: EMOJI_NO }),
                ),
            );
        await interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
    }
}

async function handleMute(interaction, bot, targetUser, reason, timeString) {
    const messages = getModerationMessages(bot);
    if (!(await ensureModerationPermission(interaction, bot, 'mute'))) return;

    if (targetUser.id === interaction.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.selfMute, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (targetUser.id === bot.user.id) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.botMute, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    const targetMember = interaction.guild.members.cache.get(targetUser.id);
    if (!targetMember) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.notOnServer, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (
        targetMember.roles.highest.position >= interaction.member.roles.highest.position &&
        interaction.user.id !== interaction.guild.ownerId
    ) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.higherRoleMute, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    if (!targetMember.moderatable) {
        const error = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(formatMessageTree(messages.cards.notMutable, { emojiNo: EMOJI_NO })),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [error], ephemeral: true });
    }

    let duration;
    try {
        duration = ms(timeString);
        if (!duration || duration < 1000) throw new Error('Invalid time');
        if (duration > 2419200000) throw new Error('Too long');
    } catch (error) {
        const errorMsg = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.invalidTime, { emojiNo: EMOJI_NO }),
                ),
            );
        return interaction.reply({ flags: ['IsComponentsV2'], components: [errorMsg], ephemeral: true });
    }

    const formattedDuration = formatDurationPl(duration);

    const muteApprovalConf = await requiresApproval(interaction.guild.id, 'mute');
    if (muteApprovalConf && !hasApprovalBypass(interaction, muteApprovalConf)) {
        return await handlePendingModAction(
            interaction,
            bot,
            targetUser,
            targetMember,
            'mute',
            reason,
            muteApprovalConf,
            { timeString, duration },
        );
    }

    try {
        try {
            const dmEmbed = new ContainerBuilder()
                .setAccentColor(parseInt((bot?.config?.mainColor || '#F59E0B').replace(/^#/, ''), 16))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.muteDmTitle, { guildName: interaction.guild.name }),
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder())
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.cards.muteDmBody, {
                            duration: formattedDuration,
                            reason,
                            moderatorTag: interaction.user.tag,
                        }),
                    ),
                );
            await targetUser.send({ flags: ['IsComponentsV2'], components: [dmEmbed] });
        } catch (dmError) {
        }

        await targetMember.timeout(duration, reason);

        const success = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#904ebf').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.muteSuccessTitle, {
                        emojiShield: EMOJI_SHIELD,
                        userTag: targetUser.tag,
                    }),
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.muteSuccessBody, {
                        duration: formattedDuration,
                        reason,
                        moderatorTag: interaction.user.tag,
                    }),
                ),
            );

        await interaction.reply({ flags: ['IsComponentsV2'], components: [success] });
        await logModerationAction(interaction.guild.id, interaction.user.id, 'mute');
        await sendModerationChannelLog(
            interaction,
            bot,
            'mute',
            targetUser,
            reason,
            `<a:strzalkaniebienka:1486064312786092163> **Czas:** ${formattedDuration}`,
        );
    } catch (error) {
        bot.logger?.error?.('Błąd wyciszania użytkownika:', error);
        const err = new ContainerBuilder()
            .setAccentColor(parseInt((bot?.config?.mainColor || '#FF000D').replace(/^#/, ''), 16))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    formatMessageTree(messages.cards.muteError, { emojiNo: EMOJI_NO }),
                ),
            );
        await interaction.reply({ flags: ['IsComponentsV2'], components: [err], ephemeral: true });
    }
}
