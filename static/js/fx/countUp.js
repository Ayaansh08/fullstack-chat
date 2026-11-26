import { reducedMotion } from './ambient.js';

export function animateCountUp(el, target, suffix = '') {
    if (!el) return;
    const numeric = Number(target);
    if (!Number.isFinite(numeric)) {
        el.textContent = `${target}${suffix}`;
        return;
    }
    if (reducedMotion() || document.hidden) {
        el.textContent = `${numeric.toLocaleString()}${suffix}`;
        return;
    }

    const duration = 900;
    const isFloat = !Number.isInteger(numeric);
    const start = performance.now();

    function frame(now) {
        if (document.hidden) {
            el.textContent = `${numeric.toLocaleString()}${suffix}`;
            return;
        }
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = numeric * eased;
        el.textContent = isFloat
            ? `${val.toFixed(1)}${suffix}`
            : `${Math.round(val).toLocaleString()}${suffix}`;
        if (t < 1) {
            requestAnimationFrame(frame);
        } else {
            el.textContent = `${numeric.toLocaleString()}${suffix}`;
        }
    }
    requestAnimationFrame(frame);
}

export function initCountUp() {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const el = entry.target;
            observer.unobserve(el);
            if (el.dataset.countupRan) return;
            el.dataset.countupRan = '1';
            const target = el.dataset.target;
            const suffix = el.dataset.suffix || '';
            if (target !== undefined) {
                animateCountUp(el, target, suffix);
            }
        });
    }, { threshold: 0.2 });

    document.querySelectorAll('[data-fx-countup]').forEach((el) => observer.observe(el));
}
