const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    next();
}

function isValidSlug(slug) {
    if (!slug || typeof slug !== 'string') return false;
    const slugRegex = /^[a-zA-Z0-9_-]{3,64}$/;
    return slugRegex.test(slug);
}

async function hasGuildAccess(userId, guildId, bot) {
    const guild = bot.guilds.cache.get(guildId);
    if (!guild) return false;
    
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return false;
    
    return member.permissions.has('ADMINISTRATOR') || guild.ownerId === userId;
}

router.get('/check/:slug', async (req, res) => {
    try {
        const { slug } = req.params;

        if (!isValidSlug(slug)) {
            return res.json({ available: false, reason: 'Invalid slug format' });
        }

        const existing = await db.queryOne(
            'SELECT id FROM custom_short_links WHERE slug = ?',
            [slug]
        );

        res.json({ available: !existing });
    } catch (error) {
        console.error('Error checking slug availability:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/:guildId', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const bot = req.app.locals.bot;
        
        const hasAccess = await hasGuildAccess(req.user.id, guildId, bot);
        if (!hasAccess) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const links = await db.query(
            'SELECT id, slug, target_url, created_at, clicks, is_active FROM custom_short_links WHERE guildId = ? ORDER BY created_at DESC',
            [guildId]
        );

        res.json({ success: true, links });
    } catch (error) {
        console.error('Error fetching custom links:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.post('/', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId, slug } = req.body;
        const bot = req.app.locals.bot;

        if (!guildId || !slug) {
            return res.status(400).json({ success: false, message: 'Missing required fields' });
        }

        if (!isValidSlug(slug)) {
            return res.status(400).json({ 
                success: false, 
                message: 'Invalid slug. Use only letters, numbers, hyphens, underscores (3-64 characters)' 
            });
        }

        const hasAccess = await hasGuildAccess(req.user.id, guildId, bot);
        if (!hasAccess) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        const existing = await db.queryOne(
            'SELECT id FROM custom_short_links WHERE slug = ?',
            [slug]
        );

        if (existing) {
            return res.status(409).json({ success: false, message: 'Slug already taken' });
        }

        const linkCount = await db.queryOne(
            'SELECT COUNT(*) as count FROM custom_short_links WHERE guildId = ?',
            [guildId]
        );

        if (linkCount.count >= 1) {
            return res.status(429).json({ 
                success: false, 
                message: 'Każdy serwer może mieć tylko jeden link skrótowy. Usuń istniejący link by utworzyć nowy.' 
            });
        }

        const targetUrl = `/server/${guildId}`;
        await db.query(
            'INSERT INTO custom_short_links (guildId, userId, slug, target_url) VALUES (?, ?, ?, ?)',
            [guildId, req.user.id, slug, targetUrl]
        );

        res.json({ success: true, message: 'Custom link created successfully' });
    } catch (error) {
        console.error('Error creating custom link:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.put('/:linkId', ensureAuthenticated, async (req, res) => {
    try {
        const { linkId } = req.params;
        const { slug } = req.body;
        const bot = req.app.locals.bot;

        const link = await db.queryOne(
            'SELECT guildId FROM custom_short_links WHERE id = ?',
            [linkId]
        );

        if (!link) {
            return res.status(404).json({ success: false, message: 'Link not found' });
        }

        const hasAccess = await hasGuildAccess(req.user.id, link.guildId, bot);
        if (!hasAccess) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        if (!slug) {
            return res.status(400).json({ success: false, message: 'Slug is required' });
        }
        
        if (!isValidSlug(slug)) {
            return res.status(400).json({ 
                success: false, 
                message: 'Invalid slug' 
            });
        }
        
        const slugExists = await db.queryOne(
            'SELECT id FROM custom_short_links WHERE slug = ? AND id != ?',
            [slug, linkId]
        );

        if (slugExists) {
            return res.status(409).json({ success: false, message: 'Slug already taken' });
        }

        await db.query(
            'UPDATE custom_short_links SET slug = ?, updated_at = NOW() WHERE id = ?',
            [slug, linkId]
        );

        res.json({ success: true, message: 'Custom link updated successfully' });
    } catch (error) {
        console.error('Error updating custom link:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.delete('/:linkId', ensureAuthenticated, async (req, res) => {
    try {
        const { linkId } = req.params;
        const bot = req.app.locals.bot;

        const link = await db.queryOne(
            'SELECT guildId FROM custom_short_links WHERE id = ?',
            [linkId]
        );

        if (!link) {
            return res.status(404).json({ success: false, message: 'Link not found' });
        }

        const hasAccess = await hasGuildAccess(req.user.id, link.guildId, bot);
        if (!hasAccess) {
            return res.status(403).json({ success: false, message: 'Access denied' });
        }

        await db.query('DELETE FROM custom_short_links WHERE id = ?', [linkId]);

        res.json({ success: true, message: 'Custom link deleted successfully' });
    } catch (error) {
        console.error('Error deleting custom link:', error);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

module.exports = router;
