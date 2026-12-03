const path = require('path');
const { AttachmentBuilder } = require('discord.js');
const { buildSupportRow, getSharedUiMessages } = require('./commandUi');

function getUserAvatar(user) {
    return user.displayAvatarURL({ extension: 'png', size: 512 });
}

function buildCanvasUrl(endpoint, params) {
    const query = new URLSearchParams();

    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') {
            query.set(key, String(value));
        }
    }

    return `https://some-random-api.com/canvas/${endpoint}?${query.toString()}`;
}

function getAttachmentName(imageUrl, fallbackBaseName = 'image') {
    try {
        const pathname = new URL(imageUrl).pathname;
        const extension = path.extname(pathname) || '.png';
        return `${fallbackBaseName}${extension}`;
    } catch {
        return `${fallbackBaseName}.png`;
    }
}

async function createImageAttachment(imageUrl, fallbackBaseName) {
    const response = await fetch(imageUrl);

    if (!response.ok) {
        throw new Error(`Nie udało się pobrać obrazka (${response.status})`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    return new AttachmentBuilder(buffer, {
        name: getAttachmentName(imageUrl, fallbackBaseName),
    });
}

async function sendImageReply(interaction, bot, payload = {}) {
    const attachment = await createImageAttachment(payload.imageUrl, payload.fileName || 'fun-image');

    return interaction.editReply({
        files: [attachment],
        components: [buildSupportRow(bot)],
    });
}

async function sendErrorReply(interaction, bot, message) {
    const shared = getSharedUiMessages(bot);
    return interaction.editReply({
        content: `${shared.titles.genericError}\n${message}`,
        components: [],
        files: [],
    });
}

module.exports = {
    buildCanvasUrl,
    getUserAvatar,
    sendErrorReply,
    sendImageReply,
};
