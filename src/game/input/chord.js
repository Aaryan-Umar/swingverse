// Ctrl is a modifier, not a chord partner. Ctrl alone dives (controls.js
// binds ControlLeft/ControlRight to dive), but Ctrl with any other key is
// a browser/OS shortcut -- Ctrl+W closes the tab, Ctrl+R reloads -- and
// must never be read as a game action. Pressing Ctrl while a movement
// key is already held is that same chord forming: it used to start a
// dive, and a dive pressed while running forward is a 360 ground roll
// (expansion/parkour.js), so holding W and touching Ctrl spun the
// character. Q is the dive key that works with movement held.
//
// `code` is the keydown's code, `ctrlKey` its modifier flag, and
// `movementHeld` whether a movement key is already down.
export function isCtrlChord(code, ctrlKey, movementHeld) {
  if (code.startsWith('Control')) return !!movementHeld
  return !!ctrlKey
}
