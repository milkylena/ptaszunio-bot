const { SlashCommandSubcommandBuilder, AttachmentBuilder } = require('discord.js');
const canvafy = require('canvafy');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { buildSupportRow } = require('../../utils/commandUi');

const DEFAULTS = {
    content: {
        result: '`{{userOne}} + {{userTwo}} = {{percent}}%`',
    },
    errors: {
        sameUser: 'Wybierz dwie różne osoby do shipu.',
        generic: 'Nie udało się wygenerować shipu.',
    },
};

function getAvatar(user) {
    return user.displayAvatarURL({ extension: 'png', size: 512 });
}

function createShipPercent(userOneId, userTwoId) {
    const sorted = [String(userOneId), String(userTwoId)].sort().join(':');
    let hash = 0;

    for (let i = 0; i < sorted.length; i += 1) {
        hash = (hash * 31 + sorted.charCodeAt(i)) % 101;
    }

    return hash;
}

module.exports = {
    data: new SlashCommandSubcommandBuilder()
        .setName('ship')
        .setDescription('Sprawdź poziom dopasowania dwóch osób.')
        .addUserOption((option) =>
            option
                .setName('osoba2')
                .setDescription('Druga osoba do shipu')
                .setRequired(true),
        )
        .addUserOption((option) =>
            option
                .setName('osoba1')
                .setDescription('Pierwsza osoba do shipu (domyślnie Ty)')
                .setRequired(false),
        ),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'ship', DEFAULTS);
        await interaction.deferReply();

        try {
            const userOne = interaction.options.getUser('osoba1') || interaction.user;
            const userTwo = interaction.options.getUser('osoba2', true);

            if (userOne.id === userTwo.id) {
                return interaction.editReply({
                    content: formatMessageTree(messages.errors.sameUser),
                    components: [],
                });
            }

            const percent = createShipPercent(userOne.id, userTwo.id);
            const shipBuffer = await new canvafy.Ship()
                .setAvatars(getAvatar(userOne), getAvatar(userTwo))
                .setBackground('color', '#0f172a')
                .setBorder('#38bdf8')
                .setOverlayOpacity(0.35)
                .setCustomNumber(percent)
                .build();

            const attachment = new AttachmentBuilder(shipBuffer, {
                name: `ship-${userOne.id}-${userTwo.id}.png`,
            });

            return interaction.editReply({
                content: formatMessageTree(messages.content.result, {
                    userOne: userOne.username,
                    userTwo: userTwo.username,
                    percent,
                }),
                files: [attachment],
                components: [buildSupportRow(bot)],
            });
        } catch (error) {
            console.error('Błąd podczas generowania komendy /ship:', error);
            return interaction.editReply({
                content: formatMessageTree(messages.errors.generic),
                components: [],
                files: [],
            });
        }
    },
};
