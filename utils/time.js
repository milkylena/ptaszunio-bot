const WARSAW_TIMEZONE = 'Europe/Warsaw';

function getTimeZoneOffsetMinutes(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'shortOffset'
    }).formatToParts(date);

    const tzPart = parts.find((part) => part.type === 'timeZoneName');
    const tzValue = tzPart?.value || 'GMT';

    const match = tzValue.match(/GMT([+-]\d{1,2})(?::?(\d{2}))?/);
    if (!match) return 0;

    const sign = match[1].startsWith('-') ? -1 : 1;
    const hours = Math.abs(parseInt(match[1], 10));
    const minutes = match[2] ? parseInt(match[2], 10) : 0;

    return sign * (hours * 60 + minutes);
}

function getWarsawDateString(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: WARSAW_TIMEZONE }).format(date);
}

function getWarsawDayBounds(dateStr) {
    const [year, month, day] = dateStr.split('-').map(Number);

    const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const offsetMinutes = getTimeZoneOffsetMinutes(noonUtc, WARSAW_TIMEZONE);

    const startUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - offsetMinutes * 60000;
    const start = new Date(startUtcMs);

    const nextDayUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    nextDayUtc.setUTCDate(nextDayUtc.getUTCDate() + 1);

    const nextYear = nextDayUtc.getUTCFullYear();
    const nextMonth = nextDayUtc.getUTCMonth() + 1;
    const nextDay = nextDayUtc.getUTCDate();

    const nextNoonUtc = new Date(Date.UTC(nextYear, nextMonth - 1, nextDay, 12, 0, 0));
    const nextOffsetMinutes = getTimeZoneOffsetMinutes(nextNoonUtc, WARSAW_TIMEZONE);

    const endUtcMs = Date.UTC(nextYear, nextMonth - 1, nextDay, 0, 0, 0, 0) - nextOffsetMinutes * 60000;
    const end = new Date(endUtcMs);

    return { start, end };
}

module.exports = {
    getWarsawDateString,
    getWarsawDayBounds,
    getTimeZoneOffsetMinutes,
    WARSAW_TIMEZONE
};
