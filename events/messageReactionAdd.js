module.exports = {
    name: 'messageReactionAdd',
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
                if (thisOrThatHandler && thisOrThatHandler.handleReaction) {
                    await thisOrThatHandler.handleReaction(reaction, user);
                }

                const dailyVoteHandler = bot.activityManager.handlers.get('daily_vote');
                if (dailyVoteHandler && dailyVoteHandler.handleReaction) {
                    await dailyVoteHandler.handleReaction(reaction, user);
                }

                const photoOfDayHandler = bot.activityManager.handlers.get('photo_of_day');
                if (photoOfDayHandler && photoOfDayHandler.handleReaction) {
                    await photoOfDayHandler.handleReaction(reaction, user);
                }

                const factOfDayHandler = bot.activityManager.handlers.get('fact_of_day');
                if (factOfDayHandler && reaction.emoji.name === '🧠') {
                    bot.logger.debug(
                        `FAKT DNIA: ${user.username} kliknął 🧠 w kanale ${reaction.message.channel.name}`,
                    );
                }
            } catch (error) {
                bot.logger.error('[REACTION_ADD] Error handling activity reaction:', error);
            }
        } catch (error) {
            console.error('Error in messageReactionAdd:', error);
        }
    },
};
