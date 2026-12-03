const logsHandler = require('./logsHandler');
module.exports = {
    name: 'guildMemberUpdate',
    once: false,
    async execute(oldMember, newMember, bot) {
    const guildId = newMember.guild.id;
    
    if (oldMember.nickname !== newMember.nickname) {
        logsHandler.execute({
            guildId: guildId,
            type: 'member_update',
            user: newMember.user,
            channel: null,
            message: null,
            extra: {
                type: 'nickname',
                old: oldMember.nickname,
                new: newMember.nickname
            }
        }, bot);
    }
    
    if (!oldMember.roles.cache.equals(newMember.roles.cache)) {
        const addedRoles = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id));
        const removedRoles = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id));
        
        if (addedRoles.size > 0 || removedRoles.size > 0) {
            logsHandler.execute({
                guildId: guildId,
                type: 'member_update',
                user: newMember.user,
                channel: null,
                message: null,
                extra: {
                    type: 'roles',
                    added: addedRoles.map(r => r.name),
                    removed: removedRoles.map(r => r.name)
                }
            }, bot);
        }
    }

    },
};
