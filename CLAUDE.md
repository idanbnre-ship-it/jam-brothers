# Jam Brothers – notes for working on this app

Where we left off (state, recent work, how we work): @HANDOFF.md — keep it current when something big lands.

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

## The frame (why the tab bar can't move)
- The screen itself never scrolls: `html`/`body` are exactly the display's height with `overflow: hidden`.
  Inside it, `#scroller` (the top bar + the current screen) is the **only** thing that scrolls, and the tab bar is the
  frame's last row (`position: relative`, never `position: fixed`).
- Scrolling in code goes through `js/scroller.js` (`getY`, `setY`, `scrollByY`, `onScroll`): never `window.scrollY`,
  `window.scrollTo`, or a `scroll` listener on `window`. Sticky things stick inside `#scroller`, so a sticky bottom is
  just `bottom: 10px` (the tab bar is no longer over the content).
- `setupFrame()` puts the document back to 0 whenever iPhone pans it (keyboard), since nothing should ever move it.
- `tests/layers.js` checks this on every main screen: the screen stays at 0 and the tab bar ends at the bottom.

## Layers (what draws over what)
- A full-screen overlay that opens from inside page content (the song search, and any new one like it) goes into the
  browser's **top layer** with `toTop(el, true)` from `js/ui.js`, and `toTop(el, false)` when it closes. Never rely on
  `position: fixed` + `z-index` inside sticky, transformed or scrolling containers: iPhone Safari can draw page rows over it.
- Overlays appended straight to `<body>` (quick fill, play mode, viewers) use this z-index scale only:
  page sticky bars ≤ 20 · tab bar 20 · sheets (modals) 50 · toast 60 · full-screen tools 100+.
- Anything that must show above an open top-layer overlay (the toast) is lifted with `liftToast()`.
- After touching an overlay, run the check: serve the repo and `node tests/layers.js http://localhost:8080/`.
  It opens every search, scrolls it and the page under it, and fails if anything shows through.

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

## Sketches use the real latest app
- A sketch (artifact) must show the app **as it is now, in the latest version**: never redraw the top bar, tab bar, hero, cards or
  icons from memory, from an old screenshot or from an earlier sketch. A mock that differs from the app confuses me.
- Build the mock on the app's real markup and styles: `scripts/serve-local.sh`, then `node scripts/sketch-real.js <outdir>` writes
  `real.json` (the app's own CSS scoped to a shadow root + the rendered home screen). Re-run it before every new sketch (and after every deploy),
  publish it beside `index.html`, and draw only the part being proposed on top of it. For another screen, capture that screen the same way.
- If something on a mock can't come from the real app (sample covers, sample songs), say so in the sketch's footer.

## Colours
- Every colour in `styles.css` goes through a role token from `:root` (`var(--accent)`, `rgb(var(--c-over) / .12)`).
  The roles and how to write each kind are in `DESIGN.md`. Need a colour no token covers? Add a role token first.
- After touching CSS, run `node tests/colors.js`: it fails on a literal that duplicates a token or a new literal colour.

## Type sizes
- Every `font-size` uses a `--fs-*` token (7 sizes, see `DESIGN.md`); fields stay `--fs-input` (16px) so iPhone doesn't zoom.
- After touching CSS, also run `node tests/type.js`.

## Quick look first, then the full checks
- For a visual change, first make it locally and send me **one quick screenshot** (iPhone 13, just the changed part)
  right away: no test suite, no SE pass, no deploy. Tweak and send another quick screenshot if I ask.
- Only once I approve the look: run the full checks below and deploy.

## Check locally before every deploy
- Never deploy a change you haven't seen working locally, however small: serve the repo, open the changed screen
  in Playwright at phone size (iPhone 13, and iPhone SE when height matters), and look at a screenshot of the exact
  thing that changed (for animations, frames at the moments that matter). Run the colour/type checks after CSS changes.
- Say in the answer what was checked locally and what can only be seen on a real iPhone.
- Then run the deploy in the background and answer right away; report when it is live (or if it failed).

## Design system (keep in sync)
- The live design system is `design/index.html`: it loads the real `styles.css` + `stage.css` and reads every token
  from `:root`, so tokens update by themselves. Components on it are static copies of real markup.
- When a change adds or changes a component, a token, a rule or a size: update the matching block in `design/index.html`
  in the same commit, then regenerate and republish the claude.ai design-system artifact
  (https://claude.ai/artifact/3PE8Ax1CFyMytuRyQakrTR) from it. It is a snapshot, not synced automatically.
- Known inconsistencies to clean up are listed at the end of the artifact's README (radii, leftover literal colours).

## Running and deploying (tools in the repo)
- Local copy: `scripts/serve-local.sh` serves http://localhost:8872/stage/ and /v6/ (re-run it after each change).
  Playwright at iPhone 13 with `serviceWorkers: 'block'`, URL `?nosplash`, and sessionStorage `jb-welcome` = `1` to skip the welcome.
- Before a deploy: `node tests/colors.js`, `node tests/type.js`, `node tests/layers.js http://localhost:8872/v6/` (0 ✗).
- Deploy (only after I say so): `CLAUDE_SESSION=<this session's URL> scripts/deploy-v6.sh v6-<N+1> <sw+1> "<message>"` in the background.
  Read the current numbers from `js/config.js` (BUILD) and `sw.js` (PREFIX + 'NNN'). Check after: `git show origin/main:v6/js/config.js | grep BUILD`.
  Work happens on branch `stage`; drafts are committed with "(draft, not deployed)" and pushed.
