// Fresh-clone check: what is here, what is missing, and the exact next
// step for each gap. Run `npm run setup` after cloning. It changes
// nothing; it only reports. A GitHub clone holds the code but not the
// binary assets (suits, subway/interior/train data, textures) or the
// generated out/ pieces (character model, people, scene pack, sounds):
// `npm run assets` downloads that bundle from MediaFire and installs
// it, or see "Build it yourself" in docs/cloning.md.
import {access} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {verifyAssets} from './download-assets.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const run = promisify(execFile)
const exists = async path => access(path).then(() => true, () => false)
const version = async (cmd, args = ['--version']) =>
  run(cmd, args).then(({stdout, stderr}) => (stdout || stderr).split('\n')[0].trim(), () => null)

let missing = 0
const line = (ok, label, fix) => {
  console.log(`${ok ? '✓' : '✗'} ${label}${ok ? '' : `\n    → ${fix}`}`)
  if (!ok) missing++
}

const node = Number(process.versions.node.split('.')[0])
line(node >= 24, `Node ${process.versions.node} (need 24+)`, 'install Node 24 from nodejs.org')
line(await exists('node_modules/three'), 'Dependencies installed', 'npm ci')

const assets = await verifyAssets(root)
line(assets.complete,
  `Asset bundle ${assets.found}/${assets.expected} files` +
    (assets.complete ? '' :
      ` (${assets.sets.map(set => `${set.dir} ${set.found}/${set.expected}`).join(', ')}` +
      `${assets.missing.length ? `; ${assets.missing.length} generated files missing` : ''})`),
  'npm run assets   # downloads the MediaFire bundle and unzips it into place')

const carla = await exists('out/scans/Carla.glb')
if (assets.complete) {
  line(true, 'Blender/FFmpeg not needed (asset bundle installed)')
} else {
  const ffmpeg = await version('ffmpeg', ['-version'])
  line(!!ffmpeg, ffmpeg ?? 'FFmpeg (only to rebuild sounds without the bundle)',
    'install FFmpeg with libmp3lame, or just run npm run assets')
  const blender = process.env.BLENDER ? await version(process.env.BLENDER) : await version('blender')
  line(!!blender || carla, blender ?? (carla
    ? 'Blender not needed (character model already built)'
    : 'Blender 5.2 (only to build the character model without the bundle)'),
    'install Blender 5.2, or set BLENDER=/path/to/blender, or just run npm run assets')
  line(carla, 'Character model out/scans/Carla.glb',
    'npm run assets, or download rp_carla_rigged_001_FBX.zip + ' +
    'rp_nathan_animated_003_walking_FBX.zip from renderpeople.com/free-3d-people, ' +
    'then run scripts/rig.py (README "Get the character model")')
  line(await exists('out/pack.bin'), 'Scene pack out/pack.bin', 'npm run assets, or npm run pack')
  line(await exists('out/sound/crossings.mp3'), 'City sounds out/sound/crossings.mp3',
    'npm run assets, or npm run sound')
}

console.log(missing
  ? `\n${missing} step(s) left.`
  : '\nReady: npm run dev, then open http://127.0.0.1:4173/')
process.exit(missing ? 1 : 0)
