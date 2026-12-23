import * as T from 'three'

// Shared realistic NPC figure for the expansion (interior residents,
// subway commuters; streetlife can adopt it too — the returned shape
// matches makePerson's {group,legs,arms,head,phone,flash,spec,
// detailParts}).
//
// Why this exists: the old street figures read as blocky silhouettes
// (huge round head, slab torso, arms buried inside the body, cone
// dress with no legs). The root cause was mixed scale conventions —
// unit boxes take full width in scale, unit spheres/cylinders take
// radius, so a ".205-wide" head was really .41 m and a ".44-wide"
// torso .88 m. Here EVERY geometry is built so scale = full size in
// metres (sphere/cylinder radius .5, box 1), and proportions are real
// human ones for a 1.72 m adult, scaled by spec.height:
//   head .185 wide / .24 tall, shoulders .44, hips .34,
//   hip joint .92, knee .48, shoulder joint 1.40, crown 1.72.
// Limbs are tapered (thigh->ankle, upper arm->wrist), the trunk is
// hips + tapered waist + chest/shoulders, and every joint the walk
// cycle needs (hip, knee, shoulder, elbow, neck/head) is a pivot.
//
// Cost: geometries and materials are shared module-wide; a detailed
// figure is <=32 visible meshes, a low one <=22, and face/accessory
// detail lives in detailParts so callers can LOD it by distance.

export const FIGURE = {
  nominalHeight: 1.72, headWidth: .185, headHeight: .24,
  shoulderWidth: .44, hipWidth: .34, hipY: .92, kneeY: .48,
  shoulderY: 1.40, crownY: 1.72, maxDetailedMeshes: 32, maxLowMeshes: 22
}

const skinTones = [0x5c3a21, 0x8d5524, 0xa0663a, 0xc68642, 0xe0ac69, 0xf1c27d, 0xffdbac]
const hairColours = [0x14100e, 0x2a1a12, 0x3b2314, 0x6b4423, 0x9a6b3f,
  0xc9a86a, 0xb8b0a4, 0x7a2e1d, 0xd6d3d1, 0x991b1b]
const topColours = [0x9c3d38, 0x335270, 0x347b79, 0x5b4a68, 0xa34a63,
  0xb56847, 0x2f5d5a, 0x3d485e, 0x754454, 0xc08a3e, 0x4a6b8a, 0x8a5a72,
  0x5f7350, 0xd8d2c4, 0x6b4a35, 0x2c4a5e, 0x7a2e35, 0x435968]
const bottomColours = [0x1f2937, 0x111827, 0x374151, 0x1e3a5f, 0x44403c,
  0x292524, 0x713f12, 0x365314, 0x155e75, 0x7f1d1d]
export const HAIR_STYLES = ['crop', 'crop', 'long', 'bun', 'ponytail', 'bob',
  'curly', 'buzz', 'bald', 'hat', 'cap']

// Deterministic rolls so a seed always builds the same person (tests,
// and residents who keep their face between visits).
export function seededRolls(seed, count = 28) {
  let a = (seed >>> 0) || 1
  return Array.from({length: count}, () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  })
}

export function figureSpec(rolls) {
  const r = i => rolls[i % rolls.length]
  const pickFrom = (list, i) => list[Math.floor(r(i) * list.length) % list.length]
  const dress = r(8) < .18
  const child = r(19) < .06
  const older = !child && r(20) < .12
  return {
    age: child ? 'child' : older ? 'older' : 'adult',
    height: child ? 1.16 + r(0) * .22 : 1.56 + r(0) * .32,
    build: .86 + r(1) * .34,
    skin: pickFrom(skinTones, 2),
    hair: older ? pickFrom([0xb8b0a4, 0xd6d3d1, 0x9a6b3f], 3) : pickFrom(hairColours, 3),
    hairStyle: pickFrom(HAIR_STYLES, 4),
    top: pickFrom(topColours, 5),
    bottom: pickFrom(bottomColours, 6),
    shoes: pickFrom([0x181410, 0xe5e7eb, 0x7f1d1d, 0x1d4ed8, 0x44403c, 0xf59e0b], 7),
    dress,
    bag: r(9) < .28,
    stoop: older ? .13 : r(10) < .05 ? .09 : 0,
    jacket: r(11) < .45,
    shirt: pickFrom(topColours, 12),
    shorts: !dress && r(13) < .2,
    sleeves: r(14) < .55,
    glasses: r(15) < .18,
    beard: r(16) < .16,
    backpack: r(17) < .22,
    scarf: r(18) < .12,
    headphones: !child && r(21) < .13,
    hood: r(24) < .12,
    headscarf: !child && r(25) < .07,
    hivis: !child && r(26) < .06,
    tie: !child && r(27) < .1
  }
}

// Shared geometries, all "scale = full metres".
const GEO = {
  box: new T.BoxGeometry(1, 1, 1),
  sphere: new T.SphereGeometry(.5, 18, 13),
  // Tapered limb/trunk: .5 radius at the bottom, .36 at the top.
  taper: new T.CylinderGeometry(.36, .5, 1, 14),
  taperUp: new T.CylinderGeometry(.5, .36, 1, 14),
  cyl: new T.CylinderGeometry(.5, .5, 1, 14),
  hairCap: new T.SphereGeometry(.5, 18, 10, 0, Math.PI * 2, 0, Math.PI * .58),
  skirt: new T.CylinderGeometry(.30, .5, 1, 18, 1, true),
  collar: new T.TorusGeometry(.5, .16, 8, 18)
}

let weave = null
function clothBump() {
  if (weave !== null) return weave || undefined
  if (typeof document === 'undefined') { weave = false; return undefined }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const g = canvas.getContext('2d')
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128)
  for (let y = 0; y < 128; y += 2) for (let x = 0; x < 128; x += 2) {
    const v = 108 + ((x + y) % 4 === 0 ? 34 : 0) + Math.random() * 22
    g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 2, 2)
  }
  weave = new T.CanvasTexture(canvas)
  weave.wrapS = weave.wrapT = T.RepeatWrapping
  weave.repeat.set(6, 6)
  return weave
}

const matCache = new Map()
function mat(color, roughness = .72, {cloth = false, metal = 0} = {}) {
  const key = `${color}/${roughness}/${cloth}/${metal}`
  if (!matCache.has(key)) {
    const m = new T.MeshStandardMaterial({color, roughness, metalness: metal})
    const bump = cloth ? clothBump() : undefined
    if (bump) { m.bumpMap = bump; m.bumpScale = .6 }
    matCache.set(key, m)
  }
  return matCache.get(key)
}

function part(geo, w, h, d, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = new T.Mesh(geo, opts.material ?? mat(color, opts.rough ?? .72, opts))
  m.scale.set(w, h, d)
  m.position.set(x, y, z)
  if (opts.name) m.name = opts.name
  if (opts.rx) m.rotation.x = opts.rx
  if (opts.rz) m.rotation.z = opts.rz
  m.frustumCulled = false // callers cull whole figures by distance
  return m
}

// makeFigure({detailed, seed, rolls, spec}) — spec/rolls override the
// seeded look (e.g. a resident in a uniform colour).
export function makeFigure({detailed = true, seed = 1, rolls, spec: given} = {}) {
  const spec = given ?? figureSpec(rolls ?? seededRolls(seed))
  const b = spec.build
  const detailParts = []
  const detail = mesh => { detailParts.push(mesh); return mesh }
  // Optional detail must not stack past the mesh budget.
  const room = (need = 1, reserve = 23) => {
    let n = 0
    group.traverse(o => { if (o.isMesh && o.visible) n++ })
    return n + need + reserve <= FIGURE.maxDetailedMeshes
  }
  const group = new T.Group()
  const torso = new T.Group() // breathing / lean / stoop pivot at the hips
  torso.position.y = FIGURE.hipY
  group.add(torso)
  const ty = y => y - FIGURE.hipY // nominal y -> torso-local y

  // Trunk: hips, tapered waist, chest+shoulders. A jacket reads as an
  // open front: shirt chest with two jacket panels over it.
  group.add(part(GEO.sphere, FIGURE.hipWidth * b, .21, .235,
    spec.dress ? spec.top : spec.bottom, 0, .98, 0, {cloth: true, name: 'hips'}))
  torso.add(part(GEO.taperUp, .355 * b, .36, .24, spec.top, 0, ty(1.13), 0,
    {cloth: true, name: 'waist'}))
  torso.add(part(GEO.sphere, FIGURE.shoulderWidth * b, .29, .24,
    spec.top, 0, ty(1.325), 0,
    {cloth: true, name: 'chest'}))
  if (spec.jacket && detailed && room()) // open jacket over a shirt front
    torso.add(detail(part(GEO.sphere, .23 * b, .44, .07, spec.shirt, 0, ty(1.25), .092, {cloth: true})))
  else if (detailed && room()) // zip / placket line
    torso.add(detail(part(GEO.box, .028, .4, .012, spec.shirt, 0, ty(1.24), .128, {cloth: true})))
  if (detailed && room()) // belt where top meets bottoms
    torso.add(detail(part(GEO.cyl, .335 * b, .05, .245, 0x1c1917, 0, ty(1.0), 0, {rough: .6})))
  if (spec.dress) // skirt flare to just above the knee, legs below it
    group.add(part(GEO.skirt, .54 * b, .48, .46, spec.top, 0, .74, 0,
      {cloth: true, name: 'skirt', material: new T.MeshStandardMaterial({
        color: spec.top, roughness: .85, side: T.DoubleSide, })}))
  if (spec.hivis && detailed && room(2)) {
    torso.add(detail(part(GEO.taperUp, .35 * b, .42, .27, 0xa3e635, 0, ty(1.22), 0, {cloth: true})))
    torso.add(detail(part(GEO.cyl, .36 * b, .06, .28, 0xd4d4d8, 0, ty(1.12), 0, {rough: .35, metal: .3})))
  }
  if (spec.tie && detailed && !spec.hivis && room())
    torso.add(detail(part(GEO.box, .06, .36, .014, spec.bottom, 0, ty(1.22), .132, {cloth: true})))
  if (spec.scarf && detailed && room())
    torso.add(detail(part(GEO.collar, .24, .24, .24, spec.shirt, 0, ty(1.455), 0,
      {cloth: true, rx: Math.PI / 2})))
  if (spec.backpack && detailed && room()) {
    torso.add(detail(part(GEO.sphere, .34 * b, .46, .2, spec.shirt, 0, ty(1.22), -.19, {cloth: true})))
  } else if (spec.bag && detailed && room())
    torso.add(detail(part(GEO.box, .22, .34, .11, spec.shirt, .26 * b, ty(1.02), -.02, {cloth: true})))

  // Head on a neck pivot: skull, jaw, face, hair.
  const head = new T.Group()
  head.position.y = ty(1.46)
  torso.add(head)
  head.add(part(GEO.cyl, .095, .13, .095, spec.skin, 0, .015, 0, {rough: .6, name: 'neck'}))
  head.add(part(GEO.sphere, FIGURE.headWidth, FIGURE.headHeight, .205,
    spec.skin, 0, .145, 0, {rough: .58, name: 'head'}))
  if (detailed) {
    head.add(detail(part(GEO.sphere, .13, .11, .14, spec.skin, 0, .055, .028, {rough: .6}))) // jaw/chin
    for (const side of [-1, 1]) {
      head.add(detail(part(GEO.sphere, .03, .037, .016, 0x181008,
        side * .036, .165, .098, {rough: .3, name: 'eye'})))
    }
    head.add(detail(part(GEO.box, .115, .014, .012, spec.hair, 0, .2, .1, {rough: .9}))) // brows
    head.add(detail(part(GEO.taper, .034, .065, .04, spec.skin, 0, .125, .105, {rough: .6}))) // nose
    head.add(detail(part(GEO.box, .052, .013, .012, 0x8a4a3a, 0, .062, .092, {rough: .65}))) // mouth
    if (spec.glasses && room(1,15))
      head.add(detail(part(GEO.box, .14, .03, .012, 0x14161a, 0, .165, .102, {rough: .25, metal: .2})))
    if (spec.beard && room(1,15))
      head.add(detail(part(GEO.sphere, .155, .15, .13, spec.hair, 0, .045, .035, {rough: .95})))
  }
  const hairOpts = {rough: .92, cloth: true}
  if (['crop', 'bun', 'long', 'ponytail', 'bob'].includes(spec.hairStyle))
    head.add(part(GEO.hairCap, .205, .275, .225, spec.hair, 0, .15, -.012, {...hairOpts, name: 'hair', rx: -.16}))
  if (spec.hairStyle === 'buzz')
    head.add(part(GEO.hairCap, .192, .245, .212, spec.hair, 0, .15, -.008, hairOpts))
  if (spec.hairStyle === 'curly')
    head.add(part(GEO.sphere, .235, .26, .235, spec.hair, 0, .2, -.018, {...hairOpts, rough: .98}))
  if (spec.hairStyle === 'bun')
    head.add(part(GEO.sphere, .1, .1, .1, spec.hair, 0, .285, -.085, hairOpts))
  if (spec.hairStyle === 'ponytail')
    head.add(part(GEO.taper, .065, .38, .065, spec.hair, 0, .02, -.125, hairOpts))
  if (spec.hairStyle === 'long')
    head.add(part(GEO.sphere, .2, .5, .09, spec.hair, 0, -.05, -.095, hairOpts))
  if (spec.hairStyle === 'bob')
    head.add(part(GEO.sphere, .215, .3, .22, spec.hair, 0, .1, -.03, hairOpts))
  if (spec.hairStyle === 'hat') {
    head.add(part(GEO.cyl, .3, .022, .3, spec.top, 0, .245, 0, {cloth: true}))
    head.add(part(GEO.cyl, .185, .12, .185, spec.top, 0, .305, 0, {cloth: true}))
  }
  if (spec.hairStyle === 'cap') {
    head.add(part(GEO.hairCap, .2, .24, .215, spec.top, 0, .165, -.005, {cloth: true}))
    head.add(part(GEO.box, .15, .016, .14, spec.top, 0, .215, .145, {cloth: true}))
  }
  if (detailed && spec.headscarf && room(2,15)) {
    head.add(detail(part(GEO.sphere, .215, .27, .225, spec.shirt, 0, .155, -.028, {cloth: true})))
    head.add(detail(part(GEO.sphere, .21, .34, .07, spec.shirt, 0, -.06, -.09, {cloth: true})))
  } else if (detailed && spec.hood && room(1,15))
    head.add(detail(part(GEO.sphere, .23, .29, .24, spec.top, 0, .15, -.05, {cloth: true})))
  if (detailed && spec.hivis && room(2,15)) { // hard hat
    head.add(detail(part(GEO.cyl, .27, .025, .27, 0xfacc15, 0, .25, 0, {rough: .45})))
    head.add(detail(part(GEO.hairCap, .2, .17, .21, 0xfacc15, 0, .245, 0, {rough: .45})))
  }
  if (detailed && spec.headphones && !spec.headscarf && !spec.hood && room(3,15)) {
    head.add(detail(part(GEO.collar, .21, .21, .21, 0x14161a, 0, .17, 0, {rough: .5})))
    for (const side of [-1, 1])
      head.add(detail(part(GEO.cyl, .045, .085, .085, 0x1f2937, side * .105, .15, 0,
        {rough: .5, rz: Math.PI / 2})))
  }

  // Jointed tapered limbs. Dress/shorts show skin below the hem;
  // short sleeves show forearms.
  const legs = [], arms = []
  const thighColour = spec.dress ? spec.skin : spec.bottom
  const shinColour = spec.dress || spec.shorts ? spec.skin : spec.bottom
  for (const side of [-1, 1]) {
    const hip = new T.Group()
    hip.position.set(side * .098 * b, FIGURE.hipY, 0)
    group.add(hip)
    hip.add(part(GEO.sphere, .155 * b, .48, .17, thighColour, 0, -.22, 0,
      {cloth: !spec.dress, name: 'thigh'}))
    const knee = new T.Group()
    knee.position.y = -.44
    hip.add(knee)
    knee.add(part(GEO.sphere, .11 * b, .44, .125, shinColour, 0, -.2, 0,
      {cloth: shinColour === spec.bottom, name: 'shin'}))
    knee.add(part(GEO.box, .105, .07, .26, spec.shoes, 0, -.425, .055,
      {rough: .5, name: 'shoe'}))
    legs.push({hip, knee})

    const shoulder = new T.Group()
    shoulder.position.set(side * .228 * b, ty(FIGURE.shoulderY), 0)
    torso.add(shoulder)
    shoulder.add(part(GEO.sphere, .105 * b, .34, .125, spec.top, 0, -.14, 0,
      {cloth: true, name: 'upperArm'}))
    const elbow = new T.Group()
    elbow.position.y = -.3
    shoulder.add(elbow)
    elbow.add(part(GEO.sphere, .082 * b, .29, .095,
      spec.sleeves ? spec.top : spec.skin, 0, -.125, 0,
      {cloth: spec.sleeves, name: 'forearm'}))
    elbow.add(part(GEO.sphere, .072, .105, .045, spec.skin, 0, -.3, .005,
      {rough: .6, name: 'hand'}))
    arms.push({shoulder, elbow})
  }

  // Streetlife-compatible props (hidden until a caller raises them).
  const phone = part(GEO.box, .075, .15, .018, 0x0a0a0c, .3, 1.32, .24, {rough: .3})
  phone.visible = false
  group.add(phone)
  const flash = new T.Mesh(GEO.sphere, new T.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0}))
  flash.scale.setScalar(.16)
  flash.position.set(.3, 1.42, .3)
  flash.frustumCulled = false
  group.add(flash)

  group.scale.setScalar(spec.height / FIGURE.nominalHeight)
  if (spec.age === 'child') head.scale.setScalar(1.14)
  torso.rotation.x = spec.stoop
  const fig = {group, torso, legs, arms, head, phone, flash, spec, detailParts,
    setDetail(show) { for (const m of detailParts) m.visible = show } }
  return fig
}

// Pose a figure. mode: 'walk' | 'idle' | 'sit'; phase in radians
// (advance by speed * dt * ~3.6 for a natural stride); amount blends
// walk/idle amplitude 0..1. Deterministic — no hidden state.
export function poseFigure(fig, mode, phase = 0, amount = 1) {
  const {legs, arms, head, torso} = fig
  const s = Math.sin(phase), c = Math.cos(phase)
  if (mode === 'walk') {
    legs.forEach((leg, i) => {
      const swing = i ? -s : s
      leg.hip.rotation.x = swing * .62 * amount
      // Knee bends most as the leg swings through, straight at strike.
      leg.knee.rotation.x = Math.max(0, -Math.cos(phase + (i ? Math.PI : 0))) * .85 * amount + .06
    })
    arms.forEach((arm, i) => {
      arm.shoulder.rotation.x = (i ? s : -s) * .48 * amount
      arm.shoulder.rotation.z = (i ? -1 : 1) * .07
      arm.elbow.rotation.x = -.35 - Math.max(0, i ? -s : s) * .3 * amount
    })
    torso.rotation.x = fig.spec.stoop + .06 * amount
    torso.rotation.z = s * .045 * amount
    torso.position.y = FIGURE.hipY + Math.abs(c) * .028 * amount
    head.rotation.set(-.04, s * .06 * amount, 0)
  } else if (mode === 'sit') {
    legs.forEach(leg => { leg.hip.rotation.x = -1.48; leg.knee.rotation.x = 1.42 })
    arms.forEach((arm, i) => {
      arm.shoulder.rotation.x = -.32
      arm.shoulder.rotation.z = (i ? -1 : 1) * .1
      arm.elbow.rotation.x = -.55
    })
    torso.rotation.set(fig.spec.stoop + .04, 0, 0)
    torso.position.y = FIGURE.hipY
    head.rotation.set(Math.sin(phase * .5) * .05, Math.sin(phase * .33) * .3, 0)
  } else { // idle: breathing, weight shift, looking about
    legs.forEach((leg, i) => {
      leg.hip.rotation.x = (i ? .03 : -.03)
      leg.knee.rotation.x = .05
    })
    arms.forEach((arm, i) => {
      arm.shoulder.rotation.x = Math.sin(phase * .9 + (i ? Math.PI : 0)) * .045
      arm.shoulder.rotation.z = (i ? -1 : 1) * .08
      arm.elbow.rotation.x = -.22 - Math.sin(phase * .7 + i) * .05
    })
    torso.rotation.set(fig.spec.stoop + Math.sin(phase * 1.15) * .012,
      Math.sin(phase * .4) * .05, Math.sin(phase * .55) * .02)
    torso.position.y = FIGURE.hipY + Math.sin(phase * 1.15) * .006
    head.rotation.set(Math.sin(phase * .8) * .04, Math.sin(phase * .45) * .38, 0)
  }
  return fig
}

// Visible mesh count (the draw-call budget a caller actually pays).
export function figureMeshCount(fig) {
  let n = 0
  fig.group.traverse(o => { if (o.isMesh && o.visible) n++ })
  return n
}
