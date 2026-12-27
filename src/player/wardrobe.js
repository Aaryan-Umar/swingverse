// Outfits: one colour per garment, the single source the tailoring reads.
// The first set is the figure as she was first cut: the tailor, the cobbler
// and the denim take their key colours from it. Every other set recolours
// those same garments, once, when it is chosen: each painted colour keeps
// its distance from its garment's key in lightness, chroma and hue, so the
// folds, seams and brush marks all survive.
//
//   jacket    the shell, its sleeves and its stitching
//   lining    the hood's lining, and the cords, toggle and paint drips that
//             match it: the warm accent that keeps her readable in a dark street
//   trousers  the denim and the cuffs over the shoes
//   shoes     the coloured leather of the sneakers
//
// A set with a `suit` is a full suit instead of a jacket over denim, an
// original procedural interpretation painted by dress()/restain() below:
// the slots then read as torso (jacket), accent (lining, the swatch's
// second colour), legs (trousers) and boots (shoes), and `suit` adds
//   arms, side   sleeve and torso-side colours (side blends in at |x| > 115mm)
//   web          web-line colour, or null for no webbing (the symbiote)
//   emblem, back spider colours, chest and back; `scale` sizes both
//   gloves, hood glove and folded-hood colours
//   legWeb       webbing painted into the leg cloth (restain), in `web`
//   stripe       an outer-leg stripe colour, or null
//   metallic     torso and sleeves take the shader's metal paint group
//   mask, trim   the full-face mask's colour and its lens-trim family
//                ('dark', 'red', 'gold' or 'white'); lenses are white.
//                Spidermiles keeps his own black/red mask instead.
// A suit is geometry, not just paint: dress() moves its vertices to the
// SUIT/MASK/GLOVE paint groups and everything jacket-only (the TRIM and
// UNDER parts below, the raised hood, hair and headwear) to GONE, which
// the vertex shader collapses and slims the suit shell to the body
// (layers.js). Because the switch lives in the pigment, crowd actors --
// who share the geometry but wear their own pigment per outfit -- switch
// with it, and changing back restores the jacket exactly.
// Every jacket set drops the back print for a large spider logo centred
// on the upper-mid back (jacketLogo below): the elongated red spider on
// dark jackets, the chunky black one on light jackets, chosen by the
// jacket colour's lightness. A set with `backEmblem` (Miles) keeps its
// own logo colour. Suits keep their suit emblems instead. Both need
// vertex positions for the emblem and the torso webbing: dress() takes
// them as an optional fifth argument (the geometry's position array,
// metres, bind space). Without them a suit still colour-blocks
// torso/arms/legs/gloves/boots, its seams take the web colour, and the
// legs keep their painted webbing; only the emblems, torso webbing and
// side panels wait for the positions.
export const slots = ['jacket','lining','trousers','shoes']

// `unlock` names what a set asks for: 'finish'/'gold' from the race,
// 'lvl4'/'lvl9' from progression levels (progression.js SUIT_UNLOCKS —
// the hook future suits use too). A set without one is always there.
// The suits are all open, like Miles; Dev-only sets never carry an
// unlock, so progression can never reveal them. Every suit's trousers differ from every
// other set's: the leg cloth is only repainted when the trousers change
// (player/index.js, denim.js), and the crowd keys its cloth by them.
export const outfits = [
  {id:'dusk', name:'Dusk', jacket:0x21213f, lining:0xed3523, trousers:0x333359, shoes:0xf44828},
  {id:'tide', name:'Tide', jacket:0x1f6478, lining:0xffc48e, trousers:0x28304a, shoes:0xffb27a},
  {id:'moss', name:'Moss', jacket:0x5a6e36, lining:0xff6f9a, trousers:0x3a3430, shoes:0xff7aa0},
  {id:'chalk', name:'Chalk', jacket:0xd6cdc8, lining:0x9a5cff, trousers:0x252a48, shoes:0x9a6cff},
  {id:'ember', name:'Ember', jacket:0xa4502a, lining:0xffb238, trousers:0x2b2433, shoes:0xffb238, unlock:'finish'},
  {id:'gold', name:'Gold', jacket:0xc7861a, lining:0x3a1838, trousers:0x1f2038, shoes:0xe9a52a, unlock:'gold'},
  // Progression outfits: earned by levelling (crimes, style,
  // backpacks, photos), opened by the closet's extraUnlocks set.
  {id:'night-patrol', name:'Night Patrol', jacket:0x1b2340, lining:0xffc24d, trousers:0x141a2e, shoes:0xffc24d, unlock:'lvl4'},
  {id:'crimson-web', name:'Crimson Web', jacket:0x7d0d1d, lining:0xf4f4f6, trousers:0x2a0d14, shoes:0xd90429, unlock:'lvl9'},
  {id:'miles', name:'Miles', jacket:0x14141c, lining:0xd90429, trousers:0x101016, shoes:0xd90429,
    backEmblem:0xd90429},
  // The six original suits below are dev-only now: the V2 rebuilds
  // further down are the visible set. Plainly, V2's panel shapes and
  // emblems sit closer to the references and its colours are less
  // flat-saturated; the originals are brighter and bolder at a glance
  // (Iron's gold especially, Across's webbing clearer), which is why
  // they are kept for Dev Mode comparison rather than deleted. A
  // stored worn original migrates on load (closet.js) like A-Q did.
  // Homecoming-style: red torso and arms, blue sides and legs, black webbing.
  {id:'homecoming', dev:true, name:'Homecoming', jacket:0xb5121b, lining:0x14141c, trousers:0x1d3f8f, shoes:0xb5121b,
    suit:{mask:0xb5121b, trim:'dark', arms:0xb5121b, side:0x1d3f8f, web:0x101014, emblem:0x101014, back:0x101014,
      gloves:0xb5121b, hood:0xb5121b, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'homecoming'}},
  // Far From Home suit: baked reference-projection texture set
  // (scripts/suit-bake/ffh.py, ffh-suit.js), procedural spec as the
  // fallback until its textures load. Red chest, black arms/sides/legs,
  // white back spider, red boots.
  {id:'upgraded', dev:true, name:'Far From Home', jacket:0xc01622, lining:0x101014, trousers:0x17171f, shoes:0xb5121b,
    suit:{mask:0xc01622, trim:'dark', arms:0x14141a, side:0x14141a, web:0x0c0c10, emblem:0x0c0c10, back:0xf4f4f6,
      gloves:0x14141a, hood:0x14141a, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'ffh'}},
  // Across the Spider-Verse Miles: black, red webbing, red spider and stripe.
  {id:'across', dev:true, name:'Across', jacket:0x101014, lining:0xd90429, trousers:0x0d0d12, shoes:0xb30d24,
    suit:{mask:0x101014, trim:'red', arms:0x101014, side:0x101014, web:0xc8102e, emblem:0xd90429, back:0xd90429,
      gloves:0x14141a, hood:0x101014, legWeb:true, stripe:0xd90429, material:'fabric', webStyle:'spray', baked:'across'}},
  // Iron Spider-style: metallic red and gold, a gold spider. No waldoes:
  // geometry cannot follow the outfit from here (see the report).
  {id:'iron', dev:true, name:'Iron', jacket:0xa8121c, lining:0xd9a441, trousers:0x8f1018, shoes:0xb8862e,
    suit:{mask:0xa8121c, trim:'gold', arms:0xa8121c, side:0x8f1018, web:0xd9a441, emblem:0xe3b34e, back:0xe3b34e,
      gloves:0xc9973f, hood:0xa8121c, legWeb:true, stripe:0xd9a441, metallic:true, scale:1.1, material:'metal', webStyle:'etched', baked:'iron'}},
  // Classic: red torso and arms, blue sides and legs, black chest spider,
  // a red one on the back.
  {id:'classic', dev:true, name:'Classic', jacket:0xc1272d, lining:0x24408e, trousers:0x1e3678, shoes:0xc1272d,
    suit:{mask:0xc1272d, trim:'dark', arms:0xc1272d, side:0x24408e, web:0x14141c, emblem:0x14141c, back:0xc1272d,
      gloves:0xc1272d, hood:0xc1272d, legWeb:false, stripe:null, material:'fabric', webStyle:'bold', baked:'classic'}},
  // Black symbiote-style: plain black, one large white spider, no webbing.
  {id:'symbiote', dev:true, name:'Symbiote', jacket:0x0a0a0e, lining:0xf2f2f2, trousers:0x08080c, shoes:0x0c0c10,
    suit:{mask:0x0a0a0e, trim:'white', arms:0x0a0a0e, side:0x0a0a0e, web:null, emblem:0xf4f4f6, back:0xf4f4f6,
      gloves:0x0a0a0e, hood:0x0a0a0e, legWeb:false, stripe:null, scale:1.45, material:'gloss', webStyle:'none', baked:'symbiote'}},
  // FFH method variants (overnight multi-method rebuild, compare in
  // the customizer): A sajiiid-style shader panels on untouched
  // MakeHuman mesh, B fresh anatomical shell + baked atlas, C Blender
  // projection/bake, D sculpt/bake. suit.baked names the method.
  ...['a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q'].map((m,i)=>({id:'ffh'+m, dev:true,
    name:'FFH '+m.toUpperCase()+' '+['Silk','Anatomy','Blender','Sculpt','Shader','Import','Sourced','Cloth','Scan','Gentex','Decal','Hybrid','Lens Geo','Super','Rim Fill','Decal Lens','Lens Final'][i],
    jacket:0xc01622, lining:0x101014, trousers:0x171720+i, shoes:0xb5121b,
    suit:{mask:0xc01622, trim:'dark', arms:0x14141a, side:0x14141a, web:0x0c0c10,
      emblem:0x0c0c10, back:0xf4f4f6, gloves:0x14141a, hood:0x14141a,
      legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:m}})),
  // V2 suits: reference-measured rebuilds (scripts/suit-bake/v2-*.py,
  // method-v2-suits.py) on the same Q geometry. These are the visible
  // suits; the originals above and A-Q show only in Dev Mode.
  {id:'ffhv2', name:'Far From Home V2', jacket:0xc01622, lining:0x101014, trousers:0x171748, shoes:0xb5121b,
    suit:{mask:0xc01622, trim:'dark', arms:0x14141a, side:0x14141a, web:0x0c0c10, emblem:0xd8d8de, back:0xf4f4f6,
      gloves:0x14141a, hood:0x14141a, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'ffhv2'}},
  // FFH V3 proof (scripts/suit-bake/v3-ffh.py): deeper crimson /
  // charcoal, fine webbing, tall narrow back spider, wider black
  // side panels, smaller slanted lenses (layers.js method 29).
  // Dev Mode only until Nathan approves it over V2, which stays
  // the visible default; a worn V3 migrates to V2 with Dev off.
  {id:'ffhv3', dev:true, name:'Far From Home V3', jacket:0xa8121e, lining:0x14141a, trousers:0x17174a, shoes:0xa8121e,
    suit:{mask:0xa8121e, trim:'dark', arms:0x1a1a20, side:0x1a1a20, web:0x0c0c10, emblem:0xd8d8de, back:0xf4f4f6,
      gloves:0x1a1a20, hood:0x1a1a20, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'ffhv3'}},
  {id:'homecomingv2', name:'Homecoming V2', jacket:0xb5121b, lining:0x14141c, trousers:0x1d3f96, shoes:0xb5121b,
    suit:{mask:0xb5121b, trim:'dark', arms:0xb5121b, side:0x1d3f8f, web:0x101014, emblem:0x101014, back:0xb5121b,
      gloves:0xb5121b, hood:0xb5121b, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'homecomingv2'}},
  // Homecoming V3 proof (scripts/suit-bake/v3-homecoming.py):
  // deeper red / teal-blue, compact chest spider, diagonal black
  // shoulder/forearm bands, wrist web-shooter cuff, side cartridge
  // clusters, black panel piping (layers.js method 30 mild grade).
  // Dev Mode only until Nathan approves it over V2, which stays
  // the visible default; a worn V3 migrates to V2 with Dev off.
  {id:'homecomingv3', dev:true, name:'Homecoming V3', jacket:0x9e1420, lining:0x14141c, trousers:0x17456e, shoes:0x9e1420,
    suit:{mask:0x9e1420, trim:'dark', arms:0x9e1420, side:0x17456e, web:0x101014, emblem:0x101014, back:0x9e1420,
      gloves:0x9e1420, hood:0x9e1420, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'homecomingv3'}},
  {id:'classicv2', name:'Classic V2', jacket:0xc1272d, lining:0x1d4e6e, trousers:0x1d4e70, shoes:0xc1272d,
    suit:{mask:0xc1272d, trim:'dark', arms:0xc1272d, side:0x1d4e6e, web:0x14141c, emblem:0x14141c, back:0xc1272d,
      gloves:0xc1272d, hood:0xc1272d, legWeb:false, stripe:null, material:'fabric', webStyle:'bold', baked:'classicv2'}},
  // Classic V3 proof (scripts/suit-bake/v3-classic.py, reference
  // image-9ed0052b): deep crimson/steel-teal, fine black webbing,
  // curved tapered spiders, wide teal inner-arm panels, mesh blue
  // (layers.js method 32 mild grade). Dev Mode only until Nathan
  // approves it over V2, which stays the visible default; a worn
  // V3 migrates to V2 with Dev Mode off.
  {id:'classicv3', dev:true, name:'Classic V3', jacket:0xa01c26, lining:0x1a4660, trousers:0x1a4660, shoes:0xa01c26,
    suit:{mask:0xa01c26, trim:'dark', arms:0xa01c26, side:0x1a4660, web:0x14141c, emblem:0x14141c, back:0xa01c26,
      gloves:0xa01c26, hood:0xa01c26, legWeb:false, stripe:null, material:'fabric', webStyle:'fine', baked:'classicv3'}},
  {id:'acrossv2', name:'Across V2', jacket:0x0c0e18, lining:0xd90429, trousers:0x0d0f1a, shoes:0x0c0e18,
    suit:{mask:0x0c0e18, trim:'red', arms:0x0c0e18, side:0x0c0e18, web:0x1a1c26, emblem:0xe8112d, back:0xe8112d,
      gloves:0x0c0e18, hood:0x0c0e18, legWeb:false, stripe:0xe8112d, material:'fabric', webStyle:'spray', baked:'acrossv2'}},
  // Across V3 proof (scripts/suit-bake/v3-across.py, references
  // image-9c48ba0b front / image-28190af2 back / image.png mask):
  // lifted charcoal blue-black with Fabric085 texture, fine red
  // webbing, spindly spray emblem in broken arcs, smaller deltoid
  // wedges with black webbing (layers.js method 34 mild grade,
  // red lens frame). Dev Mode only until Nathan approves it over
  // V2, which stays the visible default; a worn V3 migrates to
  // V2 with Dev Mode off.
  {id:'acrossv3', dev:true, name:'Across V3', jacket:0x161a2a, lining:0xc01628, trousers:0x141828, shoes:0x161a2a,
    suit:{mask:0x161a2a, trim:'red', arms:0x161a2a, side:0x161a2a, web:0x5c0a14, emblem:0xd81a2e, back:0xd81a2e,
      gloves:0x161a2a, hood:0x161a2a, legWeb:false, stripe:0xd81a2e, material:'fabric', webStyle:'spray', baked:'acrossv3'}},
  {id:'ironv2', name:'Iron Spider V2', jacket:0xa8121c, lining:0xe8b34b, trousers:0x14213d, shoes:0xa8121c,
    suit:{mask:0xa8121c, trim:'gold', arms:0x14213d, side:0x14213d, web:0xe8b34b, emblem:0xf0b84a, back:0xf0b84a,
      gloves:0xa8121c, hood:0xa8121c, legWeb:false, stripe:0xe8b34b, metallic:true, scale:1.1, material:'metal', webStyle:'etched', baked:'ironv2'}},
  // Iron Spider V3 proof (scripts/suit-bake/v3-iron.py, reference
  // image-9c7551dd): solid metallic-gold spider with long columns
  // to gold waist blocks, red shoulders/abs/boots, textured
  // slate-navy panels, black knee pads (layers.js method 31 mild
  // grade, standard angular lens/black frame). Dev Mode only
  // until Nathan approves it over V2, which stays the visible
  // default; a worn V3 migrates to V2 with Dev Mode off.
  {id:'ironv3', dev:true, name:'Iron Spider V3', jacket:0x9e1420, lining:0xc9973f, trousers:0x1a2c4e, shoes:0x9e1420,
    suit:{mask:0x9e1420, trim:'gold', arms:0x1a2c4e, side:0x1a2c4e, web:0xc9973f, emblem:0xd9a441, back:0xd9a441,
      gloves:0x1a2c4e, hood:0x9e1420, legWeb:false, stripe:0xd9a441, metallic:true, scale:1.1, material:'metal', webStyle:'etched', baked:'ironv3'}},
  // Integrated suit (scripts/suit-bake/v3-integrated.py, reference
  // image-db03d83c): NEW suit, large solid-gold chest spider with
  // columns into a gold waist band, red mask/traps/centre strip/
  // boots, black arms/legs (layers.js method 33 mild grade,
  // standard angular lens/black frame). Dev Mode only until
  // Nathan approves it; a worn Integrated migrates to Iron
  // Spider V2 (closest visible suit) with Dev Mode off.
  {id:'integrated', dev:true, name:'Integrated Suit', jacket:0x9e1420, lining:0xc9973f, trousers:0x101014, shoes:0x9e1420,
    suit:{mask:0x9e1420, trim:'gold', arms:0x101014, side:0x101014, web:0xc9973f, emblem:0xd9a441, back:0xd9a441,
      gloves:0x101014, hood:0x9e1420, legWeb:false, stripe:0xd9a441, metallic:true, scale:1.1, material:'metal', webStyle:'etched', baked:'integrated'}},
  {id:'symbiotev2', name:'Symbiote V2', jacket:0x0a0a0e, lining:0xf2f2f2, trousers:0x090a10, shoes:0x0c0c10,
    suit:{mask:0x0a0a0e, trim:'white', arms:0x0a0a0e, side:0x0a0a0e, web:null, emblem:0xf4f4f6, back:0xf4f4f6,
      gloves:0x0a0a0e, hood:0x0a0a0e, legWeb:false, stripe:null, scale:1.45, material:'gloss', webStyle:'none', baked:'symbiotev2'}},
  // Symbiote V3 proof (scripts/suit-bake/v3-symbiote.py): glossy
  // black living suit, large white spider wrapping chest/back,
  // larger angular frameless lenses (layers.js method 35 mild
  // grade + lens gate), wet sheen, no webbing. Dev Mode only
  // until Nathan approves it over V2, which stays the ONLY
  // default Symbiote; a worn V3 migrates to V2 with Dev off.
  // Black Symbiote below stays Dev-only too; nothing deleted.
  {id:'symbiotev3', dev:true, name:'Symbiote V3', jacket:0x0a0a0e, lining:0xf2f2f2, trousers:0x090b12, shoes:0x0c0c10,
    suit:{mask:0x0a0a0e, trim:'white', arms:0x0a0a0e, side:0x0a0a0e, web:null, emblem:0xf4f4f6, back:0xf4f4f6,
      gloves:0x0a0a0e, hood:0x0a0a0e, legWeb:false, stripe:null, scale:1.45, material:'gloss', webStyle:'none', baked:'symbiotev3'}},
  // Black Symbiote: glossier and plainer than Symbiote/V2, no webbing
  // anywhere. EMBLEMBLACK (scale>1.6 below) draws the reference spider
  // in layers.js: solid white body collarbone-to-waist, thick chevron
  // legs wrapping the shoulders, steel-blue rim light, large angular
  // white lenses. Dev Mode only, like the original Symbiote: Symbiote
  // V2 is the one Symbiote a clean player sees. Both are kept, not
  // deleted, and a worn Black Symbiote migrates to V2 with Dev Mode
  // off (closet.js).
  {id:'black-symbiote', dev:true, name:'Black Symbiote', jacket:0x050507, lining:0xffffff, trousers:0x060608, shoes:0x08080a,
    suit:{mask:0x050507, trim:'white', arms:0x050507, side:0x050507, web:null, emblem:0xffffff, back:0xffffff,
      gloves:0x050507, hood:0x050507, legWeb:false, stripe:null, scale:1.65, material:'gloss', webStyle:'none'}},
  // Ghost-Spider: white hooded suit, pink lining/webbing/emblem. The
  // hood is part of the outfit (kept, not GONE, where the figure has
  // raised-hood geometry); the mask stays on underneath.
  {id:'ghost-spider', name:'Ghost-Spider', jacket:0xf4f1f6, lining:0xff4fa3, trousers:0xe9e4ef, shoes:0xff4fa3,
    suit:{mask:0xf7f4fa, trim:'pink', arms:0xf4f1f6, side:0xffd7ea, web:0xff4fa3, emblem:0xff4fa3, back:0xff4fa3,
      gloves:0xf4f1f6, hood:0xf7f4fa, hoodLining:0xff4fa3, hooded:true,
      legWeb:true, stripe:0xff4fa3, material:'fabric', webStyle:'fine'}},
]
export const dusk = outfits[0]
export const outfit = id => outfits.find(o=>o.id === id)
// Dev-only sets (FFH A-Q variants, the six original suits and Black
// Symbiote): kept in the wardrobe, shown only in Dev Mode; the V2
// suits are the default set.
export const visibleOutfits = (list,devMode=false) => list.filter(o=>devMode || !o.dev)
export const css = hex => '#'+hex.toString(16).padStart(6,'0')

// The part of the figure a vertex was cut for. Within a part, the colour
// decides whether it follows a garment or keeps its own (skin, ink lines,
// metal, the cream and turquoise details).
export const NONE = 0, COAT = 1, SHOE = 2, CUFF = 3
// Jacket-only geometry (zipper, pockets, cuffs, folded hood, drawcords,
// the wrist loom) and the knit under the jacket: recoloured as the coat
// for a jacket, removed for a suit. COAT itself is only the torso and
// sleeve panels and the collar -- the shell a suit is slimmed from.
export const TRIM = 4, UNDER = 5

// Paint groups, as atelier.js numbers them.
const CLOTH = 0, INK = 1, METAL = 2, RIB = 3, COIL = 4, STROKE = 5
const FACE = 6, HAND = 7, DENIM = 8, PRINT = 11
export const JACKET = 9, HOOD = 10
const LEATHER = 12
// Paint groups only a suit wears (layers.js numbers them the same).
export const SUIT = 13, SUITMETAL = 14, MASK = 15, MASKRED = 16,
  MASKGOLD = 17, MASKWHITE = 18, GONE = 19, GLOVE = 20, MASKPINK = 41,
  EMBLEMPINK = 42, SUITLEGPINK = 43, EMBLEMBLACK = 44
// Suit realism groups: gloss (symbiote), legs (suit cloth, not denim),
// and torso groups naming the emblem family the fragment shader draws
// crisply in anatomical space (layers.js suitDetail): dark, red, gold
// (metallic) and white (gloss) spiders over the torso dye.
export const SUITGLOSS = 21, SUITLEG = 22, EMBLEMDARK = 23,
  EMBLEMRED = 24, EMBLEMGOLD = 25, EMBLEMWHITE = 26, SUITLEGWEB = 27,
  EMBLEMBOLD = 28
// Baked-texture suit groups (Far From Home proof of concept): the fragment
// shader samples the anatomical atlas (ffh-suit.js) instead of drawing
// the design, per body region. layers.js numbers them the same.
export const BAKEDTORSO = 29, BAKEDARM = 30, BAKEDLEG = 31,
  BAKEDGLOVE = 32, BAKEDBOOT = 33, BAKEDMASK = 34
// Fitted suit-shell groups (scripts/suit-bake/shell.py): the MakeHuman
// body itself as clothing, swapped in for the tailored figure while a
// baked suit is worn. Same regions as the BAKED groups, but the vertex
// shader must not shape them -- the geometry already fits.
export const SHELLTORSO = 35, SHELLARM = 36, SHELLLEG = 37,
  SHELLGLOVE = 38, SHELLBOOT = 39, SHELLMASK = 40
const maskKind = trim => trim === 'red' ? MASKRED : trim === 'gold' ? MASKGOLD :
  trim === 'white' ? MASKWHITE : trim === 'pink' ? MASKPINK : MASK

// The hood's dye is lit through a crimson filter (layers.js). A lining is
// matched as it is seen, so its dye is worked out behind that filter.
const filter = [1,.31/.57,.58/.57]

const linear = c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4
const encode = c => c <= .0031308 ? 12.92*c : 1.055*c**(1/2.4)-.055
const split = hex => [(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]
const clamp01 = v => Math.min(1,Math.max(0,v))
const ss = (a,b,v) => { const t = clamp01((v-a)/(b-a)); return t*t*(3-2*t) }
const mixRgb = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t)

// Oklab, as lightness, chroma and hue in radians.
export function lch([r,g,b]) {
  r = linear(r); g = linear(g); b = linear(b)
  const l = Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m = Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s = Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  const A = 1.9779984951*l-2.4285922050*m+.4505937099*s
  const B = .0259040371*l+.7827717662*m-.8086757660*s
  return [.2104542553*l+.7936177850*m-.0040720468*s,Math.hypot(A,B),Math.atan2(B,A)]
}
function rgb(L,C,h) {
  const A = C*Math.cos(h), B = C*Math.sin(h)
  const l = (L+.3963377774*A+.2158037573*B)**3
  const m = (L-.1055613458*A-.0638541728*B)**3
  const s = (L-.0894841775*A-1.2914855480*B)**3
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,
    -1.2684380046*l+2.6097574011*m-.3413193965*s,
    -.0041960863*l-.7034186147*m+1.7076147010*s]
}
// Keep lightness and hue, and give up chroma until the colour can be shown.
function fit(L,C,h) {
  L = Math.min(1,Math.max(0,L))
  const inside = c => rgb(L,c,h).every(v=>v >= -1e-6 && v <= 1+1e-6)
  if (!inside(C)) {
    let lo = 0, hi = C
    for (let i = 0; i < 18; i++) {
      const mid = (lo+hi)/2
      if (inside(mid)) lo = mid
      else hi = mid
    }
    C = lo
  }
  return rgb(L,C,h).map(v=>encode(Math.min(1,Math.max(0,v))))
}

// Warm reds, corals and wine: the lining's family. Blues, violets and the
// near-greys: the cloth's.
const warm = (C,h) => C > .08 && h > -.35 && h < 1
const cool = (C,h) => C < .025 || (h > -2.2 && h <= -.35)

// Which garment a painted colour follows, or null to keep it.
export function garment(part,kind,colour) {
  if (part === NONE || kind === INK || kind === STROKE || kind === METAL) return null
  const [,C,h] = lch(colour)
  if (part === COAT || part === TRIM || part === UNDER) return kind === HOOD || warm(C,h) ? 'lining' : cool(C,h) ? 'jacket' : null
  if (part === SHOE) return warm(C,h) ? 'shoes' : null
  return cool(C,h) ? 'trousers' : null
}

// Move a colour as the garment's key moves from one set to another. The
// lightness is remapped through the two keys, so the darkest seams stay
// darkest and highlights stay below white.
function shift(from,to,lens) {
  const see = c => lens ? c.map((v,i)=>v*lens[i]) : c
  const [kl,kc,kh] = lch(see(split(from))), [nl,nc,nh] = lch(see(split(to)))
  return colour => {
    const [l,c,h] = lch(see(colour))
    const L = l <= kl ? l*nl/kl : 1-(1-l)*(1-nl)/(1-kl)
    const out = fit(L,c*(kc ? nc/kc : 0),h+nh-kh)
    return lens ? out.map((v,i)=>v/lens[i]) : out
  }
}

// A spider, as coverage 0..1 at (x,y) millimetres from its centre: a body,
// a head and four bent legs a side, each a tapered two-segment stroke.
// About 185mm across and 205mm tall at scale 1, legs included.
const LEGS = [
  [[12,30],[54,60],[88,50]], [[14,18],[62,34],[90,10]],
  [[14,-2],[64,-6],[92,-34]], [[10,-24],[48,-52],[74,-92]],
]
function segDist(x,y,[ax,ay],[bx,by]) {
  const dx = bx-ax, dy = by-ay
  const t = clamp01(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))
  return [Math.hypot(x-ax-dx*t,y-ay-dy*t),t]
}
export function spiderCoverage(x,y,scale=1) {
  x /= scale; y /= scale
  const ax = Math.abs(x)
  // Body and head as ellipses, distance approximated at their waist.
  let d = Math.min(
    (Math.hypot(x/17,(y+6)/42)-1)*17,
    (Math.hypot(x/13,(y-48)/16)-1)*13)
  for (const leg of LEGS) {
    const [d0,t0] = segDist(ax,y,leg[0],leg[1])
    const [d1,t1] = segDist(ax,y,leg[1],leg[2])
    d = Math.min(d,d0-(7-2.5*t0),d1-(4.5-1.5*t1))
  }
  return ss(4,-4,d)
}

// The jacket-back logos, traced procedurally from Nathan's references
// (the rasters have a checkerboard baked in, so nothing is embedded).
// Each is a signed-distance shape in millimetres from the body's centre,
// y up: tapered two/three-segment leg strokes (points, then the radius
// at each point) over a polygon abdomen. The torso panel's vertices sit
// roughly 11mm apart vertically and 15mm round the back, so the legs are
// cut 20-26mm wide at the root -- the old emblem's 6-14mm legs mostly
// fell between vertices -- and the coverage edge is kept to a 6mm band,
// so interpolation across a triangle draws a crisp straight edge rather
// than a blur. Only the tapering tips, thinner than the vertex spacing,
// fade out as they narrow, which reads as the reference's points.
//
// Elongated (red, on dark jackets): tall upper legs sweeping up and in,
// a wide third pair whose elbows throw the longest legs far down the
// back, a fourth pair inside them, and a pointed teardrop abdomen.
// About 300mm across and 430mm tall.
const ELONGATED_LEGS = [
  [[[24,30],[88,72],[100,150],[84,214]],[13,11,8,.6]],
  [[[18,44],[56,88],[70,146],[46,198]],[11,9,6.5,.6]],
  [[[24,18],[94,34],[150,62],[128,-58],[94,-214]],[12,11,9,6,.6]],
  [[[22,-24],[84,-20],[106,-38],[86,-120],[62,-180]],[11,10,9,6,.6]],
]
const ELONGATED_ABDOMEN = [[0,4],[29,-18],[33,-56],[19,-106],[0,-140],
  [-19,-106],[-33,-56],[-29,-18]]
// Chunky (black, on light jackets): a round head over a hexagonal
// abdomen, and angular bracket legs -- near-vertical bars joined to the
// body by diagonals. About 305mm across and 285mm tall.
const CHUNKY_LEGS = [
  [[[86,34],[120,64],[120,150]],[12,13,13]],
  [[[50,16],[76,48],[76,128]],[10,11,11]],
  [[[50,16],[100,-18],[100,-104]],[10,10,8]],
  [[[86,34],[140,-8],[140,-130]],[12,12,9]],
]
const CHUNKY_ABDOMEN = [[-66,26],[66,26],[72,-62],[0,-128],[-72,-62]]

// Signed distance to a polygon: nearest edge, negative inside.
function polygonDist(x,y,points) {
  let d = Infinity, inside = false
  for (let i = 0, j = points.length-1; i < points.length; j = i++) {
    const [xi,yi] = points[i], [xj,yj] = points[j]
    d = Math.min(d,segDist(x,y,points[j],points[i])[0])
    if ((yi > y) !== (yj > y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) inside = !inside
  }
  return inside ? -d : d
}
function logoDist(shape,x,y) {
  const ax = Math.abs(x)
  let d
  if (shape === 'chunky') {
    d = Math.min(Math.hypot(x,y-72)-42,polygonDist(x,y,CHUNKY_ABDOMEN))
    for (const [points,radii] of CHUNKY_LEGS)
      for (let i = 1; i < points.length; i++) {
        const [dist,t] = segDist(ax,y,points[i-1],points[i])
        d = Math.min(d,dist-(radii[i-1]+(radii[i]-radii[i-1])*t))
      }
  } else {
    d = Math.min(
      (Math.hypot(x/28,(y-28)/42)-1)*28,
      (Math.hypot(x/23,(y-72)/26)-1)*23,
      polygonDist(x,y,ELONGATED_ABDOMEN))
    for (const [points,radii] of ELONGATED_LEGS)
      for (let i = 1; i < points.length; i++) {
        const [dist,t] = segDist(ax,y,points[i-1],points[i])
        d = Math.min(d,dist-(radii[i-1]+(radii[i]-radii[i-1])*t))
      }
  }
  return d
}
// Coverage 0..1 of a logo shape at (x,y) millimetres from its centre,
// `scale` sizing the whole shape. The edge band stays 6mm wide in the
// caller's millimetres whatever the scale.
export function logoCoverage(shape,x,y,scale=1) {
  return ss(3,-3,logoDist(shape,x/scale,y/scale)*scale)
}

// The logo a jacket set wears on its back, or null for a suit (suits
// keep their suit emblems). Dark jackets get the elongated spider in
// red, light ones the chunky spider in black; the split is the jacket
// colour's Oklab lightness, which puts Chalk and Gold on the light side
// and Ember and everything darker on the red side. `centre` is the
// logo's centre height in bind-space millimetres -- upper-mid back,
// the body below the folded hood's point, the long legs reaching
// toward the hem -- and `coverage` takes bind-space millimetres.
export function jacketLogo(set) {
  if (!set || set.suit) return null
  const light = lch(split(set.jacket))[0] >= .6
  const shape = light ? 'chunky' : 'elongated'
  const centre = light ? 1215 : 1185
  const scale = light ? 1.08 : 1
  return {
    shape,
    colour: set.backEmblem ?? (light ? 0x101014 : 0xd90429),
    centre,
    coverage: (x,y) => logoCoverage(shape,x,y-centre,scale),
  }
}

// Webbing as coverage: two diagonal families of lines, `spacing` apart
// along each axis, softened for the figure's vertex spacing. Coordinates
// are millimetres on the torso and arms, canvas pixels on the legs.
export function webCoverage(u,v,spacing=58,half=5) {
  const line = s => Math.abs(((s/spacing)%1+1)%1-.5)*spacing/Math.SQRT2
  return ss(half+3.5,half-3.5,Math.min(line(u+v),line(u-v)))
}

// The painter for one set: (part, kind, colour, pos) to [colour, kind] or
// null to keep the vertex as cut. `pos` is [x,y,z] millimetres in bind
// space, or null where the caller has no positions. A suit recolours by
// region rather than by the colour families above: torso, arms, sides,
// legs, gloves and boots, the jacket's ink seams in the web colour, and
// (with positions) webbing and spiders over the torso. The torso panel
// leaves the PRINT group for JACKET (or METAL), so the back print's bird
// is not sampled over a suit or over a jacket's back logo; the drape and
// wind in the shaders treat JACKET as they treated PRINT. Dusk, the set
// as first cut, still paints: its colours stay, its back gains the logo.
function paintFor(set) {
  if (!set) return null
  const shifters = new Map(), toned = new Map()
  const tone = (from,to,colour,lens) => {
    const key = from+'/'+to+(lens?'/f':'')
    let move = shifters.get(key)
    if (!move) shifters.set(key,move = shift(from,to,lens))
    // Colours repeat across the figure; with positions dress() cannot
    // memoise whole vertices, so memoise the shift itself.
    const at = key+'/'+colour.map(v=>Math.round(v*255)).join()
    let out = toned.get(at)
    if (!out) toned.set(at,out = move(colour))
    return out
  }
  const S = set.suit
  if (!S) {
    const moves = {}
    for (const slot of slots) moves[slot] = set[slot] === dusk[slot] ? null : shift(dusk[slot],set[slot])
    const hood = set.lining === dusk.lining ? null : shift(dusk.lining,set.lining,filter)
    const shifted = new Map()
    const apply = (move,colour) => {
      const at = colour.map(v=>Math.round(v*255)).join()
      let out = shifted.get(move)?.get(at)
      if (!out) {
        if (!shifted.has(move)) shifted.set(move,new Map())
        shifted.get(move).set(at,out = move(colour))
      }
      return out
    }
    const logo = jacketLogo(set)
    return (part,kind,colour,pos) => {
      // The raised hood (spidermiles.js) is cut with no part: its shell
      // follows the jacket, its rim the lining.
      if (part === NONE && (kind === JACKET || kind === HOOD)) {
        const move = kind === HOOD ? hood : moves.jacket
        return move ? [apply(move,colour),kind] : null
      }
      const slot = garment(part,kind,colour)
      const move = slot ? (slot === 'lining' && kind === HOOD ? hood : moves[slot]) : null
      // The torso panel always repaints: it leaves PRINT so the bird is
      // not sampled, and its back vertices take the logo. Without
      // positions only the group changes; the logo waits for them.
      if (!move && kind !== PRINT) return null
      let out = move ? apply(move,colour) : colour
      let group = kind
      if (kind === PRINT) {
        group = JACKET
        if (pos && pos[2] < -35)
          out = mixRgb(out,split(logo.colour),logo.coverage(pos[0],pos[1]))
      }
      return [out,group]
    }
  }
  const torso = set.jacket, legs = set.trousers, boots = set.shoes
  const seam = S.web ?? 0x23232c
  const shell = S.baked ? BAKEDARM :
    S.material === 'metal' ? SUITMETAL :
    S.material === 'gloss' ? SUITGLOSS : SUIT
  const baked = !!S.baked
  const torsoKind = baked ? BAKEDTORSO :
    S.material === 'metal' ? EMBLEMGOLD :
    S.material === 'gloss' ? ((S.scale??0)>1.6?EMBLEMBLACK:EMBLEMWHITE) :
    S.trim === 'pink' ? EMBLEMPINK :
    S.webStyle === 'spray' ? EMBLEMRED :
    S.webStyle === 'bold' ? EMBLEMBOLD : EMBLEMDARK
  return (part,kind,colour,pos) => {
    // No jacket over a suit: its trim and the knit beneath it go, and
    // so does a raised hood (cut with no part, in the jacket's groups).
    if (part === TRIM || part === UNDER) return [colour,GONE]
    // The mask is always on. A face already near-black is Spidermiles'
    // own mask and keeps its painted portrait; every other face takes
    // the suit's mask colour and trim, lenses painted in the shader.
    if (kind === FACE) {
      const luma = .2126*colour[0]+.7152*colour[1]+.0722*colour[2]
      return luma < .08 ? null : [split(S.mask ?? torso),baked ? BAKEDMASK : maskKind(S.trim)]
    }
    if (part === SHOE)
      return [kind === RIB ? tone(dusk.trousers,legs,colour) : tone(0x9a6a58,boots,colour),
        baked ? (kind === RIB ? BAKEDLEG : BAKEDBOOT) : kind]
    if (part === CUFF)
      return [kind === INK || kind === STROKE ? split(seam) : tone(dusk.trousers,legs,colour),
        baked ? BAKEDLEG : S.legWeb?(S.trim==='pink'?SUITLEGPINK:SUITLEGWEB):SUITLEG]
    if (kind === DENIM) return [tone(0x312e54,legs,colour),
      baked ? BAKEDLEG : S.legWeb?(S.trim==='pink'?SUITLEGPINK:SUITLEGWEB):SUITLEG]
    // Gloves, not hands: no nails or skin shading on a suit.
    if (kind === HAND) return [tone(0xb95841,S.gloves,colour),baked ? BAKEDGLOVE : GLOVE]
    if (kind === PRINT) {
      let out = tone(dusk.jacket,torso,colour)
      if (pos) {
        const [x,y,z] = pos
        const side = ss(115,150,Math.abs(x))*ss(1360,1270,y)
        out = mixRgb(out,tone(dusk.jacket,S.side,colour),side)
        const hem = ss(1005,965,y)
        out = mixRgb(out,tone(dusk.jacket,legs,colour),hem)
        // Webbing and spiders are drawn crisply per-fragment in
        // layers.js (suitDetail), not per-vertex here.
      }
      return [out,torsoKind]
    }
    if (part === COAT) {
      // The collar is the suit's neck seal; the sleeves are its arms.
      // Anything else cut as coat (a folded hood, seams, the slider in
      // geometry from before the TRIM part) is jacket and goes.
      if (kind === RIB) return [tone(dusk.jacket,torso,colour),shell]
      if (kind === JACKET) {
        const [,C,h] = lch(colour)
        if (warm(C,h)) return [split(S.emblem),shell]
        const onTorso = pos && Math.abs(pos[0]) < 205 && pos[1] > 830
        let out = tone(dusk.jacket,onTorso ? torso : S.arms,colour)
        return [out,shell]
      }
      return [colour,GONE]
    }
    if (part === NONE) {
      if (kind === JACKET || kind === HOOD)
        return S.hooded ? [split(kind === HOOD ? (S.hoodLining ?? S.hood) : S.hood),kind]
          : [colour,GONE]
      // Hair, headwear, headphones and rings come off under the mask.
      if (kind === COIL || kind === LEATHER || kind === INK || kind === METAL)
        return [colour,GONE]
      if (kind === CLOTH) {
        // Spidermiles' mask shell stays, black with its red seams; a
        // beanie or headband (coloured cloth) goes. The shell is the
        // near-neutral near-black, its seams a deep red.
        const [r,g,b] = colour
        const shellCloth = Math.max(r,g,b) < .2 && Math.max(r,g,b)-Math.min(r,g,b) < .05
        const seamCloth = r > .6 && g < .2 && b < .3
        if ((shellCloth || seamCloth) && (!pos || pos[1] > 1300)) return null
        return [colour,GONE]
      }
    }
    return null
  }
}

// A function from a painted colour, its part and its paint group to the
// colour the given set paints it, or null where it stays as cut. Without
// positions, so a suit's emblems and torso webbing are not in it.
export function tailoring(set) {
  const paint = paintFor(set)
  if (!paint) return () => null
  return (part,kind,colour) => paint(part,kind,colour,null)?.[0] ?? null
}

// Repaint the figure's colour channel from the colours as cut. Four floats
// a vertex: red, green, blue and the paint group. Runs once per change.
// `positions`, where the caller has it, is the geometry's position array
// (or the attribute) in metres; it places a suit's webbing and spiders
// and a jacket's back logo. The paint group may change (PRINT to JACKET
// or METAL, above); the source is never written, so changing back
// restores it -- Dusk included, whose back logo is the one change it makes.
export function dress(target,source,parts,set,positions=null) {
  if (!set) {
    target.set(source)
    return target
  }
  const paint = paintFor(set)
  const at = positions?.array ?? positions
  const memo = at ? null : new Map()
  for (let i = 0, n = parts.length; i < n; i++) {
    const o = 4*i
    const r = Math.round(source[o]*255), g = Math.round(source[o+1]*255), b = Math.round(source[o+2]*255)
    const kind = Math.round(source[o+3])
    let c
    if (memo) {
      const key = parts[i]*2**28+kind*2**24+(r<<16|g<<8|b)
      c = memo.get(key)
      if (c === undefined) memo.set(key,c = paint(parts[i],kind,[r/255,g/255,b/255],null))
    } else {
      const pos = [at[3*i]*1000,at[3*i+1]*1000,at[3*i+2]*1000]
      c = paint(parts[i],kind,[r/255,g/255,b/255],pos)
    }
    if (c) {
      target[o] = c[0][0]; target[o+1] = c[0][1]; target[o+2] = c[0][2]
      target[o+3] = c[1]
    } else {
      target[o] = source[o]; target[o+1] = source[o+1]; target[o+2] = source[o+2]
      target[o+3] = source[o+3]
    }
  }
  return target
}

// Recolour the denim's painted canvas: its blues follow the trousers. For
// a suit the canvas is the legs themselves: the suit colour shaded by the
// cloth's own light and dark, webbing over it where the suit has it, and
// an outer stripe. The webbing is periodic every 64 pixels both ways, so
// the banded dyeing in denim.js (a band of rows at a time, its offset
// unknown here) paints the same web as the whole canvas at once.
export function restain(pixels,set) {
  if (!set) return pixels
  if (set.suit) {
    const S = set.suit, base = split(set.trousers)
    const key = .2126*(dusk.trousers>>16)/255+.7152*(dusk.trousers>>8&255)/255+.0722*(dusk.trousers&255)/255
    const tile = new Float32Array(64*64)
    if (S.legWeb && S.web !== null)
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++)
        tile[y*64+x] = webCoverage(x,y,64,4.5)*.92
    const web = S.web !== null ? split(S.web) : null
    const stripe = S.stripe !== null ? split(S.stripe) : null
    for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
      const x = p%1024, y = (p/1024)|0
      const luma = (.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255
      const shade = Math.min(1.7,Math.max(.3,luma/key))
      let r = base[0]*shade, g = base[1]*shade, b = base[2]*shade
      const cov = tile[(y%64)*64+x%64]
      if (cov) { r += (web[0]-r)*cov; g += (web[1]-g)*cov; b += (web[2]-b)*cov }
      if (stripe) {
        const local = x%512
        if ((local > 14 && local < 34) || (local > 478 && local < 498)) {
          r += (stripe[0]-r)*.9; g += (stripe[1]-g)*.9; b += (stripe[2]-b)*.9
        }
      }
      pixels[i] = Math.round(Math.min(1,r)*255)
      pixels[i+1] = Math.round(Math.min(1,g)*255)
      pixels[i+2] = Math.round(Math.min(1,b)*255)
    }
    return pixels
  }
  if (set.trousers === dusk.trousers) return pixels
  const move = shift(dusk.trousers,set.trousers)
  const memo = new Map()
  for (let i = 0; i < pixels.length; i += 4) {
    const key = pixels[i]<<16|pixels[i+1]<<8|pixels[i+2]
    let c = memo.get(key)
    if (c === undefined) {
      const colour = [pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255]
      memo.set(key,c = garment(CUFF,0,colour) ? move(colour).map(v=>Math.round(v*255)) : null)
    }
    if (c) { pixels[i] = c[0]; pixels[i+1] = c[1]; pixels[i+2] = c[2] }
  }
  return pixels
}
