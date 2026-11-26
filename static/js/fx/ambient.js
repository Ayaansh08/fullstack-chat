export const reducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isTouchDevice = () =>
    window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

export function initAmbient() {
    const sync = () => {
        const paused = document.hidden || reducedMotion();
        document.querySelectorAll('.ambient-bg').forEach((el) => {
            el.classList.toggle('ambient-paused', paused);
        });
    };
    document.addEventListener('visibilitychange', sync);
    sync();
}
