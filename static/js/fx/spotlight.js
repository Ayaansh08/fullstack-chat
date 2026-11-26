import { isTouchDevice, reducedMotion } from './ambient.js';

export function initSpotlight(root = document) {
    if (isTouchDevice() || reducedMotion()) return;

    root.addEventListener('pointermove', (e) => {
        const card = e.target.closest('.fx-spotlight');
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
        card.classList.add('is-hovering');
    }, { passive: true });

    root.addEventListener('pointerout', (e) => {
        const card = e.target.closest('.fx-spotlight');
        if (card && !card.contains(e.relatedTarget)) {
            card.classList.remove('is-hovering');
        }
    }, { passive: true });
}
