// Combat impact layer: toned-down, Real-style hit feedback.
//
// The old strike feedback was one bright white/gold point burst per
// hit (size .09, opacity .95, no fade) plus a linear-decay camera
// kick -- cartoonish against the Real grade and abrupt next to the
// reference. This module replaces the *strike* feedback with:
//   - muted dust puffs (soft shader discs, normal blending, low
//     alpha, growing and settling) and a few faint warm sparks
//     (additive, short-lived) biased along the blow's direction;
//   - a radial dust ring + eased shockwave for the ground pound;
//   - a contained finisher burst (dust + sparks, desaturated gold);
//   - eased envelopes for the camera punch, the perfect-dodge flash
//     and slow-mo time scale, so none of them switch on/off in one
//     frame or decay with a linear kink.
// No textures, no canvas, no binary assets: two pooled Points draws
// (dust + sparks) with a procedural soft-disc fragment shader.
// Counts are capped per profile and scaled down for reduced shake;
// the pool overwrites its oldest particles instead of allocating.
//
// Pure helpers (envelopes, profiles, carriage, pool) are exported
// for unit tests; createImpactFx(T, group) is the only THREE half
// and takes T injected so the pure half stays importable anywhere.

const clamp01 = v => Math.min(1, Math.max(0, v))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// Smootherstep: zero slope at both ends, so eased motion neither
// pops in nor stops dead (the reference's punch/flash are snappier;
// Nathan asked for smoother than the reference).
export const smootherstep = k => {
  k = clamp01(k)
  return k * k * k * (k * (k * 6 - 15) + 10)
}
export const easeOutCubic = k => 1 - Math.pow(1 - clamp01(k), 3)

// Camera punch envelope: a ~1-frame eased rise (sampled at 60 fps
// the first rendered frame is already near peak, so contact still
// reads instantly), a short hold through hit-stop, then a long
// smootherstep follow-through decay instead of the old linear
// kick -= dt*4.2 kink. Peak 1; multiply by the punch amplitude.
export const PUNCH = {attack: .016, hold: .03, decay: .3}
export function punchEnvelope(age, {attack = PUNCH.attack,
    hold = PUNCH.hold, decay = PUNCH.decay} = {}) {
  if (!(age > 0)) return 0
  if (age < attack) return smootherstep(age / attack)
  const t = age - attack - hold
  if (t <= 0) return 1
  if (t >= decay) return 0
  return 1 - smootherstep(t / decay)
}
export const punchDuration = (o = {}) =>
  (o.attack ?? PUNCH.attack) + (o.hold ?? PUNCH.hold) +
  (o.decay ?? PUNCH.decay)

// Perfect/good dodge flash: a pale edge vignette (combat.js DOM),
// never a full-screen white flash. Peak opacity is capped low and
// halved again for reduced-shake players; the envelope rises over
// ~70 ms and eases out over the rest of its life, so there is no
// single-frame strobe edge in either direction.
export const FLASH_LIFE = .55
export function flashEnvelope(age, life = FLASH_LIFE) {
  if (!(age > 0) || age >= life) return 0
  const rise = .07
  if (age < rise) return smootherstep(age / rise)
  return 1 - smootherstep((age - rise) / (life - rise))
}
export function flashOpacity(grade, age, {reduced = false} = {}) {
  const peak = grade === 'perfect' ? .34 : grade === 'good' ? .16 : 0
  return peak * (reduced ? .45 : 1) * flashEnvelope(age)
}

// Slow-mo depth 0..1 for a slow-mo of `total` seconds at `age`:
// eases in over .1 s and back out over the last .3 s instead of the
// old binary enemy-clock switch (.3x one frame, 1x the next).
// Short beats (hook/counter .12 s) only reach partial depth, which
// is the point: a light hit should dip time, not slam it.
export function slowMoDepth(age, total) {
  if (!(total > 0) || !(age >= 0) || age >= total) return 0
  const inK = smootherstep(age / .1)
  const outK = smootherstep((total - age) / .3)
  return Math.min(inK, outK)
}
// Enemy-clock scale under slow-mo (floor .3, as before at full depth).
export const slowMoTimeScale = (age, total, floor = .3) =>
  1 - (1 - floor) * slowMoDepth(age, total)
// The player's own attack clock under slow-mo (was a flat .8x).
export const slowMoAttackScale = (age, total) =>
  1 - .2 * slowMoDepth(age, total)

// Shockwave ring shape at life fraction k: radius races out then
// settles (easeOutCubic), opacity starts muted (.5, was .85) and
// fades with a soft tail. Returns fractions; caller scales.
export function ringEnvelope(k) {
  k = clamp01(k)
  return {radius: easeOutCubic(k), opacity: .5 * Math.pow(1 - k, 1.6)}
}

// Per-kind impact recipe. Colours are desaturated Real-style values
// (warm grey dust, pale amber sparks, muted gold) -- no pure white,
// no saturated cartoon yellow. `intensity` ~ damage/20 capped at
// 1.6; counts scale with it but stay under hard caps so a finisher
// (dmg 999) cannot flush the pool. Reduced shake also reduces the
// particle count and alpha, not just the camera.
const PROFILES = {
  strike:      {sparks: 7,  dust: 9,  sparkSpeed: 2.6, dustSpeed: 1.1,
    life: .42, bias: .65, spark: [0.92, 0.78, 0.55], dustCol: [0.62, 0.57, 0.5]},
  heavy:       {sparks: 12, dust: 14, sparkSpeed: 3.4, dustSpeed: 1.5,
    life: .55, bias: .6, spark: [0.94, 0.76, 0.48], dustCol: [0.6, 0.54, 0.46]},
  blocked:     {sparks: 10, dust: 4,  sparkSpeed: 2.9, dustSpeed: .8,
    life: .34, bias: .35, spark: [0.78, 0.84, 0.92], dustCol: [0.55, 0.56, 0.58]},
  finisher:    {sparks: 20, dust: 20, sparkSpeed: 4.2, dustSpeed: 2,
    life: .7, bias: .45, spark: [0.9, 0.72, 0.42], dustCol: [0.63, 0.56, 0.45]},
  ko:          {sparks: 8,  dust: 16, sparkSpeed: 2.4, dustSpeed: 1.3,
    life: .65, bias: .3, spark: [0.88, 0.74, 0.5], dustCol: [0.6, 0.55, 0.47]},
  poise:       {sparks: 12, dust: 8,  sparkSpeed: 3.2, dustSpeed: 1.2,
    life: .45, bias: .4, spark: [0.92, 0.74, 0.46], dustCol: [0.6, 0.54, 0.46]},
  groundPound: {sparks: 10, dust: 34, sparkSpeed: 3.6, dustSpeed: 3.4,
    life: .8, bias: 0, radial: true,
    spark: [0.9, 0.76, 0.52], dustCol: [0.64, 0.58, 0.49]},
  dodge:       {sparks: 0,  dust: 12, sparkSpeed: 0, dustSpeed: 1.6,
    life: .6, bias: 0, radial: true,
    spark: [0.9, 0.8, 0.58], dustCol: [0.68, 0.64, 0.55]},
}
export const IMPACT_KINDS = Object.keys(PROFILES)
const MAX_SPARKS = 26, MAX_DUST = 44
export function impactProfile(kind, {intensity = 1, reduced = false,
    density = 1} = {}) {
  const base = PROFILES[kind] ?? PROFILES.strike
  const scale = clamp(intensity, .45, 1.6) * clamp(density, 0, 1) *
    (reduced ? .55 : 1)
  return {...base,
    sparks: Math.min(MAX_SPARKS, Math.round(base.sparks * scale)),
    dust: Math.min(MAX_DUST, Math.round(base.dust * scale)),
    alpha: reduced ? .6 : 1}
}

// FP carriage data for the combat pose: how the hands should be
// carried into frame, derived from the pose envelope combat.js
// already publishes (action.combat). Air-combo strikes and the
// wall kick are where hands leave the FP frame, so they carry
// inward/lift with the strike; the guard (off) hand rises through
// every strike instead of dropping out of shot, and settles back
// in recovery. combat.js folds a share of this into its camera
// offset today; first-person/anim-overlay can read pose.carriage
// directly for hand targets (hook reported to the parent).
const AIR = new Set(['airJab', 'airCross', 'airKick', 'airSpin',
  'airUpper', 'meteor'])
export function carriageFor(pose) {
  if (!pose?.name) return {inward: 0, lift: 0, guard: 0, forward: 0}
  const strike = clamp01(pose.strike ?? 0), wind = clamp01(pose.wind ?? 0)
  const air = AIR.has(pose.name), wall = pose.name === 'wallKick'
  return {
    // Strike hand pulled toward frame centre (0..1 of the carry).
    inward: clamp01((air ? .55 : wall ? .4 : .22) * strike +
      .18 * wind),
    // Hands lifted into the lower frame (air/wall strikes aim down
    // at the target, so the hands sit low without this).
    lift: clamp01((air ? .5 : wall ? .65 : .15) * strike),
    // Off hand stays up as a guard through the strike.
    guard: clamp01(.35 + .65 * strike - .3 * clamp01(pose.recover ?? 0)),
    forward: clamp01(strike * (air ? .7 : .5)),
  }
}

// Pooled particle simulation (pure; the renderer mirrors it into
// GPU buffers). Ring-buffer overwrite-oldest: a burst larger than
// the pool replaces the stalest particles, never allocates, and
// step() is O(capacity) with no per-frame garbage.
export function createParticlePool(capacity = 420) {
  const pos = new Float32Array(capacity * 3)
  const vel = new Float32Array(capacity * 3)
  const col = new Float32Array(capacity * 3)
  const life = new Float32Array(capacity)     // remaining
  const maxLife = new Float32Array(capacity)
  const size = new Float32Array(capacity)     // world metres
  const grow = new Float32Array(capacity)     // m/s size growth
  const alpha = new Float32Array(capacity)    // peak alpha
  const kind = new Uint8Array(capacity)       // 0 dust, 1 spark
  const drag = new Float32Array(capacity)
  const grav = new Float32Array(capacity)
  let head = 0, alive = 0
  const pool = {
    capacity, pos, vel, col, life, maxLife, size, grow, alpha, kind,
    get alive() { return alive },
    // Spawn one profile burst at (x,y,z). dir = blow direction
    // (unit-ish) for biased kinds; radial kinds ignore it and
    // throw a flat ring (dust stays low, hugging the ground).
    spawn(profile, x, y, z, {dir = null, rng = Math.random} = {}) {
      let spawned = 0
      const emit = (isSpark, count, speed, rgb) => {
        for (let n = 0; n < count; n++) {
          const j = head; head = (head + 1) % capacity
          if (life[j] <= 0) alive++
          // Random unit vector (rejection-free: gaussian-ish sum).
          let rx = rng() * 2 - 1, ry = rng() * 2 - 1, rz = rng() * 2 - 1
          const rl = Math.hypot(rx, ry, rz) || 1
          rx /= rl; ry /= rl; rz /= rl
          let vx, vy, vz
          if (profile.radial) {
            const a = rng() * Math.PI * 2
            const sp = speed * (.55 + rng() * .7)
            vx = Math.cos(a) * sp; vz = Math.sin(a) * sp
            vy = isSpark ? rng() * 1.6 : .25 + rng() * .8
          } else {
            const b = profile.bias
            const dx = dir?.x ?? 0, dy = dir?.y ?? .2, dz = dir?.z ?? 0
            vx = (rx * (1 - b) + dx * b) * speed * (.4 + rng() * .8)
            vy = (ry * (1 - b) + dy * b + .25) * speed * (.4 + rng() * .7)
            vz = (rz * (1 - b) + dz * b) * speed * (.4 + rng() * .8)
          }
          const j3 = j * 3
          pos[j3] = x; pos[j3 + 1] = y; pos[j3 + 2] = z
          vel[j3] = vx; vel[j3 + 1] = vy; vel[j3 + 2] = vz
          // Slight per-particle tint variation so the puff is not
          // one flat colour.
          const tint = .85 + rng() * .3
          // Profile colours are authored in display space; the
          // shader outputs through tone mapping + sRGB, so store
          // linear values or the muted dust renders washed bright.
          col[j3] = Math.pow(rgb[0], 2.2) * tint
          col[j3 + 1] = Math.pow(rgb[1], 2.2) * tint
          col[j3 + 2] = Math.pow(rgb[2], 2.2) * tint
          const lf = profile.life * (isSpark ? .45 + rng() * .5
            : .7 + rng() * .6)
          life[j] = maxLife[j] = lf
          kind[j] = isSpark ? 1 : 0
          size[j] = isSpark ? .035 + rng() * .03 : .16 + rng() * .22
          grow[j] = isSpark ? -.02 : .55 + rng() * .5
          alpha[j] = (isSpark ? .5 : .2) * profile.alpha *
            (.7 + rng() * .5)
          drag[j] = isSpark ? 2.2 : 2.8
          grav[j] = isSpark ? 6.5 : .55 // dust settles, sparks fall
          spawned++
        }
      }
      emit(true, profile.sparks, profile.sparkSpeed, profile.spark)
      emit(false, profile.dust, profile.dustSpeed, profile.dustCol)
      return spawned
    },
    step(dt) {
      if (!(dt > 0) || !alive) return alive
      for (let j = 0; j < capacity; j++) {
        if (life[j] <= 0) continue
        life[j] -= dt
        if (life[j] <= 0) { alive--; pos[j * 3 + 1] = -999; continue }
        const j3 = j * 3
        const d = Math.exp(-drag[j] * dt)
        vel[j3] *= d; vel[j3 + 2] *= d
        vel[j3 + 1] = vel[j3 + 1] * d - grav[j] * dt
        pos[j3] += vel[j3] * dt
        pos[j3 + 1] += vel[j3 + 1] * dt
        pos[j3 + 2] += vel[j3 + 2] * dt
        size[j] = Math.max(.012, size[j] + grow[j] * dt)
      }
      return alive
    },
    // Alpha at the current age: dust fades in and out (a puff, not
    // a pop), sparks are brightest at birth and die down.
    alphaAt(j) {
      if (life[j] <= 0 || maxLife[j] <= 0) return 0
      const k = 1 - life[j] / maxLife[j]
      return alpha[j] * (kind[j]
        ? Math.pow(1 - k, 1.4)
        : Math.sin(Math.min(1, k * 1.15) * Math.PI))
    },
    clear() { life.fill(0); alive = 0; head = 0 },
  }
  return pool
}

// THREE renderer: two Points draws sharing the pool. Dust uses
// normal blending (it occludes a little, like real dust); sparks
// additive at low alpha. Soft disc is procedural in the fragment
// shader -- no texture/canvas. Buffers upload only while particles
// are (or just were) alive.
export function createImpactFx(T, group, {capacity = 420} = {}) {
  const pool = createParticlePool(capacity)
  const makePoints = (isSpark) => {
    const geo = new T.BufferGeometry()
    const pos = new Float32Array(capacity * 3).fill(-999)
    const col = new Float32Array(capacity * 3)
    const misc = new Float32Array(capacity * 2) // size, alpha
    geo.setAttribute('position', new T.BufferAttribute(pos, 3))
    geo.setAttribute('aColor', new T.BufferAttribute(col, 3))
    geo.setAttribute('aMisc', new T.BufferAttribute(misc, 2))
    const mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: isSpark ? T.AdditiveBlending : T.NormalBlending,
      uniforms: {uScale: {value: 620}},
      vertexShader: `
        attribute vec3 aColor; attribute vec2 aMisc;
        varying vec3 vColor; varying float vAlpha;
        uniform float uScale;
        void main(){
          vColor = aColor; vAlpha = aMisc.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aMisc.x * uScale / max(0.1, -mv.z),
            1.0, ${isSpark ? '14.0' : '90.0'});
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = vAlpha * smoothstep(0.5, ${isSpark ? '0.05' : '0.12'}, d);
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const points = new T.Points(geo, mat)
    points.frustumCulled = false
    points.renderOrder = isSpark ? 7 : 6
    points.visible = false
    group.add(points)
    return {points, pos, col, misc}
  }
  const dust = makePoints(false), sparks = makePoints(true)
  let wasAlive = false
  const sync = (layer, isSpark) => {
    let any = false
    for (let j = 0; j < capacity; j++) {
      const on = pool.life[j] > 0 && (pool.kind[j] === 1) === isSpark
      const j3 = j * 3, j2 = j * 2
      if (on) {
        any = true
        layer.pos[j3] = pool.pos[j3]
        layer.pos[j3 + 1] = pool.pos[j3 + 1]
        layer.pos[j3 + 2] = pool.pos[j3 + 2]
        layer.col[j3] = pool.col[j3]
        layer.col[j3 + 1] = pool.col[j3 + 1]
        layer.col[j3 + 2] = pool.col[j3 + 2]
        layer.misc[j2] = pool.size[j]
        layer.misc[j2 + 1] = pool.alphaAt(j)
      } else {
        layer.pos[j3 + 1] = -999
        layer.misc[j2 + 1] = 0
      }
    }
    layer.points.visible = any
    if (any || wasAlive) {
      layer.points.geometry.attributes.position.needsUpdate = true
      layer.points.geometry.attributes.aColor.needsUpdate = true
      layer.points.geometry.attributes.aMisc.needsUpdate = true
    }
  }
  return {
    pool,
    get alive() { return pool.alive },
    spawn(kind, x, y, z, opts = {}) {
      return pool.spawn(impactProfile(kind, opts), x, y, z, opts)
    },
    step(dt) {
      if (!pool.alive && !wasAlive) return
      pool.step(dt)
      sync(dust, false); sync(sparks, true)
      wasAlive = pool.alive > 0
    },
    // Keep point size honest across resolution/FOV changes:
    // uScale = drawingBufferHeight / (2 * tan(fov/2)).
    setViewport(heightPx, fovDeg) {
      if (!(heightPx > 0) || !(fovDeg > 0)) return
      const s = heightPx / (2 * Math.tan(fovDeg * Math.PI / 360))
      dust.points.material.uniforms.uScale.value = s
      sparks.points.material.uniforms.uScale.value = s
    },
    clear() { pool.clear(); sync(dust, false); sync(sparks, true)
      wasAlive = false },
  }
}
