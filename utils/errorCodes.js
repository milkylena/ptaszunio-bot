class ErrorCode {
    constructor(code, developerMessage, userMessage, category = 'GENERAL') {
        this.code = code;
        this.developerMessage = developerMessage;
        this.userMessage = userMessage;
        this.category = category;
    }

    toString() {
        return `[${this.category}-${this.code}] ${this.developerMessage}`;
    }

    getUserMessage() {
        return this.userMessage;
    }
}

const ERROR_CODES = {
    CMD_PERMISSION_DENIED: new ErrorCode('001', 'User lacks required permissions to execute this command', 'Nie masz wystarczających uprawnień do wykonania tej komendy.', 'CMD'),
    CMD_COOLDOWN_ACTIVE: new ErrorCode('002', 'Command is on cooldown for this user', 'Ta komenda jest jeszcze niedostępna. Spróbuj ponownie za chwilę.', 'CMD'),
    CMD_INVALID_SYNTAX: new ErrorCode('003', 'Command syntax is invalid or missing required parameters', 'Nieprawidłowa składnia komendy. Sprawdź pomoc dla tej komendy.', 'CMD'),
    CMD_NOT_FOUND: new ErrorCode('004', 'Requested command was not found in the command registry', 'Komenda nie została znaleziona.', 'CMD'),
    CMD_EXECUTION_FAILED: new ErrorCode('005', 'Command execution failed due to internal error', 'Wystąpił błąd podczas wykonywania komendy. Spróbuj ponownie później.', 'CMD'),
    CMD_TIMEOUT: new ErrorCode('006', 'Command execution timed out', 'Komenda zajmuje zbyt dużo czasu. Spróbuj ponownie później.', 'CMD'),
    CMD_DATABASE_ERROR: new ErrorCode('007', 'Database operation failed during command execution', 'Wystąpił błąd bazy danych. Spróbuj ponownie później.', 'CMD'),
    CMD_API_ERROR: new ErrorCode('008', 'External API call failed during command execution', 'Wystąpił błąd połączenia z zewnętrznym serwisem.', 'CMD'),

    USR_BANNED: new ErrorCode('001', 'User is globally banned from using the bot', 'Twoje konto zostało zablokowane.', 'USR'),
    USR_NOT_VERIFIED: new ErrorCode('002', 'User has not completed verification process', 'Musisz ukończyć proces weryfikacji, aby korzystać z tej funkcji.', 'USR'),
    USR_RATE_LIMITED: new ErrorCode('003', 'User has exceeded rate limit', 'Wysyłasz zbyt wiele żądań. Poczekaj chwilę przed następną próbą.', 'USR'),
    USR_LOCKED_OUT: new ErrorCode('004', 'User account is temporarily locked', 'Twoje konto zostało tymczasowo zablokowane.', 'USR'),

    GLD_NOT_IN_GUILD: new ErrorCode('001', 'Bot is not present in the specified guild', 'Bot nie jest obecny na tym serwerze.', 'GLD'),
    GLD_MISSING_PERMISSIONS: new ErrorCode('002', 'Bot lacks required permissions in the guild', 'Bot nie ma wystarczających uprawnień na tym serwerze.', 'GLD'),
    GLD_INVALID_CONFIG: new ErrorCode('003', 'Guild configuration is invalid or corrupted', 'Konfiguracja serwera jest nieprawidłowa.', 'GLD'),
    GLD_PREMIUM_REQUIRED: new ErrorCode('004', 'Feature requires premium subscription', 'Ta funkcja wymaga aktywnego statusu Premium.', 'GLD'),

    DB_CONNECTION_FAILED: new ErrorCode('001', 'Failed to connect to database', 'Wystąpił błąd połączenia z bazą danych.', 'DB'),
    DB_QUERY_FAILED: new ErrorCode('002', 'Database query execution failed', 'Wystąpił błąd podczas przetwarzania danych.', 'DB'),
    DB_RECORD_NOT_FOUND: new ErrorCode('003', 'Requested record was not found in database', 'Nie znaleziono żądanych danych.', 'DB'),
    DB_DUPLICATE_ENTRY: new ErrorCode('004', 'Attempted to create duplicate database entry', 'Taki wpis już istnieje.', 'DB'),

    NET_REQUEST_TIMEOUT: new ErrorCode('001', 'Network request timed out', 'Żądanie zajmuje zbyt dużo czasu. Spróbuj ponownie.', 'NET'),
    NET_CONNECTION_FAILED: new ErrorCode('002', 'Failed to establish network connection', 'Wystąpił błąd połączenia sieciowego.', 'NET'),
    NET_API_UNAVAILABLE: new ErrorCode('003', 'External API service is unavailable', 'Serwis zewnętrzny jest tymczasowo niedostępny.', 'NET'),
    NET_INVALID_RESPONSE: new ErrorCode('004', 'Received invalid response from external service', 'Otrzymano nieprawidłową odpowiedź z serwera.', 'NET'),

    FS_FILE_NOT_FOUND: new ErrorCode('001', 'Requested file was not found', 'Plik nie został znaleziony.', 'FS'),
    FS_PERMISSION_DENIED: new ErrorCode('002', 'File system permission denied', 'Brak uprawnień do dostępu do pliku.', 'FS'),
    FS_DISK_FULL: new ErrorCode('003', 'Disk storage is full', 'Brak miejsca na dysku.', 'FS'),
    FS_INVALID_FORMAT: new ErrorCode('004', 'File format is invalid or unsupported', 'Nieprawidłowy format pliku.', 'FS'),

    SEC_INVALID_TOKEN: new ErrorCode('001', 'Authentication token is invalid or expired', 'Sesja wygasła. Zaloguj się ponownie.', 'SEC'),
    SEC_UNAUTHORIZED_ACCESS: new ErrorCode('002', 'Unauthorized access attempt detected', 'Nieautoryzowany dostęp.', 'SEC'),
    SEC_SUSPICIOUS_ACTIVITY: new ErrorCode('003', 'Suspicious activity detected', 'Wykryto podejrzaną aktywność.', 'SEC'),
    SEC_ENCRYPTION_FAILED: new ErrorCode('004', 'Data encryption/decryption failed', 'Wystąpił błąd szyfrowania.', 'SEC'),

    SYS_MEMORY_ERROR: new ErrorCode('001', 'System memory allocation failed', 'Wystąpił błąd pamięci systemu.', 'SYS'),
    SYS_CPU_OVERLOAD: new ErrorCode('002', 'System CPU is overloaded', 'System jest przeciążony. Spróbuj ponownie później.', 'SYS'),
    SYS_SERVICE_UNAVAILABLE: new ErrorCode('003', 'Service is temporarily unavailable', 'Usługa jest tymczasowo niedostępna.', 'SYS'),
    SYS_MAINTENANCE: new ErrorCode('004', 'System is under maintenance', 'System jest w trakcie konserwacji.', 'SYS')
};

class ErrorHandler {
    constructor(bot) {
        this.bot = bot;
    }

    getErrorCode(codeString) {
        return ERROR_CODES[codeString] || null;
    }

    createError(error, context = {}) {
        let errorCode;

        if (typeof error === 'string') {
            errorCode = this.getErrorCode(error);
            if (!errorCode) {
                errorCode = new ErrorCode('999', `Unknown error code: ${error}`, 'Wystąpił nieznany błąd.', 'UNK');
            }
        } else if (error instanceof ErrorCode) {
            errorCode = error;
        } else {
            errorCode = ERROR_CODES.SYS_SERVICE_UNAVAILABLE;
        }

        const errorId = this.generateErrorId();
        const timestamp = new Date().toISOString();

        return {
            id: errorId,
            code: errorCode.code,
            category: errorCode.category,
            fullCode: `${errorCode.category}-${errorCode.code}`,
            developerMessage: errorCode.developerMessage,
            userMessage: errorCode.getUserMessage(),
            context,
            timestamp,
            stack: context.stack || null
        };
    }

    async handleError(error, context = {}, logToDiscord = true) {
        const errorResponse = this.createError(error, context);

        console.error(`[${errorResponse.fullCode}] ${errorResponse.developerMessage}`, {
            id: errorResponse.id,
            context: errorResponse.context,
            timestamp: errorResponse.timestamp
        });

        if (logToDiscord && this.bot?.logger) {
            await this.bot.logger.error(
                `[${errorResponse.fullCode}] ${errorResponse.developerMessage}`,
                `ID: ${errorResponse.id}`,
                `Context: ${JSON.stringify(errorResponse.context, null, 2)}`
            );
        }

        return errorResponse;
    }

    generateErrorId() {
        return `ERR-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    getAllErrorCodes() {
        const categorized = {};

        Object.values(ERROR_CODES).forEach(errorCode => {
            if (!categorized[errorCode.category]) {
                categorized[errorCode.category] = [];
            }
            categorized[errorCode.category].push({
                code: errorCode.code,
                fullCode: `${errorCode.category}-${errorCode.code}`,
                developerMessage: errorCode.developerMessage,
                userMessage: errorCode.userMessage
            });
        });

        return categorized;
    }
}

module.exports = {
    ErrorCode,
    ERROR_CODES,
    ErrorHandler
};
