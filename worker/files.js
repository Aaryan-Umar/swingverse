// The files the game is made of, and how each is sent: one table for the
// Worker (index.js), which answers for a file when it is asked, and for the
// build (vite.config.js), which writes the same answers into `_headers` so
// that the asset host sends the files on its own, without running the
// Worker. Both read the rules below, so the two never differ.

// Hashed names never change.
export const kept='public,max-age=31536000,immutable'
const day='public,max-age=86400'

// Files at fixed names, as [file, type, Cache-Control]. Browsers and link
// previews ask for the icons at the root, linked or not. The share image's
// links carry a version, so it may be kept for a month.
export const fixed={
  '/favicon.ico':['/favicon.ico','image/x-icon',day],
  '/apple-touch-icon.png':['/apple-touch-icon.png','image/png',day],
  '/apple-touch-icon-precomposed.png':['/apple-touch-icon.png','image/png',day],
  '/icon-192.png':['/icon-192.png','image/png',day],
  '/icon-512.png':['/icon-512.png','image/png',day],
  '/manifest.webmanifest':['/manifest.webmanifest','application/manifest+json',day],
  '/share.jpg':['/share.jpg','image/jpeg','public,max-age=2592000']
}
// What the build writes under /assets/, by extension, with the type each is
// sent as: scripts, styles, fonts, music and the people's faces. Nothing
// else there is served.
export const assetTypes={js:'text/javascript',css:'text/css',woff2:'font/woff2',woff:'font/woff',
  mp3:'audio/mpeg',webp:'image/webp',ktx2:'image/ktx2',svg:'image/svg+xml'}
// The island map's index and street plan, read afresh; its tiles are
// content-named.
export const islandFiles=new Set(['/island/index.json','/island/plan.json'])

// Every response but the main page's: no framing, no guessing of types.
export const guarded={
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Content-Security-Policy':"frame-ancestors 'none'",
  'X-Frame-Options':'DENY'
}

// The file a path names, as {source, type, cache}, or null when the Worker
// serves nothing there (the page itself is answered apart, in index.js).
export function fileOf(path){
  const kind=/^\/assets\/[\w-]+\.(\w+)$/.exec(path)?.[1]
  if(Object.hasOwn(assetTypes,kind??''))return {source:path,type:assetTypes[kind],cache:kept}
  if(/^\/island\/[\w-]+\.bin$/.test(path))return {source:path,type:'application/octet-stream',cache:kept}
  if(/^\/suit\/[\w-]+\.bin$/.test(path))return {source:path,type:'application/octet-stream',cache:kept}
  if(/^\/suit\/[\w-]+\.webp$/.test(path))return {source:path,type:'image/webp',cache:kept}
  if(/^\/suit\/[\w-]+\.ktx2$/.test(path))return {source:path,type:'image/ktx2',cache:kept}
  if(/^\/glb\/[\w-]+\.bin$/.test(path))return {source:path,type:'application/octet-stream',cache:kept}
  if(/^\/glb\/[\w-]+\.ktx2$/.test(path))return {source:path,type:'image/ktx2',cache:kept}
  if(path==='/ktx2/basis_transcoder.js')return {source:path,type:'text/javascript',cache:kept}
  if(path==='/ktx2/basis_transcoder.wasm')return {source:path,type:'application/wasm',cache:kept}
  if(islandFiles.has(path))return {source:path,type:'application/json',cache:'no-cache'}
  if(Object.hasOwn(fixed,path)){
    const [source,type,cache]=fixed[path]
    return {source,type,cache}
  }
  return null
}

// What the asset host sends by itself, as `_headers` rules, one rule per
// kind of file and never two for one path (the host would join their
// values): each with the type, the caching and the guards the Worker gives
// the same file. A file asked for under another name (the precomposed
// icon) has no file of its own there, so it still reaches the Worker.
export function direct(){
  const rules=[]
  for(const [kind,type] of Object.entries(assetTypes))rules.push(['/assets/*.'+kind,type,kept])
  rules.push(['/island/*.bin','application/octet-stream',kept])
  rules.push(['/suit/*.bin','application/octet-stream',kept])
  rules.push(['/suit/*.webp','image/webp',kept])
  rules.push(['/suit/*.ktx2','image/ktx2',kept])
  rules.push(['/glb/*.bin','application/octet-stream',kept])
  rules.push(['/glb/*.ktx2','image/ktx2',kept])
  rules.push(['/ktx2/basis_transcoder.js','text/javascript',kept])
  rules.push(['/ktx2/basis_transcoder.wasm','application/wasm',kept])
  for(const path of islandFiles)rules.push([path,'application/json','no-cache'])
  for(const [path,[source,type,cache]] of Object.entries(fixed))if(source===path)rules.push([path,type,cache])
  return rules
}
export function headersFile(){
  const lines=['# Written by the build from worker/files.js: what the asset host sends',
    '# with each file it serves without the Worker. Edit that file, not this.']
  for(const [path,type,cache] of direct()){
    lines.push(path,'  Content-Type: '+type,'  Cache-Control: '+cache)
    for(const [name,value] of Object.entries(guarded))lines.push('  '+name+': '+value)
  }
  return lines.join('\n')+'\n'
}

// The paths that must reach the Worker even though a file of the same name
// is uploaded (the page, which gets its framing and the visitor's country;
// the scene, sent only encrypted), and the Worker's own routes. As
// `assets.run_worker_first` in wrangler.jsonc: any other path is answered
// by the asset host when it holds the file, and by the Worker when it does
// not, so a missing file is still the Worker's plain 404.
export const workerFirst=['/','/index*','/scene/*','/play*','/vitals','/errors','/race/*','/courses/*','/crowd','/crowd/*']

// Whether a file the build writes may be uploaded: served as the rules
// above say, or kept behind the Worker. Anything else would be sent by the
// asset host to anyone who asked, which the Worker never did.
export function uploadable(path){
  if(path==='/_headers')return true
  if(path==='/index.html'||/^\/scene\/[0-9a-f]{16}-\d+$/.test(path))return true
  const file=fileOf(path)
  return Boolean(file&&file.source===path)
}
