// Fresh-clone check: what is here, what is missing, and the exact next
// step for each gap. Run `npm run setup` after cloning. It changes
// nothing; it only reports. The one thing a clone cannot contain is the
// character model (out/scans/Carla.glb): it is built from two free
// Renderpeople downloads under their terms, so it is not redistributed
// in this repository — see "Build it yourself" in README.md.
import {access} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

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
const ffmpeg = await version('ffmpeg', ['-version'])
line(!!ffmpeg, ffmpeg ?? 'FFmpeg (for npm run sound)', 'install FFmpeg with libmp3lame')
const carla = await exists('out/scans/Carla.glb')
const blender = process.env.BLENDER ? await version(process.env.BLENDER) : await version('blender')
line(!!blender || carla, blender ?? (carla
  ? 'Blender not needed (character model already built)'
  : 'Blender 5.2 (only to build the character model)'),
  'install Blender 5.2, or set BLENDER=/path/to/blender')
line(carla, 'Character model out/scans/Carla.glb',
  'download rp_carla_rigged_001_FBX.zip + rp_nathan_animated_003_walking_FBX.zip ' +
  'from renderpeople.com/free-3d-people, then run scripts/rig.py (README "Get the character model")')
line(await exists('out/pack.bin'), 'Scene pack out/pack.bin', 'npm run pack')
line(await exists('out/sound/crossings.mp3'), 'City sounds out/sound/crossings.mp3', 'npm run sound')

console.log(missing
  ? `\n${missing} step(s) left. Everything else — code, suits, subway/interior/train assets, KTX2 textures — is in the clone.`
  : '\nReady: npm run dev, then open http://127.0.0.1:4173/')
process.exit(missing ? 1 : 0)
