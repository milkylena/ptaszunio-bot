const express = require('express');
const jwt = require('jsonwebtoken');
const router = express.Router();

module.exports = (bot) => {
    router.get('/auth/desktop', (req, res) => {
        if (!req.isAuthenticated()) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Please authenticate via Discord first',
            });
        }

        try {
            const username = req.user?.username || req.user?.id || 'Unknown';
            const avatarHash = req.user?.avatar;
            const avatarUrl = avatarHash
                ? `https://cdn.discordapp.com/avatars/${req.user.id}/${avatarHash}.png?size=128`
                : '';

            const token = jwt.sign(
                {
                    userId: req.user.id,
                    email: req.user.email || req.user._json?.email || '',
                    username: username,
                },
                process.env.JWT_SECRET || 'your-secret-key-change-this',
                { expiresIn: '24h' },
            );

            const escapeHtml = (value) =>
                String(value)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;');

            const payloadJson = JSON.stringify({
                type: 'AUTH_TOKEN',
                token,
                userId: req.user.id,
                username: username,
                avatar: avatarUrl,
            });

            res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Authenticating...</title>
            <meta name="desktop-auth-token" content="${escapeHtml(token)}" />
            <meta name="desktop-auth-user-id" content="${escapeHtml(req.user.id)}" />
            <meta name="desktop-auth-username" content="${escapeHtml(username)}" />
            <meta name="desktop-auth-avatar" content="${escapeHtml(avatarUrl)}" />
            <style>
              body {
                margin: 0;
                padding: 0;
                background: #1a1a2e;
                color: #fff;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100vh;
              }
              .container {
                text-align: center;
              }
              h1 { font-size: 24px; margin-bottom: 10px; }
              p { font-size: 14px; color: #999; }
              .spinner {
                width: 40px;
                height: 40px;
                margin: 20px auto;
                border: 3px solid #805ad5;
                border-top: 3px solid #d946ef;
                border-radius: 50%;
                animation: spin 1s linear infinite;
              }
              @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
              }
            </style>
          </head>
          <body>
            <div class="container">
              <h1>Zalogowywanie...</h1>
              <div class="spinner"></div>
              <p>To okno samo się zamknie...</p>
            </div>
            <script>
              try {
                const payload = ${payloadJson};
                if (window.opener && !window.opener.closed) {
                  window.opener.postMessage(payload, '*');
                }
              } catch (e) {}

              setTimeout(() => window.close(), 1000);
            </script>
          </body>
        </html>
      `);
        } catch (error) {
            console.error('[DESKTOP-AUTH] Error generating token:', error);
            res.status(500).json({
                error: 'Token generation failed',
                message: error.message,
            });
        }
    });

    return router;
};
