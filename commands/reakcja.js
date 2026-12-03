const {
    SlashCommandBuilder,
    ApplicationIntegrationType,
    InteractionContextType,
    ContainerBuilder,
    TextDisplayBuilder,
    MediaGalleryBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SeparatorBuilder,
    SeparatorSpacingSize,
} = require('discord.js');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');
const EMOJI_NO = '<a:No:1376280947669864479>';
const EMOJI_YES = '<a:check_yes:1376280971141447882>';
const EMOJI_WARN = '<a:load:1378118923412574218>';
const EMOJI_INFO = '<:information:1378118904140005588>';
const EMOJI_MENTION = '<:mention:1486065115890585671>';

const REACTION_EMOJIS = {
    uczucia: ['💕', '💖', '💗', '💘', '💝', '💞', '💓', '💟', '🫶', '🥰', '😍', '😘', '❤️', '💌'],
    pozytywne: ['😊', '😄', '😁', '🥰', '🤩', '😇', '😎', '🌟', '✨', '🎉', '🤗', '😺', '🌈', '🌻'],
    zabawne: ['😜', '😋', '🤪', '😏', '😉', '🙃', '😹', '😂', '🤣', '😛', '🤭', '🥴', '😝', '🤡'],
    wsparcie: ['🤝', '👏', '💪', '🙌', '👍', '💯', '🏆', '🔥', '🌟', '🤍', '🫶', '💫', '🫡', '🫱'],
    smutek: ['😢', '😭', '😔', '💔', '😞', '😿', '😥', '🥺', '😩', '😫', '😣', '🫤', '😓', '🥀'],
    neutralne: ['😐', '🤷', '👋', '👀', '🤔', '😶', '🙄', '😌', '😑', '🫥', '🤨', '😴', '🫢', '😬'],
};

const REACTION_COMMENTS = {
    głaskanie: [
        'Jak miło! 🥺',
        'Ktoś potrzebuje głaskania! 💫',
        'Słodka chwila! ✨',
        'Czułe głaskanko! 💕',
        'To takie urocze! 🐾',
        'Każdy potrzebuje trochę czułości! 🌸',
    ],
    uścisk: [
        'Ciepły uścisk! 🤗',
        'Przytulamy się! 💕',
        'Najlepsze uczucie na świecie! 🌟',
        'Nie ma to jak dobry przytulas! 🧸',
        'Serducho rośnie od takich uścisków! 💞',
    ],
    pocałunek: [
        'Romantycznie! 💋',
        'Słodki pocałunek! 💕',
        'Miłość w powietrzu! 💘',
        'To było urocze! 😚',
        'Aww, jakie to słodkie! 😍',
    ],
    uśmiech: [
        'Uśmiech zarażający! 😊',
        'Pozytywna energia! ✨',
        'Dobry humor się rozprzestrzenia! 🌈',
        'Piękny uśmiech! 😁',
        'Tego właśnie potrzeba światu! 💛',
    ],
    taniec: [
        'Pora na imprezę! 🎉',
        'Taneczne szaleństwo! 💃',
        'Rytm w nogach! 🕺',
        'Ktoś tu ma groove! 🎶',
        'Niech muzyka trwa! 🎵',
    ],
    klaskanie: [
        'Brawo! Brawo! 👏',
        'Zasłużone uznanie! 🌟',
        'Fantastyczne! 🎊',
        'Pełne wsparcie! 💪',
        'To się nazywa dobra robota! 🏆',
    ],
    śmiech: [
        'Śmiech to zdrowie! 😂',
        'Dobry humor! 🤣',
        'Nie można się nie uśmiechnąć! 😄',
        'Co za beka! 😹',
        'Radość w czystej postaci! ✨',
    ],
    rumieniec: [
        'Ale słodko! 🥰',
        'Ktoś się zawstydził! 😳',
        'Rumieńce dodają uroku! 💖',
        'Czerwony jak róża! 🌹',
        'Nie ma się czego wstydzić! 💕',
    ],
    smutek: [
        'Ej, nie smuć się... 🥺',
        'Wszystko będzie dobrze 💫',
        'Każdy ma gorsze dni 💔',
        'Przytulas na poprawę nastroju 🤗',
        'Czasami trzeba się wypłakać 🌧️',
    ],
    płacz: [
        'Nie płacz, proszę 😢',
        'Chusteczka? 🧻',
        'Czasem łzy są potrzebne 💧',
        'Przyjaciele są tu dla Ciebie 💕',
        'Trzymaj się mocno 🤍',
    ],
    mrugnięcie: [
        'Oho, ktoś tu Puszcza oczko 😏',
        'Zalotne spojrzenie! 😉',
        'Tajemniczy uśmiech 😌',
        'To chyba znak! 👀',
        'Mrugnięcie szczęścia ✨',
    ],
    szturchnięcie: [
        'Hej! 😜',
        'Zaczepka! 👈',
        'Ktoś tu się droczy! 😏',
        'Zabawne szturchnięcie! 😂',
        'Mała prowokacja! 🤭',
    ],
    klaps: [
        'Oj! 😳',
        'Ktoś tu dostał klapsa! 👋',
        'Zabawne, ale z klasą 😅',
        'Uważaj, bo się odwdzięczy! 🤭',
        'Tylko dla odważnych! 🔥',
    ],
    machanie: [
        'Hejka! 👋',
        'Pomachał na przywitanie! 🌟',
        'Do zobaczenia! ✨',
        'Miły gest! 🤗',
        'To takie przyjazne! 💕',
    ],
    przytulanie: [
        'Najlepsze uczucie! 🧸',
        'Tak ciepło i miło! 💕',
        'Każdy potrzebuje przytulasa! 🥺',
        'Uścisk pełen miłości! 💞',
        'Idealny moment na przytulenie 🤍',
    ],
    przeprosiny: [
        'To było szczere! 💙',
        'Trzeba mieć odwagę, by przeprosić 💫',
        'Słowo „przepraszam” ma moc 💜',
        'Każdy popełnia błędy, ważne że żałuje 💧',
        'Szacunek za przeprosiny 🙏',
    ],
    spojrzenie: [
        'To spojrzenie mówi wszystko 👀',
        'Intensywnie! 😳',
        'Ktoś tu analizuje sytuację 👁️',
        'Tajemnicze spojrzenie... 🔮',
        'Nie sposób odwrócić wzroku 😶‍🌫️',
    ],
    lizanie: [
        'Haha, co za słodka scena! 😋',
        'Czy to... lizanie?! 😂',
        'Zabawne i urocze! 🐶',
        'Ktoś tu psoci! 🤪',
        'Uroczy chaos! 💕',
    ],
    nie: [
        'Stanowcze NIE! ✋',
        'Bez dyskusji 😤',
        'Trzeba mieć swoje zdanie 💪',
        'Zdecydowanie nie! 🚫',
        'Czasem trzeba odmówić ✨',
    ],
    tak: ['Oczywiście, że tak! ✅', 'Zgoda! 🙌', 'Pozytywne nastawienie! 🌞', 'Tak jest! 💪', 'Świetna decyzja! 💫'],
    kciuk: [
        'Świetna robota! 👍',
        'Zatwierdzone! ✅',
        'Pełne wsparcie! 💪',
        'Zgadzam się w 100%! 🌟',
        'To się chwali! 🏆',
    ],
    szczęście: [
        'Czysta radość! 🌈',
        'Uśmiech nie znika z twarzy! 😄',
        'Wszystko układa się idealnie! ✨',
        'Tyle pozytywnej energii! 🔆',
        'Promienieje szczęściem! ☀️',
    ],
    radość: [
        'Pełnia szczęścia! 🌸',
        'Świetny humor! 😄',
        'Radość aż się wylewa! 💕',
        'Niech ta chwila trwa! 🌟',
        'To się nazywa pozytywny vibe! ✨',
    ],
    default: [
        'Wspaniała reakcja! ✨',
        'Piękny gest! 💫',
        'Urocze! 🥰',
        'Świetna interakcja! 💕',
        'Zawsze miło to zobaczyć! 🌈',
    ],
};

const DEFAULTS = {
    reactions: {
        głaskanie: { title: 'Głaskanie!', description: 'głaszcze' },
        uścisk: { title: 'Uścisk!', description: 'przytula' },
        pocałunek: { title: 'Pocałunek!', description: 'całuje' },
        uśmiech: { title: 'Uśmiech!', description: 'uśmiecha się' },
        smutek: { title: 'Smutek!', description: 'jest smutny/a' },
        płacz: { title: 'Płacz!', description: 'płacze' },
        śmiech: { title: 'Śmiech!', description: 'śmieje się' },
        mrugnięcie: { title: 'Puszczenie oczka!!', description: 'Puszcza oczko' },
        rumieniec: { title: 'Rumieniec!', description: 'rumieni się' },
        klaskanie: { title: 'Brawa!', description: 'bije brawo' },
        taniec: { title: 'Taniec!', description: 'tańczy' },
        szczęście: { title: 'Szczęście!', description: 'jest szczęśliwy/a' },
        miłość: { title: 'Miłość!', description: 'okazuje miłość' },
        nie: { title: 'Nie!', description: 'mówi nie' },
        tak: { title: 'Tak!', description: 'mówi tak' },
        wzruszenie: { title: 'Wzruszenie Ramion!', description: 'wzrusza ramionami' },
        machanie: { title: 'Machanie!', description: 'macha' },
        szturchnięcie: { title: 'Szturchnięcie!', description: 'szturcha' },
        klaps: { title: 'Klaps!', description: 'daje klapsa' },
        przytulanie: { title: 'Przytulanie!', description: 'przytula' },
        lizanie: { title: 'Lizanie!', description: 'liże' },
        przeprosiny: { title: 'Przeprosiny!', description: 'przeprasza' },
        spojrzenie: { title: 'Intensywne Spojrzenie!', description: 'patrzy intensywnie' },
        kciuk: { title: 'Kciuk w Górę!', description: 'daje kciuk w górę' },
        radość: { title: 'Radość!', description: 'cieszy się' },
    },
    container: {
        title: '## {{mentionEmoji}} {{reactionTitle}}',
        selfAction: '**<@{{userId}}>** {{reactionDescription}}!',
        targetAction: '**<@{{actorId}}>** {{reactionDescription}} **<@{{targetId}}>**!',
    },
    errors: {
        unknownSubcommand: 'Nieznana podkomenda: {{subcommand}}',
        title: '## {{emojiNo}} Błąd podczas wykonywania',
        body:
            '<:topggDotPurple:1381737706878537858> **Szczegóły:** {{errorMessage}}\n' +
            '<:topggDotPurple:1381737706878537858> **Czas:** <t:{{timestamp}}:R>\n' +
            '<:topggDotPurple:1381737706878537858> **Rada:** Spróbuj ponownie za chwilę!',
        fallbackImage: 'https://media.tenor.com/wpSo-8CrXqUAAAAC/pikachu-sad.gif',
    },
};

module.exports = {
    usage: '/reakcja <subkomenda> [użytkownik]',
    examples: ['/reakcja głaskanie @Ptaszunio', '/reakcja uścisk @Ktoś'],
    detailedDescription: 'Pozwala wybrać reakcję i wyrazić emocje wobec innych użytkowników.',
    data: new SlashCommandBuilder()
        .setName('reakcja')
        .setDescription('Wybierz reakcję, by wyrazić emocje!')
        .setContexts(InteractionContextType.Guild, InteractionContextType.PrivateChannel)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall)
        .addSubcommand((subcommand) =>
            subcommand
                .setName('głaskanie')
                .setDescription('Pogłaszcz kogoś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('uścisk')
                .setDescription('Przytul kogoś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('pocałunek')
                .setDescription('Pocałuj kogoś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('uśmiech')
                .setDescription('Uśmiechnij się!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('smutek')
                .setDescription('Bądź smutny!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('płacz')
                .setDescription('Płacz!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('śmiech')
                .setDescription('Śmiej się!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('mrugnięcie')
                .setDescription('Mrugnij!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('rumieniec')
                .setDescription('Zaróżów się!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('klaskanie')
                .setDescription('Bij brawo!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('taniec')
                .setDescription('Tańcz!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('szczęście')
                .setDescription('Bądź szczęśliwy!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('miłość')
                .setDescription('Okaż miłość!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('nie')
                .setDescription('Powiedz nie!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('tak')
                .setDescription('Powiedz tak!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('wzruszenie')
                .setDescription('Wzruszenie ramion!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('machanie')
                .setDescription('Pomachaj!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('szturchnięcie')
                .setDescription('Szturchnij kogoś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('klaps')
                .setDescription('Daj klapsa!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('przytulanie')
                .setDescription('Przytul się!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('lizanie')
                .setDescription('Poliz kogoś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('przeprosiny')
                .setDescription('Przeproś!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('spojrzenie')
                .setDescription('Patrz intensywnie!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('kciuk')
                .setDescription('Daj kciuk w górę!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        )
        .addSubcommand((subcommand) =>
            subcommand
                .setName('radość')
                .setDescription('Ciesz się!')
                .addUserOption((option) =>
                    option.setName('użytkownik').setDescription('Wskaż osobę, do której kierujesz reakcję.'),
                ),
        ),
    devOnly: false,
    userInstall: true,
    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'reakcja', DEFAULTS);
        let subcommand;
        try {
            subcommand = interaction.options.getSubcommand();
            await interaction.deferReply();

            const targetUser = interaction.options.getUser('użytkownik') || interaction.user;

            const reactionMap = {
                głaskanie: {
                    title: messages.reactions.głaskanie.title,
                    description: messages.reactions.głaskanie.description,
                    apiReaction: 'pat',
                    color: '#FF69B4',
                    category: 'uczucia',
                    intensity: 'delikatne',
                },
                uścisk: {
                    title: messages.reactions.uścisk.title,
                    description: messages.reactions.uścisk.description,
                    apiReaction: 'hug',
                    color: '#FFB6C1',
                    category: 'uczucia',
                    intensity: 'ciepłe',
                },
                pocałunek: {
                    title: messages.reactions.pocałunek.title,
                    description: messages.reactions.pocałunek.description,
                    apiReaction: 'kiss',
                    color: '#FF1493',
                    category: 'uczucia',
                    intensity: 'romantyczne',
                },
                uśmiech: {
                    title: messages.reactions.uśmiech.title,
                    description: messages.reactions.uśmiech.description,
                    apiReaction: 'smile',
                    color: '#FFD700',
                    category: 'pozytywne',
                    intensity: 'pogodne',
                },
                smutek: {
                    title: messages.reactions.smutek.title,
                    description: messages.reactions.smutek.description,
                    apiReaction: 'sad',
                    color: '#4682B4',
                    category: 'smutek',
                    intensity: 'melancholijne',
                },
                płacz: {
                    title: messages.reactions.płacz.title,
                    description: messages.reactions.płacz.description,
                    apiReaction: 'cry',
                    color: '#6495ED',
                    category: 'smutek',
                    intensity: 'emocjonalne',
                },
                śmiech: {
                    title: messages.reactions.śmiech.title,
                    description: messages.reactions.śmiech.description,
                    apiReaction: 'laugh',
                    color: '#32CD32',
                    category: 'pozytywne',
                    intensity: 'radosne',
                },
                mrugnięcie: {
                    title: messages.reactions.mrugnięcie.title,
                    description: messages.reactions.mrugnięcie.description,
                    apiReaction: 'wink',
                    color: '#FF6347',
                    category: 'zabawne',
                    intensity: 'zalotne',
                },
                rumieniec: {
                    title: messages.reactions.rumieniec.title,
                    description: messages.reactions.rumieniec.description,
                    apiReaction: 'blush',
                    color: '#FFA07A',
                    category: 'uczucia',
                    intensity: 'nieśmiałe',
                },
                klaskanie: {
                    title: messages.reactions.klaskanie.title,
                    description: messages.reactions.klaskanie.description,
                    apiReaction: 'clap',
                    color: '#FF8C00',
                    category: 'wsparcie',
                    intensity: 'entuzjastyczne',
                },
                taniec: {
                    title: messages.reactions.taniec.title,
                    description: messages.reactions.taniec.description,
                    apiReaction: 'dance',
                    color: '#9370DB',
                    category: 'pozytywne',
                    intensity: 'energiczne',
                },
                szczęście: {
                    title: messages.reactions.szczęście.title,
                    description: messages.reactions.szczęście.description,
                    apiReaction: 'happy',
                    color: '#FFA500',
                    category: 'pozytywne',
                    intensity: 'promienne',
                },
                miłość: {
                    title: messages.reactions.miłość.title,
                    description: messages.reactions.miłość.description,
                    apiReaction: 'love',
                    color: '#DC143C',
                    category: 'uczucia',
                    intensity: 'namiętne',
                },
                nie: {
                    title: messages.reactions.nie.title,
                    description: messages.reactions.nie.description,
                    apiReaction: 'no',
                    color: '#CD5C5C',
                    category: 'neutralne',
                    intensity: 'zdecydowane',
                },
                tak: {
                    title: messages.reactions.tak.title,
                    description: messages.reactions.tak.description,
                    apiReaction: 'yes',
                    color: '#228B22',
                    category: 'pozytywne',
                    intensity: 'potwierdzające',
                },
                wzruszenie: {
                    title: messages.reactions.wzruszenie.title,
                    description: messages.reactions.wzruszenie.description,
                    apiReaction: 'shrug',
                    color: '#A9A9A9',
                    category: 'neutralne',
                    intensity: 'obojętne',
                },
                machanie: {
                    title: messages.reactions.machanie.title,
                    description: messages.reactions.machanie.description,
                    apiReaction: 'wave',
                    color: '#87CEEB',
                    category: 'neutralne',
                    intensity: 'przyjazne',
                },
                szturchnięcie: {
                    title: messages.reactions.szturchnięcie.title,
                    description: messages.reactions.szturchnięcie.description,
                    apiReaction: 'poke',
                    color: '#DAA520',
                    category: 'zabawne',
                    intensity: 'zaczepne',
                },
                klaps: {
                    title: messages.reactions.klaps.title,
                    description: messages.reactions.klaps.description,
                    apiReaction: 'slap',
                    color: '#B22222',
                    category: 'zabawne',
                    intensity: 'figlarne',
                },
                przytulanie: {
                    title: messages.reactions.przytulanie.title,
                    description: messages.reactions.przytulanie.description,
                    apiReaction: 'cuddle',
                    color: '#DDA0DD',
                    category: 'uczucia',
                    intensity: 'przytulne',
                },
                lizanie: {
                    title: messages.reactions.lizanie.title,
                    description: messages.reactions.lizanie.description,
                    apiReaction: 'lick',
                    color: '#FF69B4',
                    category: 'zabawne',
                    intensity: 'głupkowate',
                },
                przeprosiny: {
                    title: messages.reactions.przeprosiny.title,
                    description: messages.reactions.przeprosiny.description,
                    apiReaction: 'sorry',
                    color: '#6A5ACD',
                    category: 'neutralne',
                    intensity: 'przepraszające',
                },
                spojrzenie: {
                    title: messages.reactions.spojrzenie.title,
                    description: messages.reactions.spojrzenie.description,
                    apiReaction: 'stare',
                    color: '#800080',
                    category: 'neutralne',
                    intensity: 'intensywne',
                },
                kciuk: {
                    title: messages.reactions.kciuk.title,
                    description: messages.reactions.kciuk.description,
                    apiReaction: 'thumbsup',
                    color: '#32CD32',
                    category: 'wsparcie',
                    intensity: 'zatwierdzające',
                },
                radość: {
                    title: messages.reactions.radość.title,
                    description: messages.reactions.radość.description,
                    apiReaction: 'yay',
                    color: '#FF69B4',
                    category: 'pozytywne',
                    intensity: 'ekstatyczne',
                },
            };

            if (!reactionMap[subcommand]) {
                throw new Error(formatMessageTree(messages.errors.unknownSubcommand, { subcommand }));
            }

            const reaction = reactionMap[subcommand];

            const getRandomItem = (array) => array[Math.floor(Math.random() * array.length)];
            const getRandomEmoji = (category) => getRandomItem(REACTION_EMOJIS[category] || REACTION_EMOJIS.neutral);
            const getRandomComment = (reactionName) =>
                getRandomItem(REACTION_COMMENTS[reactionName] || REACTION_COMMENTS.default);

            const parseColor = (colorHex) => {
                try {
                    const cleanHex = colorHex.replace(/^#/, '');
                    const parsed = parseInt(cleanHex, 16);
                    return isNaN(parsed) ? 0x9048ac : parsed;
                } catch (error) {
                    bot.logger.warn(`[Reakcja] Błąd parsowania koloru ${colorHex}, używam domyślnego`);
                    return 0x9048ac;
                }
            };

            let gifUrl = 'https://media.tenor.com/YyMXkjy-dDsAAAAC/anime-happy.gif';

            try {
                const response = await fetch(`https://api.otakugifs.xyz/gif?reaction=${reaction.apiReaction}`);
                if (response.ok) {
                    const data = await response.json();
                    if (data && data.url) {
                        gifUrl = data.url;
                    }
                }
            } catch (apiError) {
                bot.logger.warn(`[Reakcja] API problem, using fallback GIF: ${apiError.message}`);
            }

            const mainContainer = new ContainerBuilder()
                .setAccentColor(parseColor(bot.config.mainColor || '#9048ac'))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        targetUser.id === interaction.user.id
                            ? formatMessageTree(messages.container.selfAction, {
                                mentionEmoji: EMOJI_MENTION,
                                userId: interaction.user.id,
                                reactionDescription: reaction.description,
                            })
                            : formatMessageTree(messages.container.targetAction, {
                                mentionEmoji: EMOJI_MENTION,
                                actorId: interaction.user.id,
                                reactionDescription: reaction.description,
                                targetId: targetUser.id,
                            }),
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
                .addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(gifUrl)));

            await interaction.editReply({
                flags: ['IsComponentsV2'],
                components: [mainContainer],
            });
        } catch (err) {
            bot.logger.error(`[Reakcja] Błąd w komendzie ${subcommand || 'nieznanej'}:`, {
                message: err.message,
                stack: err.stack,
            });

            const errorContainer = new ContainerBuilder()
                .setAccentColor(parseColor(bot.config.errorColor || '#ff000d'))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.errors.title, { emojiNo: EMOJI_NO }),
                    ),
                )
                .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        formatMessageTree(messages.errors.body, {
                            errorMessage: `${err.message.substring(0, 100)}${err.message.length > 100 ? '...' : ''}`,
                            timestamp: Math.floor(Date.now() / 1000),
                        }),
                    ),
                )
                .addMediaGalleryComponents((gallery) =>
                    gallery.addItems((item) =>
                        item.setURL(
                            bot.config.embedImage || messages.errors.fallbackImage,
                        ),
                    ),
                );

            if (interaction.deferred) {
                await interaction.editReply({
                    flags: ['IsComponentsV2'],
                    components: [errorContainer],
                    ephemeral: true,
                });
            } else {
                await interaction.reply({ flags: ['IsComponentsV2'], components: [errorContainer], ephemeral: true });
            }
        }
    },
};
