const fs = require('fs').promises;
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

class BackupManager {
    constructor(bot, options = {}) {
        this.bot = bot;
        this.backupDir = options.backupDir || path.join(__dirname, '..', 'backups');
        this.maxBackups = options.maxBackups || 50;
        this.backupInterval = options.backupInterval || 24 * 60 * 60 * 1000;
        this.backupTimer = null;
        this.isBackingUp = false;
    }

    async initialize() {
        try {
            await fs.mkdir(this.backupDir, { recursive: true });

            this.startAutomatedBackups();

            this.bot.logger?.info(`System backup zainicjalizowany. Katalog: ${this.backupDir}`);
        } catch (error) {
            this.bot.logger?.error('Błąd inicjalizacji systemu backup:', error);
        }
    }

    startAutomatedBackups() {
        this.createBackup().catch(error => {
            this.bot.logger?.error('Błąd podczas początkowego backup:', error);
        });

        this.backupTimer = setInterval(() => {
            this.createBackup().catch(error => {
                this.bot.logger?.error('Błąd podczas automatycznego backup:', error);
            });
        }, this.backupInterval);

        this.bot.activeIntervals?.add(this.backupTimer);
    }

    async createBackup() {
        if (this.isBackingUp) {
            this.bot.logger?.warn('Backup już w trakcie, pomijam...');
            return;
        }

        this.isBackingUp = true;

        try {
            await fs.mkdir(this.backupDir, { recursive: true });
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const backupFileName = `backup-${timestamp}.sql`;
            const backupPath = path.join(this.backupDir, backupFileName);

            const host = process.env.MYSQL_HOST || '127.0.0.1';
            const port = process.env.MYSQL_PORT || '3306';
            const user = process.env.MYSQL_USER || 'root';
            const database = process.env.MYSQL_DATABASE || 'ptaszunio';
            const password = process.env.MYSQL_PASSWORD || '';

            const dumpCommand = `mysqldump --host=${host} --port=${port} --user=${user} --databases ${database} > "${backupPath}"`;
            await execAsync(dumpCommand, {
                env: { ...process.env, MYSQL_PWD: password }
            });

            this.bot.logger?.success(`Backup bazy danych utworzony: ${backupFileName}`);

            await this.cleanupOldBackups();

            await this.bot.logger.database(
                `Backup bazy danych utworzony`,
                `Plik: ${backupFileName}`,
                `Rozmiar: ${await this.getFileSize(backupPath)}`,
                `Timestamp: ${timestamp}`
            );

        } catch (error) {
            this.bot.logger?.error('Błąd podczas tworzenia backup:', error);
            await this.bot.errorHandler?.handleError('SYS-001', {
                operation: 'database_backup',
                error: error.message
            });
        } finally {
            this.isBackingUp = false;
        }
    }

    async getFileSize(filePath) {
        try {
            const stats = await fs.stat(filePath);
            const sizeInMB = (stats.size / (1024 * 1024)).toFixed(2);
            return `${sizeInMB} MB`;
        } catch {
            return 'Unknown';
        }
    }

    async cleanupOldBackups() {
        try {
            const files = await fs.readdir(this.backupDir);
            const backupFiles = files
                .filter(file => file.startsWith('backup-') && file.endsWith('.sql'))
                .map(file => ({
                    name: file,
                    path: path.join(this.backupDir, file),
                    timestamp: this.extractTimestamp(file)
                }))
                .filter(file => file.timestamp)
                .sort((a, b) => b.timestamp - a.timestamp);

            if (backupFiles.length > this.maxBackups) {
                const filesToDelete = backupFiles.slice(this.maxBackups);

                for (const file of filesToDelete) {
                    await fs.unlink(file.path);
                    this.bot.logger?.info(`Usunięto stary backup: ${file.name}`);
                }

                this.bot.logger?.info(`Oczyszczono ${filesToDelete.length} starych backup'ów`);
            }
        } catch (error) {
            this.bot.logger?.error('Błąd podczas czyszczenia starych backup:', error);
        }
    }

    extractTimestamp(filename) {
        const match = filename.match(/backup-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)\.sql/);
        if (match) {
            try {
                return new Date(match[1].replace(/-/g, ':')).getTime();
            } catch {
                return null;
            }
        }
        return null;
    }

    async getBackupList() {
        try {
            const files = await fs.readdir(this.backupDir);
            const backupFiles = files
                .filter(file => file.startsWith('backup-') && file.endsWith('.sql'))
                .map(async file => {
                    const filePath = path.join(this.backupDir, file);
                    const stats = await fs.stat(filePath);
                    return {
                        name: file,
                        size: stats.size,
                        sizeFormatted: await this.getFileSize(filePath),
                        created: stats.birthtime,
                        timestamp: this.extractTimestamp(file)
                    };
                });

            const backups = await Promise.all(backupFiles);
            return backups.sort((a, b) => b.timestamp - a.timestamp);
        } catch (error) {
            this.bot.logger?.error('Błąd podczas pobierania listy backup:', error);
            return [];
        }
    }

    async restoreBackup(backupFileName) {
        try {
            const backupPath = path.join(this.backupDir, backupFileName);
            await fs.access(backupPath);

            const host = process.env.MYSQL_HOST || '127.0.0.1';
            const port = process.env.MYSQL_PORT || '3306';
            const user = process.env.MYSQL_USER || 'root';
            const database = process.env.MYSQL_DATABASE || 'ptaszunio';
            const password = process.env.MYSQL_PASSWORD || '';

            const emergencyBackup = path.join(this.backupDir, `emergency-${Date.now()}.sql`);
            const dumpCommand = `mysqldump --host=${host} --port=${port} --user=${user} --databases ${database} > "${emergencyBackup}"`;
            await execAsync(dumpCommand, {
                env: { ...process.env, MYSQL_PWD: password }
            });

            const restoreCommand = `mysql --host=${host} --port=${port} --user=${user} ${database} < "${backupPath}"`;
            await execAsync(restoreCommand, {
                env: { ...process.env, MYSQL_PWD: password }
            });

            this.bot.logger?.success(`Baza danych przywrócona z backup: ${backupFileName}`);
            this.bot.logger?.info(`Backup bezpieczeństwa utworzony: ${path.basename(emergencyBackup)}`);

            return { success: true, emergencyBackup: path.basename(emergencyBackup) };
        } catch (error) {
            this.bot.logger?.error('Błąd podczas przywracania backup:', error);
            await this.bot.errorHandler?.handleError('DB-001', {
                operation: 'database_restore',
                backupFile: backupFileName,
                error: error.message
            });
            return { success: false, error: error.message };
        }
    }

    async getStats() {
        try {
            const backups = await this.getBackupList();
            const totalSize = backups.reduce((sum, backup) => sum + backup.size, 0);

            return {
                totalBackups: backups.length,
                totalSize,
                totalSizeFormatted: this.formatBytes(totalSize),
                oldestBackup: backups.length > 0 ? backups[backups.length - 1].created : null,
                newestBackup: backups.length > 0 ? backups[0].created : null,
                backupDir: this.backupDir,
                maxBackups: this.maxBackups,
                backupInterval: this.backupInterval / (60 * 60 * 1000),
                isBackingUp: this.isBackingUp
            };
        } catch (error) {
            return { error: error.message };
        }
    }

    formatBytes(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    stop() {
        if (this.backupTimer) {
            clearInterval(this.backupTimer);
            this.bot.activeIntervals?.delete(this.backupTimer);
            this.backupTimer = null;
        }
    }
}

module.exports = BackupManager;
