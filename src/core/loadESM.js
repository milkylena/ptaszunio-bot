let loadedChalk, loadedConsola, loadedFiglet, loadedGradient, loadedBoxen;

async function loadESM() {
    try {
        ({ default: loadedChalk } = await import('chalk'));
        ({ default: loadedConsola } = await import('consola'));
        ({ default: loadedFiglet } = await import('figlet'));
        ({ default: loadedGradient } = await import('gradient-string'));
        ({ default: loadedBoxen } = await import('boxen'));
        
        return { 
            chalk: loadedChalk, 
            consola: loadedConsola, 
            figlet: loadedFiglet, 
            gradient: loadedGradient,
            boxen: loadedBoxen
        };
    } catch (e) {
        console.error('[BŁĄD KRYTYCZNY] Nie udało się załadować modułów kolorowania', e);
        
        const createFallback = () => (text) => text;
        loadedChalk = {
            green: createFallback(), red: createFallback(), yellow: createFallback(),
            blue: createFallback(), magenta: createFallback(), white: createFallback(),
            grey: createFallback(), bold: createFallback(), rgb: () => createFallback(),
            bgRed: { white: createFallback() }, cyan: createFallback(), gray: createFallback()
        };
        
        loadedConsola = {
            create: () => ({
                info: console.info, success: console.log, warn: console.warn,
                error: console.error, start: console.log, fatal: console.error,
                debug: console.debug, ready: console.log, 
            }),
        };
        
        loadedFiglet = { textSync: (text) => text };
        loadedGradient = { 
            pastel: () => createFallback(),
            rainbow: () => createFallback(),
            retro: () => createFallback() 
        };
        loadedBoxen = (text) => text;
        
        return { 
            chalk: loadedChalk, 
            consola: loadedConsola, 
            figlet: loadedFiglet, 
            gradient: loadedGradient,
            boxen: loadedBoxen
        };
    }
}

module.exports = { loadESM };
