# Jam Brothers – notes for working on this app

## Hebrew first (RTL)
- Always write to me in Hebrew only, unless I ask otherwise.
  This includes everything I see while you work: the short line describing each command you run,
  status updates and questions, not only the final answer. (Code, code comments and commit messages stay in English.)
- The app is in Hebrew and laid out right-to-left. Design and place everything from the right.
- Dropdowns and popovers open **under their button, aligned to the button's right edge** (the start side),
  and grow to the left. Use logical properties (`inset-inline-start`, `margin-inline-*`, `padding-inline-*`),
  never `left`/`right`, so the direction follows `dir`.
- A split button (label + ▾) hangs its menu from the whole button, not from the small ▾ at its left end.
- Menus must stay inside the screen (`max-width: calc(100vw - 32px)`); a menu for a control at the far left
  of a row (like ⋯) may align to that control's left edge instead.
- Text, lists and progress read right to left; English words and chords keep their own direction inside.

## Reuse what the app already has
- When the app already has a designed mechanism for something (a list swipe, a menu, a toast, a player, a sheet),
  always use it; don't build a new one unless I ask for that explicitly.

## Layers (what draws over what)
- A full-screen overlay that opens from inside page content (the song search, and any new one like it) goes into the
  browser's **top layer** with `toTop(el, true)` from `js/ui.js`, and `toTop(el, false)` when it closes. Never rely on
  `position: fixed` + `z-index` inside sticky, transformed or scrolling containers: iPhone Safari can draw page rows over it.
- Overlays appended straight to `<body>` (quick fill, play mode, viewers) use this z-index scale only:
  page sticky bars ≤ 20 · tab bar 20 · sheets (modals) 50 · toast 60 · full-screen tools 100+.
- Anything that must show above an open top-layer overlay (the toast) is lifted with `liftToast()`.
- **Pinned to the bottom of the screen** (tab bar, toast, recording strip, and anything new like them): `position: fixed`,
  placed directly under `<body>` (never inside a page, a sticky bar, or anything with transform/filter/will-change),
  and it must also get `translate: 0 var(--vvfix, 0px)` (the list is at the end of styles.css). `--vvfix` comes from
  `js/viewport.js` and puts it back on the real visible bottom when iPhone leaves the screen shifted after the keyboard closes.
  Don't use `transform` to place them (it's used for animations); use the `translate` property only for `--vvfix`.
- After touching an overlay, run the check: serve the repo and `node tests/layers.js http://localhost:8080/`.
  It opens every search, scrolls it and the page under it, and fails if anything shows through; it also checks
  that every pinned-to-bottom element sits under `<body>`, has the `--vvfix` translate, and stays on the bottom while scrolling.

## Sketches and examples (artifacts)
- When a sketch has several decisions, give each decision its own **collapse/expand section** (`<details>`),
  each holding a **card gallery** of the options.
- My recommendation is always the **first card** and is marked as the recommendation.
- The gallery is a horizontal scroll-snap row (prev/next buttons, swipe on a phone), one option per card.
- A gallery is never taller or wider than the screen: size it from the real viewport
  (`100svh` / `visualViewport`, minus the section header), so on a phone a whole card, demo included, fits on one screen.
- If an option has motion or behaviour to watch, its demo **plays by itself** when its card comes to rest in view
  (and when its section is opened). A tap of the viewer's own inside a demo stops the automatic run.
- Card controls sit **at the top of the card, as icons only**: the primary action is a raised, pressable
  **yellow ▶ play** button; the secondary is a **↻ reset** icon button; plus a **⛶ full screen** icon
  that lifts the card over the whole screen (the demo grows with it; ⛶ again or Esc returns).
  In full screen you can still browse that decision's options, whichever card you entered from: ‹ › with
  "2 מתוך 4", a sideways swipe, or ← → keys; each option plays its demo as it comes in, and leaving full
  screen lands on the option you ended on. They sit on the
  row under the title, next to the tag, so the title never wraps around them.
- At the **bottom of every card**: a **"בחר והטמע פתרון"** button that sends the pick to Claude
  (`room.sendToClaudeSession`, deliver "send"; falls back to copying the request text).
  Once a choice for that decision is implemented, the chosen card shows **"✓ פתרון כבר נבחר והוטמע"**
  and every other card shows **"החלף לזה"** instead.
- "החלף לזה" first asks **"בטוח שרוצים להחליף?"** (naming what is implemented now and what replaces it) with
  **"הטמע עכשיו"** (sends to Claude now) or **"הכנס לתור החלפות"**. The swap queue lives in the artifact's db
  (collection `swaps`, one doc per decision), shows as a bar at the top of the page with ✕ per item, and
  **"הטמע את התור עכשיו"** sends all queued swaps to Claude at once. A queued card reads "✓ בתור ההחלפות · הסר".
