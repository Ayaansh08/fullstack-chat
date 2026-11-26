import { reducedMotion } from './ambient.js';

export function initBlurText(root = document) {
    const targets = root.querySelectorAll('[data-fx-blur]');
    targets.forEach((el) => {
        if (el.dataset.fxBlurDone) return;
        el.dataset.fxBlurDone = '1';
        if (reducedMotion()) return;

        const text = el.textContent.trim();
        if (!text) return;
        const words = text.split(/\s+/);
        el.textContent = '';

        const spans = words.map((word, idx) => {
            const span = document.createElement('span');
            span.className = 'fx-blur-word';
            span.textContent = word;
            span.style.transitionDelay = `${idx * 45}ms`;
            el.appendChild(span);
            if (idx < words.length - 1) {
                el.appendChild(document.createTextNode(' '));
            }
            return span;
        });

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                spans.forEach((s) => s.classList.add('is-visible'));
            });
        });
    });
}
