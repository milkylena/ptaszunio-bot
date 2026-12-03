const instance = require('../../../../config/instance');
const express = require('express');
const { EmbedBuilder } = require('discord.js');
const crypto = require('crypto');
const router = express.Router();

module.exports = (bot) => {
    router.post('/github-webhook', async (req, res) => {
        try {
            const signature = req.headers['x-hub-signature-256'];
            const payload = JSON.stringify(req.body);
            const secret = process.env.GITHUB_WEBHOOK_SECRET;
            if (!secret) {
                console.error('[GITHUB] Missing GITHUB_WEBHOOK_SECRET');
                return res.status(500).send('Server misconfigured');
            }
            const hmac = crypto.createHmac('sha256', secret).update(payload).digest('hex');
            const expected = `sha256=${hmac}`;
            if (!signature || signature !== expected) {
                console.error('[GITHUB] Nieprawidłowy podpis webhooka');
                return res.status(403).send('Nieprawidłowy podpis');
            }

            const event = req.headers['x-github-event'];
            const repo = req.body.repository?.full_name || 'Nieznane repo';
            console.log(`[GITHUB] Odebrano event: ${event} dla ${repo}`);

            const validEvents = ['push', 'pull_request', 'issues'];
            if (!validEvents.includes(event)) return res.status(200).send('OK');

            const channelId = process.env.NOTIF_CHANNEL_ID;
            const channel = await bot.channels.fetch(channelId).catch((err) => {
                console.error('[GITHUB] Błąd pobierania kanału:', err);
                return null;
            });
            if (!channel) return res.status(200).send('Kanał nie znaleziony');

            const embed = new EmbedBuilder();

            function polishcommit(count) {
                if (count % 100 >= 10 && count % 100 <= 19) return 'nowych commitów';
                if (count % 10 === 1) return 'nowy commit';
                if (count % 10 >= 2 && count % 10 <= 4) return 'nowe commity';
                return 'nowych commitów';
            }

            function polishissue(count) {
                if (count % 100 >= 10 && count % 100 <= 19) return 'nowych zgłoszeń';
                if (count % 10 === 1) return 'nowe zgłoszenie';
                if (count % 10 >= 2 && count % 10 <= 4) return 'nowe zgłoszenia';
                return 'nowych zgłoszeń';
            }

            function polishpr(count) {
                if (count % 100 >= 10 && count % 100 <= 19) return 'nowych pull requestów';
                if (count % 10 === 1) return 'nowy pull request';
                if (count % 10 >= 2 && count % 10 <= 4) return 'nowe pull requesty';
                return 'nowych pull requestów';
            }

            if (event === 'push') {
                const branch = req.body.ref?.replace('refs/heads/', '') || 'unknown-branch';
                const commits = req.body.commits || [];
                const commitCount = commits.length;
                embed
                    .setAuthor({
                        name: req.body.pusher?.name || 'Nieznany',
                        iconURL:
                            req.body.sender?.avatar_url ||
                            'https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png',
                    })
                    .setColor('#24292e')
                    .setImage(bot.config.embedImage)
                    .setURL(req.body.compare)
                    .setTitle(`[${repo}:${branch}] ${commitCount} ${polishcommit(commitCount)}`)
                    .setDescription(
                        commits
                            .map(
                                (c) =>
                                    `[\`${c.id.substring(0, 7)}\`](${c.url}) ${c.message} – ${c.author?.name || 'Nieznany'}`,
                            )
                            .join('\n')
                            .slice(0, 2000),
                    );
            } else if (event === 'pull_request') {
                const pr = req.body.pull_request;
                const action = req.body.action;
                embed
                    .setAuthor({
                        name: pr?.user?.login || 'Nieznany',
                        iconURL:
                            pr?.user?.avatar_url ||
                            'https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png',
                        url: pr?.user?.html_url,
                    })
                    .setColor('#28a745')
                    .setImage(bot.config.embedImage)
                    .setURL(pr?.html_url)
                    .setTitle(`[${repo}] Pull Request ${action}`)
                    .setDescription(
                        `${(action || '').charAt(0).toUpperCase() + (action || '').slice(1)} • ${pr?.body?.slice(0, 300) || 'Brak Opisu'}`,
                    );
            } else if (event === 'issues') {
                const issue = req.body.issue;
                const action = req.body.action;
                embed
                    .setAuthor({
                        name: issue?.user?.login || 'Nieznany',
                        iconURL:
                            issue?.user?.avatar_url ||
                            'https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png',
                        url: issue?.user?.html_url,
                    })
                    .setColor('#d73a49')
                    .setImage(bot.config.embedImage)
                    .setURL(issue?.html_url)
                    .setTitle(`[${repo}] Issue ${action}`)
                    .setDescription(
                        `${(action || '').charAt(0).toUpperCase() + (action || '').slice(1)} • ${issue?.body?.slice(0, 300) || 'Brak Opisu'}`,
                    );
            }

            await channel
                .send({ content: instance.staffRoleId ? `<@&${instance.staffRoleId}>` : undefined, embeds: [embed] })
                .catch((err) => console.error('[GITHUB] Błąd wysyłki:', err));
            console.log(`[GITHUB] Powiadomienie wysłane na kanale ${channelId}`);

            return res.status(200).send('OK');
        } catch (error) {
            console.error('[GITHUB] Błąd obsługi webhooka:', error);
            return res.status(500).send('Błąd');
        }
    });

    return router;
};
