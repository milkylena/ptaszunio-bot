const djs = require("discord.js");
const db = require('../../utils/mysql');
const { getCommandMessages, formatMessageTree } = require('../../utils/commandMessages');
const { ADS_SUPPORT_GUILD_ID, ADS_ROLE_ID } = require('../../utils/adsRole');

const DEFAULTS = {
    messages: {
        guildNotFound: '❌ Nie znaleziono gildii o ID **{{guildId}}**.',
        noUsers: '⚠️ Nie znaleziono żadnych użytkowników w tabeli `ads`.',
    },
    embeds: {
        startedTitle: '👥 Nadawanie ról rozpoczęte',
        startedDescription: 'Znaleziono **{{count}}** użytkowników w bazie.\nTrwa nadawanie ról...',
        completedTitle: '✅ Nadawanie zakończone',
        completedDescription:
            'Przetworzono wszystkich **{{count}}** użytkowników.\n\n✅ Nadano: **{{added}}**\n⚪ Pominięto: **{{skipped}}**\n❌ Błędy: **{{failed}}**',
        footer: 'Przetworzono {{index}}/{{count}}',
    },
    fields: {
        added: '✅ Nadano',
        skipped: '⚪ Pominięto',
        failed: '❌ Błędy',
    },
    logs: {
        start: '🚀 Start nadawania ról ({{count}} użytkowników)...',
        completed: '📜 Zakończono proces nadawania ról:',
        added: '✅ Nadano: {{count}}',
        skipped: '⚪ Pominięto: {{count}}',
        failed: '❌ Błędy: {{count}}',
        errorsHeader: '\n🔍 Lista błędów:',
        notFound: '{{userId}} — nie znaleziono na serwerze ({{errorMessage}})',
        memberMissing: '{{userId}} — member == undefined',
        addedRole: '✅ {{tag}} ({{userId}}) — nadano rolę.',
        failedRole: '❌ Błąd przy {{userId}}: {{errorMessage}}',
    },
};

module.exports = {
    data: new djs.SlashCommandSubcommandBuilder()
        .setName("giveadsrole")
        .setDescription("Nadaje rolę właścicielom serwerów z tabeli ads."),

    async run(interaction, bot) {
        const messages = getCommandMessages(bot, 'devtools-giveadsrole', DEFAULTS);

        const guildId = ADS_SUPPORT_GUILD_ID;
        const roleId = ADS_ROLE_ID;
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            return interaction.reply({
                content: formatMessageTree(messages.messages.guildNotFound, { guildId }),
                ephemeral: true,
            });
        }

        await guild.members.fetch();

        const users = await db.query('SELECT DISTINCT userId FROM ads');
        if (!users.length)
            return interaction.reply({
                content: formatMessageTree(messages.messages.noUsers),
                ephemeral: true,
            });

        const embed = new djs.EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle(formatMessageTree(messages.embeds.startedTitle))
            .setDescription(formatMessageTree(messages.embeds.startedDescription, { count: users.length }))
            .addFields(
                { name: messages.fields.added, value: "0", inline: true },
                { name: messages.fields.skipped, value: "0", inline: true },
                { name: messages.fields.failed, value: "0", inline: true }
            )
            .setTimestamp();

        const statusMsg = await interaction.reply({ embeds: [embed], fetchReply: true });

        let index = 0;
        let added = 0;
        let skipped = 0;
        let failed = 0;

        const errors = [];

        function updateEmbed() {
            embed.data.fields[0].value = `${added}`;
            embed.data.fields[1].value = `${skipped}`;
            embed.data.fields[2].value = `${failed}`;
            embed.setFooter({ text: formatMessageTree(messages.embeds.footer, { index, count: users.length }) });
            statusMsg.edit({ embeds: [embed] }).catch(() => {});
        }

async function processNext() {
    if (index >= users.length) {
        embed
            .setColor(0x57f287)
            .setTitle(formatMessageTree(messages.embeds.completedTitle))
            .setDescription(
                formatMessageTree(messages.embeds.completedDescription, {
                    count: users.length,
                    added,
                    skipped,
                    failed,
                })
            )
            .setTimestamp();
        await statusMsg.edit({ embeds: [embed] });

        console.log(messages.logs.completed);
        console.log(formatMessageTree(messages.logs.added, { count: added }));
        console.log(formatMessageTree(messages.logs.skipped, { count: skipped }));
        console.log(formatMessageTree(messages.logs.failed, { count: failed }));
        if (errors.length) {
            console.log(messages.logs.errorsHeader);
            errors.forEach((e) => console.log(`- ${e}`));
        }
        return;
    }

    const userId = users[index].userId;
    index++;

    let member;
    try {
        member = await guild.members.cache.get(userId);
    } catch (err) {
        skipped++;
        errors.push(formatMessageTree(messages.logs.notFound, { userId, errorMessage: err.message }));
        updateEmbed();
        return setTimeout(processNext, 1000);
    }

    if (!member || !member.roles) {
        skipped++;
        errors.push(formatMessageTree(messages.logs.memberMissing, { userId }));
        updateEmbed();
        return setTimeout(processNext, 1000);
    }

    if (member.roles.cache.has(roleId)) {
        skipped++;
        updateEmbed();
        return setTimeout(processNext, 1000);
    }

    try {
        await member.roles.add(roleId);
        added++;
        console.log(formatMessageTree(messages.logs.addedRole, { tag: member.user.tag, userId }));
    } catch (err) {
        failed++;
        errors.push(`${userId} — ${err.message}`);
        console.log(formatMessageTree(messages.logs.failedRole, { userId, errorMessage: err.message }));
    }

    updateEmbed();
    setTimeout(processNext, 1000);
}

        console.log(formatMessageTree(messages.logs.start, { count: users.length }));
        processNext();
    },
};
