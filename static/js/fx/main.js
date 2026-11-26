import { initAmbient, reducedMotion } from './ambient.js';
import { initBlurText } from './blurText.js';
import { initCountUp, animateCountUp } from './countUp.js';
import { initSpotlight } from './spotlight.js';
import { initMagnet } from './magnet.js';
import { initRailDock } from './dock.js';

const animatedLists = new WeakSet();

export function applyListEnter(container, selector) {
    if (!container || reducedMotion()) return;
    const isInitial = !animatedLists.has(container);
    animatedLists.add(container);
    if (!isInitial) return;

    const items = container.querySelectorAll(selector);
    items.forEach((el, idx) => {
        if (idx < 12) {
            el.style.animationDelay = `${idx * 30}ms`;
            el.classList.add('fx-list-enter');
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initAmbient();
    initBlurText();
    initCountUp();
    initSpotlight();
    initMagnet();
    initRailDock();
});

window.FX = {
    initBlurText,
    animateCountUp,
    applyListEnter,
};
