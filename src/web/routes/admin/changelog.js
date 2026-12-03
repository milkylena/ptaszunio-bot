const express = require('express');
const db = require('../../../../utils/mysql');
const EMOJI_INFO =
    'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/2139.png';

module.exports = (bot) => {
    const router = express.Router();
    const ROLE_ID_REGEX = /^\d{17,20}$/;
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    const ownerSet = new Set([...envOwners, ...configOwners]);

    const normalizeMentionConfig = (mentionTarget, mentionRoleId) => {
        const allowedTargets = ['none', 'everyone', 'role'];
        let normalizedTarget = allowedTargets.includes(mentionTarget) ? mentionTarget : 'none';
        let normalizedRoleId = null;

        if (normalizedTarget === 'role' && ROLE_ID_REGEX.test(String(mentionRoleId || ''))) {
            normalizedRoleId = String(mentionRoleId);
        }

        if (normalizedTarget === 'role' && !normalizedRoleId) {
            normalizedTarget = 'none';
        }

        return { mentionTarget: normalizedTarget, mentionRoleId: normalizedRoleId };
    };

    const ensureChangelogMentionColumns = async () => {
        await db.ensureColumns('changelogs', [
            { name: 'mentionTarget', definition: "VARCHAR(16) NOT NULL DEFAULT 'none'" },
            { name: 'mentionRoleId', definition: 'VARCHAR(32) NULL' },
        ]);
    };

    const isAdmin = (req, res, next) => {
        const isApiRequest = req.path.startsWith('/api/');

        if (!req.isAuthenticated || !req.isAuthenticated()) {
            return isApiRequest
                ? res.status(401).json({ success: false, message: 'Unauthorized' })
                : res.redirect('/login');
        }

        if (!req.user || !ownerSet.has(req.user.id)) {
            return isApiRequest
                ? res.status(403).json({ success: false, message: 'Forbidden' })
                : res.status(403).render('403', {
                      error: 'Brak dostępu do panelu changelogu.',
                      favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                  });
        }

        return next();
    };

    router.get('/admin/changelog', isAdmin, async (req, res) => {
        try {
            await ensureChangelogMentionColumns();

            const changelogs = await db.query(
                `SELECT id, version, title, releaseDate, category, isPublished, isHighlighted, mentionTarget, mentionRoleId
         FROM changelogs
         ORDER BY releaseDate DESC`,
            );

            const changelogsWithEntries = await Promise.all(
                changelogs.map(async (log) => {
                    const entries = await db.query(
                        'SELECT id, type, text, icon FROM changelog_entries WHERE changelogId = ? ORDER BY position ASC',
                        [log.id],
                    );
                    return { ...log, entries, releaseDateFormatted: formatDate(log.releaseDate) };
                }),
            );

            res.render('admin/changelog', {
                changelogs: changelogsWithEntries,
                categories: ['Update', 'Feature', 'Bugfix', 'Security', 'Maintenance', 'Info'],
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG] Error loading panel:', error);
            res.status(500).render('error', {
                message: 'Błąd podczas ładowania panelu changelogów',
                error: { message: error.message },
            });
        }
    });

    router.get('/api/admin/changelog', isAdmin, async (req, res) => {
        try {
            await ensureChangelogMentionColumns();

            const changelogs = await db.query(
                `SELECT id, version, title, description, releaseDate, category, isPublished, isHighlighted, createdAt, mentionTarget, mentionRoleId
         FROM changelogs
         ORDER BY releaseDate DESC
         LIMIT 100`,
            );

            const changelogsWithEntries = await Promise.all(
                changelogs.map(async (log) => {
                    const entries = await db.query(
                        'SELECT id, type, text, icon FROM changelog_entries WHERE changelogId = ? ORDER BY position ASC',
                        [log.id],
                    );
                    return { ...log, entries };
                }),
            );

            res.json({
                success: true,
                data: changelogsWithEntries,
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG API] Error fetching:', error);
            res.status(500).json({
                success: false,
                message: error.message,
            });
        }
    });

    router.post('/api/admin/changelog', isAdmin, async (req, res) => {
        try {
            await ensureChangelogMentionColumns();

            const { version, title, description, releaseDate, category, iconEmoji, entries, isPublished, mentionTarget, mentionRoleId } = req.body;

            if (!version || !title) {
                return res.status(400).json({ success: false, message: 'Version and title are required' });
            }

            const releaseTimestamp = releaseDate ? new Date(releaseDate).getTime() : Date.now();
            const mentionConfig = normalizeMentionConfig(mentionTarget, mentionRoleId);

            const result = await db.execute(
                `INSERT INTO changelogs (version, title, description, releaseDate, category, iconEmoji, isPublished, mentionTarget, mentionRoleId, createdAt, updatedAt, createdBy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    version,
                    title,
                    description || '',
                    releaseTimestamp,
                    category || 'Update',
                    iconEmoji || '📝',
                    isPublished ? 1 : 0,
                    mentionConfig.mentionTarget,
                    mentionConfig.mentionRoleId,
                    Date.now(),
                    Date.now(),
                    req.user.id,
                ],
            );

            const changelogId = result.insertId;

            if (entries && Array.isArray(entries)) {
                for (let i = 0; i < entries.length; i++) {
                    const entry = entries[i];
                    if (entry.text) {
                        await db.execute(
                            `INSERT INTO changelog_entries (changelogId, type, text, icon, position, createdAt)
               VALUES (?, ?, ?, ?, ?, ?)`,
                            [changelogId, entry.type || 'feature', entry.text, entry.icon || '✨', i, Date.now()],
                        );
                    }
                }
            }

            res.json({
                success: true,
                message: `Changelog ${version} created successfully`,
                changelogId,
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG API] Error creating:', error);
            res.status(500).json({
                success: false,
                message: error.message,
            });
        }
    });

    router.put('/api/admin/changelog/:id', isAdmin, async (req, res) => {
        try {
            await ensureChangelogMentionColumns();

            const changelogId = parseInt(req.params.id);
            const {
                version,
                title,
                description,
                releaseDate,
                category,
                iconEmoji,
                entries,
                isPublished,
                isHighlighted,
                mentionTarget,
                mentionRoleId,
            } = req.body;

            const releaseTimestamp = releaseDate ? new Date(releaseDate).getTime() : undefined;

            let updateQuery = 'UPDATE changelogs SET ';
            let updateParams = [];
            const updates = [];

            if (version !== undefined) {
                updates.push('version = ?');
                updateParams.push(version);
            }
            if (title !== undefined) {
                updates.push('title = ?');
                updateParams.push(title);
            }
            if (description !== undefined) {
                updates.push('description = ?');
                updateParams.push(description);
            }
            if (releaseTimestamp !== undefined) {
                updates.push('releaseDate = ?');
                updateParams.push(releaseTimestamp);
            }
            if (category !== undefined) {
                updates.push('category = ?');
                updateParams.push(category);
            }
            if (iconEmoji !== undefined) {
                updates.push('iconEmoji = ?');
                updateParams.push(iconEmoji);
            }
            if (isPublished !== undefined) {
                updates.push('isPublished = ?');
                updateParams.push(isPublished ? 1 : 0);
            }
            if (isHighlighted !== undefined) {
                updates.push('isHighlighted = ?');
                updateParams.push(isHighlighted ? 1 : 0);
            }
            if (mentionTarget !== undefined || mentionRoleId !== undefined) {
                const mentionConfig = normalizeMentionConfig(mentionTarget, mentionRoleId);
                updates.push('mentionTarget = ?');
                updateParams.push(mentionConfig.mentionTarget);
                updates.push('mentionRoleId = ?');
                updateParams.push(mentionConfig.mentionRoleId);
            }

            updates.push('updatedAt = ?');
            updateParams.push(Date.now());

            updateQuery += updates.join(', ') + ' WHERE id = ?';
            updateParams.push(changelogId);

            await db.execute(updateQuery, updateParams);

            if (entries && Array.isArray(entries)) {
                await db.execute('DELETE FROM changelog_entries WHERE changelogId = ?', [changelogId]);

                for (let i = 0; i < entries.length; i++) {
                    const entry = entries[i];
                    if (entry.text) {
                        await db.execute(
                            `INSERT INTO changelog_entries (changelogId, type, text, icon, position, createdAt)
               VALUES (?, ?, ?, ?, ?, ?)`,
                            [changelogId, entry.type || 'feature', entry.text, entry.icon || '✨', i, Date.now()],
                        );
                    }
                }
            }

            res.json({
                success: true,
                message: 'Changelog updated successfully',
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG API] Error updating:', error);
            res.status(500).json({
                success: false,
                message: error.message,
            });
        }
    });

    router.delete('/api/admin/changelog/:id', isAdmin, async (req, res) => {
        try {
            const changelogId = parseInt(req.params.id);

            await db.execute('DELETE FROM changelog_entries WHERE changelogId = ?', [changelogId]);

            const result = await db.execute('DELETE FROM changelogs WHERE id = ?', [changelogId]);

            if (result.affectedRows === 0) {
                return res.status(404).json({ success: false, message: 'Changelog not found' });
            }

            res.json({
                success: true,
                message: 'Changelog deleted successfully',
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG API] Error deleting:', error);
            res.status(500).json({
                success: false,
                message: error.message,
            });
        }
    });

    router.post('/api/admin/changelog/:id/publish', isAdmin, async (req, res) => {
        try {
            await ensureChangelogMentionColumns();

            const changelogId = parseInt(req.params.id);
            const { isPublished } = req.body;

            await db.execute('UPDATE changelogs SET isPublished = ?, updatedAt = ? WHERE id = ?', [
                isPublished ? 1 : 0,
                Date.now(),
                changelogId,
            ]);

            if (isPublished) {
                try {
                    const [changelog] = await db.query(
                        'SELECT id, version, title, description, releaseDate, category, iconEmoji, mentionTarget, mentionRoleId FROM changelogs WHERE id = ?',
                        [changelogId],
                    );

                    if (changelog) {
                        const entries = await db.query(
                            'SELECT type, text, icon FROM changelog_entries WHERE changelogId = ? ORDER BY position ASC',
                            [changelogId],
                        );

                        const typeMap = {
                            feature: '+',
                            improvement: '*',
                            bugfix: '*',
                            security: '*',
                            breaking: '-',
                            deprecated: '-',
                        };

                        const groupedEntries = { '+': [], '*': [], '-': [] };
                        entries.forEach((entry) => {
                            const prefix = typeMap[entry.type] || '*';
                            groupedEntries[prefix].push(`${prefix} ${entry.text}`);
                        });

                        let description = `\`\`\`diff\n+ Dodano\n* Zmieniono\n- Usunięto\n\`\`\`\n`;
                        if (groupedEntries['+'].length > 0) {
                            description += `\`\`\`diff\n${groupedEntries['+'].join('\n')}\n\`\`\`\n`;
                        }
                        if (groupedEntries['*'].length > 0) {
                            description += `\`\`\`diff\n${groupedEntries['*'].join('\n')}\n\`\`\`\n`;
                        }
                        if (groupedEntries['-'].length > 0) {
                            description += `\`\`\`diff\n${groupedEntries['-'].join('\n')}\n\`\`\``;
                        }

                        let mentionContent = null;
                        let allowedMentions = { parse: [] };

                        if (changelog.mentionTarget === 'everyone') {
                            mentionContent = '@everyone';
                            allowedMentions = { parse: ['everyone'] };
                        } else if (changelog.mentionTarget === 'role' && ROLE_ID_REGEX.test(String(changelog.mentionRoleId || ''))) {
                            mentionContent = `<@&${changelog.mentionRoleId}>`;
                            allowedMentions = { parse: [], roles: [String(changelog.mentionRoleId)] };
                        }

                        const channelId = bot.config?.changelogChannelId;
                        if (channelId) {
                            const channel = await bot.channels.fetch(channelId).catch(() => null);
                            if (channel && channel.isSendable()) {
                                const { EmbedBuilder } = require('discord.js');
                                const embed = new EmbedBuilder()
                                    .setColor(0x5865F2)
                                    .setAuthor({
                                        name: `Ptaszunio v${changelog.version} - Nowa Aktualizacja`,
                                        iconURL: EMOJI_INFO,
                                    })
                                    .setDescription(description)
                                    .setImage(bot.config.embedImage || null);

                                const payload = { embeds: [embed] };
                                if (mentionContent) {
                                    payload.content = mentionContent;
                                    payload.allowedMentions = allowedMentions;
                                }

                                const sentMessage = await channel.send(payload);
                                await sentMessage.react('🎉').catch(() => {});

                                bot.logger.info('[CHANGELOG] Wysłano powiadomienie o nowej wersji na kanał', {
                                    version: changelog.version,
                                    mentionTarget: changelog.mentionTarget || 'none',
                                });
                            }
                        }
                    }
                } catch (notificationError) {
                    bot.logger?.warn?.('[CHANGELOG] Błąd wysyłania notyfikacji:', notificationError);
                }
            }
            res.json({
                success: true,
                message: isPublished ? 'Changelog published' : 'Changelog unpublished',
            });
        } catch (error) {
            bot.logger?.error?.('[ADMIN CHANGELOG API] Error toggling publish:', error);
            res.status(500).json({
                success: false,
                message: error.message,
            });
        }
    });

    return router;
};

function formatDate(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return date.toLocaleDateString('pl-PL', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}
