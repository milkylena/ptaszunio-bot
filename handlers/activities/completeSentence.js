const BaseActivityHandler = require('./base');
const { ChannelType } = require('discord.js');

const SENTENCE_STARTERS = [
    'Najgorszy mob w Minecrafcie to...',
    'Gdybym mógł latać, to...',
    'Najlepszy sposób na spędzenie weekendu to...',
    'Gdybym był superbohaterem, to...',
    'Najśmieszniejsza rzecz jaka mi się przydarzyła to...',
    'Gdybym wygrał milion złotych, to...',
    'Najlepszy film ever to...',
    'Gdybym mógł cofnąć czas, to...',
    'Najdziwniejszy sen jaki miałem to...',
    'Gdybym był zwierzęciem, to...'
];

class CompleteSentenceHandler extends BaseActivityHandler {
    constructor(bot) {
        super(bot);
        this.activeGames = new Map();
        this.cooldownPeriod = 2 * 60 * 60 * 1000;
        this.gameDuration = 30 * 60 * 1000;
    }

    async handleMessage(message, activityData) {
        if (message.author.bot) return false;

        const game = this.activeGames.get(message.channel.id);
        if (!game) return false;

        if (message.content.length < 3 || message.content.startsWith('/')) return false;

        const reactions = ['😂', '🔥', '🤣', '😅', '💀', '🤔', '😏', '🙃'];
        const randomReaction = reactions[Math.floor(Math.random() * reactions.length)];

        try {
            await message.react(randomReaction);
        } catch (error) {
        }

        game.responses++;

        await this.log('debug', `Odpowiedź na "Dokończ zdanie" w kanale ${message.channel.name} od ${message.author.username}: "${message.content}"`);

        return false;
    }

    async startGame(channelId) {
        try {
            const channel = await this.bot.channels.fetch(channelId);
            if (!channel) return false;

            const lastGame = this.db.prepare('SELECT lastGameAt FROM complete_sentence_cooldown WHERE channelId = ?').get(channelId);
            if (lastGame) {
                const timeSinceLast = Date.now() - new Date(lastGame.lastGameAt).getTime();
                if (timeSinceLast < this.cooldownPeriod) {
                    return false;
                }
            }

            const sentenceStarter = SENTENCE_STARTERS[Math.floor(Math.random() * SENTENCE_STARTERS.length)];

            const embed = this.createEmbed({
                title: '🧩 Dokończ zdanie!',
                description: `**${sentenceStarter}**\n\nNapisz swoją odpowiedź w tym kanale! Wszystkie odpowiedzi są dobre - baw się dobrze! 🎉`,
                color: this.bot.config.mainColor || '#904EBF',
                footer: { text: 'Gra trwa 30 minut • Wszystkie odpowiedzi są akceptowane!' }
            });

            let sentMessage;
            if (channel.type === ChannelType.GuildForum) {
                const thread = await channel.threads.create({
                    name: `🧩 Dokończ zdanie - ${new Date().toLocaleDateString('pl-PL')}`,
                    message: { embeds: [embed] }
                });
                sentMessage = thread;
            } else {
                sentMessage = await channel.send({ embeds: [embed] });
            }

            this.activeGames.set(channelId, {
                messageId: sentMessage.id,
                sentenceStarter: sentenceStarter,
                responses: 0,
                startedAt: Date.now()
            });

            this.db.prepare(`
                INSERT OR REPLACE INTO complete_sentence_cooldown (channelId, lastGameAt)
                VALUES (?, ?)
            `).run(channelId, new Date().toISOString());

            await this.log('info', `Rozpoczęto grę "Dokończ zdanie" w kanale ${channel.name}: "${sentenceStarter}"`);

            setTimeout(() => {
                if (this.activeGames.has(channelId)) {
                    this.endGame(channelId);
                }
            }, this.gameDuration);

            return true;
        } catch (error) {
            await this.log('error', `Błąd podczas uruchamiania gry "Dokończ zdanie": ${error.message}`);
            return false;
        }
    }

    async endGame(channelId) {
        const game = this.activeGames.get(channelId);
        if (!game) return;

        this.activeGames.delete(channelId);

        try {
            const channel = await this.bot.channels.fetch(channelId);
            if (!channel) return;

            const embed = this.createEmbed({
                title: '🎉 Gra zakończona!',
                description: `Dziękujemy za udział w grze "Dokończ zdanie"!\n\n**Zdanie:** ${game.sentenceStarter}\n**Odpowiedzi:** ${game.responses}\n\nNastępna gra za 2 godziny! ⏰`,
                color: this.bot.config.successColor || '#00FF00'
            });

            if (channel.type === ChannelType.GuildForum) {
                const threads = await channel.threads.fetchActive();
                const gameThread = threads.threads.find(t => t.id === game.messageId);
                if (gameThread) {
                    await gameThread.send({ embeds: [embed] });
                }
            } else {
                await channel.send({ embeds: [embed] });
            }

            await this.log('info', `Zakończono grę "Dokończ zdanie" w kanale ${channel.name} - ${game.responses} odpowiedzi`);
        } catch (error) {
            await this.log('error', `Błąd podczas kończenia gry "Dokończ zdanie": ${error.message}`);
        }
    }

    getStats(channelId) {
        const cooldown = this.db.prepare('SELECT lastGameAt FROM complete_sentence_cooldown WHERE channelId = ?').get(channelId);
        return {
            lastGameAt: cooldown?.lastGameAt || null,
            activeGame: this.activeGames.has(channelId),
            responsesCount: this.activeGames.get(channelId)?.responses || 0
        };
    }

    async forceStart(channelId) {
        return await this.startGame(channelId);
    }

    destroy() {
        this.activeGames.clear();
    }
}

module.exports = CompleteSentenceHandler;
