const path = require('path');

class CommandRegistry {
    constructor() {
        this.commands = new Map();
        this.categories = new Map();
        this.hiddenCategories = ['devtools', 'zarządzaj-reklamą', 'zarzadzaj-reklama'];
    }

    register(commandData, filePath, bot = null) {
        if (!commandData || !commandData.data) {
            if (bot && bot.logger) {
                bot.logger.error(`CommandRegistry: commandData lub commandData.data jest undefined - ${filePath}`);
            } else {
                console.error(`CommandRegistry: commandData lub commandData.data jest undefined - ${filePath}`);
            }
            return;
        }

        const category = this.getCategoryFromPath(filePath);
        
        const isHiddenCategory = this.hiddenCategories.includes(category.toLowerCase());
        
        const description = commandData.data.description || 'Brak opisu';
        const name = commandData.data.name || 'unknown';
        
        const commandInfo = {
            name: name,
            description: description,
            category: category,
            usage: commandData.usage || `/${name}`,
            examples: commandData.examples || [],
            permissions: commandData.permissions || [],
            cooldown: commandData.cooldown || 0,
            detailedDescription: commandData.detailedDescription || description,
            options: commandData.data.options || [],
            devOnly: commandData.devOnly || false,
            filePath: filePath,
            isHidden: isHiddenCategory || commandData.devOnly
        };

        if (bot && bot.logger) {
            bot.logger.debug(`CommandRegistry: Zarejestrowano /${name} (kategoria: ${category})`);
        }
        
        this.commands.set(name, commandInfo);
        
        if (!isHiddenCategory) {
            if (!this.categories.has(category)) {
                this.categories.set(category, []);
            }
            this.categories.get(category).push(commandInfo);
        }
    }

    getCategoryFromPath(filePath) {
        const parts = filePath.split(path.sep);
        const commandsIndex = parts.indexOf('commands');
        
        if (commandsIndex === -1) return 'Inne';
        
        if (parts.length === commandsIndex + 2) {
            return 'Inne';
        }
        
        const folderName = parts[commandsIndex + 1];
        
        if (this.hiddenCategories.includes(folderName.toLowerCase())) {
            return folderName;
        }
        
        return this.formatCategoryName(folderName);
    }

    formatCategoryName(name) {
        if (!name) return 'Inne';
        
        return name
            .split('-')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
    }

    getCommand(name) {
        return this.commands.get(name);
    }

    getCommandsByCategory(category) {
        return this.categories.get(category) || [];
    }

    getAllCommands() {
        return Array.from(this.commands.values()).filter(cmd => !cmd.isHidden);
    }

    getCategories() {
        return Array.from(this.categories.keys()).sort();
    }

    searchCommands(query) {
        const results = [];
        for (const [name, command] of this.commands) {
            if (!command.isHidden && 
                (name.toLowerCase().includes(query.toLowerCase()) || 
                 command.description.toLowerCase().includes(query.toLowerCase()) ||
                 (command.detailedDescription && command.detailedDescription.toLowerCase().includes(query.toLowerCase())))) {
                results.push(command);
            }
        }
        return results;
    }

    getUniqueCommandsForSelect(commands, max = 25) {
        const uniqueCommands = [];
        const usedValues = new Set();
        
        for (const cmd of commands) {
            if (uniqueCommands.length >= max) break;
            
            let value = cmd.name;
            let counter = 1;
            while (usedValues.has(value)) {
                value = `${cmd.name}_${counter}`;
                counter++;
            }
            
            usedValues.add(value);
            uniqueCommands.push({
                ...cmd,
                uniqueValue: value
            });
        }
        
        return uniqueCommands;
    }

    getAllCommandsDebug() {
        return Array.from(this.commands.values());
    }

    getStats() {
        return {
            totalCommands: this.commands.size,
            categories: this.categories.size,
            hiddenCommands: Array.from(this.commands.values()).filter(cmd => cmd.isHidden).length,
            categoriesList: Array.from(this.categories.keys())
        };
    }
}

module.exports = new CommandRegistry();
