# Jam Brothers – design system

Living notes on the app's visual language. Today this covers **colours**, **type families** and **type sizes**;
spacing, radius, elevation and motion get their own sections as they are turned into tokens.

## Type families

| Token | Stack | Use |
| --- | --- | --- |
| `--font-body` | Rubik, system fallbacks | everything by default (set on `body`) |
| `--font-display` | Fredoka, then Rubik | headings, titles, big numbers. Fredoka has no Hebrew, so Hebrew falls through to Rubik |
| `--font-mono` | ui-monospace, SF Mono, Menlo, Consolas | chord lines, the sheet editor, times |
| `--font-mono-rtl` | the mono stack plus Rubik | Hebrew lyric lines in a chord sheet, kept aligned with their chords |

In a `font:` shorthand, write the family as a token too: `font: 700 .88rem var(--font-body)`.
Rubik and Fredoka are loaded from Google Fonts in `index.html`; `celebrate.js` draws on a canvas with Rubik by name.


## Type sizes

Seven sizes, about 12% apart, in `:root`. Every `font-size` in `styles.css` uses one of them.

| Token | Size | Use |
| --- | --- | --- |
| `--fs-caption` | 12px | badges, tab labels, timestamps: the smallest text in the app |
| `--fs-small` | 13.5px | secondary lines (artist, hints, meta), chips |
| `--fs-body` | 15px | body text, list titles, buttons (set on `body`) |
| `--fs-lead` | 17px | card headings, emphasized lines |
| `--fs-title` | 20px | top bar title, section titles |
| `--fs-heading` | 24px | screen and hero headings |
| `--fs-display` | 32px | large titles |
| `--fs-input` | 16px | fields (`input`, `textarea`, `select`): iPhone zooms into any field under 16px |

Free sizes are allowed only for:
- **display numbers and big glyphs from 33px up**, such as the countdown, timers, big chords and empty-state emoji;
- **icon glyphs fitted to a fixed box**: `.sm-car`, `.mt-pl`, `.gal-car`, `.r-pv i`.

`em` and `%` sizes are relative and fine (chord lines in a sheet use `.92em`).

`node tests/type.js` fails on any other literal size.

## Colours

All colours live as custom properties in the `:root` block at the top of `styles.css`.
Rules elsewhere refer to them by **role** (what the colour is for), never by value, so a
future light theme only has to give the same names new values.

`node tests/colors.js` enforces this (see "The check" below).

### How to write a colour

| You need | Write |
| --- | --- |
| A solid colour | `var(--accent)`, `var(--text)`, `var(--on-accent)` … |
| A see-through shade | `rgb(var(--c-accent) / .12)`: a `--c-*` **channel** token (`r g b`) with an alpha |
| A colour no token covers | add a role token to `:root` first, then use it |

Channel tokens hold bare channels (`245 158 11`), so one token gives every alpha.
Don't write `rgba(245,158,11,.12)` or `color-mix` of a literal; the check will flag it.

### Surfaces and text

| Token | Value | Role |
| --- | --- | --- |
| `--bg` | `#140c1f` | page background |
| `--bg2` | `#1d1230` | second background (bars, inputs) · channels `--c-bg2` |
| `--bg-deep` | `#0b0614` | full-screen tools (play mode, countdown, quick fill) |
| `--card` | `#241840` | cards · channels `--c-card` |
| `--card2` | `#2e2050` | raised card / pressed card · channels `--c-card2` (see-through button fills) |
| `--surface-3` | `#2a1d40` | menus and popovers |
| `--line` | `#3b2c63` | borders and dividers |
| `--text` | `#f6f1ff` | body text |
| `--muted` | `#b3a6d1` | secondary text |
| `--text-hi` | `#fff` | strongest text (titles over images, buttons) |
| `--inverse` | `#fff` | light fill behind dark text (primary hero button, toast) |
| `--ink-dark` | `#1b1030` | text on `--inverse` |
| `--void` | `#000` | pure black backdrops (sheet stack, video viewer) |

### Overlays (channels, always with alpha)

| Token | Channels | Role |
| --- | --- | --- |
| `--c-over` | `255 255 255` | light veil over the dark UI: hairlines, hover, glass |
| `--c-shade` | `0 0 0` | shadows and dark scrims |
| `--c-night` | `20 12 31` | `--bg`-tinted scrims (sticky bars, save bar, wash veil) |
| `--c-plum` | `26 17 40` | song sheet header and empty-state panels |

In a light theme `--c-over` becomes dark ink and `--c-shade` stays a shadow, which is why the two are separate.

### Brand and accents

| Token | Value | Role |
| --- | --- | --- |
| `--accent` | `#f59e0b` | the app's amber: primary actions, active state · channels `--c-accent` |
| `--on-accent` | `#1b1200` | text and icons on amber |
| `--accent-edge` | `#b45309` | the darker lower edge of raised amber buttons |
| `--accent-bright` | `#fbbf24` | highlights inside amber (gradients, glows) · channels `--c-accent-bright` |
| `--accent-pale` | `#fde68a` | amber text on dark |
| `--accent2` | `#a78bfa` | violet, the second accent: tabs, badges · channels `--c-violet` |
| `--violet-pale` | `#c4b5fd` | violet text on dark |
| `--violet-deep` | `#6d28d9` | deep violet in gradients · channels `--c-violet-deep` |
| `--c-purple` | `124 58 237` | purple glows (add-song, hero) |
| `--coral` | `#ff7a66` | warm third accent · channels `--c-coral` |
| `--c-yellow` | `250 204 21` | candle and star glows |
| `--c-sky-ink`, `--on-sky` | `4 18 31`, `#04121f` | dark ink on the song sheet's sky-blue play controls |

### Status

| Token | Value | Role |
| --- | --- | --- |
| `--good` | `#34d399` | success, saved, in tune · channels `--c-good`; `--good-pale` `#a7f3d0` for text |
| `--bad` | `#f87171` | error, recording-on tint · channels `--c-bad`; `--bad-pale` `#fca5a5` for text |
| `--danger` | `#ef4444` | destructive and live dots (delete, live state) · channels `--c-danger` |
| `--rec` | `#ff4d5e` | recording · channels `--c-rec` |

### The decorative long tail

About 115 one-off colours stay as literals: themed gradients (Hanukkah, celebrations),
illustration details and the like. They are listed in `tests/colors-allow.txt`. They are
not part of the system; if one starts being reused, give it a token.

Masks are exempt: in `mask` / `-webkit-mask`, `#000` and `rgba(0,0,0,a)` mean "how opaque",
not a colour.

Colours set from JavaScript (confetti in `celebrate.js` and inline styles) aren't covered yet.

### The check

```
node tests/colors.js
```

It fails when:
1. a literal equals a token's value, e.g. `#f59e0b` → `var(--accent)`, or
   `rgba(255,255,255,.3)` → `rgb(var(--c-over) / .3)`;
2. a literal is new, meaning it isn't in `tests/colors-allow.txt`.

If you really mean to add a decorative one-off, add it to the allow-list by hand. Only
regenerate the list with `node tests/colors.js --baseline` right after a cleanup.

## Amber buttons
- A **solid amber** button is the screen's main action, and it is always **raised**: a light top edge
  (`inset 0 2px 0 rgb(var(--c-over) / .3)`) and a darker lower edge (`0 3px 0 var(--accent-edge)`; 4–5px on big hero
  buttons). Pressed, it sinks: `translateY(2px)` and the edge drops to 1px. The shared rule is at the end of `stage.css`.
- An **amber-tinted or amber-outlined** button (מילים לכולם, הוסף, גלריה) is secondary and stays **flat**.

## Live page
See `design/index.html` (serve the repo, open /design/). It renders every token and component from the real CSS.
