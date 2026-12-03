module.exports = function registerShutdownHandlers(Ptaszunio) {
  const fatalExitEnabled = process.env.EXIT_ON_FATAL_PROCESS_ERROR !== 'false';
  let fatalExitScheduled = false;

  const scheduleFatalExit = (type, errorLike) => {
    if (!fatalExitEnabled || fatalExitScheduled) return;
    fatalExitScheduled = true;

    Ptaszunio.lastFatalProcessError = {
      type,
      at: new Date().toISOString(),
      message: errorLike?.message || String(errorLike),
    };

    setTimeout(() => {
      try {
        console.error(`[${type}] Koncze proces po fatalnym bledzie, aby wymusic restart.`);
      } finally {
        process.exit(1);
      }
    }, 250).unref?.();
  };

  const gracefulShutdown = async (signal) => {
    console.log(`\n[${signal}] Otrzymano sygnał zamknięcia. Rozpoczynam graceful shutdown...`);
    try {
      Ptaszunio.logger?.info('Wyłączam akceptację nowych komend...');

      if (Ptaszunio.backupManager && typeof Ptaszunio.backupManager.stop === 'function') {
        Ptaszunio.backupManager.stop();
        Ptaszunio.logger?.info('System backup zatrzymany.');
      }

      if (Ptaszunio.activeIntervals) {
        for (const interval of Ptaszunio.activeIntervals) clearInterval(interval);
        if (typeof Ptaszunio.activeIntervals.clear === 'function') Ptaszunio.activeIntervals.clear();
      }

      if (Ptaszunio.gcInterval) clearInterval(Ptaszunio.gcInterval);
      if (Ptaszunio.memoryCheckInterval) clearInterval(Ptaszunio.memoryCheckInterval);

      if (Ptaszunio.db && typeof Ptaszunio.db.close === 'function') {
        try { Ptaszunio.db.close(); Ptaszunio.logger?.info('Połączenie z bazą danych zamknięte.'); } catch {}
      }

      try { await Ptaszunio.destroy(); Ptaszunio.logger?.success('Bot został bezpiecznie wyłączony.'); } catch (err) {}
      process.exit(0);
    } catch (error) {
      console.error('Błąd podczas graceful shutdown:', error);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGUSR2', () => gracefulShutdown('SIGUSR2'));

  process.on('uncaughtException', async (error) => {
    Ptaszunio.logger?.error('UNCAUGHT EXCEPTION:', error);
    if (global.errorLogger && typeof global.errorLogger.logError === 'function') await global.errorLogger.logError(error, { type: 'uncaughtException' });
    scheduleFatalExit('uncaughtException', error);
  });

  process.on('unhandledRejection', async (reason, promise) => {
    Ptaszunio.logger?.error('UNHANDLED REJECTION:', reason);
    if (global.errorLogger) {
      const error = reason instanceof Error ? reason : new Error(String(reason));
      try { await global.errorLogger.logError(error, { type: 'unhandledRejection', promise: promise?.toString?.() }); } catch {}
      scheduleFatalExit('unhandledRejection', error);
      return;
    }
    scheduleFatalExit('unhandledRejection', reason);
  });
};
