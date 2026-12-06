# Jam Brothers – notes for working on this app

## Hebrew first (RTL)
- The app is in Hebrew and laid out right-to-left. Design and place everything from the right.
- Dropdowns and popovers open **under their button, aligned to the button's right edge** (the start side),
  and grow to the left. Use logical properties (`inset-inline-start`, `margin-inline-*`, `padding-inline-*`),
  never `left`/`right`, so the direction follows `dir`.
- A split button (label + ▾) hangs its menu from the whole button, not from the small ▾ at its left end.
- Menus must stay inside the screen (`max-width: calc(100vw - 32px)`); a menu for a control at the far left
  of a row (like ⋯) may align to that control's left edge instead.
- Text, lists and progress read right to left; English words and chords keep their own direction inside.
