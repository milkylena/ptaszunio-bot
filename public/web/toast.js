(() => {
    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        return;
    }

    const TOAST_ID = 'pt-toast';
    const DOT_ID = 'pt-toast-dot';
    const MSG_ID = 'pt-toast-msg';

    let hideTimer = null;
    let isShowing = false;
    const queue = [];

    function ensureToastEl() {
        let el = document.getElementById(TOAST_ID);
        if (el) return el;

        el = document.createElement('div');
        el.id = TOAST_ID;
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.style.position = 'fixed';
        el.style.right = '20px';
        el.style.bottom = '20px';
        el.style.zIndex = '2000';
        el.style.maxWidth = 'min(520px, 92vw)';
        el.style.padding = '12px 14px';
        el.style.borderRadius = '14px';
        el.style.border = '1px solid rgba(255,255,255,0.10)';
        el.style.background = 'rgba(0,0,0,0.45)';
        el.style.backdropFilter = 'blur(14px)';
        el.style.webkitBackdropFilter = 'blur(14px)';
        el.style.boxShadow = '0 22px 60px rgba(0,0,0,0.45)';
        el.style.transform = 'translateY(120px)';
        el.style.opacity = '0';
        el.style.transition = 'transform 220ms ease, opacity 220ms ease';

        el.innerHTML = `
            <div style="display:flex; gap:12px; align-items:flex-start;">
                <div id="${DOT_ID}" style="margin-top:6px; width:10px; height:10px; border-radius:999px; background:#34d399; flex:0 0 auto;"></div>
                <div id="${MSG_ID}" style="color:#fff; font-size:14px; line-height:1.35; white-space:pre-wrap; word-break:break-word;"></div>
            </div>
        `;

        document.body.appendChild(el);
        return el;
    }

    function typeToColors(type) {
        const t = String(type || '').toLowerCase();
        if (t === 'error' || t === 'bad' || t === 'danger') return { dot: '#fb7185', border: 'rgba(251,113,133,0.35)' };
        if (t === 'warn' || t === 'warning') return { dot: '#fbbf24', border: 'rgba(251,191,36,0.30)' };
        if (t === 'info') return { dot: '#60a5fa', border: 'rgba(96,165,250,0.30)' };
        return { dot: '#34d399', border: 'rgba(52,211,153,0.30)' };
    }

    function hideToast() {
        const el = document.getElementById(TOAST_ID);
        if (!el) return;
        el.style.transform = 'translateY(120px)';
        el.style.opacity = '0';
        isShowing = false;
        clearTimeout(hideTimer);
        hideTimer = null;

        if (queue.length > 0) {
            const next = queue.shift();
            setTimeout(() => showToast(next.message, next.type, next.options), 120);
        }
    }

    function showToast(message, type = 'success', options = {}) {
        const text = String(message ?? '').trim();
        if (!text) return;

        if (isShowing) {
            queue.push({ message: text, type, options });
            return;
        }

        const el = ensureToastEl();
        const dot = document.getElementById(DOT_ID);
        const msg = document.getElementById(MSG_ID);

        const colors = typeToColors(type);
        if (dot) dot.style.background = colors.dot;
        el.style.borderColor = colors.border;
        if (msg) msg.textContent = text;

        isShowing = true;
        el.style.transform = 'translateY(0)';
        el.style.opacity = '1';

        clearTimeout(hideTimer);
        const durationMs = Number.isFinite(options?.durationMs) ? Math.max(800, options.durationMs) : 3200;
        hideTimer = setTimeout(hideToast, durationMs);
    }

    window.showToast = showToast;
})();
