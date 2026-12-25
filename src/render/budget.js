import {NearestFilter} from 'three'

// The painted sheets are most of what the card holds. Each kind of sheet
// is sent to it at a share of its painted size, by the device: one line a
// kind, below. A share of 1 is the sheet as painted today.
//
// The measure is pixels. A sheet cannot show more of itself than the
// canvas has pixels across what it covers at the nearest the camera comes.
// Where it holds twice as many texels as that or more, its finest mip is
// never sampled, and half the sheet draws the same picture.
//
// A sheet the camera can reach never passes that test. The boom shortens
// to a hand's width in a corner (game/camera.js), and at d metres the
// canvas has its height / (2 d tan(lens / 2)) pixels to a metre, 1366 / d
// on a phone held upright (1546 pixels tall, a 59 degree lens), where the
// sheets hold from 60 to 270 texels: within 5 to 22 m each already shows
// every texel it has, and a smaller share is softer there. So those lines
// stay at 1 until someone has looked, and ?textures= is how to look.
//
// kind: {of, light, full, across}
//   of           the kind's sheets, by the texture's name, or by its
//                material's name and uniform ('Silk & ink u.scan')
//   light, full  its share on the light setting and on the full one
//   across       for a sheet the camera cannot approach: its texels to a
//                radian of view where they lie densest. Its share is then
//                also halved for as long as the canvas cannot show them.
export const KINDS = {
  // The two skies wrap 250 degrees in 1983 columns, 454 to a radian, and
  // squeeze their 793 rows most just above the horizon: 2683 to a radian
  // (render/sky.js). Half as many rows is unseen on a screen of 761 pixels
  // or fewer; a phone's 1546 show every row at the horizon.
  sky: {of:/^(sundown|east)$/, light:1, full:1, across:2683},
  // The mural in the roof studio: 269 texels a metre, read from arm's length.
  mural: {of:/^flight$/, light:1, full:1},
  // The figure's scan, print and twill, which fill the canvas in a corner.
  figure: {of:/ u\.(scan|art|twill)$/, light:1, full:1},
  // The surfaces' weave, 512 texels to a tile of .6 to 3 m (render/wash.frag).
  weave: {of:/ u\.weave$/, light:1, full:1},
  // The elevated line's sheet, 84 texels a metre, 63 on the light setting.
  rail: {of:/^El • /, light:1, full:1},
  // Road, pavement and what is painted on them.
  ground: {of:/^(Repair seams|Flagstones|Sidewalk • )/, light:1, full:1},
  // Twigs, bark and the trees' elevations.
  trees: {of:/twig studies|shedding bark|trees • elevations|park plants/, light:1, full:1},
  // The lit screens of Times Square.
  screens: {of:/^Times Square screens /, light:1, full:1},
  // Every other painted sheet: shopfronts, signs, rooms, ironwork, posters.
  sheet: {of:/./, light:1, full:1}
}

// Sheets no share may touch: the crowd's name plates are written as
// players arrive.
const KEPT = /^Crowd/
// The smallest share a visit may ask for.
const LEAST = 1/8
// The tightest lens the camera takes, in degrees (game/camera.js).
const LENS = 31.7

// Pixels to a radian of view at the centre of a canvas `longest` pixels
// along its longer side, through the tightest lens: the most it can show.
export function pixelsAcross(longest) {
  return longest/(2*Math.tan(LENS*Math.PI/360))
}

// The share that drops only mips the canvas never samples: a half for
// each whole doubling of texels over pixels.
export function unseen(texels, pixels) {
  if (!(texels > 0) || !(pixels > 0) || !Number.isFinite(pixels)) return 1
  return 1/2**Math.max(0,Math.floor(Math.log2(texels/pixels)))
}

// ?textures=full keeps every sheet as painted, whatever the lines say;
// ?textures=0.5 sends every kind at that share; ?textures=ground:0.5,sky:0.25
// only those kinds, the rest by their lines. Anything else asks for nothing.
export function asked(value) {
  if (value === 'full') return {all:1}
  const share = text => {
    const n = /^(0?\.\d+|1(\.0*)?)$/.test(text) ? Number(text) : NaN
    return n > 0 ? Math.max(LEAST,n) : null
  }
  if (typeof value !== 'string' || !value) return null
  const all = share(value)
  if (all) return {all}
  const kinds = {}
  for (const part of value.split(',')) {
    const [kind,text] = part.split(':'), n = share(text ?? '')
    if (!Object.hasOwn(KINDS,kind) || !n) return null
    kinds[kind] = n
  }
  return kinds
}

// The shares for this page. low: the light setting (graphics.js). longest:
// the most real pixels the canvas can have along a side, on this screen.
// ask: ?textures=.
export function sheetBudget({low = false, longest = Infinity, ask = null} = {}) {
  const forced = asked(ask), pixels = pixelsAcross(longest), shares = {}
  for (const [kind,line] of Object.entries(KINDS))
    shares[kind] = forced?.[kind] ?? forced?.all ?? Math.min(low ? line.light : line.full,unseen(line.across,pixels))
  const kindOf = label => KEPT.test(label) ? null : Object.keys(KINDS).find(kind => KINDS[kind].of.test(label)) ?? null
  return {
    shares,kindOf,
    share:label => shares[kindOf(label)] ?? 1,
    // Nothing to cut: every sheet goes to the card as it is.
    idle:Object.values(shares).every(share => share === 1),
    // No kind at more than this share from here on, unless ?textures asked
    // for its own: said before the first sheet is painted or sent, since
    // one already on the card stays as it is.
    atMost(share) {
      if (forced || !(share > 0) || share >= 1) return
      for (const kind in shares) shares[kind] = Math.min(shares[kind],Math.max(LEAST,share))
      this.idle = false
    },
    // Sources already cut, and the cuts themselves: neither is cut twice.
    cut:new WeakMap(),small:new WeakSet(),
    // Canvases this page drew in a source's place, to let go once sent
    // (render/release.js).
    own:new WeakSet(),
    // What trim() has cut on this page: [label, from, to].
    done:[]
  }
}

// A sheet's size at a share.
export function sized(width, height, share) {
  return [Math.max(1,Math.round(width*share)),Math.max(1,Math.round(height*share))]
}

// Half the size of a stack of byte plates, `channels` bytes a texel: each
// texel the mean of the four it covers, as the card makes its own mips.
export function halved(data, width, height, layers = 1, channels = 4) {
  const w = width >> 1, h = height >> 1, out = new Uint8Array(w*h*layers*channels)
  for (let l = 0, o = 0; l < layers; l++) for (let y = 0; y < h; y++) {
    const a = ((l*height+2*y)*width)*channels, b = a+width*channels
    for (let x = 0; x < w; x++) for (let c = 0; c < channels; c++, o++) {
      const i = 2*x*channels+c
      out[o] = (data[a+i]+data[a+i+channels]+data[b+i]+data[b+i+channels]+2) >> 2
    }
  }
  return out
}

// A stack of byte plates at a share: halved once for each whole halving
// the share asks, since a plate that repeats must keep a power of two.
export function plates(image, share) {
  let {data,width,height,depth = 1} = image
  for (let k = Math.round(-Math.log2(share)); k > 0 && width > 1 && height > 1; k--) {
    data = halved(data,width,height,depth)
    width >>= 1
    height >>= 1
  }
  return {data,width,height,depth}
}

function smaller(image, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')
  c.imageSmoothingQuality = 'high'
  c.drawImage(image,0,0,width,height)
  return canvas
}

// A picture decoded through an image element, redrawn to fit within `most`
// texels a side: what a loader that takes no resize option leaves to do
// (load.js). Returns whether it was.
export function capped(plan, texture, most, shrink = smaller) {
  const image = texture?.image
  if (image?.tagName !== 'IMG' || Math.max(image.width,image.height) <= most) return false
  const small = shrink(image,Math.min(most,image.width),Math.min(most,image.height))
  plan?.own.add(small)
  texture.image = small
  texture.needsUpdate = true
  return true
}

// Cut the painted sheets under root to their shares before they reach the
// card: canvases, decoded pictures and bitmaps, each redrawn smaller once
// and shared as its source was. Left alone: a sheet already on the card,
// one the page shows or paints again (userData.dynamic), byte fields, and
// anything read texel by texel (a nearest filter). A sheet whose shader
// counts in texels of its painted size will not survive a share: that is
// for the eye to find with ?textures=.
// Returns what it cut: [label, [width, height], [width, height]].
export function trim(ctx, root, shrink = smaller) {
  const plan = ctx?.sheets, cut = []
  if (!plan || plan.idle) return cut
  const known = ctx.renderer?.properties
  const sent = texture => !!known?.has(texture) && !!known.get(texture).__webglTexture
  function fit(texture, label) {
    if (!texture?.isTexture || texture.isRenderTargetTexture || texture.isDepthTexture ||
        texture.isCompressedTexture ||
        texture.userData.dynamic || texture.magFilter === NearestFilter) return
    const image = texture.image
    if (!image || image.data || image.isConnected || plan.small.has(image) || sent(texture)) return
    let small = plan.cut.get(image)
    if (!small) {
      const share = plan.share(label)
      if (share >= 1) return
      const size = sized(image.width,image.height,share)
      if (size[0] >= image.width && size[1] >= image.height) return
      small = shrink(image,...size)
      plan.cut.set(image,small)
      plan.small.add(small)
      plan.own.add(small)
      cut.push([label,[image.width,image.height],size])
    }
    texture.image = small
    texture.needsUpdate = true
  }
  root.traverse(o => {
    if (!o.material) return
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      fit(m.map,m.map?.name || m.name+' u.map')
      for (const [key,u] of Object.entries(m.uniforms ?? {})) fit(u?.value,u?.value?.name || m.name+' u.'+key)
    }
  })
  plan.done.push(...cut)
  return cut
}
