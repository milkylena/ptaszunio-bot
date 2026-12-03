const express = require('express');
const router = express.Router();
const fs = require('fs');
const fsp = require('fs').promises;
const path = require('path');
const db = require('../../../../utils/mysql');
const child_process = require('child_process');
const { createEnsureAuthenticatedMiddleware, createEnsureBotAdminMiddleware } = require('../../services/security');

module.exports = (bot) => {
  const ensureAuthenticated = createEnsureAuthenticatedMiddleware();
  const ensureBotAdmin = createEnsureBotAdminMiddleware(bot.config);

  const backupsDir = path.resolve('./backups');
  const logsDir = path.resolve('./logs');
  const allowedFileDirs = [path.resolve('./commands'), path.resolve('./events')];

  async function audit(userId, action, status, details) {
    try {
      await db.execute(
        'INSERT INTO api_access_logs (userId, action, status, ipAddress, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)',
        [userId || 'unknown', action, status, '', details || null, Date.now()]
      );
    } catch (e) {
      console.error('[DEVTOOLS][AUDIT] failed to write log', e.message);
    }
  }

  router.get('/admin/devtools', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      const tables = await db.query(
        'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name'
      );

      let recentLogs = '';
      try {
        const logFiles = (await fsp.readdir(logsDir)).filter(f => f.startsWith('bot.log')).sort().reverse();
        if (logFiles.length > 0) {
          const logPath = path.join(logsDir, logFiles[0]);
          const contents = await fsp.readFile(logPath, 'utf8');
          recentLogs = contents.slice(-20000);
        }
      } catch (e) {
        recentLogs = `Nie udało się odczytać logów: ${e.message}`;
      }

      res.render('admin/devtools', {
        pageTitle: 'DevTools - Panel Developerski',
        favicon: bot.user?.displayAvatarURL?.({ dynamic: true, size: 128, format: 'png' }) || '/Ptaszunio.ico',
        tables,
        recentLogs,
      });
    } catch (error) {
      console.error('[DEVTOOLS] Error loading devtools page:', error);
      req.flash && req.flash('error_msg', 'Błąd podczas ładowania DevTools');
      res.redirect('/admin');
    }
  });

  router.post('/admin/devtools/table', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { table, limit = 200, offset = 0 } = req.body;
    try {
      const safeTable = typeof table === 'string' && /^[a-zA-Z0-9_]+$/.test(table) ? table : null;
      if (!safeTable) {
        return res.json({ success: false, error: 'Nieprawidlowa nazwa tabeli' });
      }
      const rows = await db.query(`SELECT * FROM \`${safeTable}\` LIMIT ? OFFSET ?`, [Number(limit), Number(offset)]);
      audit(req.user && req.user.id, 'table_read', 'ok', safeTable).catch(() => {});
      res.json({ success: true, rows });
    } catch (e) {
      audit(req.user && req.user.id, 'table_read', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/query', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { query } = req.body;
    if (!query || typeof query !== 'string') return res.json({ success: false, error: 'Brak zapytania' });
    const safe = /^(\s*)(SELECT|SHOW|EXPLAIN|DESCRIBE)\b/i.test(query);
    if (!safe) return res.json({ success: false, error: 'Dozwolone tylko zapytania tylko-do-odczytu (SELECT, SHOW, EXPLAIN, DESCRIBE)' });
    try {
      const rows = await db.query(query);
      audit(req.user && req.user.id, 'query_readonly', 'ok', query.slice(0, 1000)).catch(() => {});
      res.json({ success: true, rows });
    } catch (e) {
      audit(req.user && req.user.id, 'query_readonly', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.get('/admin/devtools/logs', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      const logFiles = (await fsp.readdir(logsDir)).filter(f => f.startsWith('bot.log')).sort().reverse();
      if (logFiles.length === 0) return res.json({ success: true, logs: '' });
      const logPath = path.join(logsDir, logFiles[0]);
      const contents = await fsp.readFile(logPath, 'utf8');
      const tail = contents.slice(-20000);
      audit(req.user && req.user.id, 'view_logs', 'ok', `len:${tail.length}`).catch(() => {});
      res.json({ success: true, logs: tail });
    } catch (e) {
      audit(req.user && req.user.id, 'view_logs', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.get('/admin/devtools/download-db', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      if (!bot.backupManager) return res.status(400).send('Backup manager not available');
      const backups = await bot.backupManager.getBackupList();
      if (!backups || backups.length === 0) return res.status(404).send('Brak backupow');
      const latest = backups[0];
      return res.download(path.join(backupsDir, latest.name));
    } catch (e) {
      res.status(500).send(`Błąd: ${e.message}`);
    }
  });

  router.get('/admin/devtools/download-logs', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      const logFiles = (await fsp.readdir(logsDir)).filter(f => f.startsWith('bot.log')).sort().reverse();
      if (logFiles.length === 0) return res.status(404).send('Brak logów');
      const logPath = path.join(logsDir, logFiles[0]);
      return res.download(logPath);
    } catch (e) {
      res.status(500).send(`Błąd: ${e.message}`);
    }
  });

  router.post('/admin/devtools/send-message', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { channelId, content } = req.body;
    if (!channelId || !content) return res.json({ success: false, error: 'Brakuje channelId lub content' });
    try {
      const channel = await bot.channels.fetch(channelId).catch(() => null);
      if (!channel || typeof channel.send !== 'function') return res.json({ success: false, error: 'Nie znaleziono kanału lub nie można wysłać wiadomości' });
      const msg = await channel.send({ content });
      audit(req.user && req.user.id, 'send_message', 'ok', `channel:${channelId} msg:${msg.id}`).catch(() => {});
      res.json({ success: true, messageId: msg.id });
    } catch (e) {
      audit(req.user && req.user.id, 'send_message', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/reload-commands', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      if (typeof bot.reloadCommands === 'function') {
        await bot.reloadCommands();
        audit(req.user && req.user.id, 'reload_commands', 'ok', 'reloadCommands()').catch(() => {});
        return res.json({ success: true });
      }
      if (bot.commands && bot.commands.loadAll) {
        await bot.commands.loadAll();
        audit(req.user && req.user.id, 'reload_commands', 'ok', 'commands.loadAll()').catch(() => {});
        return res.json({ success: true });
      }
      audit(req.user && req.user.id, 'reload_commands', 'error', 'no_method').catch(() => {});
      res.json({ success: false, error: 'Brak metody reloadCommands na instancji bota' });
    } catch (e) {
      audit(req.user && req.user.id, 'reload_commands', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/write-query', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { query, confirm } = req.body;
    if (!query || typeof query !== 'string') return res.json({ success: false, error: 'Brak zapytania' });
    if (!confirm) {
      audit(req.user && req.user.id, 'write_query', 'denied', query.slice(0,200)).catch(() => {});
      return res.json({ success: false, error: 'Operacja wymaga potwierdzenia (confirm=true)' });
    }
    try {
      const info = await db.execute(query);
      audit(req.user && req.user.id, 'write_query', 'ok', query.slice(0,1000)).catch(() => {});
      res.json({ success: true, info });
    } catch (e) {
      audit(req.user && req.user.id, 'write_query', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.get('/admin/devtools/files', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const dir = req.query.dir;
    if (!dir || !['commands','events'].includes(dir)) return res.json({ success: false, error: 'Invalid dir' });
    try {
      const base = path.resolve(`./${dir}`);
      async function walk(dirPath){
        const items = [];
        const entries = await fsp.readdir(dirPath, { withFileTypes: true });
        for (const e of entries) {
          const p = path.join(dirPath, e.name);
          if (e.isDirectory()) {
            items.push({ name: e.name, type: 'dir', path: p, children: await walk(p) });
          } else {
            items.push({ name: e.name, type: 'file', path: p });
          }
        }
        return items;
      }
      const tree = await walk(base);
      res.json({ success: true, tree });
    } catch (e) {
      res.json({ success: false, error: e.message });
    }
  });

  router.get('/admin/devtools/file', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const p = req.query.path;
    if (!p) return res.json({ success: false, error: 'Brak ścieżki' });
    try {
      const abs = path.resolve(p);
      const allowed = allowedFileDirs.some(d => abs.startsWith(d));
      if (!allowed) return res.json({ success: false, error: 'Dostęp zabroniony' });
      const content = await fsp.readFile(abs, 'utf8');
      res.json({ success: true, content, path: abs });
    } catch (e) {
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/file', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { path: p, content } = req.body;
    if (!p) return res.json({ success: false, error: 'Brak ścieżki' });
    try {
      const abs = path.resolve(p);
      const allowed = allowedFileDirs.some(d => abs.startsWith(d));
      if (!allowed) return res.json({ success: false, error: 'Dostęp zabroniony' });
      await fsp.writeFile(abs, content, 'utf8');
      audit(req.user && req.user.id, 'edit_file', 'ok', abs).catch(() => {});
      res.json({ success: true });
    } catch (e) {
      audit(req.user && req.user.id, 'edit_file', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/backup', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    try {
      if (!bot.backupManager) return res.json({ success: false, error: 'Backup manager not available' });
      await bot.backupManager.createBackup();
      const backups = await bot.backupManager.getBackupList();
      const latest = backups?.[0];
      audit(req.user && req.user.id, 'db_backup', 'ok', latest?.name || 'unknown').catch(() => {});
      res.json({ success: true, file: latest?.name || null });
    } catch (e) {
      audit(req.user && req.user.id, 'db_backup', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/restore', ensureAuthenticated, ensureBotAdmin, async (req, res) => {
    const { dbBase64, backupFile, confirm } = req.body;
    if (!dbBase64 && !backupFile) return res.json({ success: false, error: 'Brak pliku backupu' });
    if (!confirm) return res.json({ success: false, error: 'Potwierdź restore (confirm=true)' });
    try {
      if (!bot.backupManager) return res.json({ success: false, error: 'Backup manager not available' });
      let targetFile = backupFile;
      if (!targetFile && dbBase64) {
        const filename = `upload-${Date.now()}.sql`;
        const destPath = path.join(backupsDir, filename);
        const buf = Buffer.from(dbBase64, 'base64');
        await fsp.writeFile(destPath, buf);
        targetFile = filename;
      }
      const result = await bot.backupManager.restoreBackup(targetFile);
      audit(req.user && req.user.id, 'db_restore', result.success ? 'ok' : 'error', targetFile).catch(() => {});
      res.json({ success: result.success, ...result });
    } catch (e) {
      audit(req.user && req.user.id, 'db_restore', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  router.post('/admin/devtools/restart-bot', ensureAuthenticated, ensureBotAdmin, (req, res) => {
    const mode = process.env.AUTO_RESTART || '';
    try {
      if (mode === 'pm2' && process.env.PM2_NAME) {
        child_process.exec(`pm2 restart ${process.env.PM2_NAME}`, (err, stdout, stderr) => {
          if (err) { audit(req.user && req.user.id, 'restart_bot', 'error', err.message).catch(() => {}); return res.json({ success: false, error: err.message }); }
          audit(req.user && req.user.id, 'restart_bot', 'ok', `pm2:${process.env.PM2_NAME}`).catch(() => {});
          res.json({ success: true, stdout });
        });
        return;
      }
      if (mode === 'exit') {
        audit(req.user && req.user.id, 'restart_bot', 'ok', 'exit').catch(() => {});
        res.json({ success: true, msg: 'Exiting process (supervisor should restart)' });
        process.nextTick(() => process.exit(0));
        return;
      }
      audit(req.user && req.user.id, 'restart_bot', 'denied', mode || 'no-support').catch(() => {});
      res.json({ success: false, error: 'Restart nieobsługiwany na tym środowisku. Ustaw env AUTO_RESTART=pm2 i PM2_NAME lub AUTO_RESTART=exit' });
    } catch (e) {
      audit(req.user && req.user.id, 'restart_bot', 'error', e.message).catch(() => {});
      res.json({ success: false, error: e.message });
    }
  });

  return router;
};
