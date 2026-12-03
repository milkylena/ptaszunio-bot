const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'waifu',
    description: 'Losowy obraz NSFW waifu.',
    type: 'waifu',
    title: 'NSFW • Waifu',
});
