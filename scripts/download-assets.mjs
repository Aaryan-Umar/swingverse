// Download and install the MediaFire asset bundle.
//
//   npm run assets
//   npm run assets -- <mediafire-or-direct-zip-url>
//   npm run assets -- --file /path/to/swingverse-mediafire-bundle.zip
//   npm run assets -- --check
//
// The bundle holds every file a GitHub clone does not: the 397 binary
// suit / GLB / texture files the snapshot push cannot carry, plus the
// generated out/ pieces (character model, people, scene pack, sounds).
// Paths inside the zip are repo-relative, so extraction at the repo
// root puts everything in place. The zip is checksum-verified before
// anything is installed, extraction is staged and path-checked, and
// the installed tree is counted afterwards (527 files, bundle v3).
//
// SWINGVERSE_ASSETS_URL overrides the bundle URL. --force re-downloads
// even when the cached zip already matches. --no-verify skips the
// checksum (for a future bundle whose hash is not recorded yet).
import {createHash} from 'node:crypto'
import {createWriteStream} from 'node:fs'
import {access, mkdir, readFile, readdir, rename, rm, stat, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {inflateRawSync} from 'node:zlib'

// Bundle v3 (527 files): URL still points at the v2 upload until
// Nathan uploads swingverse-mediafire-bundle-v3.zip and sends the new
// MediaFire link; swap `url` (and only `url`) then. Until that swap,
// fresh-clone `npm run assets` cannot fetch v3 -- use --file with a
// local copy of the v3 zip.
export const ASSET_BUNDLE = {
  url: 'https://www.mediafire.com/file/rbsqb1e2krq5tds/swingverse-mediafire-bundle.zip',
  sha256: '2cdf4f946fca797f1db6c6bf901d44a4c42637ee4572f11c83589b68481ba2c7',
  files: 527,
}

const PEOPLE = ['kai', 'nia', 'peter', 'spidermiles', 'tam']
export const OUT_FILES = [
  'out/scans/Carla.glb',
  ...PEOPLE.map(id => `out/scans/people/${id}.glb`),
  'out/pack.bin',
  ...PEOPLE.map(id => `out/people/${id}.bin`),
  'out/sound/crossings.mp3',
  ...Array.from({length: 16}, (_, n) => `out/sound/rooftops-${n}.mp3`),
]

// [directory, extensions, expected count] for the binary sets.
const BINARY_SETS = [
  ['src/player/suit-data', ['.bin', '.webp', '.ktx2'], 386],
  ['src/expansion/glb-data', ['.bin', '.ktx2'], 24],
  ['art/textures', ['.webp', '.ktx2'], 84],
]
const PAINTINGS = ['art/east.ktx2', 'art/flight.ktx2', 'art/sundown.ktx2', 'art/sky-hdri.webp']

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const exists = async path => access(path).then(() => true, () => false)
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// --- bundle verification -------------------------------------------------

async function countFiles(root, dir, extensions) {
  let count = 0
  const walk = async rel => {
    let entries
    try { entries = await readdir(join(root, rel), {withFileTypes: true}) }
    catch { return }
    for (const entry of entries) {
      const path = `${rel}/${entry.name}`
      if (entry.isDirectory()) await walk(path)
      else if (extensions.some(ext => entry.name.endsWith(ext))) count++
    }
  }
  await walk(dir)
  return count
}

// What is installed under root, and what is missing. `complete` is the
// whole bundle: every binary set at full count plus every out/ file.
export async function verifyAssets(root = repoRoot) {
  const sets = []
  for (const [dir, extensions, expected] of BINARY_SETS)
    sets.push({dir, expected, found: await countFiles(root, dir, extensions)})
  const missing = []
  for (const path of [...PAINTINGS, ...OUT_FILES])
    if (!await exists(join(root, path))) missing.push(path)
  const found = sets.reduce((sum, set) => sum + set.found, 0) +
    PAINTINGS.length + OUT_FILES.length - missing.length
  const complete = sets.every(set => set.found === set.expected) && !missing.length
  return {complete, found, expected: ASSET_BUNDLE.files, sets, missing}
}

// --- MediaFire -----------------------------------------------------------

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0 Safari/537.36 swingverse-assets/1.0'

// The direct download href from a MediaFire file page: the
// downloadButton anchor, with a bare download-host URL as fallback.
export function parseMediaFireDownloadUrl(html, base = 'https://www.mediafire.com/') {
  const decode = value => value.replaceAll('&amp;', '&').replaceAll('\\/', '/')
  const anchor = /<a\b[^>]*\bid=["']downloadButton["'][^>]*>/i.exec(html)?.[0]
  const href = anchor && /\bhref=["']([^"']+)["']/i.exec(anchor)?.[1]
  if (href) return new URL(decode(href), base).href
  const direct = /https?:\/\/download\d*\.mediafire\.com\/[^"'<>\s]+/i.exec(html)?.[0]
  if (direct) return decode(direct)
  return null
}

function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() ?? []
  return cookies.map(cookie => cookie.split(';')[0]).join('; ')
}

async function fetchFollowing(url, headers = {}, redirects = 10) {
  let current = url
  for (let hop = 0; hop <= redirects; hop++) {
    const response = await fetch(current, {
      headers: {'user-agent': USER_AGENT, ...headers},
      redirect: 'manual',
    })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const location = response.headers.get('location')
    if (!location) return response
    current = new URL(location, current).href
  }
  throw Error(`Too many redirects downloading ${url}`)
}

// A MediaFire file-page URL becomes its direct download URL (with the
// page's cookies, which the download host expects); anything else is
// assumed to already be a direct zip URL.
export async function resolveDownloadUrl(url) {
  const parsed = new URL(url)
  const isFilePage = /(^|\.)mediafire\.com$/i.test(parsed.hostname) &&
    /^\/(file|file_premium|download)\//.test(parsed.pathname)
  if (!isFilePage) return {url, headers: {}}
  const page = await fetchFollowing(url, {accept: 'text/html'})
  if (!page.ok) throw Error(`MediaFire page answered ${page.status} for ${url}`)
  const direct = parseMediaFireDownloadUrl(await page.text(), url)
  if (!direct) throw Error(
    'No download button found on the MediaFire page. The file may need ' +
    'a password, or MediaFire changed its page; download the zip in a ' +
    'browser and re-run with --file <path>.')
  return {url: direct, headers: {cookie: cookieHeader(page), referer: url}}
}

async function download(url, dest) {
  const {url: direct, headers} = await resolveDownloadUrl(url)
  const response = await fetchFollowing(direct, headers)
  if (!response.ok || !response.body)
    throw Error(`Download answered ${response.status} for ${direct}`)
  const total = Number(response.headers.get('content-length')) || 0
  await mkdir(dirname(dest), {recursive: true})
  const part = `${dest}.part`
  const out = createWriteStream(part)
  let received = 0, reported = 0
  try {
    for await (const chunk of response.body) {
      received += chunk.length
      if (!out.write(chunk)) await new Promise(done => out.once('drain', done))
      if (received - reported >= 5 * 1024 * 1024) {
        reported = received
        const mb = n => (n / 1048576).toFixed(0)
        console.log(total
          ? `  ${mb(received)} / ${mb(total)} MB (${Math.round(received / total * 100)}%)`
          : `  ${mb(received)} MB`)
      }
    }
    await new Promise((done, fail) => out.end(error => error ? fail(error) : done()))
  } catch (error) {
    out.destroy()
    await rm(part, {force: true})
    throw error
  }
  await rename(part, dest)
  return received
}

// --- zip extraction ------------------------------------------------------

const CRC_TABLE = Array.from({length: 256}, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
export function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// Only the bundle's own paths may be written, never anything else a
// zip might contain.
export function isAllowedAssetPath(path) {
  if (!path || path.startsWith('/') || path.includes('\\') ||
      path.split('/').includes('..')) return false
  if (OUT_FILES.includes(path) || PAINTINGS.includes(path)) return true
  return BINARY_SETS.some(([dir, extensions]) =>
    path.startsWith(`${dir}/`) && extensions.some(ext => path.endsWith(ext)))
}

function zipEntries(buffer) {
  // End of central directory: scan back over the optional comment.
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw Error('Not a zip file (no end-of-central-directory)')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = []
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50)
      throw Error('Corrupt zip central directory')
    const method = buffer.readUInt16LE(offset + 10)
    const crc = buffer.readUInt32LE(offset + 16)
    const compressed = buffer.readUInt32LE(offset + 20)
    const size = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const externalAttrs = buffer.readUInt32LE(offset + 38)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    entries.push({name, method, crc, compressed, size, externalAttrs, localOffset})
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function entryBytes(buffer, entry) {
  const offset = entry.localOffset
  if (buffer.readUInt32LE(offset) !== 0x04034b50)
    throw Error(`Corrupt zip local header for ${entry.name}`)
  const nameLength = buffer.readUInt16LE(offset + 26)
  const extraLength = buffer.readUInt16LE(offset + 28)
  const start = offset + 30 + nameLength + extraLength
  const packed = buffer.subarray(start, start + entry.compressed)
  const bytes = entry.method === 0 ? Buffer.from(packed)
    : entry.method === 8 ? inflateRawSync(packed)
    : (() => { throw Error(`Unsupported zip method ${entry.method} for ${entry.name}`) })()
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc)
    throw Error(`Zip entry failed its CRC/size check: ${entry.name}`)
  return bytes
}

// Extract into a staging directory, verify the whole bundle is there,
// then move files into place. A bad zip installs nothing.
export async function extractBundle(buffer, root = repoRoot, {verify = true} = {}) {
  const entries = zipEntries(buffer).filter(entry => !entry.name.endsWith('/'))
  for (const entry of entries) {
    if (!isAllowedAssetPath(entry.name))
      throw Error(`Refusing unexpected path in asset bundle: ${entry.name}`)
    // Unix symlink entries carry the link target as their content.
    if ((entry.externalAttrs >>> 16 & 0o170000) === 0o120000)
      throw Error(`Refusing symlink in asset bundle: ${entry.name}`)
  }
  const staging = join(root, 'out', `.asset-bundle-staging-${process.pid}`)
  await rm(staging, {recursive: true, force: true})
  try {
    for (const entry of entries) {
      const dest = join(staging, entry.name)
      await mkdir(dirname(dest), {recursive: true})
      await writeFile(dest, entryBytes(buffer, entry))
    }
    if (verify) {
      const staged = await verifyAssets(staging)
      if (!staged.complete) throw Error(
        `Asset bundle is incomplete: ${staged.found}/${staged.expected} files ` +
        `(sets ${staged.sets.map(set => `${set.dir} ${set.found}/${set.expected}`).join(', ')}` +
        `${staged.missing.length ? `; missing ${staged.missing.slice(0, 5).join(', ')}` : ''}). ` +
        'Nothing was installed.')
    }
    for (const entry of entries) {
      const dest = join(root, entry.name)
      await mkdir(dirname(dest), {recursive: true})
      await rm(dest, {force: true})
      await rename(join(staging, entry.name), dest)
    }
  } finally {
    await rm(staging, {recursive: true, force: true})
  }
  return entries.length
}

// --- main ----------------------------------------------------------------

function parseArgs(argv) {
  const options = {url: '', file: '', root: repoRoot, force: false, verify: true, check: false}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--force') options.force = true
    else if (arg === '--no-verify') options.verify = false
    else if (arg === '--check') options.check = true
    else if (arg === '--file') options.file = argv[++i] ?? ''
    else if (arg === '--root') options.root = resolve(argv[++i] ?? '.')
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (!arg.startsWith('-')) options.url = arg
    else throw Error(`Unknown option ${arg} (try --help)`)
  }
  return options
}

const HELP = `Download and install the swingverse MediaFire asset bundle (527 files, bundle v3).

  npm run assets                      download, verify, unzip into place
  npm run assets -- <url>             use this MediaFire/direct zip URL
  npm run assets -- --file <zip>      install a zip downloaded by hand
  npm run assets -- --check           only report what is installed
  npm run assets -- --force           re-download even if cached
  npm run assets -- --no-verify       skip the bundle checksum

SWINGVERSE_ASSETS_URL sets the bundle URL without an argument.`

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.help) { console.log(HELP); return }
  const root = options.root

  if (options.check) {
    const state = await verifyAssets(root)
    console.log(state.complete
      ? `Asset bundle complete: ${state.found}/${state.expected} files installed.`
      : `Asset bundle incomplete: ${state.found}/${state.expected} files. Run npm run assets.`)
    if (!state.complete) process.exitCode = 1
    return
  }

  let zipPath = options.file ? resolve(options.file) : ''
  if (!zipPath) {
    const url = options.url || process.env.SWINGVERSE_ASSETS_URL || ASSET_BUNDLE.url
    if (!url) throw Error(
      'No asset bundle URL recorded yet. Pass the MediaFire link: ' +
      'npm run assets -- <url>  (or set SWINGVERSE_ASSETS_URL, or ' +
      'download the zip by hand and use --file <path>).')
    zipPath = join(root, 'out', '.swingverse-mediafire-bundle.zip')
    const cached = !options.force && await exists(zipPath) &&
      (!options.verify || sha256(await readFile(zipPath)) === ASSET_BUNDLE.sha256)
    if (cached) console.log('Using the cached asset bundle zip (checksum matches).')
    else {
      console.log(`Downloading the asset bundle from ${url}`)
      await download(url, zipPath)
    }
  }

  const buffer = await readFile(zipPath)
  if (options.verify && sha256(buffer) !== ASSET_BUNDLE.sha256) throw Error(
    'Asset bundle checksum does not match the recorded bundle ' +
    `(${ASSET_BUNDLE.sha256}). Nothing was installed. If this is a ` +
    'newer bundle, re-run with --no-verify.')
  console.log(`Installing ${(buffer.length / 1048576).toFixed(0)} MB bundle into ${root}`)
  const installed = await extractBundle(buffer, root)
  const state = await verifyAssets(root)
  if (!state.complete) throw Error(
    `Installed ${installed} files but verification found ${state.found}/${state.expected}.`)
  console.log(`Done: ${state.found}/${state.expected} asset files in place. ` +
    'Next: npm run setup, then npm run dev.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(error => { console.error(error.message); process.exit(1) })
