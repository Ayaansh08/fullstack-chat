import { isTouchDevice, reducedMotion } from './ambient.js';

export function initRailDock() {
    if (isTouchDevice() || reducedMotion()) return;

    document.querySelectorAll('.app-rail .rail-group').forEach((group) => {
        const items = Array.from(group.querySelectorAll('.rail-item'));
        items.forEach((item, idx) => {
            item.addEventListener('pointerenter', () => {
                items.forEach((other, j) => {
                    if (j === idx) {
                        other.style.transform = 'scale(1.12)';
                    } else if (Math.abs(j - idx) === 1) {
                        other.style.transform = 'scale(1.05)';
                    } else {
                        other.style.transform = '';
                    }
                });
            });
        });

        group.addEventListener('pointerleave', () => {
            items.forEach((other) => {
                other.style.transform = '';
            });
        });
    });
}
