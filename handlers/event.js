const fs = require("fs").promises;
const path = require("path");

async function loadEventsRecursive(dir) {
    let files = [];
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            const subFiles = await loadEventsRecursive(fullPath);
            files = files.concat(subFiles);
        } else if (entry.name.endsWith(".js")) {
            files.push(fullPath);
        }
    }

    return files;
}

module.exports = async (bot) => {
    const eventsPath = path.join(__dirname, "../events");
    const eventFiles = await loadEventsRecursive(eventsPath);
    const logs = [];

    let loaded = 0;
    for (const filePath of eventFiles) {
        try {
            const relative = path.relative(eventsPath, filePath);
            if (relative.startsWith("--")) continue;

            delete require.cache[require.resolve(filePath)];
            const event = require(filePath);
            const name = event.name || path.basename(filePath, ".js");

            if (typeof event.execute === "function") {
                event.once
                    ? bot.once(name, (...args) => event.execute(...args, bot))
                    : bot.on(name, (...args) => event.execute(...args, bot));
                loaded++;
                if (bot.config.verboseLogs) logs.push(`✅ ${name} — załadowano`);
            } else {
                if (bot.config.verboseLogs) logs.push(`ℹ️ ${name} — bez execute()`);
            }
        } catch (err) {
            logs.push(`❌ Błąd przy ładowaniu eventu: ${filePath} — ${err.message}`);
        }
    }

    bot.logger.debug(`Eventy załadowane: ${loaded}`);
    if (bot.config.verboseLogs) bot.logger.info(logs.join("\n"));
};
