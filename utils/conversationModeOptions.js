const DASHBOARD_FEATURE_OPTIONS = [
    { key: 'overview', label: 'Przeglad' },
    { key: 'stats', label: 'Statystyki' },
    { key: 'members', label: 'Czlonkowie' },
    { key: 'settings', label: 'Ustawienia' },
    { key: 'welcome', label: 'Powitania' },
    { key: 'goodbye', label: 'Pozegnania' },
    { key: 'welcome-dm', label: 'Powitanie DM' },
    { key: 'moderation-permissions', label: 'Staff Moderacji' },
    { key: 'moderation-approval', label: 'Weryfikacja Dwuetapowa' },
    { key: 'proposals', label: 'Propozycje' },
    { key: 'partnerships', label: 'Partnerstwa' },
    { key: 'autorole', label: 'Autorola' },
    { key: 'activity', label: 'Aktywnosc' },
    { key: 'sticky-messages', label: 'Przyczepione wiadomosci' },
    { key: 'ad-stats', label: 'Statystyki reklamy' },
    { key: 'logs', label: 'Logi' },
    { key: 'autovoice', label: 'Auto Voice' },
    { key: 'voice-leaderboard', label: 'Topki Glosowe' },
    { key: 'leaderboard', label: 'Topki Wiadomosci' },
    { key: 'levels', label: 'System Leveli' },
    { key: 'boost', label: 'Boosty' },
    { key: 'anti-raid', label: 'Anty-Raid' },
    { key: 'ai-chat', label: 'AI Chat' },
    { key: 'customize-bot', label: 'Customizacja Bota' },
];

const DASHBOARD_FEATURE_LABEL_MAP = new Map(DASHBOARD_FEATURE_OPTIONS.map((option) => [option.key, option.label]));

function normalizeStringArray(input, maxItems = 50) {
    const values = Array.isArray(input) ? input : input ? [input] : [];
    return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))].slice(0, maxItems);
}

function normalizeDashboardFeatureKeys(input) {
    const allowedKeys = new Set(DASHBOARD_FEATURE_OPTIONS.map((option) => option.key));
    return normalizeStringArray(input).filter((key) => allowedKeys.has(key));
}

module.exports = {
    DASHBOARD_FEATURE_OPTIONS,
    DASHBOARD_FEATURE_LABEL_MAP,
    normalizeDashboardFeatureKeys,
    normalizeStringArray,
};
