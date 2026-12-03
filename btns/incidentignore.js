const { EmbedBuilder } = require('discord.js');
const { appendLog } = require('../utils/gbanRateLimiter');

module.exports = {
    name: 'incidentignore',
    async run(interaction, bot, guildId, primaryUserId) {
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            return interaction.reply({ content: 'Nie znaleziono serwera docelowego.', flags: ['Ephemeral'] });
        }

        if (guild.ownerId !== interaction.user.id) {
            return interaction.reply({ content: 'Tę decyzję może podjąć wyłącznie właściciel serwera.', flags: ['Ephemeral'] });
        }

        await interaction.deferReply({ flags: ['Ephemeral'] });
        await interaction.editReply({ content: '⏳ Przetwarzanie żądania, proszę czekać...' });

        const embed = new EmbedBuilder()
            .setColor(bot.config.infoColor || '#3B82F6')
            .setTitle('Zgłoszenie pozostawione bez akcji')
            .setDescription(`Właściciel serwera zdecydował nie podejmować lokalnej blokady wobec użytkownika \`${primaryUserId}\`.`)
            .setTimestamp();

        await appendLog(
            bot,
            `Owner ${interaction.user.tag} (${interaction.user.id}) pozostawił bez akcji zgłoszenie dla ${primaryUserId} na ${guild.name} (${guild.id})`,
        );

        await interaction.editReply({ content: null, embeds: [embed] });
    },
};
