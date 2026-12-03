const djs = require('discord.js');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const DEFAULTS = {
    embeds: {
        noPermissionsTitle: '❌ Brak Uprawnień',
        noPermissionsDescription: '**Nie masz uprawnień do użycia tej komendy!**',
    },
    modal: {
        title: 'Eval - Wykonaj kod JavaScript',
        label: 'Kod JavaScript do wykonania',
    },
};

module.exports = {
    data: new djs.SlashCommandSubcommandBuilder()
        .setName("eval")
        .setDescription("Wykonaj kod JavaScript (tylko dla deweloperów)."),
    
    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'devtools-eval', DEFAULTS);
        if (!bot.config.owners?.includes(interaction.user.id)) {
            const embed = new djs.EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setTitle(formatMessageTree(messages.embeds.noPermissionsTitle))
                .setDescription(formatMessageTree(messages.embeds.noPermissionsDescription));
            return interaction.reply({ embeds: [embed], ephemeral: true });
        }

        const modal = new djs.ModalBuilder()
            .setCustomId('eval_modal')
            .setTitle(formatMessageTree(messages.modal.title))
            .addComponents(
                new djs.ActionRowBuilder().addComponents(
                    new djs.TextInputBuilder()
                        .setCustomId("eval_code")
                        .setLabel(formatMessageTree(messages.modal.label))
                        .setStyle(djs.TextInputStyle.Paragraph)
                        .setRequired(true)
                        .setMaxLength(4000)
                )
            );
        
        await interaction.showModal(modal);
    }
};
