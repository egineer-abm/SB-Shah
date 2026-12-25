# S.B. Shah — interface system

This system is the shared visual language for the sign-in, daily ledger, and monthly summary views. It keeps the S.B. Shah navy and gold identity while treating the ledger as a working document instead of a stack of generic cards.

## Product character

- Genre: modern-minimal, operational finance workspace.
- App structure: ledger workbench. Navigation and date context lead into a clear cash-position report and a record-first ledger.
- Accent placement: navy marks primary actions and active navigation; gold marks closing balance and a small number of financial cues.
- Divider language: thin rules, aligned columns, and spacing. Use contained surfaces only when they communicate a real boundary such as the authentication panel, a disclosure, a table viewport, or the print document.
- Motion: brief state changes only. Respect reduced-motion preferences.

## Theme and type

- Paper: `--color-paper`, a cool near-white for the main working surface.
- Workspace: `--color-paper-2`, a light blue-grey page ground.
- Ink: `--color-ink` and `--color-ink-2` for headings and supporting content.
- Brand: `--color-accent` navy and `--color-gold`.
- Typeface: system Segoe UI stack for fast, familiar reading. Financial values use tabular numerals.
- Shape: compact control corners. Reserve rounded pills for status and payer labels.

## App view rules

- Daily ledger: date controls and day tabs form one workspace rail; cash figures use a ruled report strip; receipts and the entry form are disclosures; the expense ledger is the primary reading surface.
- Monthly summary: filters and exports share a compact toolbar; monthly totals use the same ruled report strip; records stay in a readable table.
- Small screens: daily entries switch to labeled record rows, with actions grouped at the end of each row.
- Sign-in: preserve the two-part brand and access composition. Keep its single contained panel distinct from the ledger workspace.
- Buttons: filled navy for the main action; outlined or text controls for supporting actions. Labels stay on one line.
- Accessibility: visible focus, semantic native controls, 44px minimum touch targets, and reduced-motion support.

## Avoid

- Repeating the same bordered, rounded card for every section.
- Decorative gradients, generic icons, fabricated metrics, and hover-only actions.
- Unlabeled mobile data cells or page-level horizontal scrolling.

## Source tokens

`tokens.css` is the source for palette, type, spacing, shape, state, and elevation values. App styles refer to those variables rather than introducing one-off colours.

## Exports

### `tokens.css`

The source of truth, already used by this application.

### Tailwind v4 `@theme`

```css
@theme {
  --color-paper: #FBFCFE;
  --color-paper-2: #F2F5F8;
  --color-paper-3: #E7ECF2;
  --color-ink: #172233;
  --color-ink-2: #334155;
  --color-muted: #5B6676;
  --color-rule: #D9E0E9;
  --color-accent: #1E4A8A;
  --color-gold: #C9A227;
  --font-display: "Segoe UI", system-ui, sans-serif;
  --font-body: "Segoe UI", system-ui, sans-serif;
  --spacing-md: 1rem;
  --radius-card: 5px;
  --radius-control: 4px;
}
```

### DTCG `tokens.json`

```json
{
  "color": {
    "paper": { "$value": "#FBFCFE", "$type": "color" },
    "paper-2": { "$value": "#F2F5F8", "$type": "color" },
    "paper-3": { "$value": "#E7ECF2", "$type": "color" },
    "ink": { "$value": "#172233", "$type": "color" },
    "ink-2": { "$value": "#334155", "$type": "color" },
    "muted": { "$value": "#5B6676", "$type": "color" },
    "rule": { "$value": "#D9E0E9", "$type": "color" },
    "accent": { "$value": "#1E4A8A", "$type": "color" },
    "gold": { "$value": "#C9A227", "$type": "color" }
  },
  "font": {
    "display": { "$value": "Segoe UI, system-ui, sans-serif", "$type": "fontFamily" },
    "body": { "$value": "Segoe UI, system-ui, sans-serif", "$type": "fontFamily" }
  },
  "radius": {
    "card": { "$value": "5px", "$type": "dimension" },
    "control": { "$value": "4px", "$type": "dimension" }
  }
}
```

### shadcn/ui CSS variables

```css
:root {
  --background: 220 60% 99%;
  --foreground: 217 40% 15%;
  --card: 210 21% 96%;
  --card-foreground: 217 40% 15%;
  --popover: 220 60% 99%;
  --popover-foreground: 217 40% 15%;
  --primary: 216 65% 33%;
  --primary-foreground: 220 60% 99%;
  --secondary: 213 29% 93%;
  --secondary-foreground: 215 25% 27%;
  --muted: 214 27% 88%;
  --muted-foreground: 217 13% 41%;
  --accent: 46 67% 47%;
  --accent-foreground: 217 40% 15%;
  --border: 214 27% 88%;
  --input: 214 27% 88%;
  --ring: 44 77% 34%;
  --radius: 5px;
}
```
