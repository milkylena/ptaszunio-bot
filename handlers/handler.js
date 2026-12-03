const fs = require('fs');
const path = require('path');
const { AsciiTable3 } = require('ascii-table3');
const {
    SlashCommandBuilder,
    SlashCommandSubcommandGroupBuilder,
    SlashCommandSubcommandBuilder,
    InteractionContextType,
    ApplicationIntegrationType,
    ApplicationCommandType,
    PermissionFlagsBits,
} = require('discord.js');
const CommandRegistry = require('../utils/CommandRegistry');

function getCommandNamesFromJson(commands = []) {
    return new Set(
        commands
            .map((command) => String(command?.name || '').trim())
            .filter(Boolean),
    );
}

function pickApplicationCommandData(json) {
    if (!json || typeof json !== 'object') return null;

    const picked = {
        name: json.name,
        type: json.type,
    };

    const passthroughKeys = [
        'description',
        'options',
        'default_member_permissions',
        'dm_permission',
        'nsfw',
        'name_localizations',
        'description_localizations',
        'contexts',
        'integration_types',
    ];

    for (const key of passthroughKeys) {
        if (Object.prototype.hasOwnProperty.call(json, key)) {
            picked[key] = json[key];
        }
    }

    return picked;
}

async function syncCommandScope(target, commands, scopeLabel, bot) {
    const existing = await target.fetch().catch(() => null);
    const existingList = existing ? Array.from(existing.values()) : [];
    const existingNames = new Set(existingList.map((command) => command.name));
    const desiredNames = getCommandNamesFromJson(commands);
    const removedNames = existingList
        .filter((command) => command.type !== ApplicationCommandType.PrimaryEntryPoint)
        .map((command) => command.name)
        .filter((name) => !desiredNames.has(name));

    const entryPoints = existingList
        .filter((command) => command.type === ApplicationCommandType.PrimaryEntryPoint)
        .map((command) => pickApplicationCommandData(command.toJSON?.() || null))
        .filter(Boolean);

    const payload = entryPoints.length > 0 ? [...commands, ...entryPoints] : commands;

    await target.set(payload);

    if (removedNames.length > 0) {
        bot.logger.info(`Usunięto ${removedNames.length} nieaktualnych komend z ${scopeLabel}`, {
            commands: removedNames,
        });
    }
}

module.exports = async (bot, chalk) => {
    const usedcmds = {
        global: [],
        dev: [],
    };
    const dir = path.join(__dirname, '..', 'commands');
    const files = fs.readdirSync(dir);

    bot.commandsData = new Map();
    const registeredCommands = new Set();

    let loadedCommands = 0;
    let errors = 0;

    for await (const file1 of files) {
        if (file1.startsWith('--')) {
            continue;
        }

        let devOnly = false;
        let cont = false;
        const stats1 = fs.statSync(path.join(dir, file1));
        let commandBuilder;
        let commandModule;

        if (stats1.isDirectory()) {
            let _js, _raw;

            try {
                if (fs.existsSync(path.join(dir, file1, '_.js'))) {
                    _js = require(path.join(dir, file1, '_.js'));
                }
                if (fs.existsSync(path.join(dir, file1, '_.json'))) {
                    _raw = require(path.join(dir, file1, '_.json'));
                }
            } catch (error) {
                bot.logger.error(`Błąd _.* dla ${file1}: ${error.message}`);
                errors++;
                continue;
            }

            if (_js) {
                commandBuilder = _js.cmd;
                devOnly = _js.devOnly;
                commandModule = _js;
            } else {
                commandBuilder = new SlashCommandBuilder()
                    .setName(_raw?.name || file1)
                    .setDescription(_raw?.desc || `Commands for ${file1}`);

                if (_raw) {
                    if (_raw.desc_localizations) commandBuilder.setDescriptionLocalizations(_raw.desc_localizations);
                    if (_raw.name_localizations) commandBuilder.setNameLocalizations(_raw.name_localizations);
                    if (_raw.context) commandBuilder.setContexts(...(_raw.context.map?.((x) => InteractionContextType[x]) || [InteractionContextType[_raw.context]]));
                    if (_raw.nsfw) commandBuilder.setNSFW(_raw.nsfw);
                    if (_raw.integration_type) commandBuilder.setIntegrationTypes(...(_raw.integration_type.map?.((x) => ApplicationIntegrationType[x + 'Install']) || [ApplicationIntegrationType[_raw.integration_type + 'Install']]));
                    if (_raw.permissions) commandBuilder.setDefaultMemberPermissions(_raw.permissions.reduce?.((x, p) => BigInt(x) | PermissionFlagsBits[p], 0n) ?? _raw.permissions);
                    if (_raw.devOnly) {
                        if (!_raw?.permissions) commandBuilder.setDefaultMemberPermissions(8);
                        devOnly = true;
                    }
                }
            }

            const files2 = fs.readdirSync(path.join(dir, file1));

            for (let i = 0; i < files2.length; i++) {
                const file2 = files2[i];
                if (file2.startsWith('_.')) continue;
                const stats2 = fs.statSync(path.join(dir, file1, file2));
                let _sb;

                if (stats2.isDirectory()) {
                    _sb = new SlashCommandSubcommandGroupBuilder()
                        .setName(file2)
                        .setDescription(`Commands for ${file1}/${file2}`);

                    const files3 = fs.readdirSync(path.join(dir, file1, file2));
                    for (let i = 0; i < files3.length; i++) {
                        const file3 = files3[i];
                        const stats3 = fs.statSync(path.join(dir, file1, file2, file3));

                        if (stats3.isFile()) {
                            try {
                                const cmd = require(path.join(dir, file1, file2, file3));
                                if (cmd.data && cmd.run) {
                                    _sb.addSubcommand(cmd.data);

                                    const commandName = cmd.data.name;
                                    if (!registeredCommands.has(commandName)) {
                                        CommandRegistry.register(cmd, path.join(dir, file1, file2, file3)), bot;
                                        bot.commandsData.set(commandName, cmd);
                                        registeredCommands.add(commandName);
                                        loadedCommands++;
                                    }
                            } else {
                                bot.logger.error(`Nieprawidłowy moduł komendy: ${path.join(dir, file1, file2, file3)} (brak data lub run)`);
                                errors++;
                                cont = true;
                                continue;
                            }
                        } catch (error) {
                            bot.logger.error(`Błąd ładowania komendy ${path.join(dir, file1, file2, file3)}: ${error.message}`);
                            errors++;
                            cont = true;
                            continue;
                        }
                    } else {
                        bot.logger.error(`Nieobsługiwany wpis w komendach: ${path.join(dir, file1, file2, file3)}`);
                        errors++;
                        cont = true;
                        continue;
                    }
                    }
                    if (cont) continue;
                    commandBuilder.addSubcommandGroup(_sb);
                } else if (stats2.isFile()) {
                    try {
                        const cmd = require(path.join(dir, file1, file2));
                        if (cmd.data && cmd.run) {
                            if (cmd.data instanceof SlashCommandSubcommandBuilder) {
                                commandBuilder.addSubcommand(cmd.data);

                                const commandName = cmd.data.name;
                                if (!registeredCommands.has(commandName)) {
                                    CommandRegistry.register(cmd, path.join(dir, file1, file2));
                                    bot.commandsData.set(commandName, cmd);
                                    registeredCommands.add(commandName);
                                    loadedCommands++;
                                }
                            } else {
                                commandBuilder.addSubcommandGroup(cmd.data);
                            }
                        } else {
                            bot.logger.error(`Nieprawidłowy moduł komendy: ${path.join(dir, file1, file2)} (brak data lub run)`);
                            errors++;
                            cont = true;
                            continue;
                        }
                    } catch (error) {
                        bot.logger.error(`Błąd ładowania komendy ${path.join(dir, file1, file2)}: ${error.message}`);
                        errors++;
                        cont = true;
                        continue;
                    }
                } else {
                    bot.logger.error(`Nieobsługiwany wpis w komendach: ${path.join(dir, file1, file2)}`);
                    errors++;
                    cont = true;
                    continue;
                }
            }
        } else if (stats1.isFile()) {
            try {
                const cmd = require(path.join(dir, file1));
                if (cmd.data && cmd.run) {
                    commandBuilder = cmd.data;
                    devOnly = cmd.devOnly ?? false;
                    commandModule = cmd;

                    const commandName = cmd.data.name;
                    if (!registeredCommands.has(commandName)) {
                        CommandRegistry.register(cmd, path.join(dir, file1));
                        bot.commandsData.set(commandName, cmd);
                        registeredCommands.add(commandName);
                        loadedCommands++;
                    }
                } else {
                    bot.logger.error(`Nieprawidłowy moduł komendy: ${path.join(dir, file1)} (brak data lub run)`);
                    errors++;
                    cont = true;
                    continue;
                }
            } catch (error) {
                bot.logger.error(`Błąd ładowania komendy ${path.join(dir, file1)}: ${error.message}`);
                errors++;
                cont = true;
                continue;
            }
        } else {
            bot.logger.error(`Nieobsługiwany wpis w komendach: ${path.join(dir, file1)}`);
            errors++;
            cont = true;
            continue;
        }

        if (cont) continue;

        if (commandModule && commandBuilder && commandBuilder.name) {
            const mainCommandName = commandBuilder.name;
            if (!registeredCommands.has(mainCommandName)) {
                CommandRegistry.register(commandModule, path.join(dir, file1));
                bot.commandsData.set(mainCommandName, commandModule);
                registeredCommands.add(mainCommandName);
                loadedCommands++;
            }
        }

        usedcmds[devOnly ? 'dev' : 'global'].push(commandBuilder.toJSON());
    }

    try {
        bot.logger.debug(`Rejestracja ${usedcmds.global.length + usedcmds.dev.length} komend w Discord...`);
        await syncCommandScope(bot.application.commands, usedcmds.global, 'global scope', bot);
        if (bot.config.devGuildId) {
            const devGuild =
                bot.guilds.cache.get(bot.config.devGuildId) || (await bot.guilds.fetch(bot.config.devGuildId).catch(() => null));

            if (!devGuild) {
                bot.logger.warn(`Nie udało się pobrać dev guild ${bot.config.devGuildId} do synchronizacji komend developerskich`);
            } else {
                const devGuildCommands = devGuild.commands;
            await syncCommandScope(
                devGuildCommands,
                usedcmds.dev,
                `dev guild ${bot.config.devGuildId}`,
                bot,
            );
            }
        }

        bot.logger.success(`Załadowano ${usedcmds.global.length} komend globalnych i ${usedcmds.dev.length} developerskich`);

        bot.commandRegistry = CommandRegistry;
        global.Ptaszunio.commandRegistry = CommandRegistry;

        const stats = CommandRegistry.getStats();
        bot.logger.debug(`CommandRegistry: ${stats.totalCommands} komend, ${stats.totalFiles} plików`);

        if (errors > 0) {
            bot.logger.warn(`Napotkano ${errors} błędów podczas ładowania komend`);
        }

    } catch (error) {
        bot.logger.error('Błąd podczas rejestracji komend:', error);
    }
};
