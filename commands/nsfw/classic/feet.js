const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'feet',
    description: 'Losowy obraz NSFW feet.',
    type: 'feet',
    title: 'NSFW • Feet',
});
