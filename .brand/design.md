---
name: sb-shah-construction
website: https://www.sbshah.pk/
tagline: "Building Excellence Since 1995"
version: 1.0.0
source: logo.png (1254x1254 RGBA)
aesthetic: sovereign-editorial-metallic
modes: [light, dark]
colors:
  navy-950: "#00063C"
  navy-900: "#001956"
  navy-800: "#041C64"
  royal-700: "#002777"
  royal-600: "#0046C0"
  azure-deep: "#003597"
  azure-500: "#0679E8"
  azure-400: "#04A4FC"
  cyan-300: "#01B4F5"
  gold-200: "#FAE58C"
  gold-400: "#F4AC04"
  gold-500: "#E99D01"
  gold-600: "#D48404"
  gold-700: "#C47404"
  gold-900: "#9D5600"
  white: "#FFFFFF"
  silver-100: "#E6EBF3"
  silver-200: "#DBE2EE"
  silver-400: "#BCB8B4"
  ink-950: "#050503"
typography:
  display: "Cinzel, Playfair Display, Georgia, serif"
  sans: "Inter, Plus Jakarta Sans, system-ui, sans-serif"
  mono: "JetBrains Mono, ui-monospace, monospace"
radius:
  sm: "4px"
  md: "8px"
  lg: "14px"
  pill: "9999px"
clear_space: "15% of emblem width on all four sides"
min_size:
  digital: "40px"
  print: "25mm"
---

# SB Shah Construction — Brand Identity System (`design.md`)

Machine-readable design system specification combining the measured brand-identity framework (`fatihaydost/brand-identity-skill`) and the Stitch/AI-consumable `design.md` token format (`Ray0907/design-md-skill`). All color hex codes and WCAG 2.2 contrast ratios are measured directly from `logo.png`.

## Brand Mechanism & Positioning
- **Gold Laurel Wreath**: Leadership, honor, and institutional prestige.
- **Azimuthal Globe & Reticle Grid**: Global reach, strategic precision, and clarity.
- **Chrome-Beveled Azure Monogram ("SB")**: Modern confidence, authority, and polish.
- **Keyline Black & Ice Silver Framing**: Sharp legibility at both print and digital scales.

## Semantic Mode Mapping

| Role | Light Mode | Dark Mode |
| :--- | :--- | :--- |
| Background | `#FFFFFF` | `#00063C` |
| Surface | `#E6EBF3` | `#001956` |
| Elevated Card | `#FFFFFF` | `#041C64` |
| Primary Text | `#001956` (16.49:1 AAA) | `#FFFFFF` (16.49:1 AAA) |
| Secondary Text | `#002777` (13.49:1 AAA) | `#DBE2EE` (14.78:1 AAA) |
| Primary Action | `#002777` | `#01B4F5` (6.95:1 AA) |
| Prestige Accent | `#E99D01` (ink `#050503`, 9.02:1 AAA) | `#F4AC04` (navy `#001956`, 8.44:1 AAA) |
| Focus Ring | `#04A4FC` | `#FAE58C` |

## Metallic Gradients
- Gold: `linear-gradient(135deg, #FAE58C 0%, #F4AC04 32%, #E99D01 62%, #9D5600 100%)`
- Azure: `linear-gradient(180deg, #01B4F5 0%, #04A4FC 40%, #0679E8 75%, #003597 100%)`
- Navy: `linear-gradient(160deg, #0046C0 0%, #002777 38%, #001956 75%, #00063C 100%)`
- Chrome: `linear-gradient(180deg, #FFFFFF 0%, #E6EBF3 35%, #DBE2EE 70%, #BCB8B4 100%)`

## Typography & Licensing
- **Cinzel** (SIL OFL) — Display, covers, hero headlines (`600`–`700`, `0.03em` tracking).
- **Inter** (SIL OFL) — Body copy, UI labels, cards, tables (`400`–`700`, `tabular-nums` for data).
- **JetBrains Mono** (SIL OFL) — Hex tokens, specs, financial/telemetry metrics.

## Accessibility Guardrails
- Never use `#0679E8` (4.28:1 on `#FFFFFF`) for small body text; use `#002777` (13.49:1) or `#003597`.
- Never place bright gold (`#F4AC04` / `#FAE58C`) text on white; use `#9D5600` (5.58:1 AA) on white or bright gold on `#001956` (8.44:1–13.08:1 AAA).
- Enforce `tabular-nums` on every KPI, metric table, and token readout.

## Included Production Assets
- `logos/`: Full color (1024, 512), Engraved monochrome (navy, white, gold), App icons (dark, light), Apple touch icon (180), Favicons (64, 32).
- `social/`: OpenGraph banner (1200×630), LinkedIn banner (1584×396).
- `tokens/`: `tokens.css`, `_tokens.scss`, `tailwind.config.js`, `tokens.dtcg.json`, `fonts-embed.html`.
