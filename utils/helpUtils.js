const { 
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const CommandRegistry = require('./CommandRegistry');
const { formatError } = require('./messageStyle');

const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';
const PtaszunioEmoji = 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';

function getFallbackCommandsFromMap(bot) {
    if (!(bot?.commandsData instanceof Map) || bot.commandsData.size === 0) {
        return [];
    }

    const byName = new Map();
    for (const cmd of bot.commandsData.values()) {
        const name = cmd?.data?.name;
        if (!name) continue;

        byName.set(name, {
            name,
            description: cmd?.data?.description || 'Brak opisu',
            category: 'Inne',
        });
    }

    return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

async function showCommandsInCategory(interaction, category, bot) {
    
    const registry = bot?.commandRegistry || global.Ptaszunio?.commandRegistry || CommandRegistry;
    if (!registry && !(bot?.commandsData instanceof Map)) {
        try {
            await interaction.reply({
                content: formatError('System pomocy jest tymczasowo niedostępny.'),
                ephemeral: true
            });
        } catch (error) {
        }
        return;
    }

    let commands = [];
    let title = '';

    const registryCommands = registry?.getAllCommands?.() || [];
    const fallbackCommands = registryCommands.length <= 1 ? getFallbackCommandsFromMap(bot) : [];

    const allCommands = fallbackCommands.length > registryCommands.length
        ? fallbackCommands
        : registryCommands;
    
    if (category === 'all') {
        commands = allCommands;
        title = 'Wszystkie komendy';
    } else {
        commands = registry?.getCommandsByCategory?.(category) || allCommands.filter((cmd) => cmd.category === category);
        title = `Kategoria: ${category}`;
    }
    
    if (commands.length === 0) {
        try {
            await interaction.reply({
                content: formatError(`Nie znaleziono komend w kategorii "${category}"`),
                ephemeral: true
            });
        } catch (error) {
        }
        return;
    }

    const pages = [];
    const itemsPerPage = 10;
    
    for (let i = 0; i < commands.length; i += itemsPerPage) {
        pages.push(commands.slice(i, i + itemsPerPage));
    }

    let currentPage = 0;

    const createEmbed = (pageIndex, bot) => {
        const pageCommands = pages[pageIndex];
        
        const embed = new EmbedBuilder()
            .setAuthor({ name: title, iconURL: PtaszunioEmoji })
            .setDescription(`Przeglądasz stronę ${pageIndex + 1} z ${pages.length}`)
            .setColor(0x5865F2)
            .setImage(bot.config.embedImage)

        let commandsText = '';
        pageCommands.forEach(cmd => {
            const cleanDescription = cmd.description.replace(/^[^\w\d]*\s*/, '');
            commandsText += `• \`/${cmd.name}\` - ${cleanDescription}\n`;
        });

        embed.addFields({
            name: `<:topggDotPurple:1381737706878537858> Lista komend (${pageCommands.length})`,
            value: commandsText || 'Brak komend do wyświetlenia'
        });

        return embed;
    };

    const createComponents = (pageIndex) => {
        const row1 = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('help_prev')
                    .setLabel('↩ Poprzednia')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(pageIndex === 0),
                new ButtonBuilder()
                    .setCustomId('help_back')
                    .setLabel('⟳ Powrót')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('help_next')
                    .setLabel('↪ Następna')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(pageIndex === pages.length - 1)
            );

        return [row1];
    };

    try {
        if (interaction.replied || interaction.deferred) {
            await interaction.editReply({
                embeds: [createEmbed(currentPage, bot)],
                components: createComponents(currentPage, bot)
            });
        } else {
            await interaction.update({
                embeds: [createEmbed(currentPage, bot)],
                components: createComponents(currentPage, bot)
            });
        }
    } catch (error) {
        if (error.code === 10062) {
            return;
        }
        console.error('Błąd przy aktualizacji interakcji:', error);
    }

    const collector = interaction.channel.createMessageComponentCollector({
        time: 300000,
        filter: i => i.user.id === interaction.user.id
    });

    collector.on('collect', async (i) => {
        try {
            if (i.customId === 'help_prev') {
                currentPage = Math.max(0, currentPage - 1);
            } else if (i.customId === 'help_next') {
                currentPage = Math.min(pages.length - 1, currentPage + 1);
            } else if (i.customId === 'help_back') {
                collector.stop();
                await handleBackToMain(i, bot);
                return;
            } else if (i.customId === 'help_select_command') {
                const uniqueValue = i.values[0];
                const command = commands.find(cmd => 
                    registry.getUniqueCommandsForSelect([cmd])[0].uniqueValue === uniqueValue
                );
                
                if (command) {
                    collector.stop();
                    await showCommandDetails(i, command.name, bot);
                    return;
                }
            }

            if (i.replied || i.deferred) {
                await i.editReply({
                    embeds: [createEmbed(currentPage, bot)],
                    components: createComponents(currentPage, bot)
                });
            } else {
                await i.update({
                    embeds: [createEmbed(currentPage, bot)],
                    components: createComponents(currentPage, bot)
                });
            }
        } catch (error) {
            if (error.code === 10062) {
                collector.stop();
            } else {
                console.error('Błąd w collectorze:', error);
            }
        }
    });

    collector.on('end', () => {
        try {
            const disabledComponents = createComponents(currentPage).map(row => {
                return new ActionRowBuilder().addComponents(
                    row.components.map(component => component.setDisabled(true))
                );
            });
            
            if (interaction.replied || interaction.deferred) {
                interaction.editReply({ components: disabledComponents }).catch(() => {});
            }
        } catch (error) {
        }
    });
}

async function handleBackToMain(interaction, bot) {
    try {
        const pomocCommand = bot?.commandsData?.get('pomoc') || global.Ptaszunio?.commandsData?.get('pomoc');
        if (pomocCommand && pomocCommand.showAllCommands) {
            if (interaction.replied || interaction.deferred) {
                await pomocCommand.showAllCommands(interaction, bot);
            } else {
                await interaction.deferUpdate();
                await pomocCommand.showAllCommands(interaction, bot);
            }
        }
    } catch (error) {
        console.error('Błąd przy powrocie do głównego menu:', error);
    }
}

async function showCommandDetails(interaction, commandName, bot) {
    try {
        const pomocCommand = bot?.commandsData?.get('pomoc') || global.Ptaszunio?.commandsData?.get('pomoc');
        if (pomocCommand && pomocCommand.showCommandHelp) {
            if (interaction.replied || interaction.deferred) {
                await pomocCommand.showCommandHelp(interaction, commandName, bot);
            } else {
                await interaction.deferUpdate();
                await pomocCommand.showCommandHelp(interaction, commandName, bot);
            }
        }
    } catch (error) {
        console.error('Błąd przy pokazywaniu szczegółów komendy:', error);
    }
}

module.exports = { showCommandsInCategory };
