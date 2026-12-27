// The pause menu from the keyboard. Tab is the leaderboard (controls.js),
// so forward Tab never walks the card: Shift+Tab alone moved focus, and
// backwards, while the arrows did nothing paused except in the Customizer
// and on the big map, which handle their own. Paused on the main page or
// one of its panels, the arrows now take the gamepad D-pad's steps
// (overlay.js navigate(): -1 left, 1 right, -2 up, 2 down), so both
// devices walk the same spatial order and the focus ring
// (controls.css :focus-visible) shows where the walk is.
//
// Only 'menu' and 'panel' (overlay.js viewing): the big map's arrows pan
// it and the race card's belong to its name field and list, so those
// views are left to their own handlers. A field being typed in keeps its
// arrows for the caret, a slider or select for its value, and a modified
// arrow is the browser's or the OS's, never a menu step.
const STEPS = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-2, ArrowDown:2}

export function menuStep(code, {paused, viewing, typing, modified} = {}) {
  if (!paused || typing || modified) return null
  if (viewing !== 'menu' && viewing !== 'panel') return null
  return STEPS[code] ?? null
}
