const {
    SlashCommandSubcommandBuilder,
    ButtonStyle,
    ButtonBuilder,
    ActionRowBuilder,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
} = require('discord.js');
const math = require('mathjs');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const EMOJI_INFO = '<:information:1486065140880248903>';

const DEFAULTS = {
    container: {
        title: '## <:vip:1486065113990434846> Ptaszunio - Kalkulator',
        section: '<a:strzalkaniebienka:1486064312786092163> **Sekcja:** {{sectionName}}',
        screen:
            '### Ekran kalkulatora\n`{{displayText}}`\n\n' +
            '-# Używaj przycisków poniżej do wykonywania obliczeń.',
    },
    texts: {
        sectionName: 'Interaktywny kalkulator',
        displayPlaceholder: 'Wyniki są wyświetlane tutaj',
        evalError: '❌ Wystąpił błąd. Naciśnij Wyczyść, aby zrestartować.',
        errorTitle: '## Wystąpił błąd',
        calculatorErrorTitle: '## Błąd kalkulatora',
        operationFailed: 'Wystąpił błąd podczas przetwarzania operacji. Naciśnij Wyczyść, aby zrestartować.',
        timeoutTitle: '## Ptaszunio - Kalkulator',
        timeoutBody: 'Kalkulator wyłączony, ponieważ minął czas na interakcję.',
        startFailed: 'Wystąpił błąd podczas uruchamiania kalkulatora. Spróbuj ponownie później.',
    },
};

function getAccentColor(bot) {
    return parseInt((bot.config.mainColor || '#904ebf').replace(/^#/, ''), 16);
}

function getErrorColor(bot) {
    return parseInt((bot.config.errorColor || '#ff000d').replace(/^#/, ''), 16);
}

function buildHeader(bot, sectionName) {
    const messages = getCommandMessages(bot, 'kalkulator', DEFAULTS);
    return new ContainerBuilder()
        .setAccentColor(getAccentColor(bot))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `${messages.container.title}\n` +
                    `${formatMessageTree(messages.container.section, { sectionName })}`,
            ),
        )
        .addSeparatorComponents(new SeparatorBuilder());
}

function buildErrorContainer(bot, message) {
    const messages = getCommandMessages(bot, 'kalkulator', DEFAULTS);
    return new ContainerBuilder()
        .setAccentColor(getErrorColor(bot))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(messages.texts.errorTitle))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(message));
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('kalkulator')
        .setDescription('Kalkulator: Interaktywny kalkulator do wykonywania obliczeń.'),
    devOnly: false,
    userInstall: true,

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'kalkulator', DEFAULTS);
        try {
            await interaction.deferReply();

            const idPrefix = 'calculator';
            let data = '';

            const createCalculatorButtons = () => {
                const buttons = [
                    [
                        { label: 'C', id: 'clear', style: ButtonStyle.Danger },
                        { label: '(', id: '(', style: ButtonStyle.Primary },
                        { label: ')', id: ')', style: ButtonStyle.Primary },
                        { label: '⌫', id: 'backspace', style: ButtonStyle.Primary },
                    ],
                    [
                        { label: '1', id: '1', style: ButtonStyle.Secondary },
                        { label: '2', id: '2', style: ButtonStyle.Secondary },
                        { label: '3', id: '3', style: ButtonStyle.Secondary },
                        { label: '/', id: '/', style: ButtonStyle.Primary },
                    ],
                    [
                        { label: '4', id: '4', style: ButtonStyle.Secondary },
                        { label: '5', id: '5', style: ButtonStyle.Secondary },
                        { label: '6', id: '6', style: ButtonStyle.Secondary },
                        { label: '*', id: '*', style: ButtonStyle.Primary },
                    ],
                    [
                        { label: '7', id: '7', style: ButtonStyle.Secondary },
                        { label: '8', id: '8', style: ButtonStyle.Secondary },
                        { label: '9', id: '9', style: ButtonStyle.Secondary },
                        { label: '-', id: '-', style: ButtonStyle.Primary },
                    ],
                    [
                        { label: '0', id: '0', style: ButtonStyle.Secondary },
                        { label: '.', id: '.', style: ButtonStyle.Secondary },
                        { label: '=', id: '=', style: ButtonStyle.Success },
                        { label: '+', id: '+', style: ButtonStyle.Primary },
                    ],
                ];

                return buttons.map((row) => {
                    const actionRow = new ActionRowBuilder();
                    for (const btn of row) {
                        actionRow.addComponents(
                            new ButtonBuilder()
                                .setLabel(btn.label)
                                .setCustomId(`${idPrefix}_${btn.id}`)
                                .setStyle(btn.style),
                        );
                    }
                    return actionRow;
                });
            };

            const createCalculatorContainer = (displayText = messages.texts.displayPlaceholder) => {
                const calculatorContainer = buildHeader(bot, messages.texts.sectionName)
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            formatMessageTree(messages.container.screen, {
                                displayText: data || displayText,
                            }),
                        ),
                    )
                    .addSeparatorComponents(new SeparatorBuilder());

                const buttonRows = createCalculatorButtons();
                for (const row of buttonRows) {
                    calculatorContainer.addActionRowComponents(row);
                }

                calculatorContainer.addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) => item.setURL(bot.config.embedImage || null)),
                );

                return calculatorContainer;
            };

            const calculatorContainer = createCalculatorContainer();

            const msg = await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [calculatorContainer],
                ephemeral: false,
            });

            const collector = msg.createMessageComponentCollector({
                filter: (i) => i.user.id === interaction.user.id,
                time: 600000,
            });

            collector.on('collect', async (i) => {
                try {
                    const id = i.customId;
                    const value = id.split('_')[1];
                    let displayText = messages.texts.displayPlaceholder;

                    if (value === '=') {
                        try {
                            if (data.trim()) {
                                data = math.evaluate(data).toString();
                            }
                        } catch {
                            data = '';
                            displayText = messages.texts.evalError;
                        }
                    } else if (value === 'clear') {
                        data = '';
                    } else if (value === 'backspace') {
                        data = data.slice(0, -1);
                    } else {
                        const lc = data[data.length - 1];
                        data +=
                            `${((parseInt(value) == value || value === '.') && (lc == parseInt(lc) || lc === '.')) || data.length === 0 ? '' : ' '}` +
                            value;
                    }

                    const updatedContainer = createCalculatorContainer(displayText);

                    await i.update({
                        flags: ['IsComponentsV2'],
                        components: [updatedContainer],
                        ephemeral: false,
                    });
                } catch (error) {
                    console.error(`[Kalkulator] Błąd podczas obsługi przycisku ${i.customId}:`, error);

                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(getErrorColor(bot))
                        .addTextDisplayComponents(new TextDisplayBuilder().setContent(messages.texts.calculatorErrorTitle))
                        .addSeparatorComponents(new SeparatorBuilder())
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(messages.texts.operationFailed),
                        );

                    await i.update({
                        flags: ['IsComponentsV2'],
                        components: [errorContainer],
                        ephemeral: false,
                    });
                }
            });

            collector.on('end', async () => {
                try {
                    const timeoutContainer = new ContainerBuilder()
                        .setAccentColor(getAccentColor(bot))
                        .addTextDisplayComponents(new TextDisplayBuilder().setContent(messages.texts.timeoutTitle))
                        .addSeparatorComponents(new SeparatorBuilder())
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(messages.texts.timeoutBody),
                        );

                    await msg.edit({
                        flags: ['IsComponentsV2'],
                        components: [timeoutContainer],
                    });
                } catch (error) {
                    console.error('[Kalkulator] Błąd podczas wyłączania kalkulatora:', error);
                }
            });
        } catch (error) {
            console.error('[Kalkulator] Błąd podczas uruchamiania komendy:', error);

            const errorContainer = buildErrorContainer(
                bot,
                messages.texts.startFailed,
            );

            await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [errorContainer],
            });
        }
    },
};
