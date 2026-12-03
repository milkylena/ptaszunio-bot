const DEFAULT_ERROR_EMOJI = '<:erm:1496123755578134528>';

function escapeInlineCode(text) {
    return String(text ?? '')
        .replace(/`/g, 'ˋ')
        .replace(/\s+/g, ' ')
        .trim();
}

function formatError(message, options = {}) {
    const emoji = options.emoji || DEFAULT_ERROR_EMOJI;
    const bullet = options.bullet || '・';
    const sanitized = escapeInlineCode(message);
    return `> ${emoji} **${bullet}** \`${sanitized || 'Wystąpił błąd.'}\``;
}

module.exports = {
    DEFAULT_ERROR_EMOJI,
    formatError,
};
