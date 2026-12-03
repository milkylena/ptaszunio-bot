const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'bdsm',
    description: 'Losowy obraz NSFW BDSM.',
    type: 'bdsm',
    title: 'NSFW • BDSM',
});
