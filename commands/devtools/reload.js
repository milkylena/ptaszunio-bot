const { SlashCommandSubcommandBuilder, EmbedBuilder } = require('discord.js');
const path = require('path');
const LFM = require('../../utils/lfm');
const workspacedir = require('../../workspacedir');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';

const DEFAULTS = {
    embeds: {
        noPermissionsTitle: '{{emojiNo}} Brak uprawnien',
        noPermissionsDescription: 'Ta komenda jest dostepna tylko dla wlascicieli bota.',
        missingTitle: '{{emojiNo}} Nieznany plik',
        missingDescription: 'Ten plik nie istnieje. Sprawdz sciezke.',
        successTitle: '{{emojiYes}} Plik przeladowany',
        successDescription: 'Pomyslnie przeladowano: `{{normalizedLoc}}`.{{extraInfo}}',
        errorTitle: '{{emojiNo}} Blad przeladowania',
        errorDescription: 'Nie udalo sie przeladowac `{{normalizedLoc}}`:\n`{{errorMessage}}`',
        dependentEventsReloaded: '\nPrzeladowano eventy zalezne: {{count}}.',
        noDependentEvents: '\nNie znaleziono aktywnych eventow zaleznych od tego utilsa.',
    },
};

function bindEventModule(bot, effectiveConfig, eventFile) {
    if (!eventFile?.name || typeof eventFile.execute !== 'function') return;
    if (eventFile.once) {
        bot.once(eventFile.name, (...args) => eventFile.execute(...args, bot, bot.db, effectiveConfig));
    } else {
        bot.on(eventFile.name, (...args) => eventFile.execute(...args, bot, bot.db, effectiveConfig));
    }
}

function reloadEventFileByPath(bot, effectiveConfig, filePath) {
    const oldFile = require(filePath);
    if (oldFile?.name && bot.listenerCount(oldFile.name) > 0) {
        bot.removeAllListeners(oldFile.name);
    }
    delete require.cache[require.resolve(filePath)];
    const newFile = require(filePath);
    bindEventModule(bot, effectiveConfig, newFile);
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('reload')
        .setDescription('Przeladowuje wskazany plik (events/commands/utils). [DEV]')
        .addStringOption((option) =>
            option
                .setName('lokalizacja')
                .setDescription('Relatywna lokalizacja pliku, np. utils/levelSystem.js')
                .setRequired(true),
        ),

    async run(interaction, bot) {
        const effectiveConfig = bot.config;
        const messages = getCommandMessages(bot, 'devtools-reload', DEFAULTS);
        const commonVars = { emojiNo: EMOJI_NO, emojiYes: EMOJI_YES };

        if (!effectiveConfig.owners || !effectiveConfig.owners.includes(interaction.user.id)) {
            const errEmbed = new EmbedBuilder()
                .setColor(effectiveConfig.errorColor || '#EF4444')
                .setTitle(formatMessageTree(messages.embeds.noPermissionsTitle, commonVars))
                .setDescription(formatMessageTree(messages.embeds.noPermissionsDescription, commonVars));
            return interaction.reply({ embeds: [errEmbed] });
        }

        const rawLoc = interaction.options.getString('lokalizacja', true);
        const loc = rawLoc.replace(/\\|\//g, path.sep);
        const normalizedLoc = loc.replace(/\\/g, '/');

        await interaction.deferReply();

        if (!LFM.exists(loc)) {
            const missingEmbed = new EmbedBuilder()
                .setColor(effectiveConfig.errorColor || '#EF4444')
                .setTitle(formatMessageTree(messages.embeds.missingTitle, commonVars))
                .setDescription(formatMessageTree(messages.embeds.missingDescription, commonVars));
            return interaction.editReply({ embeds: [missingEmbed] });
        }

        const filePath = path.join(workspacedir, loc);

        try {
            const oldFile = require(filePath);
            delete require.cache[require.resolve(filePath)];
            const newFile = require(filePath);

            let extraInfo = '';

            if (normalizedLoc.startsWith('events/')) {
                if (oldFile?.name && bot.listenerCount(oldFile.name) > 0) {
                    bot.removeAllListeners(oldFile.name);
                }
                bindEventModule(bot, effectiveConfig, newFile);
            } else if (normalizedLoc.startsWith('utils/')) {
                const resolvedUtilPath = require.resolve(filePath);
                const affectedEventPaths = Object.keys(require.cache).filter((cachedPath) => {
                    if (!cachedPath.startsWith(path.join(workspacedir, 'events'))) return false;
                    const cachedModule = require.cache[cachedPath];
                    return Array.isArray(cachedModule?.children)
                        && cachedModule.children.some((child) => child?.id === resolvedUtilPath);
                });

                for (const eventPath of affectedEventPaths) {
                    try {
                        reloadEventFileByPath(bot, effectiveConfig, eventPath);
                    } catch (eventReloadError) {
                        console.error(`[RELOAD] Blad przy przeladowaniu eventu zaleznego ${eventPath}:`, eventReloadError);
                    }
                }

                extraInfo =
                    affectedEventPaths.length > 0
                        ? formatMessageTree(messages.embeds.dependentEventsReloaded, { count: affectedEventPaths.length })
                        : formatMessageTree(messages.embeds.noDependentEvents);
            }

            const okEmbed = new EmbedBuilder()
                .setColor(effectiveConfig.successColor || '#10B981')
                .setTitle(formatMessageTree(messages.embeds.successTitle, commonVars))
                .setDescription(
                    formatMessageTree(messages.embeds.successDescription, { normalizedLoc, extraInfo }),
                );

            return interaction.editReply({ embeds: [okEmbed] });
        } catch (error) {
            console.error(`[RELOAD] Blad podczas przeladowywania ${normalizedLoc}:`, error);
            const errEmbed = new EmbedBuilder()
                .setColor(effectiveConfig.errorColor || '#EF4444')
                .setTitle(formatMessageTree(messages.embeds.errorTitle, commonVars))
                .setDescription(
                    formatMessageTree(messages.embeds.errorDescription, {
                        normalizedLoc,
                        errorMessage: error.message,
                    }),
                );
            return interaction.editReply({ embeds: [errEmbed] });
        }
    },
};
