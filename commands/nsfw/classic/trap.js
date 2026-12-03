const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'trap',
    description: 'Losowy obraz NSFW trap.',
    type: 'trap',
    title: 'NSFW • Trap',
});
