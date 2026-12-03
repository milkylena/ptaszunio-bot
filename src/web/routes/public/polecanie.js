module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();
    const db = require('../../../../utils/mysql');

    router.get('/polecanie', async (req, res) => {
        if (!req.isAuthenticated()) {
            req.session.returnTo = req.originalUrl;
            req.flash('error_msg', 'Musisz być zalogowany, aby uzyskać dostęp do tej strony.');
            return res.redirect('/login');
        }

        try {
            const userId = req.user.id;

            const referralData = await db.queryOne('SELECT * FROM referrals WHERE referrerId = ?', [userId]);

            const referralCode = referralData?.referralCode || null;
            const referralPoints = referralData?.points || 0;

            const referralsRow = await db.queryOne('SELECT COUNT(*) as count FROM referrals WHERE referrerId = ?', [
                userId,
            ]);
            const referrals = referralsRow?.count || 0;

            const referralConfig = bot.config.referralProgram || {
                pointsPerReferral: 500,
                rewards: [],
            };

            res.render('referral', {
                pageTitle: 'Polecanie - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                referralCode,
                referralPoints,
                referralCount: referrals,
                referralConfig,
                user: req.user,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd przy ładowaniu strony polecania:', error);
            req.flash('error_msg', 'Błąd przy ładowaniu strony polecania');
            res.redirect('/');
        }
    });

    router.post('/polecanie/buy-reward', async (req, res) => {
        if (!req.isAuthenticated()) {
            return res.status(401).json({ success: false, error: 'Nie jesteś zalogowany' });
        }

        try {
            const userId = req.user.id;
            const { rewardId } = req.body;

            if (!rewardId) {
                return res.status(400).json({ success: false, error: 'Podaj ID nagrody' });
            }

            const referralData = await db.queryOne('SELECT * FROM referrals WHERE referrerId = ?', [userId]);

            if (!referralData) {
                return res.status(400).json({ success: false, error: 'Nie posiadasz kodu polecającego' });
            }

            const referralConfig = bot.config.referralProgram || { rewards: [] };
            const reward = referralConfig.rewards?.find((r) => r.id === rewardId);

            if (!reward) {
                return res.status(400).json({ success: false, error: 'Nagroda nie znaleziona' });
            }

            if (referralData.points < reward.cost) {
                return res.json({
                    success: false,
                    error: `Brakuje Ci ${reward.cost - referralData.points} punktów`,
                });
            }

            const newPoints = referralData.points - reward.cost;
            await db.execute('UPDATE referrals SET points = ? WHERE referrerId = ?', [newPoints, userId]);

            res.json({ success: true, message: 'Nagroda zakupiona!', newPoints });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd przy kupowaniu nagrody:', error);
            res.status(500).json({ success: false, error: 'Błąd serwera' });
        }
    });

    return router;
};
