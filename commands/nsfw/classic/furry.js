const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'furry',
    description: 'Losowy obraz NSFW furry.',
    type: 'furry',
    title: 'NSFW • Furry',
});
