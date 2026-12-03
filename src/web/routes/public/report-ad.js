const instance = require('../../../../config/instance');
const express = require('express');
const db = require('../../../../utils/mysql');
const { z, validateRequest } = require('../../middleware/validate');

module.exports = (bot) => {
    const router = express.Router();

    const REPORT_REASONS = ['inappropriate_content', 'spam', 'misleading', 'hateful_content', 'nsfw', 'scam', 'other'];

    const REASON_LABELS = {
        inappropriate_content: 'Nieodpowiednia treść',
        spam: 'Spam',
        misleading: 'Mylące informacje',
        hateful_content: 'Treść pełna nienawiści',
        nsfw: 'Treść NSFW',
        scam: 'Oszustwo',
        other: 'Inne',
    };

    const reportAdBodySchema = z.object({
        adId: z.string().min(1, 'Brak ID reklamy'),
        adType: z.enum(['serwery', 'boty']).optional().default('serwery'),
        reason: z.enum(REPORT_REASONS, { error: 'Nieprawidłowy powód' }),
        description: z.string().max(500, 'Opis jest zbyt długi (max 500 znaków)').optional().or(z.literal('')),
    });

    router.post('/report-ad', validateRequest({ body: reportAdBodySchema }), async (req, res) => {
        try {
            const { adId, reason, description, adType } = req.validated.body;

            let exists = false;
            let detectedType = adType;
            if (detectedType === 'boty') {
                const botAd = await db.queryOne('SELECT clientId FROM ads_bot WHERE clientId = ?', [adId]);
                exists = !!botAd;
            } else {
                const serverAd = await db.queryOne('SELECT id FROM ads WHERE id = ?', [adId]);
                exists = !!serverAd;
                if (!exists) {
                    const botAd = await db.queryOne('SELECT clientId FROM ads_bot WHERE clientId = ?', [adId]);
                    exists = !!botAd;
                    if (exists) detectedType = 'boty';
                }
            }

            if (!exists) {
                return res.status(404).json({
                    success: false,
                    message: 'Reklama nie znaleziona',
                });
            }

            let reporterId = 'anonymous';
            if (req.isAuthenticated && req.isAuthenticated()) {
                reporterId = req.user.id;
            }

            const existingReport = await db.queryOne(
                'SELECT id FROM adReports WHERE adId = ? AND reporterId = ? AND status = ?',
                [adId, reporterId, 'pending'],
            );

            if (existingReport) {
                return res.status(409).json({
                    success: false,
                    message: 'Już zgłosiłeś tę reklamę',
                });
            }

            await db.execute(
                'INSERT INTO adReports (adId, reporterId, reason, description, createdAt, status) VALUES (?, ?, ?, ?, ?, ?)',
                [adId, reporterId, reason, description || null, Date.now(), 'pending'],
            );

            try {
                const reportChannelId = bot.config.adReportsChannel || bot.config.adVerificationChannel;
                if (reportChannelId) {
                    const channel = await bot.channels.fetch(reportChannelId).catch(() => null);
                    if (channel) {
                        const { EmbedBuilder } = require('discord.js');

                        const embed = new EmbedBuilder()
                            .setColor(0xff6b6b)
                            .setTitle('🚩 Nowe Zgłoszenie Reklamy')
                            .setDescription(`Reklama "${adId}" została zgłoszona`)
                            .addFields(
                                { name: 'ID Reklamy', value: adId, inline: true },
                                { name: 'Powód', value: REASON_LABELS[reason] || reason, inline: true },
                                {
                                    name: 'Zgłaszający',
                                    value: reporterId === 'anonymous' ? 'Anonimowy' : `<@${reporterId}>`,
                                    inline: true,
                                },
                            );

                        if (description) {
                            embed.addFields({
                                name: 'Opis',
                                value: description,
                                inline: false,
                            });
                        }

                        embed.addFields({
                            name: 'Link do Reklamy',
                            value:
                                detectedType === 'boty'
                                    ? `${instance.siteUrl}/bot/${adId}`
                                    : `${instance.siteUrl}/server/${adId}`,
                            inline: false,
                        });

                        embed.setTimestamp();

                        await channel.send({ embeds: [embed] }).catch(() => {});
                    }
                }
            } catch (error) {
                console.error('Błąd wysyłania powiadomienia o zgłoszeniu:', error);
            }

            return res.json({
                success: true,
                message: 'Dziękujemy za zgłoszenie. Sprawdzimy to jak najszybciej.',
            });
        } catch (error) {
            console.error('Błąd zgłaszania reklamy:', error);
            return res.status(500).json({
                success: false,
                message: 'Błąd przy zgłaszaniu reklamy',
            });
        }
    });

    return router;
};
