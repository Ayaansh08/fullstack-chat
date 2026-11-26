# Mist & Citron Design System

## Palette (`static/css/tokens.css`)
- **Light (default when OS is light):** `--bg: #F3F5F4`, `--surface: #FFFFFF`, `--surface-2: #E8ECEA`, `--line: #DDE2E0`, `--text: #0F1413`, `--text-soft: #5F6B67`, `--primary: #D6F23D`, `--on-primary: #0F1413`, `--alert: #FF5A4E`, `--on-alert: #0F1413`.
- **Dark:** `--bg: #0C0F0E`, `--surface: #141917`, `--surface-2: #1C2220`, `--line: #2A322F`, `--text: #F1F4F2`, `--text-soft: #8B9792`, `--primary: #D6F23D`, `--on-primary: #0F1413`, `--alert: #FF6B5E`, `--on-alert: #0F1413`.
- Citron (`--primary`) is never used as text on light surfaces; it is always paired with `--on-primary`.

## Typography
- **Display (>= 24px):** `Bricolage Grotesque` 600, `-0.02em` tracking, `1.05` line-height.
- **Body / UI:** `Figtree` 400 / 500 / 600, `15px / 1.5`, sentence case.
- **Mono:** `Geist Mono` 400 for numbers, KPI metrics, and safety fingerprints.
- **Scale:** `12 / 14 / 15 / 18 / 24 / 40 / 72`.

## Layout Shell
- **Chat (Desktop >= 1024px):** `72px` rail | `340px` list | `minmax(0, 1fr)` conversation, `100dvh`, `overflow: hidden`. Details drawer is a `320px` slide-over (closed by default, only rendered when a chat is active).
- **Dashboard:** `72px` rail | `minmax(0, 1fr)` full-width scrolling content (`max-width: 1200px`, `48px` padding).
- **Tablet (700–1023px):** `72px` rail + single active pane with back navigation.
- **Mobile (< 700px):** Single pane + `56px` bottom tab bar with `safe-area-inset-bottom`.

## Motion (`static/js/fx/`)
Dependency-free ES modules inspired by `reactbits.dev` (ambient blobs, blur-in headings, KPI count-up, spotlight cards, magnetic primary CTAs, staggered list enter, shiny loading text, and rail dock hover). All effects pause when hidden and are disabled under `prefers-reduced-motion: reduce`.
