module.exports = (app) => {
    try {
        const securityAudit = require('../../../utils/securityLogger');
        if (securityAudit && typeof securityAudit.requestLogger === 'function') {
            app.use(securityAudit.requestLogger);
        }
    } catch (e) {
        console.error('[WEB][AUDIT] Failed to attach request logger:', e.message);
    }
};
