// The city's street light on the island: the same lamps as the old
// streets (world/street/light.js), the lens, its filament mirrored in the
// glass, the shaft in the mist and the warm patch on the asphalt, at each
// street lamp a tile brings. Lamps are added as their tiles arrive and
// kept, once per tile, so a street seen again is not lit twice.
import {optics} from '../../world/street/light.js'
import {asphalt,walkY} from '../../world/street/map.js'

// The two lamp colours of the old streets: sodium, and a few cold ones.
export const WARM = 0xffbb7f, COLD = 0xbde7e5
// Height of the lens above the pool the street dresser marks under it.
export const LENS = 8.33
// Room for the marks in view: four a lamp, thirteen floats a mark.
const RESERVE = 13*4*1200

// Where the lamps of a tile's dressing stand: the 'pool' kind marks the
// ground under each lens. Returns [x,y,z, ...] of the lenses.
export function lenses(dress) {
  const out = []
  const k = dress?.kinds?.indexOf('pool') ?? -1
  if (k < 0) return out
  const m = dress.matrices[k]
  for (let i = 0; i+15 < m.length; i += 16) out.push(m[i+12],m[i+13]-.06+LENS,m[i+14])
  return out
}

// The share of lit shopfront bays that throw the old streets' spill, as
// their few sign-lit shops do: the rest keep only their lit windows. A
// third washed the roadway pale at night.
export const SPILL = .15

// The shops that throw light, from a tile's lit shopfront bays (8 numbers
// a bay: x, y, z, yaw, width, r, g, b): [x, z, yaw, colour, ...].
export function spills(shops,share = SPILL) {
  const out = []
  if (!shops) return out
  for (let i = 0; i+7 < shops.length; i += 8) {
    const x = shops[i], z = shops[i+2]
    const h = Math.sin(x*39.3467+z*11.1351)*24634.6345
    if (h-Math.floor(h) >= share) continue
    const c = k => Math.max(0,Math.min(255,Math.round(shops[i+k]*255)))
    out.push(x,z,shops[i+3],c(5)<<16|c(6)<<8|c(7))
  }
  return out
}

// A lamp's colour from its place, so a lamp keeps it whenever it is seen.
export function tint(x,z) {
  const h = Math.sin(x*12.9898+z*78.233)*43758.5453
  return h-Math.floor(h) < .12 ? COLD : WARM
}

export function islandLights(ctx) {
  // A capture build can leave them out to compare (?ilights=0).
  const off = typeof __CAPTURE__ !== 'undefined' && __CAPTURE__ && typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('ilights') === '0'
  // ... or the shop light alone (?ishops=0).
  const noShops = typeof __CAPTURE__ !== 'undefined' && __CAPTURE__ && typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('ishops') === '0'
  const lights = optics(), seen = new Set()
  if (!off) lights.build(ctx,{reserve:RESERVE})
  return {
    show(key,dress,shops,glows,lanterns) {
      if (off || seen.has(key)) return
      seen.add(key)
      // The lights the facade generators and the block engine set on their
      // stage: the glow each throws in the air, as the city's stage gives
      // it (render/light.js); their surface light is left out, as below.
      for (let i = 0; glows && i+6 < glows.length; i += 7) {
        const [kind,x,y,z,radius,color,intensity] = glows.subarray(i,i+7)
        if (kind === 0) ctx.glow?.(x,y,z,Math.max(6.1,radius*1.78),color,intensity*.57)
        else ctx.glow?.(x,y,z,radius,color,intensity)
      }
      // Shop light as the old streets throw it (world/street/paving.js):
      // a spill on the pavement and a fainter one on the road, and a little
      // glow in the air above the curb. The old streets' surface light
      // (ctx.light) is left out: they have ten such shops, the island has
      // thousands, and their pools together lifted the night street pale.
      const s = noShops ? [] : spills(shops)
      for (let i = 0; i < s.length; i += 4) {
        const [x,z,yaw,color] = s.slice(i,i+4), dx = Math.sin(yaw), dz = Math.cos(yaw)
        lights.shop(x+1.3*dx,z+1.3*dz,yaw,color,.13,walkY)
        lights.shop(x+3.5*dx,z+3.5*dz,yaw,color,.09,asphalt)
        ctx.glow?.(x+1.3*dx,walkY+2.21,z+1.3*dz,9,color,.36)
      }
      // The river walk's lanterns, lit as the city lights its own
      // (world/street.js, its ctx.lanterns).
      for (let i = 0; lanterns && i+3 < lanterns.length; i += 4) lights.lamp(lanterns[i],lanterns[i+1],lanterns[i+2],lanterns[i+3])
      const p = lenses(dress)
      for (let i = 0; i < p.length; i += 3) {
        const color = tint(p[i],p[i+2])
        lights.lamp(p[i],p[i+1],p[i+2],color)
        // Each lamp lights the air round it as the old streets' do; the
        // light volume follows the player (glow.js).
        ctx.glow?.(p[i],p[i+1]-1.62,p[i+2],13,color,.58)
      }
    },
    get tiles() { return seen.size }
  }
}
