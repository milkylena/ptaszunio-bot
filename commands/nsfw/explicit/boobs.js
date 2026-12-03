const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'boobs',
    description: 'Losowy obraz NSFW boobs.',
    type: 'boobs',
    title: 'NSFW • Boobs',
});
