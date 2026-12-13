#!/usr/bin/env node
// Type-scale lint for styles.css (see DESIGN.md, "Type sizes").
// Every font-size (and the size in a `font:` shorthand) must be a --fs-* token, a relative size (em, %),
// or one of the allowed literals below: display numbers (33px and up) and icon glyphs sized to their box.
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

const DISPLAY_MIN = 33; // px; countdowns, timers, big chords and emoji stay free-size
const ICON_SELECTORS = ['.sm-car', '.mt-pl', '.gal-car', '.r-pv i']; // glyphs fitted to a fixed box

const rootEnd = css.search(/^\}/m);
let bad = 0, sel = '';
css.split('\n').forEach((line, i) => {
  if (css.split('\n').slice(0, i).join('\n').length < rootEnd) return; // inside :root
  if (line.includes('{')) sel = line.split('{')[0].trim() || sel;
  const check = (num, unit, text) => {
    const px = parseFloat(num) * (unit === 'rem' ? 16 : 1);
    if (px >= DISPLAY_MIN) return;
    if (ICON_SELECTORS.some((s) => sel.startsWith(s))) return;
    console.log(`✗ styles.css:${i + 1}  ${text} (${sel}) → use a --fs-* token (DESIGN.md)`);
    bad++;
  };
  for (const m of line.matchAll(/font-size:\s*([\d.]+)(rem|px)\b/g)) check(m[1], m[2], m[0]);
  for (const m of line.matchAll(/font:\s*(?:\d{3}\s+)?([\d.]+)(rem|px)\b/g)) check(m[1], m[2], m[0]);
});
if (bad) { console.log(`FAIL: ${bad} font size(s) outside the scale`); process.exit(1); }
console.log('✓ type: every font size is on the scale (or a display number / icon glyph)');
