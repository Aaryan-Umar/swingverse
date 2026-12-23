// Pull CC0 PBR textures from Poly Haven and ambientCG through their
// public APIs — no account, no key, no scraping.
//
//   node scripts/textures.mjs search asphalt [--source polyhaven|ambientcg|both]
//   node scripts/textures.mjs pull [--res 1k] [--size 512] [--out art/textures]
//                                  [--dry-run] [--refresh] [spec ...]
//
// A spec is polyhaven:<id>, ambientcg:<Id>, or polyhaven-search:<words>
// (the best search match, resolved and then pinned in the manifest).
// With no spec, a small default set for streets and walls is pulled.
//
// Downloads are cached under out/texture-cache/ (API answers for a week,
// files for good, checked against Poly Haven's md5 where it gives one),
// then written small and game-ready — colour, normal (OpenGL) and
// roughness maps as WebP at --size pixels (512 by default; --size 0 keeps
// the downloaded resolution). Every pull updates manifest.json and
// LICENSES.md beside the textures: both libraries are CC0 1.0, so use is
// free with no attribution owed, but the source of each file stays on
// record. Poly Haven's API terms ask for a User-Agent naming the app and
// a visible credit for the content; both are done here and in the docs.
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {inflateRawSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'

const UA='swingverse-textures/1.0 (https://github.com/Aaryan-Umar/swingverse; CC0 texture pull for a browser game)'
const CACHE='out/texture-cache'
const API_TTL_MS=7*86400000
export const DEFAULT_SET=[
  'polyhaven-search:asphalt road',
  'polyhaven-search:brick wall',
  'ambientcg:PavingStones036',
  'ambientcg:Bricks097'
]
const MAP_ALIASES={
  color:['diffuse','color','albedo','basecolor','base_color'],
  normal:['nor_gl','normal_gl','normalgl','normal'],
  roughness:['rough','roughness']
}
const RESOLUTIONS=['512','1k','2k','4k','8k','16k']

export const slugify=value=>String(value).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
const md5=bytes=>createHash('md5').update(bytes).digest('hex')

// --- Poly Haven -------------------------------------------------------
// /files/{id} is map -> resolution -> format -> {url,size,md5}. Pick the
// colour/normal/roughness maps at the asked resolution (or the nearest
// one offered), JPG before PNG. Returns {color:{url,size,md5,res}, ...}.
export function pickPolyHavenMaps(files,res='1k'){
  const wanted=RESOLUTIONS.indexOf(res.toLowerCase())
  const byLower={}
  for(const [name,value] of Object.entries(files??{}))byLower[name.toLowerCase()]=value
  const picked={}
  for(const [map,aliases] of Object.entries(MAP_ALIASES)){
    const entry=aliases.map(alias=>byLower[alias]).find(Boolean)
    if(!entry)continue
    const offered=Object.keys(entry).sort((a,b)=>
      Math.abs(RESOLUTIONS.indexOf(a.toLowerCase())-wanted)-
      Math.abs(RESOLUTIONS.indexOf(b.toLowerCase())-wanted))
    for(const offeredRes of offered){
      const formats=entry[offeredRes]??{}
      const file=formats.jpg??formats.png??Object.values(formats)[0]
      if(file?.url){picked[map]={...file,res:offeredRes};break}
    }
  }
  return picked
}

// /search answers {results:[{slug,score}, ...]}, best first; older
// shapes (a bare list, or an id-keyed map) are read too.
export function polyHavenSlugs(body){
  const list=Array.isArray(body)?body:Array.isArray(body?.results)?body.results:Object.keys(body??{})
  return list.map(item=>typeof item==='string'?item:item?.slug??item?.id).filter(Boolean)
}

// --- ambientCG --------------------------------------------------------
// full_json downloadData: one zip per resolution/format, attribute like
// "1K-JPG". Pick the asked one, else the smallest JPG offered.
export function pickAmbientDownload(asset,res='1k'){
  const downloads=asset?.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads??[]
  const jpgs=downloads.filter(d=>/-JPG$/i.test(d.attribute??''))
  const pool=jpgs.length?jpgs:downloads
  return pool.find(d=>(d.attribute??'').toLowerCase()===res.toLowerCase()+'-jpg')
    ??[...pool].sort((a,b)=>(a.size??Infinity)-(b.size??Infinity))[0]??null
}

// Which files inside an ambientCG zip are the maps we keep.
export function ambientMapName(fileName){
  const base=fileName.split('/').at(-1)??''
  if(/_Color\.(jpe?g|png)$/i.test(base))return 'color'
  if(/_NormalGL\.(jpe?g|png)$/i.test(base))return 'normal'
  if(/_Roughness\.(jpe?g|png)$/i.test(base))return 'roughness'
  return null
}

// A minimal zip reader (stored + deflate entries, which is all these
// archives use), so the script needs no dependency. Refuses absolute or
// parent-escaping names and anything implausibly large.
export function unzipEntries(bytes){
  const buf=Buffer.from(bytes)
  let eocd=-1
  for(let i=buf.length-22;i>=Math.max(0,buf.length-66000);i--)
    if(buf.readUInt32LE(i)===0x06054b50){eocd=i;break}
  if(eocd<0)throw Error('not a zip file (no end-of-directory record)')
  const count=buf.readUInt16LE(eocd+10)
  let at=buf.readUInt32LE(eocd+16)
  const entries=[]
  let total=0
  for(let n=0;n<count;n++){
    if(buf.readUInt32LE(at)!==0x02014b50)throw Error('corrupt zip directory')
    const method=buf.readUInt16LE(at+10)
    const compressed=buf.readUInt32LE(at+20)
    const size=buf.readUInt32LE(at+24)
    const nameLength=buf.readUInt16LE(at+28)
    const extraLength=buf.readUInt16LE(at+30)
    const commentLength=buf.readUInt16LE(at+32)
    const localAt=buf.readUInt32LE(at+42)
    const name=buf.toString('utf8',at+46,at+46+nameLength)
    at+=46+nameLength+extraLength+commentLength
    if(name.endsWith('/'))continue
    if(name.startsWith('/')||name.split('/').includes('..'))throw Error('unsafe zip entry: '+name)
    if(size>64*1024*1024||(total+=size)>256*1024*1024)throw Error('zip entry too large: '+name)
    if(buf.readUInt32LE(localAt)!==0x04034b50)throw Error('corrupt zip entry: '+name)
    const dataAt=localAt+30+buf.readUInt16LE(localAt+26)+buf.readUInt16LE(localAt+28)
    const packed=buf.subarray(dataAt,dataAt+compressed)
    const data=method===0?Buffer.from(packed)
      :method===8?inflateRawSync(packed)
      :(()=>{throw Error('unsupported zip method '+method+' for '+name)})()
    if(data.length!==size)throw Error('zip entry size mismatch: '+name)
    entries.push({name,data})
  }
  return entries
}

// --- licences ---------------------------------------------------------
export function licenceMarkdown(manifest){
  const lines=[
    '# Pulled CC0 textures',
    '',
    'Written by `scripts/textures.mjs` — edit the manifest by re-pulling,',
    'not by hand. Every texture here is **CC0 1.0 Universal** (public',
    'domain): free to use, change and redistribute, commercially too,',
    'with no attribution owed. Sources stay on record below anyway.',
    'Credit for the content, as the Poly Haven API terms ask: textures',
    'from [Poly Haven](https://polyhaven.com) and',
    '[ambientCG](https://ambientcg.com), via their public APIs.',
    '',
    'Licence: https://creativecommons.org/publicdomain/zero/1.0/',
    'Poly Haven licence: https://polyhaven.com/license',
    'ambientCG licence: https://docs.ambientcg.com/license/',
    ''
  ]
  for(const entry of manifest.textures){
    lines.push(`## ${entry.key}`,'',
      `- Source: ${entry.source==='polyhaven'?'Poly Haven':'ambientCG'} — ${entry.name} (\`${entry.id}\`)`,
      `- Page: ${entry.page}`,
      ...(entry.authors?.length?[`- Authors: ${entry.authors.join(', ')}`]:[]),
      `- Licence: CC0 1.0`,
      `- Downloaded: ${entry.resolution} originals, kept at ${entry.keptSize}px WebP`,
      `- Retrieved: ${entry.retrieved}`,
      '- Files:')
    for(const [map,file] of Object.entries(entry.files))
      lines.push(`  - ${map}: \`${file.path}\` (sha256 ${file.sha256.slice(0,16)}…, from ${file.from})`)
    lines.push('')
  }
  return lines.join('\n')
}

// --- fetching, with cache ---------------------------------------------
async function fetchBytes(url){
  const response=await fetch(url,{headers:{'User-Agent':UA}})
  if(!response.ok)throw Error(`${response.status} ${response.statusText} for ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

async function fetchJson(url,{refresh=false}={}){
  const path=`${CACHE}/api/${sha256(url).slice(0,24)}.json`
  if(!refresh&&existsSync(path)){
    const cached=JSON.parse(readFileSync(path,'utf8'))
    if(Date.now()-cached.at<API_TTL_MS)return cached.body
  }
  const body=JSON.parse((await fetchBytes(url)).toString('utf8'))
  mkdirSync(`${CACHE}/api`,{recursive:true})
  writeFileSync(path,JSON.stringify({at:Date.now(),url,body}))
  return body
}

// A downloaded file, cached by name and re-checked against its md5 when
// the source gave one; a mismatch is fetched again once, then refused.
async function fetchFile(url,cacheName,expectedMd5=null){
  const path=`${CACHE}/files/${cacheName}`
  if(existsSync(path)){
    const bytes=readFileSync(path)
    if(!expectedMd5||md5(bytes)===expectedMd5)return {bytes,cached:true}
    console.log('cache md5 mismatch, refetching',cacheName)
  }
  const bytes=await fetchBytes(url)
  if(expectedMd5&&md5(bytes)!==expectedMd5)throw Error('md5 mismatch for '+url)
  mkdirSync(`${CACHE}/files`,{recursive:true})
  writeFileSync(path,bytes)
  return {bytes,cached:false}
}

// --- resolving specs ----------------------------------------------------
async function resolveSpec(spec,options){
  const [kind,...rest]=spec.split(':')
  const value=rest.join(':')
  if(kind==='polyhaven'||kind==='polyhaven-search'){
    let id=value
    if(kind==='polyhaven-search'){
      const found=await fetchJson(
        `https://api.polyhaven.com/search?q=${encodeURIComponent(value)}&t=textures`,options)
      const slugs=polyHavenSlugs(found)
      if(!slugs.length)throw Error('Poly Haven search found nothing for "'+value+'"')
      id=slugs[0]
      console.log(`search "${value}" -> polyhaven:${id}`)
    }
    const [info,files]=await Promise.all([
      fetchJson(`https://api.polyhaven.com/info/${encodeURIComponent(id)}`,options),
      fetchJson(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`,options)
    ])
    const maps=pickPolyHavenMaps(files,options.res)
    if(!maps.color)throw Error(`polyhaven:${id} has no colour map at ${options.res}`)
    return {
      source:'polyhaven',id,name:info?.name??id,
      authors:Object.keys(info?.authors??{}),
      page:`https://polyhaven.com/a/${id}`,
      resolution:Object.values(maps)[0].res,
      downloads:Object.entries(maps).map(([map,file])=>({
        map,url:file.url,size:file.size??null,md5:file.md5??null,
        cacheName:`polyhaven-${slugify(id)}-${map}-${file.res}.${file.url.split('.').at(-1).split('?')[0]}`
      }))
    }
  }
  if(kind==='ambientcg'){
    const body=await fetchJson(
      `https://ambientcg.com/api/v2/full_json?id=${encodeURIComponent(value)}&include=downloadData`,options)
    const asset=body?.foundAssets?.find(a=>a.assetId===value)??body?.foundAssets?.[0]
    if(!asset)throw Error('ambientCG has no asset '+value)
    const download=pickAmbientDownload(asset,options.res)
    if(!download)throw Error('ambientCG:'+value+' has no downloadable zip')
    const url=download.downloadLink??download.fullDownloadPath
    return {
      source:'ambientcg',id:asset.assetId,name:asset.displayName??asset.assetId,
      authors:[],page:`https://ambientcg.com/view?id=${asset.assetId}`,
      resolution:download.attribute,
      downloads:[{map:'zip',url,size:download.size??null,md5:null,
        cacheName:`ambientcg-${slugify(asset.assetId)}-${slugify(download.attribute)}.zip`}]
    }
  }
  throw Error('unknown spec "'+spec+'" (want polyhaven:<id>, polyhaven-search:<words> or ambientcg:<Id>)')
}

async function search(query,source,limit,options){
  if(source==='polyhaven'||source==='both'){
    const found=await fetchJson(
      `https://api.polyhaven.com/search?q=${encodeURIComponent(query)}&t=textures`,options)
    const slugs=polyHavenSlugs(found).slice(0,limit)
    console.log('Poly Haven (CC0):')
    for(const slug of slugs)console.log('  polyhaven:'+slug)
    if(!slugs.length)console.log('  (nothing)')
  }
  if(source==='ambientcg'||source==='both'){
    const body=await fetchJson('https://ambientcg.com/api/v2/full_json?type=Material&sort=Popular'
      +`&limit=${limit}&q=${encodeURIComponent(query)}`,options)
    console.log('ambientCG (CC0):')
    for(const asset of body?.foundAssets??[])
      console.log(`  ambientcg:${asset.assetId}  ${asset.displayName??''}`)
    if(!body?.foundAssets?.length)console.log('  (nothing)')
  }
}

async function pull(specs,options){
  if(!options.allowLarge&&RESOLUTIONS.indexOf(options.res)>RESOLUTIONS.indexOf('2k'))
    throw Error(`--res ${options.res} is heavy for a browser game; pass --allow-large if you mean it`)
  const {default:sharp}=await import('sharp')
  const manifestPath=`${options.out}/manifest.json`
  const manifest=existsSync(manifestPath)
    ?JSON.parse(readFileSync(manifestPath,'utf8')):{version:1,textures:[]}
  for(const spec of specs){
    const asset=await resolveSpec(spec,options)
    const key=`${asset.source}-${slugify(asset.id)}`
    const totalKb=Math.round(asset.downloads.reduce((n,d)=>n+(d.size??0),0)/1024)
    console.log(`${key}: ${asset.name}, ${asset.resolution}, `
      +`${asset.downloads.length} file(s)${totalKb?`, ~${totalKb} KiB`:''} — ${asset.page}`)
    if(options.dryRun){console.log('  dry run: nothing downloaded or written');continue}
    const rawMaps={}
    for(const download of asset.downloads){
      const {bytes,cached}=await fetchFile(download.url,download.cacheName,download.md5)
      console.log(`  ${download.map}: ${Math.round(bytes.length/1024)} KiB${cached?' (cached)':''}`)
      if(download.map==='zip'){
        for(const entry of unzipEntries(bytes)){
          const map=ambientMapName(entry.name)
          if(map)rawMaps[map]={bytes:entry.data,from:entry.name.split('/').at(-1)}
        }
      }else rawMaps[download.map]={bytes,from:download.url.split('/').at(-1)}
    }
    if(!rawMaps.color)throw Error(key+' gave no colour map')
    const dir=`${options.out}/${key}`
    mkdirSync(dir,{recursive:true})
    const files={}
    for(const [map,raw] of Object.entries(rawMaps)){
      let image=sharp(raw.bytes)
      const meta=await image.metadata()
      if(options.size&&meta.width>options.size)
        image=image.resize(options.size,options.size,{fit:'inside'})
      const bytes=await image.webp({quality:map==='color'?82:90}).toBuffer()
      const path=`${key}/${map}.webp`
      writeFileSync(`${options.out}/${path}`,bytes)
      files[map]={path,sha256:sha256(bytes),bytes:bytes.length,from:raw.from}
      console.log(`  wrote ${path} ${Math.round(bytes.length/1024)} KiB`
        +(bytes.length>400*1024?'  (large — consider a smaller --size)':''))
    }
    const entry={key,source:asset.source,id:asset.id,name:asset.name,authors:asset.authors,
      page:asset.page,licence:'CC0-1.0',resolution:asset.resolution,
      keptSize:options.size||'original',retrieved:new Date().toISOString().slice(0,10),files}
    manifest.textures=[...manifest.textures.filter(t=>t.key!==key),entry]
      .sort((a,b)=>a.key.localeCompare(b.key))
  }
  if(options.dryRun)return
  mkdirSync(options.out,{recursive:true})
  writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n')
  writeFileSync(`${options.out}/LICENSES.md`,licenceMarkdown(manifest))
  const total=manifest.textures.reduce((n,t)=>
    n+Object.values(t.files).reduce((m,f)=>m+f.bytes,0),0)
  console.log(`manifest: ${manifest.textures.length} texture(s), `
    +`${Math.round(total/1024)} KiB kept in ${options.out}/ (originals cached in ${CACHE}/)`)
}

function parseArgs(argv){
  const options={res:'1k',size:512,out:'art/textures',dryRun:false,refresh:false,
    allowLarge:false,source:'both',limit:8}
  const positional=[]
  for(let i=0;i<argv.length;i++){
    const arg=argv[i]
    if(arg==='--dry-run')options.dryRun=true
    else if(arg==='--refresh')options.refresh=true
    else if(arg==='--allow-large')options.allowLarge=true
    else if(arg==='--res')options.res=argv[++i]
    else if(arg==='--size')options.size=Number(argv[++i])
    else if(arg==='--out')options.out=argv[++i]
    else if(arg==='--source')options.source=argv[++i]
    else if(arg==='--limit')options.limit=Number(argv[++i])
    else if(arg.startsWith('--'))throw Error('unknown option '+arg)
    else positional.push(arg)
  }
  if(!RESOLUTIONS.includes(options.res.toLowerCase()))
    throw Error('--res must be one of '+RESOLUTIONS.join(', '))
  options.res=options.res.toLowerCase()
  if(!Number.isSafeInteger(options.size)||options.size<0||options.size>4096)
    throw Error('--size must be 0 (keep) or a pixel size up to 4096')
  return {options,positional}
}

async function main(){
  const [command,...rest]=process.argv.slice(2)
  const {options,positional}=parseArgs(rest)
  if(command==='search'){
    if(!positional.length)throw Error('search needs words, e.g. search asphalt')
    await search(positional.join(' '),options.source,options.limit,options)
  }else if(command==='pull'){
    await pull(positional.length?positional:DEFAULT_SET,options)
  }else{
    console.log('usage:\n  node scripts/textures.mjs search <words> [--source polyhaven|ambientcg|both]\n'
      +'  node scripts/textures.mjs pull [--res 1k] [--size 512] [--out art/textures] [--dry-run] [spec ...]\n'
      +'specs: polyhaven:<id>  polyhaven-search:<words>  ambientcg:<Id>  (default: a small street/wall set)')
    if(command)process.exitCode=1
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(error=>{console.error('textures:',error.message);process.exitCode=1})
