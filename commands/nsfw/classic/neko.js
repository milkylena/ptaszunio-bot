const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'neko',
    description: 'Losowy obraz NSFW neko.',
    type: 'neko',
    title: 'NSFW • Neko',
});
