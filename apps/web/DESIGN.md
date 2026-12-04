# chill6 design system

Inspired by osmo.supply: warm near-black panels, heavy tight grotesk, mono labels in brackets, text that rolls on hover.

- **Type:** Geist Variable (900 for display, tracking -0.05 to -0.075em), Geist Mono for labels and prices. Labels read `( like this )`.
- **Colour** (tokens in `src/index.css`): ink-950 page, ink-900 panel, ink-800 card, ink-700 card hover, ink-500 muted text (≥4.5:1 on all inks), paper text.
  Accents with one job each: `sun` = actions, `coral` = stories, `volt` = games.
- **Radius:** control 8, card 12, panel 16. Cards sit on panels, panels on the page.
- **Spacing:** Tailwind's 4px scale only.
- **Motion:** `RollText` on every button and nav link, 3D tilt on the highlight rail; all off under `prefers-reduced-motion`.
- **Ordering:** no cart or account. Every product links to WhatsApp (`src/lib/whatsapp-config.ts`).
