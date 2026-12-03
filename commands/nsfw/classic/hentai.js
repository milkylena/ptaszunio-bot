const { createNsfwSubcommand } = require('../../../utils/nsfwCommandFactory');

module.exports = createNsfwSubcommand({
    name: 'hentai',
    description: 'Losowy obraz NSFW hentai.',
    type: 'hentai',
    title: 'NSFW • Hentai',
});
