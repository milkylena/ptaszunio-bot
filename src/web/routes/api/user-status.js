module.exports = (bot) => {
  const express = require('express');
  const router = express.Router();

  router.get('/api/user/status', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) {
      return res.json({
        authenticated: true,
        user: {
          id: req.user.id,
          username: req.user.username,
          discriminator: req.user.discriminator,
          avatar: req.user.avatar,
          email: req.user.email,
        }
      });
    }
    res.json({ authenticated: false });
  });

  return router;
};
