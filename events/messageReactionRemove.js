module.exports = {
    name: 'messageReactionRemove',
    once: false,
    async execute(reaction, user) {
        try {
            if (user.bot) return;

            if (reaction.partial) {
                try {
                    await reaction.fetch();
                } catch (error) {
                    console.error('Error fetching reaction:', error);
                    return;
                }
            }

            const bot = reaction.message.client;
            if (!bot || !bot.activityManager) return;

            try {
                const thisOrThatHandler = bot.activityManager.handlers.get('this_or_that');
                if (thisOrThatHandler && thisOrThatHandler.handleReactionRemove) {
                    await thisOrThatHandler.handleReactionRemove(reaction, user);
                }

                const dailyVoteHandler = bot.activityManager.handlers.get('daily_vote');
                if (dailyVoteHandler && dailyVoteHandler.handleReactionRemove) {
                    await dailyVoteHandler.handleReactionRemove(reaction, user);
                }

                const photoOfDayHandler = bot.activityManager.handlers.get('photo_of_day');
                if (photoOfDayHandler && photoOfDayHandler.handleReactionRemove) {
                    await photoOfDayHandler.handleReactionRemove(reaction, user);
                }

            } catch (error) {
                bot.logger.error('[REACTION_REMOVE] Error handling activity reaction:', error);
            }

        } catch (error) {
            console.error('Error in messageReactionRemove:', error);
        }
    },
};
