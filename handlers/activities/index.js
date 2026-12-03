const CountingHandler = require('./counting');
const SmartChatHandler = require('./smartChat');
const PhotoChannelHandler = require('./photoChannel');
const LastLetterHandler = require('./lastLetter');
const DailyQuestionsHandler = require('./dailyQuestions');
const ThisOrThatHandler = require('./thisOrThat');
const KitHitHandler = require('./kitHit');
const PersonBelowHandler = require('./personBelow');
const cron = require('node-cron');

class ActivityManager {
    constructor(bot) {
        this.bot = bot;
        this.handlers = new Map();

        this.handlers.set('counting', new CountingHandler(bot));
        this.handlers.set('smart_chat', new SmartChatHandler(bot));
        this.handlers.set('photo_channel', new PhotoChannelHandler(bot));
        this.handlers.set('last_letter', new LastLetterHandler(bot));
        this.handlers.set('daily_questions', new DailyQuestionsHandler(bot));
        this.handlers.set('this_or_that', new ThisOrThatHandler(bot));
        this.handlers.set('kit_hit', new KitHitHandler(bot));
        this.handlers.set('person_below', new PersonBelowHandler(bot));

        this.scheduleDailyQuestions();

        bot.logger?.debug('[AKTYWNOSC] ActivityManager zostal zainicjalizowany');
    }

    async handleMessage(message) {
        const activityData = await this.bot.db.prepare('SELECT * FROM activity_channels WHERE channelId = ?').get(message.channel.id);
        if (!activityData) return false;

        const handler = this.handlers.get(activityData.activityType);
        if (!handler) return false;

        return await handler.handleMessage(message, activityData);
    }

    scheduleDailyQuestions() {
        if (this.dailyQuestionsJob) {
            this.dailyQuestionsJob.stop();
            this.dailyQuestionsJob = null;
        }

        this.dailyQuestionsJob = cron.schedule(
            '0 5 * * *',
            async () => {
                const dailyHandler = this.handlers.get('daily_questions');
                if (dailyHandler) {
                    await dailyHandler.checkDailyQuestions();
                }
                const thisOrThatHandler = this.handlers.get('this_or_that');
                if (thisOrThatHandler) {
                    await thisOrThatHandler.checkThisOrThat();
                }
                const kitHitHandler = this.handlers.get('kit_hit');
                if (kitHitHandler) {
                    await kitHitHandler.checkKitHit();
                }
                const personBelowHandler = this.handlers.get('person_below');
                if (personBelowHandler) {
                    await personBelowHandler.checkPersonBelow();
                }
            },
            { timezone: 'Europe/Warsaw', scheduled: true },
        );

    }

    getHandler(type) {
        return this.handlers.get(type) || null;
    }

    async getActiveActivities() {
        return await this.bot.db.prepare('SELECT * FROM activity_channels').all();
    }

    async getActivityStats(channelId) {
        const activityData = await this.bot.db.prepare('SELECT * FROM activity_channels WHERE channelId = ?').get(channelId);
        if (!activityData) return null;

        const handler = this.handlers.get(activityData.activityType);
        if (!handler) return null;

        return handler.getStats ? handler.getStats(channelId) : null;
    }

    resetCounting(channelId, userId) {
        const handler = this.handlers.get('counting');
        if (handler && handler.resetCounting) {
            handler.resetCounting(channelId, userId);
        }
    }

    resetLastLetter(channelId, userId) {
        const handler = this.handlers.get('last_letter');
        if (handler && handler.resetLastLetter) {
            handler.resetLastLetter(channelId, userId);
        }
    }

    async forceSmartChatActivate(channelId) {
        const handler = this.handlers.get('smart_chat');
        if (handler && handler.forceActivate) {
            return await handler.forceActivate(channelId);
        }
        return false;
    }

    getTestQuestion() {
        const handler = this.handlers.get('daily_questions');
        return handler && handler.getTestQuestion ? handler.getTestQuestion() : null;
    }

    async forceCompleteSentence(channelId) {
        const handler = this.handlers.get('complete_sentence');
        return handler && handler.forceStart ? await handler.forceStart(channelId) : false;
    }

    async forceFactOfDay(channelId) {
        const handler = this.handlers.get('fact_of_day');
        return handler && handler.forceStart ? await handler.forceStart(channelId) : false;
    }

    destroy() {
        if (this.dailyQuestionsJob) {
            this.dailyQuestionsJob.stop();
            this.dailyQuestionsJob = null;
        }
        for (const handler of this.handlers.values()) {
            if (handler.destroy) {
                handler.destroy();
            }
        }
        this.handlers.clear();
    }
}

module.exports = ActivityManager;
