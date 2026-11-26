import { isTouchDevice, reducedMotion } from './ambient.js';

export function initMagnet() {
    if (isTouchDevice() || reducedMotion()) return;

    const maxPull = 6;
    const radius = 60;

    document.addEventListener('pointermove', (e) => {
        document.querySelectorAll('[data-fx-magnet]').forEach((el) => {
            if (el.disabled) {
                el.style.transform = '';
                return;
            }
            const rect = el.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dx = e.clientX - cx;
            const dy = e.clientY - cy;
            const dist = Math.hypot(dx, dy);

            if (dist < radius && dist > 0) {
                const strength = (1 - dist / radius) * maxPull;
                const tx = (dx / dist) * strength;
                const ty = (dy / dist) * strength;
                el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
            } else if (el.style.transform) {
                el.style.transform = '';
            }
        });
    }, { passive: true });
}
