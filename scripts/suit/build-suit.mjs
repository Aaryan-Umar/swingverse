// Build a model suit's runtime data from a supplied rigged model:
// bind-pose transfer onto the game skeleton, texture atlas with
// reference colour correction, quantization + meshopt encoding, emitted
// as a lazy-loaded JS module. Usage:
//   blender -b --python scripts/suit/export-model.py   (No Way Home)
//   blender -b <spmiles.blend> --python scripts/suit/export-miles.py
//   node scripts/suit/build-suit.mjs [nowayhome|miles|all]
import {readFileSync, writeFileSync} from 'node:fs'
import * as T from 'three'
import sharp from 'sharp'
import {MeshoptEncoder} from 'meshoptimizer'

await MeshoptEncoder.ready

// ---- game skeleton bind joints (Carla.glb, the player's rig) ----
const glb = readFileSync('out/scans/Carla.glb')
const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)))
const parentOf = {}
gltf.nodes.forEach((n, i) => (n.children || []).forEach(c => parentOf[c] = i))
const worldOf = i => {
  const n = gltf.nodes[i]
  const m = new T.Matrix4().compose(
    new T.Vector3(...(n.translation || [0, 0, 0])),
    new T.Quaternion(...(n.rotation || [0, 0, 0, 1])),
    new T.Vector3(...(n.scale || [1, 1, 1])))
  return parentOf[i] !== undefined ? worldOf(parentOf[i]).multiply(m) : m
}
const jointOrder = gltf.skins[0].joints.map(i => gltf.nodes[i].name)
const gameJoint = {}
gltf.skins[0].joints.forEach(i => {
  gameJoint[gltf.nodes[i].name] =
    new T.Vector3().setFromMatrixPosition(worldOf(i))
})
// Primary child direction per game bone, for rotation alignment.
const CHILD = {
  hip: 'spine_01', spine_01: 'spine_02', spine_02: 'spine_03',
  spine_03: 'neck', neck: 'head', head: 'head_end',
}
for (const s of ['l', 'r']) {
  CHILD['shoulder_' + s] = 'upperarm_' + s
  CHILD['upperarm_' + s] = 'lowerarm_' + s
  CHILD['lowerarm_' + s] = 'hand_' + s
  CHILD['hand_' + s] = 'middle_01_' + s
  CHILD['upperleg_' + s] = 'lowerleg_' + s
  CHILD['lowerleg_' + s] = 'foot_' + s
  CHILD['foot_' + s] = 'ball_' + s
  CHILD['ball_' + s] = 'foot_end_' + s
  for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    CHILD[`${digit}_01_${s}`] = `${digit}_02_${s}`
    CHILD[`${digit}_02_${s}`] = `${digit}_03_${s}`
    CHILD[`${digit}_03_${s}`] = `${digit}_end_${s}`
  }
}

// Mixamo bone name -> game bone.
function mixamoMap() {
  const map = {
    Hips: 'hip', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03',
    Neck: 'neck', Head: 'head', HeadTop_End: 'head_end',
  }
  for (const [side, s] of [['Left', 'l'], ['Right', 'r']]) {
    map[side + 'Shoulder'] = 'shoulder_' + s
    map[side + 'Arm'] = 'upperarm_' + s
    map[side + 'ForeArm'] = 'lowerarm_' + s
    map[side + 'Hand'] = 'hand_' + s
    map[side + 'UpLeg'] = 'upperleg_' + s
    map[side + 'Leg'] = 'lowerleg_' + s
    map[side + 'Foot'] = 'foot_' + s
    map[side + 'ToeBase'] = 'ball_' + s
    map[side + 'Toe_End'] = 'foot_end_' + s
    for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'])
      for (let k = 1; k <= 4; k++)
        map[`${side}Hand${digit}${k}`] =
          `${digit.toLowerCase()}_${k === 4 ? 'end' : '0' + k}_${s}`
  }
  return name => map[name.replace(/^mixamorig:/, '').replace(/_\d+$/, '')] || null
}

// Rigify DEF- bone name -> game bone (twist bones merge into parents).
function rigifyMap() {
  const map = {
    'DEF-spine': 'hip', 'DEF-spine.001': 'spine_01',
    'DEF-spine.002': 'spine_02', 'DEF-spine.003': 'spine_03',
    'DEF-spine.004': 'neck', 'DEF-spine.005': 'head', 'DEF-head': 'head',
  }
  for (const [side, s] of [['L', 'l'], ['R', 'r']]) {
    map['DEF-shoulder.' + side] = 'shoulder_' + s
    map['DEF-upper_arm.' + side] = 'upperarm_' + s
    map['DEF-upper_arm.' + side + '.001'] = 'upperarm_' + s
    map['DEF-forearm.' + side] = 'lowerarm_' + s
    map['DEF-forearm.' + side + '.001'] = 'lowerarm_' + s
    map['DEF-hand.' + side] = 'hand_' + s
    map['DEF-thigh.' + side] = 'upperleg_' + s
    map['DEF-thigh.' + side + '.001'] = 'upperleg_' + s
    map['DEF-shin.' + side] = 'lowerleg_' + s
    map['DEF-shin.' + side + '.001'] = 'lowerleg_' + s
    map['DEF-foot.' + side] = 'foot_' + s
    map['DEF-toe.' + side] = 'ball_' + s
    for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky'])
      for (let k = 1; k <= 3; k++) {
        const name = digit === 'thumb' ? `DEF-thumb.0${k}.${side}`
          : `DEF-f_${digit}.0${k}.${side}`
        map[name] = `${digit}_0${k}_${s}`
      }
  }
  return name => map[name] || null
}

const SUITS = {
  nowayhome: {
    model: 'out/suit-src/model.json',
    out: 'src/player/suit-model-data.js',
    exportName: 'suitModelData',
    boneOf: mixamoMap(),
    height: 1.8072,
    eyeMaterial: '24_eye_0_0_0',
    texDir: 'out/suit-src/textures/',
    regions: {
      'Material.009': [0, 0, 2048, 1024],
      'Material.010': [0, 1024, 1024, 512],
      'Material.002': [1024, 1024, 1024, 512],
      'Material.003': [0, 1536, 1024, 512],
      'Material.008': [1024, 1536, 256, 512],
      '24_eye_0_0_0': [1280, 1536, 256, 512],
      '24_eyelineup_0_0_0': [1536, 1536, 256, 512],
      '24_eyelinelow_0_0_0': [1792, 1536, 256, 512],
    },
    tex: {
      'Material.009': ['Material.009_baseColor.png', 'Material.009_normal.png', 0.62],
      'Material.010': ['Material.010_baseColor.png', 'Material.010_normal.png', 0.62],
      'Material.002': ['Material.002_baseColor.png', null, 0.55],
      'Material.003': ['Material.003_baseColor Fixed.png', null, 0.55],
    },
    plain: {
      'Material.008': [16, 16, 20, 0.7],
      '24_eye_0_0_0': [245, 248, 252, 0.08],
      '24_eyelineup_0_0_0': [8, 8, 10, 0.38],
      '24_eyelinelow_0_0_0': [8, 8, 10, 0.42],
    },
    metal: {'Material.002': 0.05, 'Material.003': 0.05},
    // Reference correction: the model's blue reads teal and its red
    // reads washed; push blue toward deep suit blue, saturate red.
    correct: mat => (mat === 'Material.002' || mat === 'Material.003')
      ? {hue: 24, saturation: 1.35, brightness: 0.98}
      : {saturation: 1.3, brightness: 1.06},
  },
  miles: {
    model: 'out/suit-src/miles/model.json',
    out: 'src/player/suit-miles-data.js',
    exportName: 'suitMilesData',
    boneOf: rigifyMap(),
    height: 6.70,
    eyeMaterial: 'lenses',
    texDir: 'out/suit-src/miles/textures/',
    regions: {
      suit: [0, 0, 2048, 2048],
      lenses: [0, 0, 2048, 2048],
    },
    tex: {
      suit: ['mat0_c.jpeg', 'mat0_n.jpeg', 0.5],
      lenses: ['mat0_c.jpeg', 'mat0_n.jpeg', 0.35],
    },
    plain: {},
    metal: {},
    correct: () => ({saturation: 1.15, brightness: 1.05}),
  },
}

async function buildSuit(id, cfg) {
  const model = JSON.parse(readFileSync(cfg.model, 'utf8'))
  // Model joints in game coordinates: Blender (x, y, z) with the face
  // toward -Y becomes game (x, z, -y), scaled to the figure's height.
  const scale = 1.7305 / cfg.height
  const toGame = ([x, y, z]) => new T.Vector3(x * scale, z * scale, -y * scale)
  const modelJoint = {}
  for (const [name, bone] of Object.entries(model.bones)) {
    const game = cfg.boneOf(name)
    if (game && !modelJoint[game]) modelJoint[game] = toGame(bone.head)
  }
  // Per-bone bind transfer: minimal-twist rotation aligning the
  // model's bone direction to the game bone's, anchored at the joint.
  const transfer = {}
  for (const game of Object.keys(modelJoint)) {
    const child = CHILD[game]
    let q = new T.Quaternion()
    if (child && modelJoint[child] && gameJoint[child]) {
      const from = modelJoint[child].clone().sub(modelJoint[game]).normalize()
      const to = gameJoint[child].clone().sub(gameJoint[game]).normalize()
      q = new T.Quaternion().setFromUnitVectors(from, to)
    }
    transfer[game] = {q, at: gameJoint[game], from: modelJoint[game]}
  }
  const applyTransfer = (p, game) => {
    const t = transfer[game]
    return p.clone().sub(t.from).applyQuaternion(t.q).add(t.at)
  }

  async function atlas(kind) {
    const layers = []
    const done = new Set()
    for (const [mat, [x, y, w, h]] of Object.entries(cfg.regions)) {
      const key = [x, y, w, h].join()
      if (done.has(key)) continue
      done.add(key)
      let img
      if (cfg.tex[mat]) {
        const [base, normal, rough] = cfg.tex[mat]
        if (kind === 'base') {
          img = sharp(cfg.texDir + base).resize(w, h).modulate(cfg.correct(mat))
        } else if (normal) {
          img = sharp(cfg.texDir + normal).resize(w, h)
          const {data, info} = await img.ensureAlpha().raw()
            .toBuffer({resolveWithObject: true})
          for (let i = 3; i < data.length; i += 4) data[i] = rough * 255
          img = sharp(data, {raw: info})
        } else {
          img = sharp({create: {width: w, height: h, channels: 4,
            background: {r: 128, g: 128, b: 255, alpha: rough}}})
        }
      } else {
        const [r, g, b, rough] = cfg.plain[mat]
        img = sharp({create: {width: w, height: h, channels: 4, background:
          kind === 'base' ? {r, g, b, alpha: 1}
                          : {r: 128, g: 128, b: 255, alpha: rough}}})
      }
      layers.push({input: await img.png().toBuffer(), left: x, top: y})
    }
    const full = await sharp({create: {width: 2048, height: 2048, channels: 4,
      background: {r: 0, g: 0, b: 0, alpha: 1}}})
      .composite(layers).png().toBuffer()
    // Normals ship at half resolution: the detail is fine grain, and
    // the full-size WebP cost over a megabyte.
    return sharp(full)
      .resize(kind === 'base' ? 2048 : 1024)
      .webp({quality: kind === 'base' ? 84 : 82, alphaQuality: 90})
      .toBuffer()
  }

  const positions = [], normals = [], uvs = [], skinIndex = [], skinWeight = []
  const metal = [], indices = []
  let eyeCentre = new T.Vector3(), eyeCount = 0
  for (const mesh of model.meshes) {
    const [rx, ry, rw, rh] = cfg.regions[mesh.material]
    const base = positions.length / 3
    for (const v of mesh.verts) {
      const p = toGame(v.p)
      const n = new T.Vector3(v.n[0], v.n[2], -v.n[1]).normalize()
      // Merge weights that land on the same game bone, keep top four.
      const merged = new Map()
      for (const [name, w] of v.w) {
        const game = cfg.boneOf(name)
        if (game) merged.set(game, (merged.get(game) || 0) + w)
      }
      const weights = [...merged.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
      if (!weights.length) weights.push(['hip', 1])
      const total = weights.reduce((s, [, w]) => s + w, 0)
      const moved = new T.Vector3(), turned = new T.Vector3()
      weights.forEach(([game, w]) => {
        const share = w / total
        moved.addScaledVector(applyTransfer(p, game), share)
        turned.addScaledVector(n.clone().applyQuaternion(transfer[game].q), share)
        skinIndex.push(jointOrder.indexOf(game))
        skinWeight.push(Math.round(share * 255))
      })
      for (let k = weights.length; k < 4; k++) {
        skinIndex.push(0); skinWeight.push(0)
      }
      positions.push(moved.x, moved.y, moved.z)
      turned.normalize()
      normals.push(turned.x, turned.y, turned.z)
      const [u, vv] = cfg.tex[mesh.material] ? v.uv : [0.5, 0.5]
      uvs.push((rx + u * rw) / 2048, 1 - (ry + (1 - vv) * rh) / 2048)
      metal.push(Math.round((cfg.metal[mesh.material] || 0) * 255))
      if (mesh.material === cfg.eyeMaterial) {
        eyeCentre.add(moved); eyeCount++
      }
    }
    for (const i of mesh.indices) indices.push(base + i)
  }
  eyeCentre.divideScalar(Math.max(1, eyeCount))
  const vertCount = positions.length / 3
  console.log(id, 'verts', vertCount, 'tris', indices.length / 3,
    'eye centre', eyeCentre.toArray().map(v => v.toFixed(3)))

  const min = [0, 1, 2].map(a => Math.min(...positions.filter((_, i) => i % 3 === a)))
  const max = [0, 1, 2].map(a => Math.max(...positions.filter((_, i) => i % 3 === a)))
  console.log(id, 'bounds min', min.map(v => v.toFixed(3)),
    'max', max.map(v => v.toFixed(3)))

  const stride = 24
  const verts = new Uint8Array(vertCount * stride)
  const view = new DataView(verts.buffer)
  for (let i = 0; i < vertCount; i++) {
    const o = i * stride
    for (let a = 0; a < 3; a++)
      view.setInt16(o + a * 2,
        Math.round((positions[i * 3 + a] - min[a]) / (max[a] - min[a]) * 65535) - 32768, true)
    for (let a = 0; a < 3; a++)
      view.setInt8(o + 6 + a, Math.round(normals[i * 3 + a] * 127))
    view.setUint16(o + 9, Math.round(uvs[i * 2] * 65535), true)
    view.setUint16(o + 11, Math.round(uvs[i * 2 + 1] * 65535), true)
    for (let k = 0; k < 4; k++) {
      verts[o + 13 + k] = skinIndex[i * 4 + k]
      verts[o + 17 + k] = skinWeight[i * 4 + k]
    }
    verts[o + 21] = metal[i]
  }
  const encVerts = MeshoptEncoder.encodeVertexBuffer(verts, vertCount, stride)
  const encIndex = MeshoptEncoder.encodeIndexBuffer(
    new Uint16Array(indices), indices.length, 2)
  console.log(id, 'vertex bytes', verts.length, '->', encVerts.length,
    'index ->', encIndex.length)

  const [baseAtlas, normalAtlas] = await Promise.all([atlas('base'), atlas('normal')])
  console.log(id, 'base atlas', baseAtlas.length, 'normal atlas', normalAtlas.length)

  const b64 = buf => Buffer.from(buf).toString('base64')
    .replace(/(.{100})/g, '$1\n')
  const out = `// Generated by scripts/suit/build-suit.mjs from Nathan's supplied
// rigged suit model (out/suit-src, not committed). Do not edit by hand.
// Geometry is meshopt-encoded, bind-transferred onto the game skeleton;
// textures are 2048 atlases (base colour; normals with roughness in
// alpha). Loaded lazily by suit-model.js when the outfit is worn.
export const ${cfg.exportName} = {
  vertCount: ${vertCount},
  indexCount: ${indices.length},
  stride: ${stride},
  min: ${JSON.stringify(min)},
  max: ${JSON.stringify(max)},
  eyeCentre: ${JSON.stringify(eyeCentre.toArray())},
  bones: ${JSON.stringify(jointOrder)},
  verts: \`${b64(encVerts)}\`,
  index: \`${b64(encIndex)}\`,
  base: 'data:image/webp;base64,${Buffer.from(baseAtlas).toString('base64')}',
  normal: 'data:image/webp;base64,${Buffer.from(normalAtlas).toString('base64')}',
}
`
  writeFileSync(cfg.out, out)
  console.log(id, 'wrote', cfg.out, out.length)
}

const which = process.argv[2] || 'all'
for (const [id, cfg] of Object.entries(SUITS))
  if (which === 'all' || which === id) await buildSuit(id, cfg)
