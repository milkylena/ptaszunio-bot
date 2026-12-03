const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'cosplay',
    description: 'Losowy obraz NSFW cosplay.',
    type: 'cosplay',
    title: 'NSFW • Cosplay',
});
