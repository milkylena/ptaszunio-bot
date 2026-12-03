const MAX_HISTORY = 100;

function createState() {
    return {
        process: {
            rssMB: 0,
            heapUsedMB: 0,
            heapTotalMB: 0,
            externalMB: 0,
            cpuPercent: 0,
            eventLoopLagMs: 0,
            updatedAt: null,
        },
        db: {
            totalQueries: 0,
            totalDurationMs: 0,
            slowQueries: [],
            recentQueries: [],
        },
        tasks: new Map(),
    };
}

function pushBounded(list, item, max = MAX_HISTORY) {
    list.push(item);
    if (list.length > max) {
        list.splice(0, list.length - max);
    }
}

const state = global.__PTASZUNIO_RUNTIME_METRICS__ || createState();
global.__PTASZUNIO_RUNTIME_METRICS__ = state;

function updateProcessSnapshot(snapshot) {
    state.process = {
        ...state.process,
        ...snapshot,
        updatedAt: new Date().toISOString(),
    };
}

function recordDbQuery(entry) {
    const normalized = {
        ...entry,
        timestamp: entry?.timestamp || new Date().toISOString(),
    };

    state.db.totalQueries += 1;
    state.db.totalDurationMs += normalized.durationMs || 0;
    pushBounded(state.db.recentQueries, normalized, 50);

    if (normalized.slow) {
        pushBounded(state.db.slowQueries, normalized, 50);
    }
}

function recordTaskRun(name, entry) {
    const previous = state.tasks.get(name) || {
        totalRuns: 0,
        totalDurationMs: 0,
        avgDurationMs: 0,
        lastStartedAt: null,
        lastFinishedAt: null,
        lastDurationMs: 0,
        lastStatus: 'idle',
        lastError: null,
        skippedOverlaps: 0,
    };

    const next = {
        ...previous,
        ...entry,
        totalRuns: previous.totalRuns + (entry.incrementRuns ? 1 : 0),
        totalDurationMs: previous.totalDurationMs + (entry.durationMs || 0),
        lastStartedAt: entry.lastStartedAt || previous.lastStartedAt,
        lastFinishedAt: entry.lastFinishedAt || previous.lastFinishedAt,
        lastDurationMs: entry.durationMs ?? previous.lastDurationMs,
        lastStatus: entry.lastStatus || previous.lastStatus,
        lastError: entry.lastError ?? previous.lastError,
        skippedOverlaps: previous.skippedOverlaps + (entry.incrementSkipped ? 1 : 0),
    };

    next.avgDurationMs = next.totalRuns > 0 ? Math.round(next.totalDurationMs / next.totalRuns) : 0;
    state.tasks.set(name, next);
}

function getSnapshot() {
    return {
        process: { ...state.process },
        db: {
            totalQueries: state.db.totalQueries,
            totalDurationMs: state.db.totalDurationMs,
            averageDurationMs: state.db.totalQueries > 0 ? Math.round(state.db.totalDurationMs / state.db.totalQueries) : 0,
            slowQueries: [...state.db.slowQueries],
            recentQueries: [...state.db.recentQueries],
        },
        tasks: Array.from(state.tasks.entries()).map(([name, value]) => ({ name, ...value })),
    };
}

module.exports = {
    updateProcessSnapshot,
    recordDbQuery,
    recordTaskRun,
    getSnapshot,
};
