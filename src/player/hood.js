// The raised hood, live. Spidermiles' figure is always cut with the
// raised shell (people/spidermiles.js): its vertices are the only
// part-NONE JACKET/HOOD vertices on the figure, so showing or hiding
// it is a pigment repaint of that group alone -- JACKET/HOOD as cut,
// or GONE -- with no re-cut and no page reload. The wardrobe's dress()
// has already coloured the shell for the outfit (jacket dye, lining
// rim, Ghost-Spider white/pink, GONE over a plain suit); this only
// decides whether it is drawn:
//   - a hooded suit (Ghost-Spider) always shows it: it is the outfit;
//   - a jacket shows it only while the hood is up;
//   - a plain suit never shows it, whatever the stored preference.
// `pigment` is the live colour array, `source` the colours as cut
// (its paint groups name the shell), `parts` each vertex's part.
import {NONE, JACKET, HOOD, GONE} from './wardrobe.js'

export function hoodShown(set, hoodUp) {
  if (set?.suit) return !!set.suit.hooded
  return !!hoodUp
}

export function applyRaisedHood(pigment, source, parts, set, hoodUp) {
  const show = hoodShown(set, hoodUp)
  let touched = 0
  for (let i = 0, n = parts.length; i < n; i++) {
    if (parts[i] !== NONE) continue
    const kind = Math.round(source[4*i+3])
    if (kind !== JACKET && kind !== HOOD) continue
    pigment[4*i+3] = show ? kind : GONE
    touched++
  }
  return touched
}
