const express = require('express');
const router = express.Router();

router.use('/badges', require('./badges'));
router.use('/custom-links', require('./custom-links'));

module.exports = router;
