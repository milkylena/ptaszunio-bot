const instance = require('../../../../config/instance');
const express = require('express');
const { EmbedBuilder } = require('discord.js');
const crypto = require('crypto');
const internalBotApiClient = require('../../services/internalBotApiClient');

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
                console.error('[GITHUB] Invalid webhook signature');
                return res.status(403).send('Nieprawidlowy podpis');
            }

            const event = req.headers['x-github-event'];
            const repo = req.body.repository?.full_name || 'Nieznane repo';
            if (!['push', 'pull_request', 'issues'].includes(event)) {
                return res.status(200).send('OK');
            }

            const channelId = process.env.NOTIF_CHANNEL_ID;
            if (!channelId) {
                return res.status(200).send('Kanal nie znaleziony');
            }

            const embed = new EmbedBuilder();

            function polishCommit(count) {
                if (count % 100 >= 10 && count % 100 <= 19) return 'nowych commitow';
                if (count % 10 === 1) return 'nowy commit';
                if (count % 10 >= 2 && count % 10 <= 4) return 'nowe commity';
                return 'nowych commitow';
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
                    .setImage(bot?.config?.embedImage || null)
                    .setURL(req.body.compare)
                    .setTitle(`[${repo}:${branch}] ${commitCount} ${polishCommit(commitCount)}`)
                    .setDescription(
                        commits
                            .map(
                                (commit) =>
                                    `[\`${commit.id.substring(0, 7)}\`](${commit.url}) ${commit.message} - ${commit.author?.name || 'Nieznany'}`,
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
                    .setImage(bot?.config?.embedImage || null)
                    .setURL(pr?.html_url)
                    .setTitle(`[${repo}] Pull Request ${action}`)
                    .setDescription(
                        `${(action || '').charAt(0).toUpperCase() + (action || '').slice(1)} - ${pr?.body?.slice(0, 300) || 'Brak opisu'}`,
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
                    .setImage(bot?.config?.embedImage || null)
                    .setURL(issue?.html_url)
                    .setTitle(`[${repo}] Issue ${action}`)
                    .setDescription(
                        `${(action || '').charAt(0).toUpperCase() + (action || '').slice(1)} - ${issue?.body?.slice(0, 300) || 'Brak opisu'}`,
                    );
            }

            if (bot?.channels) {
                const channel = await bot.channels.fetch(channelId).catch((err) => {
                    console.error('[GITHUB] Blad pobierania kanalu:', err);
                    return null;
                });
                if (!channel) return res.status(200).send('Kanal nie znaleziony');

                await channel.send({ content: instance.staffRoleId ? `<@&${instance.staffRoleId}>` : undefined, embeds: [embed] });
            } else if (internalBotApiClient.isEnabled()) {
                await internalBotApiClient.sendChannelMessage(channelId, {
                    content: instance.staffRoleId ? `<@&${instance.staffRoleId}>` : undefined,
                    embeds: [embed.toJSON()],
                });
            } else {
                return res.status(200).send('Kanal nie znaleziony');
            }

            console.log(`[GITHUB] Powiadomienie wyslane na kanale ${channelId}`);
            return res.status(200).send('OK');
        } catch (error) {
            console.error('[GITHUB] Blad obslugi webhooka:', error);
            return res.status(500).send('Blad');
        }
    });

    return router;
};
