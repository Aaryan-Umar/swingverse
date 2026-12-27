import { defineConfig } from 'vite'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { framed, fullGame, newTab, plainClick, tabKey, guardLink } from './src/card.js'
import { count as phrases } from './src/sound/phrases.js'
import { headersFile, uploadable } from './worker/files.js'
import { splitPack, optionalPaintings } from './scripts/scene-parts.mjs'

// How links to the game look when shared. Crawlers read only the static
// HTML and need absolute URLs, so the page head is written for one address:
// change `origin` in a fork.
const site={
  origin:'https://swingverse.app',
  title:'swingverse',
  description:'Swing between towers through a painted city at sunset. Free in your browser: explore, or race the clock.',
  image:'share/card.jpg',
  imageAlt:'Rook swings on a line over a painted city at sunset, the sun low above the river and its bridge.',
  // share/icon-16.png, -32.png, -48.png and -512.jpg
  icon:'share/icon',
  color:'#18152f',
  // The X account credited on cards. Optional.
  handle:'@earthtojake',
  // On X the link plays the game inside the post, framed at this size (the
  // share image's shape). Set it to null for a large image card instead.
  player:{width:1200,height:630}
}

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const escape=text=>String(text).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')

// The page's tags, for search results and link previews.
function head(version){
  const url=site.origin+'/'
  const image=site.origin+'/share.jpg?v='+version
  const {player}=site
  const tags=[
    ['name','description',site.description],
    ['property','og:type','website'],
    ['property','og:site_name',site.title],
    ['property','og:title',site.title],
    ['property','og:description',site.description],
    ['property','og:url',url],
    ['property','og:image',image],
    ['property','og:image:type','image/jpeg'],
    ['property','og:image:width',1200],
    ['property','og:image:height',630],
    ['property','og:image:alt',site.imageAlt],
    ['name','twitter:card',player?'player':'summary_large_image'],
    ...site.handle?[['name','twitter:site',site.handle],['name','twitter:creator',site.handle]]:[],
    ['name','twitter:title',site.title],
    ['name','twitter:description',site.description],
    ['name','twitter:image',image],
    ['name','twitter:image:alt',site.imageAlt],
    ...player?[
      ['name','twitter:player',url],
      ['name','twitter:player:width',player.width],
      ['name','twitter:player:height',player.height]
    ]:[]
  ]
  return [`<link rel="canonical" href="${url}">`,
    ...tags.map(([key,name,value])=>`<meta ${key}="${name}" content="${escape(value)}">`)].join('\n')
}

// The icon is Rook, rendered in the game. Each tab size has its own crop,
// tuned by hand so she still reads at 16 px; the large one serves the
// touch and app icons. favicon.ico holds PNGs, which every current browser
// reads. The icons are opaque: iOS shows black behind transparency.
async function icons(out){
  const sizes=[16,32,48]
  const images=sizes.map(size=>readFileSync(`${site.icon}-${size}.png`))
  const header=Buffer.alloc(6+16*sizes.length)
  header.writeUInt16LE(1,2)
  header.writeUInt16LE(sizes.length,4)
  let offset=header.length
  sizes.forEach((size,i)=>{
    const at=6+16*i
    header.writeUInt8(size,at)
    header.writeUInt8(size,at+1)
    header.writeUInt16LE(1,at+4)
    header.writeUInt16LE(32,at+6)
    header.writeUInt32LE(images[i].length,at+8)
    header.writeUInt32LE(offset,at+12)
    offset+=images[i].length
  })
  writeFileSync(out+'/favicon.ico',Buffer.concat([header,...images]))
  const large=readFileSync(`${site.icon}-512.jpg`)
  const draw=size=>sharp(large).resize(size,size,{kernel:'lanczos3'}).removeAlpha().png({compressionLevel:9,palette:true,quality:92,dither:.6}).toBuffer()
  writeFileSync(out+'/apple-touch-icon.png',await draw(180))
  for(const size of [192,512])writeFileSync(out+`/icon-${size}.png`,await draw(size))
  writeFileSync(out+'/manifest.webmanifest',JSON.stringify({
    name:site.title,short_name:'swingverse',start_url:'/',display:'standalone',
    background_color:site.color,theme_color:site.color,
    icons:[
      {src:'/icon-192.png',sizes:'192x192',type:'image/png'},
      {src:'/icon-512.png',sizes:'512x512',type:'image/png'}
    ]
  },null,2)+'\n')
}

// The game starts from a few lines at the end of the page. In a frame, such
// as a post on X, they show the share image with a tap-to-play button first:
// the scene is several megabytes, so nothing else loads before the tap. The
// page tells for itself whether it is framed, so it works in any frame that
// shows it. Outside a frame they start the game at once, as a module script
// would. Sound stays off until asked for, framed or not. Pointer lock and
// fullscreen may be refused in a frame; the game then uses drag-to-look and
// hides its fullscreen option. Framed, a link in the top-right corner opens
// the full site in a new tab, on the poster and through the game; on a plain
// mouse click it first says how to open one free of the frame's sandbox.
function bootstrap(html,version){
  const entry=/<script type="module" crossorigin src="([^"]+)"><\/script>\s*/
  const src=html.match(entry)?.[1]
  if(!src)throw Error('No module entry in index.html')
  return html.replace(entry,'').replace('</head>',`<style>
#poster{position:fixed;inset:0;z-index:20;display:grid;place-items:center;width:100%;border:0;padding:0;cursor:pointer;
  background:${site.color} url(./share.jpg?v=${version}) center/cover no-repeat}
#poster span{display:flex;align-items:center;gap:.5em;padding:.55em 1.2em .55em 1em;border-radius:2em;
  background:#ffce94;color:${site.color};font:700 clamp(16px,3.4vmin,24px)/1 system-ui,sans-serif;
  box-shadow:0 .2em 1.4em #18152f88}
#poster span::before{content:"";border-style:solid;border-width:.5em 0 .5em .8em;border-color:transparent ${site.color}}
#poster:hover span,#poster:focus-visible span{background:#ffe0a8}
#open-full{position:fixed;z-index:30;top:env(safe-area-inset-top,0px);right:env(safe-area-inset-right,0px);
  display:flex;align-items:center;min-width:44px;height:44px;padding:0 6px;color:#ffedcf;text-decoration:none;
  font:600 14px/1 system-ui,sans-serif;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
#open-full>span{display:flex;align-items:center;gap:6px;padding:7px 11px 7px 9px;border-radius:2em;
  background:#161328c4;box-shadow:0 1px 6px #18152f66}
#open-full svg{width:16px;height:16px;flex:none;color:#ffbd75}
#open-full:hover>span,#open-full:focus-visible>span{background:#161328f2}
@media (max-width:419px){
  #open-full{width:44px;padding:0;justify-content:center}
  #open-full>span{padding:7px;gap:0}
  #open-full .label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
}
/* On a short card the jump button comes up close: the link keeps clear of it. */
@media (max-width:419px) and (max-height:260px){#open-full{height:34px}}
#new-tab{position:fixed;inset:0;z-index:40;display:grid;place-items:center;padding:10px;background:#100c2461;
  color:#201b34;font:500 15px/1.35 system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
#new-tab .sheet{position:relative;width:min(430px,100%);max-height:100%;overflow:auto;padding:16px 20px 18px;
  background:radial-gradient(ellipse at 12% 18%,#fff5d9 7%,transparent 63%),#ffedcf;
  box-shadow:-2px 2px #1d1a36,2px 2px #1d1a36,4px 6px #ef6161;transform:rotate(-.55deg)}
#new-tab h2{margin:0 40px 8px 0;font:italic 800 25px/1 system-ui,sans-serif;letter-spacing:-.02em;
  text-transform:uppercase;text-shadow:-1.2px 1px #ff9f74}
#new-tab p{margin:0 0 12px}
#new-tab .how{margin:0 -3px;padding:1px 3px;border-radius:3px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
#new-tab .how.nudge{background:#ffbd75;animation:new-tab-nudge .8s ease}
@keyframes new-tab-nudge{0%{background:#ffbd7500}30%{background:#ff9f74}}
#new-tab kbd{display:inline-block;min-width:22px;padding:2px 5px;border-radius:3px;background:#201b34;color:#ffedcf;
  font:700 13px/1.15 system-ui,sans-serif;text-align:center}
#new-tab .go,#new-tab button{display:flex;align-items:center;justify-content:center;gap:7px;border:0;margin:0;
  font:700 15px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#new-tab .go{height:44px;margin-bottom:12px;background:#201b34;color:#ffedcf;text-decoration:none;transform:rotate(.4deg)}
#new-tab .go svg{width:17px;height:17px;color:#ffbd75}
#new-tab .go:hover,#new-tab .go:focus-visible{background:#473150}
#new-tab .or{margin-bottom:6px;font-size:14px}
#new-tab .copy{display:flex;gap:8px}
#new-tab input{flex:1;min-width:0;height:38px;padding:0 9px;border:2px solid #201b34;border-radius:0;background:#fff8e8;
  color:#201b34;font:500 14px/1 ui-monospace,Menlo,Consolas,monospace;-webkit-user-select:text;user-select:text}
#new-tab .copy button{flex:none;min-width:96px;height:38px;padding:0 12px;background:#ffbd75;color:#201b34}
#new-tab .copy button:hover{background:#ffce94}
#new-tab .close{position:absolute;top:6px;right:6px;width:38px;height:38px;padding:0;background:none;color:#201b34}
#new-tab .close svg{width:18px;height:18px}
#new-tab :focus-visible{outline:2px solid #ef6161;outline-offset:2px}
/* On a short card, as X plays it at 600 by 314, a tighter sheet. */
@media (max-height:380px){
  #new-tab .sheet{padding:11px 16px 13px}
  #new-tab h2{font-size:22px;margin-bottom:6px}
  #new-tab p{margin-bottom:9px}
  #new-tab .go{height:40px;margin-bottom:9px}
  #new-tab .or{margin-bottom:5px}
  #new-tab input,#new-tab .copy button{height:36px}
}
@media (prefers-reduced-motion:reduce){#new-tab .how.nudge{animation:none}}
</style>
</head>`).replace('</body>',`<script>
{
  const start=()=>{
    const game=document.createElement('script')
    game.type='module'
    game.src=${JSON.stringify(src)}
    document.head.append(game)
  }
  if(!(${framed})())start()
  else{
    document.body.insertAdjacentHTML('afterbegin',${JSON.stringify(fullGame(site.origin))})
    const guard=${guardLink}
    guard(document.getElementById('open-full'),${JSON.stringify(newTab(site.origin))},${plainClick},${tabKey})
    const poster=document.createElement('button')
    poster.type='button'
    poster.id='poster'
    poster.innerHTML='<span>Tap to play</span>'
    poster.onclick=()=>{
      // A frame without its own origin cannot load the scene: play in a tab.
      if(self.origin==='null')return void open('/','_blank','noopener')
      poster.remove()
      start()
    }
    document.body.append(poster)
  }
}
</script>
</body>`)
}

// Each build mode writes its own directory under out/, so tests and
// captures never overwrite the build you are playing or deploying.
const outputs={
  production:'build',
  test:'test',
  capture:'capture',
  edge:'edge',
  // Plain static hosting (a local folder, GitHub Pages, itch.io): no Worker,
  // so the scene blocks are served as ordinary files instead of encrypted
  // POST responses only the Worker can produce.
  static:'static'
}

export default defineConfig(({command,mode})=>{
  if(command!=='build')throw Error('Use npm run dev or npm run preview to serve through the Worker.')
  if(!Object.hasOwn(outputs,mode))throw Error('Unknown build mode: '+mode)
  const target=outputs[mode]
  // The capture build adds a deterministic ?proof clock for replays and tests.
  const capture=target==='capture'
  const signup=process.env.SIGNUP==='on'
  if(!existsSync('out/pack.bin'))throw Error('Run npm run pack to prepare the scene.')
  // The city's sheet and the score, a file to a phrase.
  const audio=['crossings',...Array.from({length:phrases},(_,n)=>'rooftops-'+n)]
  if(audio.some(name=>!existsSync('out/sound/'+name+'.mp3'))){
    throw Error('Run npm run sound to prepare the audio.')
  }
  // Each pack is served in blocks named by its hash: the scene, and one
  // per person besides Rook, fetched only when that person is chosen.
  // A painting only one city draws is its own block, fetched only by
  // that city (scripts/scene-parts.mjs).
  const blocks=[]
  function split(pack,optional){
    const parts=splitPack(pack,optional)
    blocks.push([pack,parts])
    return parts
  }
  const scenePack=readFileSync('out/pack.bin')
  const parts=split(scenePack,optionalPaintings(scenePack))
  const people=Object.fromEntries((existsSync('out/people') ? readdirSync('out/people') : [])
    .filter(f=>f.endsWith('.bin')).sort().map(f=>[f.slice(0,-4),split(readFileSync('out/people/'+f))]))
  const card=readFileSync(site.image)
  const version=hash(card).slice(0,10)
  return {
    base:'./',
    envDir:false,
    publicDir:false,
    define:{
      __SCENE_PARTS__:JSON.stringify(parts),__PEOPLE__:JSON.stringify(people),__CAPTURE__:capture,__EDGE__:!(capture||target==='static'),
      // Where the game lives and what it is called, for the race's share card.
      __SITE__:JSON.stringify({origin:site.origin,title:site.title}),
      // Origin allowed to report play counts, e.g. https://example.com. Empty disables it.
      __PLAY_ORIGIN__:JSON.stringify(mode==='edge'?process.env.PLAY_ORIGIN||'':''),
      // Get Updates, the email form in the pause menu and on the results card,
      // is built in only with SIGNUP=on, posting to SIGNUP_URL. Without it the
      // form and its words are left out of the build.
      __SIGNUP__:signup,
      __SIGNUP_URL__:JSON.stringify(signup?process.env.SIGNUP_URL||'https://api.earthtojake.com/subscribe':'')
    },
    // The people's portraits stay files, fetched when the Character panel shows them.
    build:{target:'es2022',outDir:'out/'+target,chunkSizeWarningLimit:6000,
      assetsInlineLimit:file=>file.includes('/art/people/') ? false : undefined},
    plugins:[{
      name:'share',
      transformIndexHtml:html=>html.replace(/<title>[^<]*<\/title>/,
        `<title>${escape(site.title)}</title>\n${head(version)}`),
      async writeBundle({dir:out}){
        writeFileSync(out+'/share.jpg',card)
        writeFileSync(out+'/index.html',bootstrap(readFileSync(out+'/index.html','utf8'),version))
        await icons(out)
      }
    },{
      // FFH method-variant suit data: fetched binary/WebP assets, kept
      // out of the JS bundle graph (build memory).
      name:'suit-data',
      writeBundle({dir:out}){
        if(existsSync('src/player/suit-data'))cpSync('src/player/suit-data',out+'/suit',{recursive:true})
      }
    },{
      // KTX2 GLB/texture binaries (src/expansion/glb-data).
      name:'glb-data',
      writeBundle({dir:out}){
        if(existsSync('src/expansion/glb-data'))cpSync('src/expansion/glb-data',out+'/glb',{recursive:true})
      }
    },{
      // Basis transcoder for KTX2 textures (src/render/ktx2.js).
      name:'ktx2-transcoder',
      writeBundle({dir:out}){
        mkdirSync(out+'/ktx2',{recursive:true})
        for(const f of ['basis_transcoder.js','basis_transcoder.wasm'])
          cpSync('node_modules/three/examples/jsm/libs/basis/'+f,out+'/ktx2/'+f)
      }
    },{
      // The island map's tiles, made by tools/island from open city data.
      name:'island',
      writeBundle({dir:out}){
        if(existsSync('data/island/index.json'))cpSync('data/island',out+'/island',{recursive:true,filter:src=>!src.endsWith('.md')&&!src.endsWith('centreline.json')&&!src.endsWith('zones.json')})
      }
    },{
      name:'scene-blocks',
      async writeBundle({dir:out}){
        mkdirSync(out+'/scene',{recursive:true})
        for(const [pack,parts] of blocks)for(const {url,offset,length} of parts){
          writeFileSync(out+'/'+url,pack.subarray(offset,offset+length))
        }
      }
    },{
      // Deployed, the asset host sends the files by itself, with the headers
      // the Worker gives them (worker/files.js), and runs the Worker only for
      // the page, the scene and its own routes. Every file written must be
      // one it may send so, or one kept behind the Worker.
      name:'headers',
      writeBundle({dir:out}){
        writeFileSync(out+'/_headers',headersFile())
      },
      closeBundle(){
        const out='out/'+target,stray=[]
        const walk=dir=>{for(const entry of readdirSync(out+dir,{withFileTypes:true})){
          if(entry.isDirectory())walk(dir+'/'+entry.name)
          else if(!uploadable(dir+'/'+entry.name))stray.push(dir+'/'+entry.name)
        }}
        walk('')
        if(stray.length)throw Error('Not served, or not served as the Worker would: '+stray.slice(0,5).join(', '))
      }
    }]
  }
})
