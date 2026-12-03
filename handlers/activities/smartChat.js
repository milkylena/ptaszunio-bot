const BaseActivityHandler = require('./base');

const CHAT_MESSAGE_CATEGORIES = {
    general: [
        "👋 Hej, ktoś tu jest?",
        "❓ Szybkie pytanie: ile to 2 + 2?",
        "💬 Co słychać w społeczności?",
        "🌟 Podzielcie się swoimi pomysłami!",
        "🎯 Jakie są wasze cele na dziś?",
        "🏃‍♂️ Jak spędzacie wolny czas?",
        "🍕 Pizza czy kebab?",
        "💡 Masz jakiś lifehack do podzielenia się?",
        "🌍 Które miejsce na świecie chcielibyście odwiedzić?",
        "🍀 Co dziś sprawiło wam radość?",
        "📝 Macie jakieś plany na weekend?",
        "💬 Ulubiony cytat?",
        "🌱 Macie jakieś rośliny w domu?",
        "💻 Jakie narzędzia programistyczne polecacie?",
        "🌟 Kto chce podzielić się osiągnięciem?",
        "🛒 Co ostatnio kupiliście?",
        "💡 Macie jakieś pomysły na nowe projekty?",
        "🍰 Ulubiony deser?",
        "🏞️ Ulubione miejsce do spacerów?",
        "💬 Jakie są wasze hobby?",
        "📖 Ulubiona książka dzieciństwa?",
        "💡 Ciekawy fakt dnia?",
        "🛒 Najlepsza rzecz, którą ostatnio kupiliście?",
        "💡 Nowy trik, który odkryliście?",
        "📝 Co dziś zapisaliście w notatniku?",
        "💬 Najlepsza rada, którą dostaliście?"
    ],
    morning: [
        "🌅 Dzień dobry! Jak się dziś czujecie?",
        "☕ Kawa czy herbata na dobry początek dnia?",
        "🌞 Co planujecie na dzisiejszy dzień?",
        "🍳 Co na śniadanie?",
        "🏃‍♂️ Czy ktoś już był na spacerze?",
        "📅 Jakie zadania na dziś?"
    ],
    evening: [
        "🌙 Dobry wieczór! Jak minął dzień?",
        "🍿 Co oglądacie dziś wieczorem?",
        "🛏️ Czas na relaks?",
        "📖 Czytacie coś przed snem?",
        "🎵 Jaka muzyka na wieczór?",
        "💭 Co dziś się wydarzyło wartego uwagi?"
    ],
    fun: [
        "🎮 W co dziś gracie?",
        "🧩 Kto lubi łamigłówki?",
        "🎨 Czy ktoś maluje lub rysuje?",
        "🎤 Kto lubi karaoke?",
        "🎲 Kto gra w planszówki?",
        "🎶 Jaki jest wasz ulubiony utwór na poprawę humoru?",
        "📖 Macie jakieś ulubione komiksy?",
        "🎮 Kto lubi gry indie?",
        "🖌️ Kto lubi rysować cyfrowo?",
        "🎮 Ulubiona konsola?",
        "🎶 Kto lubi koncerty na żywo?",
        "🕹️ W co gracie w wolnym czasie?",
        "🎵 Kto śpiewa pod prysznicem?",
        "🎮 Najbardziej oczekiwana premiera gry?",
        "🛠️ Projekt DIY, który robicie teraz?",
        "🎬 Film, który zawsze możecie oglądać?"
    ],
    creative: [
        "📸 Czy ktoś robi zdjęcia?",
        "🎨 Ulubiony styl malarski?",
        "🖌️ Ulubiona technika malarska?",
        "🎨 Ulubiony artysta?",
        "🖌️ Kto lubi tworzyć grafikę komputerową?",
        "🎬 Ulubiony film wszech czasów?",
        "🎬 Macie ulubiony gatunek filmowy?",
        "🎬 Macie ulubionego reżysera?",
        "🍿 Ostatni film, który was wzruszył?",
        "🎬 Film, który chcecie obejrzeć w tym miesiącu?"
    ],
    tech: [
        "🖥️ Jakie nowe technologie śledzicie?",
        "🕹️ Kto gra w gry retro?",
        "🌌 Kto lubi astronomię?",
        "💻 Jakie narzędzia programistyczne polecacie?",
        "🎮 Najlepsza gra w historii?",
        "💡 Ciekawa aplikacja, którą ostatnio odkryliście?",
        "🎵 Jakiej muzyki słuchacie w pracy?"
    ],
    personal: [
        "📖 Co ostatnio czytaliście?",
        "📺 Co ostatnio oglądaliście?",
        "🎵 Jaka muzyka was kręci?",
        "🏋️‍♂️ Jak dbacie o formę?",
        "🏋️‍♀️ Jakie macie ulubione ćwiczenia?",
        "🛠️ Co ostatnio naprawialiście w domu?",
        "🌍 Jakie kraje chcielibyście odwiedzić?",
        "🎵 Jaki jest wasz ulubiony gatunek muzyczny?",
        "📚 Jaką książkę polecacie?",
        "🎵 Ulubiony zespół muzyczny?",
        "📚 Macie jakieś ebooki do polecenia?",
        "🎨 Kto lubi sztukę nowoczesną?",
        "🏞️ Najpiękniejsze miejsce, które odwiedziliście?",
        "🎶 Ulubiony instrument muzyczny?",
        "📖 Czytacie czasopisma?",
        "🍕 Najlepsza pizza w waszym mieście?",
        "📚 Macie ulubione serie książek?",
        "🌱 Jakie rośliny polecacie do pokoju?",
        "📝 Macie jakieś cele tygodniowe?",
        "🎮 Ulubiona gra wieloosobowa?",
        "🍰 Najlepszy deser, jaki jedliście?",
        "🧘 Ulubiona forma relaksu?",
        "🎤 Kto lubi śpiewać?",
        "📖 Macie ulubionego autora?",
        "🌟 Co ostatnio osiągnęliście?",
        "🎵 Jaka piosenka wam ostatnio nie wychodzi z głowy?",
        "🏋️‍♂️ Ulubione ćwiczenie na siłowni?",
        "🌍 Kraj, który chcecie odwiedzić w przyszłym roku?",
        "🎮 Jakie gry planujecie zagrać w tym tygodniu?"
    ],
    challenges: [
        "🧘‍♂️ Jak się relaksujecie po pracy?",
        "🍿 Co ostatnio oglądaliście na Netflixie?",
        "🎬 Co ostatnio oglądaliście w kinie?",
        "🛠️ Co naprawialiście ostatnio?",
        "📖 Macie jakieś audiobooki do polecenia?"
    ]
};

const REACTION_EMOJIS = ['👍', '❤️', '😂', '🤔', '👀', '🔥'];

class SmartChatHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.minSilenceDuration = 3 * 60 * 60 * 1000;
        this.maxSilenceDuration = 8 * 60 * 60 * 1000;
        this.cooldownAfterMessage = 1 * 60 * 60 * 1000;
        this.engagementThreshold = 1;
        this.messageHistorySize = 5;
        this.checkInterval = setInterval(() => this.checkInactiveChannels(), 10 * 60 * 1000);
        this.sentMessages = new Map();
    }

    async handleMessage(message, activityData) {
        try {
            await this.db.prepare(`
                INSERT INTO chat_activity_cooldown (channelId, lastActivity)
                VALUES (?, NOW())
                ON DUPLICATE KEY UPDATE lastActivity = NOW()
            `).run(message.channel.id);
        } catch (error) {
            await this.log('error', `Błąd przy aktualizacji aktywności: ${error.message}`);
        }
        return false;
    }

    async checkInactiveChannels() {
        try {
            const smartChatChannels = await this.db.prepare(`
                SELECT * FROM activity_channels WHERE activityType = 'smart_chat'
            `).all();

            for (const channelData of smartChatChannels) {
                try {
                    const channel = await this.bot.channels.fetch(channelData.channelId);
                    if (!channel || !channel.isTextBased()) continue;

                    const cooldownData = await this.db.prepare(`
                        SELECT cooldownUntil FROM chat_activity_cooldown WHERE channelId = ?
                    `).get(channelData.channelId);

                    if (cooldownData?.cooldownUntil && new Date(cooldownData.cooldownUntil) > new Date()) {
                        continue;
                    }

                    const silenceData = await this.analyzeSilence(channel);
                    if (!silenceData || silenceData.silenceDuration < this.minSilenceDuration) {
                        continue;
                    }

                    if (silenceData.silenceDuration > this.maxSilenceDuration) {
                        continue;
                    }

                    const recentEngagement = await this.checkRecentEngagement(channel);
                    if (recentEngagement < this.engagementThreshold) {
                        continue;
                    }

                    const message = await this.selectSmartMessage(channel, channelData, silenceData);
                    if (!message) continue;

                    const sentMessage = await channel.send(message);

                    const numReactions = Math.floor(Math.random() * 3) + 1;
                    const shuffledEmojis = [...REACTION_EMOJIS].sort(() => Math.random() - 0.5);
                    for (let i = 0; i < numReactions; i++) {
                        try {
                            await sentMessage.react(shuffledEmojis[i]);
                        } catch (e) {
                        }
                    }

                    await this.db.prepare(`
                        INSERT INTO chat_activity_cooldown (channelId, lastActivity, cooldownUntil)
                        VALUES (?, NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR))
                        ON DUPLICATE KEY UPDATE cooldownUntil = DATE_ADD(NOW(), INTERVAL 1 HOUR)
                    `).run(channelData.channelId);

                    this.sentMessages.set(channelData.channelId, {
                        message,
                        timestamp: Date.now(),
                        messageId: sentMessage.id
                    });

                    await this.log('info', `✓ Wysłano pytanie do ${channel.name}: "${message}"`);

                } catch (error) {
                    await this.log('error', `Błąd w kanale ${channelData.channelId}: ${error.message}`);
                }
            }
        } catch (error) {
            await this.log('error', `Błąd podczas sprawdzania kanałów: ${error.message}`);
        }
    }

    async analyzeSilence(channel) {
        try {
            const messages = await channel.messages.fetch({ limit: 50 });
            const sorted = Array.from(messages.values()).sort((a, b) => b.createdTimestamp - a.createdTimestamp);

            if (sorted.length === 0) return null;

            const lastMessage = sorted[0];
            const silenceDuration = Date.now() - lastMessage.createdTimestamp;

            const botMessageCount = sorted.filter(m => m.author.bot).length;
            const userMessageCount = sorted.filter(m => !m.author.bot).length;

            return {
                silenceDuration,
                lastMessageTime: lastMessage.createdTimestamp,
                messageCount: sorted.length,
                userMessageCount,
                botMessageCount
            };
        } catch (error) {
            return null;
        }
    }

    async checkRecentEngagement(channel) {
        try {
            const messages = await channel.messages.fetch({ limit: 30 });
            let totalEngagement = 0;

            for (const msg of messages.values()) {
                if (msg.author.bot) continue;
                const reactionCount = msg.reactions.cache.reduce((sum, r) => sum + (r.count || 0), 0);
                const replyCount = msg.reference ? 1 : 0;
                totalEngagement += (reactionCount + replyCount * 2);
            }

            return totalEngagement > 0 ? 1 : 0;
        } catch (error) {
            return 0;
        }
    }

    async selectSmartMessage(channel, channelData, silenceData) {
        try {
            const settings = JSON.parse(channelData.settings || '{}');
            const allowedCategories = settings.categories || Object.keys(CHAT_MESSAGE_CATEGORIES);

            const hour = new Date().getHours();
            let category;

            if (hour >= 6 && hour < 12 && allowedCategories.includes('morning')) {
                category = 'morning';
            } else if (hour >= 18 && hour < 24 && allowedCategories.includes('evening')) {
                category = 'evening';
            } else {
                const filtered = allowedCategories.filter(c => CHAT_MESSAGE_CATEGORIES[c]);
                category = filtered[Math.floor(Math.random() * filtered.length)] || 'general';
            }

            const categoryMessages = CHAT_MESSAGE_CATEGORIES[category] || CHAT_MESSAGE_CATEGORIES.general;
            const recentMessages = await this.getRecentSentMessages(channel.id);

            let message;
            let attempts = 0;
            do {
                message = categoryMessages[Math.floor(Math.random() * categoryMessages.length)];
                attempts++;
            } while (recentMessages.includes(message) && attempts < 5);

            if (recentMessages.includes(message)) {
                return null;
            }

            await this.db.prepare(`
                INSERT INTO chat_activity_cooldown (channelId, lastActivity)
                VALUES (?, NOW())
                ON DUPLICATE KEY UPDATE lastActivity = NOW()
            `).run(channel.id);

            return message;
        } catch (error) {
            return null;
        }
    }

    async getRecentSentMessages(channelId) {
        const messages = [];
        const cached = this.sentMessages.get(channelId);
        if (cached) messages.push(cached.message);

        try {
            const channel = await this.bot.channels.fetch(channelId);
            const recentMessages = await channel.messages.fetch({ limit: 20 });

            for (const msg of recentMessages.values()) {
                if (msg.author.id === this.bot.user.id && msg.content) {
                    messages.push(msg.content);
                }
            }
        } catch (error) {
        }

        return [...new Set(messages)];
    }

    async forceActivate(channelId) {
        try {
            const channel = await this.bot.channels.fetch(channelId);
            const allMessages = Object.values(CHAT_MESSAGE_CATEGORIES).flat();
            const randomMessage = allMessages[Math.floor(Math.random() * allMessages.length)];
            await channel.send(randomMessage);

            await this.db.prepare(`
                DELETE FROM chat_activity_cooldown WHERE channelId = ?
            `).run(channelId);

            await this.log('info', `Wymuszono pytanie w ${channel.name}: "${randomMessage}"`);
            return true;
        } catch (error) {
            await this.log('error', `Błąd przy wymuszeniu pytania w ${channelId}: ${error.message}`);
            return false;
        }
    }

    async getStats(channelId) {
        try {
            const data = await this.db.prepare(`
                SELECT lastActivity, cooldownUntil
                FROM chat_activity_cooldown
                WHERE channelId = ?
            `).get(channelId);

            if (!data) return null;

            const channel = await this.bot.channels.fetch(channelId);
            const silenceData = await this.analyzeSilence(channel);

            return {
                lastActivity: data.lastActivity,
                cooldownUntil: data.cooldownUntil,
                isOnCooldown: data.cooldownUntil && new Date(data.cooldownUntil) > new Date(),
                silenceDuration: silenceData?.silenceDuration || 0,
                userMessages: silenceData?.userMessageCount || 0
            };
        } catch (error) {
            return null;
        }
    }

    destroy() {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
        }
    }
}

module.exports = SmartChatHandler;
