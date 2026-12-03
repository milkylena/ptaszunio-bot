const instance = require('../config/instance');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getSharedCommandMessages, formatMessageTree } = require('./commandMessages');

const SHARED_DEFAULTS = {
    supportButtons: {
        supportLabel: 'Serwer Wsparcia',
        supportUrl: `${instance.supportUrl}`,
        supportProjectLabel: 'Wesprzyj Ptaszunio',
        supportProjectUrl: `${instance.donateUrl}`,
        catalogLabel: 'Katalog Ptaszunio',
        catalogUrl: `${instance.siteUrl}/catalog`,
    },
    titles: {
        genericError: '## Wystąpił błąd',
    },
};

function getAccentColor(bot) {
    return parseInt((bot.config.mainColor || '#904ebf').replace(/^#/, ''), 16);
}

function getErrorColor(bot) {
    return parseInt((bot.config.errorColor || '#ff000d').replace(/^#/, ''), 16);
}

function getSharedUiMessages(bot) {
    return formatMessageTree(getSharedCommandMessages(bot, SHARED_DEFAULTS));
}

function buildSupportRow(bot) {
    const shared = getSharedUiMessages(bot);
    const buttons = shared.supportButtons;

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(buttons.supportLabel).setURL(buttons.supportUrl),
        new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel(buttons.supportProjectLabel)
            .setURL(buttons.supportProjectUrl),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(buttons.catalogLabel).setURL(buttons.catalogUrl),
    );
}

module.exports = {
    getAccentColor,
    getErrorColor,
    getSharedUiMessages,
    buildSupportRow,
};
