const {
    MessageFlags,
    PermissionFlagsBits,
    PollLayoutType,
    SlashCommandSubcommandBuilder,
} = require('discord.js');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');

const DEFAULTS = {
    status: {
        creating: '## Tworzenie ankiety\n> {{emoji.warn}} **・** `Przygotowuję oficjalną ankietę Discorda...`',
        created:
            '## Ankieta utworzona\n> {{emoji.yes}} **・** `Oficjalna ankieta Discorda została wysłana na ten kanał.`',
    },
    errors: {
        noPermission:
            '## Brak uprawnień\n> {{emoji.no}} **・** `Nie masz uprawnienia do wysyłania ankiet Discorda.`',
        minOptions:
            '## Błąd ankiety\n> {{emoji.no}} **・** `Ankieta musi mieć co najmniej 2 odpowiedzi.`',
        maxOptions:
            '## Błąd ankiety\n> {{emoji.no}} **・** `Maksymalnie możesz ustawić 5 odpowiedzi.`',
        invalidChannel:
            '## Błąd ankiety\n> {{emoji.no}} **・** `Na tym kanale nie mogę wysłać oficjalnej ankiety.`',
        createFailed:
            '## Wystąpił błąd\n> {{emoji.no}} **・** `Nie udało się utworzyć oficjalnej ankiety Discorda.`',
    },
};

function getPollMessages(bot) {
    return getCommandMessages(bot, 'ankieta', DEFAULTS);
}

function collectAnswers(interaction) {
    const answers = [];

    for (let index = 1; index <= 5; index += 1) {
        const text = interaction.options.getString(`odpowiedz_${index}`);
        const emoji = interaction.options.getString(`emoji_${index}`);

        if (!text) continue;

        answers.push({
            text,
            emoji: emoji || undefined,
        });
    }

    return answers;
}

module.exports = {
    usage:
        '/ankieta pytanie:"Jaką funkcję dodać?" odpowiedz_1:"System leveli" odpowiedz_2:"Nowe logi" wielokrotny_wybor:false czas_godziny:24',
    examples: [
        '/ankieta pytanie:"Jaki event robimy?" odpowiedz_1:"Quiz" odpowiedz_2:"Konkurs graficzny" odpowiedz_3:"Mam talent"',
        '/ankieta pytanie:"Co poprawić?" odpowiedz_1:"Dashboard" odpowiedz_2:"Komendy" odpowiedz_3:"Wiadomości" wielokrotny_wybor:true czas_godziny:12',
    ],
    detailedDescription:
        'Tworzy oficjalną ankietę Discorda z natywnym widokiem, licznikami głosów i obsługą wielokrotnego wyboru.',
    data: new SlashCommandSubcommandBuilder()
        .setName('ankieta')
        .setDescription('Utwórz oficjalną ankietę Discorda')
        .addStringOption((option) =>
            option
                .setName('pytanie')
                .setDescription('Treść pytania ankiety')
                .setRequired(true)
                .setMaxLength(300),
        )
        .addStringOption((option) =>
            option
                .setName('odpowiedz_1')
                .setDescription('Pierwsza odpowiedź')
                .setRequired(true)
                .setMaxLength(55),
        )
        .addStringOption((option) =>
            option
                .setName('odpowiedz_2')
                .setDescription('Druga odpowiedź')
                .setRequired(true)
                .setMaxLength(55),
        )
        .addStringOption((option) =>
            option
                .setName('odpowiedz_3')
                .setDescription('Trzecia odpowiedź')
                .setRequired(false)
                .setMaxLength(55),
        )
        .addStringOption((option) =>
            option
                .setName('odpowiedz_4')
                .setDescription('Czwarta odpowiedź')
                .setRequired(false)
                .setMaxLength(55),
        )
        .addStringOption((option) =>
            option
                .setName('odpowiedz_5')
                .setDescription('Piąta odpowiedź')
                .setRequired(false)
                .setMaxLength(55),
        )
        .addBooleanOption((option) =>
            option
                .setName('wielokrotny_wybor')
                .setDescription('Czy użytkownicy mają móc zaznaczyć więcej niż jedną odpowiedź?')
                .setRequired(false),
        )
        .addIntegerOption((option) =>
            option
                .setName('czas_godziny')
                .setDescription('Czas trwania ankiety w godzinach (1-168, domyślnie 24)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(168),
        )
        .addStringOption((option) =>
            option
                .setName('emoji_1')
                .setDescription('Emoji dla pierwszej odpowiedzi')
                .setRequired(false)
                .setMaxLength(100),
        )
        .addStringOption((option) =>
            option
                .setName('emoji_2')
                .setDescription('Emoji dla drugiej odpowiedzi')
                .setRequired(false)
                .setMaxLength(100),
        )
        .addStringOption((option) =>
            option
                .setName('emoji_3')
                .setDescription('Emoji dla trzeciej odpowiedzi')
                .setRequired(false)
                .setMaxLength(100),
        )
        .addStringOption((option) =>
            option
                .setName('emoji_4')
                .setDescription('Emoji dla czwartej odpowiedzi')
                .setRequired(false)
                .setMaxLength(100),
        )
        .addStringOption((option) =>
            option
                .setName('emoji_5')
                .setDescription('Emoji dla piątej odpowiedzi')
                .setRequired(false)
                .setMaxLength(100),
        ),

    async run(interaction, bot) {
        const messages = getPollMessages(bot);

        if (!interaction.memberPermissions?.has(PermissionFlagsBits.SendPolls)) {
            return interaction.reply({
                content: formatMessageTree(messages.errors.noPermission),
                flags: [MessageFlags.Ephemeral],
            });
        }

        const channel = interaction.channel;
        if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
            return interaction.reply({
                content: formatMessageTree(messages.errors.invalidChannel),
                flags: [MessageFlags.Ephemeral],
            });
        }

        const answers = collectAnswers(interaction);
        if (answers.length < 2) {
            return interaction.reply({
                content: formatMessageTree(messages.errors.minOptions),
                flags: [MessageFlags.Ephemeral],
            });
        }

        if (answers.length > 5) {
            return interaction.reply({
                content: formatMessageTree(messages.errors.maxOptions),
                flags: [MessageFlags.Ephemeral],
            });
        }

        const question = interaction.options.getString('pytanie', true);
        const allowMultiselect = interaction.options.getBoolean('wielokrotny_wybor') ?? false;
        const duration = interaction.options.getInteger('czas_godziny') ?? 24;

        await interaction.reply({
            content: formatMessageTree(messages.status.creating),
            flags: [MessageFlags.Ephemeral],
        });

        try {
            await channel.send({
                poll: {
                    question: { text: question },
                    answers,
                    duration,
                    allowMultiselect,
                    layoutType: PollLayoutType.Default,
                },
            });

            await interaction.editReply({
                content: formatMessageTree(messages.status.created),
            });
        } catch (error) {
            bot.logger?.error?.('Błąd tworzenia oficjalnej ankiety Discorda:', error);

            await interaction.editReply({
                content: formatMessageTree(messages.errors.createFailed),
            });
        }
    },
};
