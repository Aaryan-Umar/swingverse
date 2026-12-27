// Progression: XP, levels, gadget upgrades, suit-unlock hooks,
// collectibles (backpacks), photo spots and the district crime
// tracker. Neutral module (like map-places.js): the expansion runs
// it in the world, the closet reads its suit unlocks, and both maps
// read its tracker — none of them import each other through it.
//
// XP comes from stopping crimes (more for bigger crimes and higher
// style ranks), finding backpacks, taking district photos and
// completing a district's set. Levels pay out gadget upgrades and
// outfit unlocks. Everything persists in one localStorage key;
// nothing here can reveal a Dev-only suit: progression unlocks are
// their own keys ('lvl4', 'lvl9'), and Dev Mode neither grants nor
// is granted by them.

export const PROGRESSION_KEY = 'swing-progression'
export const MAX_LEVEL = 20

// Total XP to *reach* a level. Level 2 after roughly one good crime,
// level 20 is a long-term goal (~6,700 XP).
export const xpForLevel = level =>
  level <= 1 ? 0 : Math.round(60*Math.pow(Math.min(level,MAX_LEVEL)-1,1.6))
export function levelForXp(xp) {
  let level = 1
  while (level < MAX_LEVEL && xp >= xpForLevel(level+1)) level++
  return level
}
export const levelProgress = xp => {
  const level = levelForXp(xp)
  if (level >= MAX_LEVEL) return {level,into:0,need:0,fraction:1}
  const into = xp-xpForLevel(level), need = xpForLevel(level+1)-xpForLevel(level)
  return {level,into,need,fraction:need ? into/need : 1}
}
export const LEVEL_TITLES = [[1,'Friendly Neighbourhood'],[3,'Street-Level Hero'],
  [5,'Web-Slinger'],[8,'District Guardian'],[11,'City Defender'],
  [14,'Spectacular'],[17,'Amazing'],[20,'Legend of the City']]
export const titleForLevel = level => {
  let title = LEVEL_TITLES[0][1]
  for (const [at,name] of LEVEL_TITLES) if (level >= at) title = name
  return title
}

// What stopping a crime pays, before the style bonus. Keys match
// combat.js CRIMES; an unknown type pays the mugging rate.
// Witness protection (the defend objective) pays between robbery
// and arms deal: robbery's hostile count, but it can be failed.
export const CRIME_XP = {mugging:40,robbery:65,witness:75,armsDeal:90,hideout:130}
export const STYLE_XP = {D:0,C:10,B:25,A:45,S:75,SS:110,SSS:160}
export const BACKPACK_XP = 30
export const PHOTO_XP = 50
export const DISTRICT_COMPLETE_XP = 100
export const DISTRICT_DEBUT_XP = 15
export const crimeXp = (type,styleRank='D',debut=false) =>
  (CRIME_XP[type] ?? CRIME_XP.mugging)+(STYLE_XP[styleRank] ?? 0)+
  (debut ? DISTRICT_DEBUT_XP : 0)

// Gadget upgrades by level, applied over combat.js GADGETS. Each row
// is the whole truth at that level for the field it names.
export const GADGET_UPGRADES = [
  {level:2, gadget:'impact', field:'regen', value:6.5,
    label:'Impact Web recharges faster'},
  {level:3, gadget:'impact', field:'max', value:4,
    label:'Impact Web +1 charge'},
  {level:5, gadget:'trip', field:'max', value:3,
    label:'Trip Web +1 charge'},
  {level:7, gadget:'impact', field:'radius', value:5.6,
    label:'Impact Web bursts wider'},
  {level:9, gadget:'trip', field:'radius', value:3.2,
    label:'Trip Web lines catch wider'},
  {level:11, gadget:'impact', field:'regen', value:5,
    label:'Impact Web recharges faster still'},
  {level:13, gadget:'trip', field:'regen', value:8,
    label:'Trip Web recharges faster'},
  {level:15, gadget:'impact', field:'max', value:5,
    label:'Impact Web +1 charge (5 total)'},
  {level:18, gadget:'trip', field:'max', value:4,
    label:'Trip Web +1 charge (4 total)'},
]
// Outfit unlock hooks: wardrobe sets declare unlock:'lvl4' etc. and
// the closet opens them when the level is reached. Future suits use
// the same hook; Dev-only sets never do.
export const SUIT_UNLOCKS = [
  {level:4, key:'lvl4', outfit:'night-patrol', label:'Night Patrol outfit'},
  {level:9, key:'lvl9', outfit:'crimson-web', label:'Crimson Web outfit'},
]
export const unlockKeysForLevel = level =>
  SUIT_UNLOCKS.filter(u => level >= u.level).map(u => u.key)
// The next thing a level will pay out, for HUD/map "next unlock".
export function nextUnlock(level) {
  const rows = [
    ...GADGET_UPGRADES.map(u => ({level:u.level,label:u.label})),
    ...SUIT_UNLOCKS.map(u => ({level:u.level,label:u.label})),
  ].filter(u => u.level > level).sort((a,b) => a.level-b.level)
  return rows[0] ?? null
}
export const unlocksBetween = (from,to) => [
  ...GADGET_UPGRADES.filter(u => u.level > from && u.level <= to)
    .map(u => ({level:u.level,label:u.label,kind:'gadget'})),
  ...SUIT_UNLOCKS.filter(u => u.level > from && u.level <= to)
    .map(u => ({level:u.level,label:u.label,kind:'outfit',outfit:u.outfit})),
].sort((a,b) => a.level-b.level)

// Districts: the named areas each city's big map already publishes
// (game/routes/places/*.js — a test keeps these anchors in step).
// A point belongs to its nearest district anchor.
export const DISTRICTS = {
  sunset: [
    {id:'downtown', name:'Downtown', x:150, z:150},
    {id:'west-side', name:'West Side', x:463, z:220},
    {id:'waterfront', name:'Waterfront', x:-350, z:-88},
    {id:'heights', name:'The Heights', x:-275, z:1441},
    {id:'mills', name:'The Mills', x:-726, z:1441},
    {id:'far-bank', name:'The Far Bank', x:12, z:-979},
  ],
  manhattan: [
    {id:'financial', name:'Financial District', x:-4932, z:479},
    {id:'tribeca', name:'Tribeca', x:-4061, z:35},
    {id:'chinatown', name:'Chinatown', x:-3635, z:920},
    {id:'soho', name:'SoHo', x:-3070, z:221},
    {id:'les', name:'Lower East Side', x:-3263, z:1776},
    {id:'village', name:'Greenwich Village', x:-2138, z:-458},
    {id:'east-village', name:'East Village', x:-2084, z:1269},
    {id:'chelsea', name:'Chelsea', x:-831, z:-1055},
    {id:'gramercy', name:'Gramercy', x:-1083, z:715},
    {id:'murray-hill', name:'Murray Hill', x:355, z:769},
    {id:'midtown', name:'Midtown', x:696, z:-221},
    {id:'uws', name:'Upper West Side', x:4167, z:-1311},
    {id:'ues', name:'Upper East Side', x:3633, z:798},
    {id:'harlem', name:'Harlem', x:7738, z:-500},
    {id:'washington-heights', name:'Washington Heights', x:10952, z:-1596},
    {id:'inwood', name:'Inwood', x:14222, z:-1652},
  ],
}
export const districtsFor = city => DISTRICTS[city] ?? DISTRICTS.sunset
export function districtAt(city,x,z) {
  let best = null, bestDist = Infinity
  for (const d of districtsFor(city)) {
    const dist = Math.hypot(d.x-x,d.z-z)
    if (dist < bestDist) { bestDist = dist; best = d }
  }
  return best
}

// Collectibles per district: backpacks to find (stuck on rooftops,
// PS-style) and one photo spot to stand in. Positions are seeded
// offsets from the district anchor; the expansion snaps them onto a
// real roof when the city is built, so the seed only has to be
// stable, not exact.
const hash = text => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i); h = Math.imul(h,16777619)
  }
  return (h >>> 0)/4294967296
}
export function collectiblesFor(city) {
  const per = city === 'manhattan' ? 2 : 3
  const spread = city === 'manhattan' ? [220,620] : [70,260]
  const out = []
  const minGap = city === 'manhattan' ? 320 : 110
  for (const d of districtsFor(city)) {
    const placed = []
    for (let i = 0; i < per; i++) {
      const id = `${city}:${d.id}:backpack-${i+1}`
      let angle = hash(id)*Math.PI*2
      const dist = spread[0]+hash(id+'r')*(spread[1]-spread[0])
      // Keep a district's backpacks spread out: rotate by the golden
      // angle until clear of the ones already placed (deterministic).
      let x = d.x+Math.sin(angle)*dist, z = d.z+Math.cos(angle)*dist
      for (let tries = 0; tries < 24 &&
          placed.some(q => Math.hypot(q.x-x,q.z-z) < minGap); tries++) {
        angle += 2.39996
        x = d.x+Math.sin(angle)*dist; z = d.z+Math.cos(angle)*dist
      }
      placed.push({x,z})
      out.push({id,kind:'backpack',city,district:d.id,
        name:`Backpack ${i+1} · ${d.name}`,x,z})
    }
    const id = `${city}:${d.id}:photo`
    const angle = hash(id)*Math.PI*2
    const dist = (city === 'manhattan' ? 120 : 45)+hash(id+'r')*90
    out.push({id,kind:'photo',city,district:d.id,
      name:`Photo spot · ${d.name}`,
      x:d.x+Math.sin(angle)*dist, z:d.z+Math.cos(angle)*dist})
  }
  return out
}

// ---- the saved record -------------------------------------------------
const empty = () => ({xp:0,crimes:{},crimeTypes:{},collected:[],photos:[],
  districtsDone:[]})
const cleanCounts = value => {
  const out = {}
  if (value && typeof value === 'object')
    for (const [k,v] of Object.entries(value))
      if (typeof k === 'string' && Number.isFinite(v) && v > 0)
        out[k] = Math.min(99999,Math.floor(v))
  return out
}
const cleanIds = value => Array.isArray(value)
  ? [...new Set(value.filter(v => typeof v === 'string' && v.length < 80))]
  : []
export function parseProgression(text) {
  let value
  try { value = JSON.parse(text) } catch { value = null }
  if (!value || typeof value !== 'object') return empty()
  return {
    xp: Number.isFinite(value.xp) ? Math.max(0,Math.min(999999,Math.floor(value.xp))) : 0,
    crimes: cleanCounts(value.crimes),
    crimeTypes: cleanCounts(value.crimeTypes),
    collected: cleanIds(value.collected),
    photos: cleanIds(value.photos),
    districtsDone: cleanIds(value.districtsDone),
  }
}

const browserStore = {
  getItem(key) { try { return globalThis.localStorage?.getItem(key) ?? null } catch { return null } },
  setItem(key,value) { try { globalThis.localStorage?.setItem(key,value) } catch { /* this page only */ } },
}

// The live progression for one city. Awards return what changed so
// callers can toast it: {xp,total,level,levelUps:[levels],unlocks}.
export function createProgression({city='sunset',store=browserStore}={}) {
  let state
  try { state = parseProgression(store.getItem(PROGRESSION_KEY)) }
  catch { state = empty() }
  const save = () => {
    try { store.setItem(PROGRESSION_KEY,JSON.stringify(state)) } catch { /* page only */ }
  }
  const level = () => levelForXp(state.xp)
  function award(amount) {
    const from = level()
    state.xp += Math.max(0,Math.round(amount))
    const to = level()
    save()
    return {xp:Math.round(amount),total:state.xp,level:to,
      levelUps:Array.from({length:to-from},(_,i) => from+i+1),
      unlocks:unlocksBetween(from,to)}
  }
  const districtKey = id => `${city}:${id}`
  let gadgetCache = null
  // Is every backpack + photo in this district found?
  function districtSetComplete(districtId) {
    const items = collectiblesFor(city).filter(c => c.district === districtId)
    return items.every(c => c.kind === 'photo'
      ? state.photos.includes(c.id) : state.collected.includes(c.id))
  }
  function maybeDistrictComplete(districtId) {
    const key = districtKey(districtId)
    if (state.districtsDone.includes(key) || !districtSetComplete(districtId))
      return null
    state.districtsDone.push(key)
    return award(DISTRICT_COMPLETE_XP)
  }
  return {
    get city() { return city },
    get xp() { return state.xp },
    get level() { return level() },
    get title() { return titleForLevel(level()) },
    get progress() { return levelProgress(state.xp) },
    get nextUnlock() { return nextUnlock(level()) },
    get unlockKeys() { return unlockKeysForLevel(level()) },
    get state() { return JSON.parse(JSON.stringify(state)) },
    // Gadget stats at this level, over the caller's base table.
    // Cached by level: combat asks every tick.
    gadgetStats(base) {
      const at = level()
      if (gadgetCache && gadgetCache.level === at && gadgetCache.base === base)
        return gadgetCache.stats
      const out = {}
      for (const [key,stats] of Object.entries(base)) out[key] = {...stats}
      for (const u of GADGET_UPGRADES)
        if (at >= u.level && out[u.gadget]) out[u.gadget][u.field] = u.value
      gadgetCache = {level:at,base,stats:out}
      return out
    },
    crimesIn(districtId) { return state.crimes[districtKey(districtId)] ?? 0 },
    get totalCrimes() {
      return Object.entries(state.crimes)
        .filter(([k]) => k.startsWith(city+':'))
        .reduce((n,[,v]) => n+v,0)
    },
    isCollected(id) { return state.collected.includes(id) },
    isPhotoDone(id) { return state.photos.includes(id) },
    // A crime stopped at (x,z) with this style rank. District is
    // wherever it happened, so the tracker follows the player.
    crimeStopped({type='mugging',styleRank='D',x=0,z=0}={}) {
      const district = districtAt(city,x,z)
      const key = districtKey(district.id)
      const debut = !state.crimes[key]
      state.crimes[key] = (state.crimes[key] ?? 0)+1
      state.crimeTypes[type] = (state.crimeTypes[type] ?? 0)+1
      const result = award(crimeXp(type,styleRank,debut))
      return {...result,district,debut,
        districtCrimes:state.crimes[key]}
    },
    collect(item) {
      if (!item || state.collected.includes(item.id)) return null
      state.collected.push(item.id)
      const result = award(BACKPACK_XP)
      const bonus = maybeDistrictComplete(item.district)
      return {...result,bonus,district:districtsFor(city)
        .find(d => d.id === item.district) ?? null}
    },
    photo(item) {
      if (!item || state.photos.includes(item.id)) return null
      state.photos.push(item.id)
      const result = award(PHOTO_XP)
      const bonus = maybeDistrictComplete(item.district)
      return {...result,bonus,district:districtsFor(city)
        .find(d => d.id === item.district) ?? null}
    },
    // One row per district for the map tracker / HUD banner.
    tracker() {
      const items = collectiblesFor(city)
      return districtsFor(city).map(d => {
        const packs = items.filter(c => c.district === d.id && c.kind === 'backpack')
        const photo = items.find(c => c.district === d.id && c.kind === 'photo')
        const found = packs.filter(c => state.collected.includes(c.id)).length
        const photoDone = !!photo && state.photos.includes(photo.id)
        return {id:d.id,name:d.name,x:d.x,z:d.z,
          crimes:this.crimesIn(d.id),
          backpacks:found,backpacksTotal:packs.length,
          photo:photoDone,
          complete:found === packs.length && photoDone}
      })
    },
    // Test/dev seeding only; not wired to any player control.
    _setXp(xp) { state.xp = Math.max(0,Math.floor(xp)); save() },
  }
}

// Suit-unlock keys this browser has earned, for the closet. Reads the
// saved record fresh so a level gained mid-session opens the outfit
// next time the customizer lists it.
export function progressionUnlockKeys(store=browserStore) {
  try {
    const state = parseProgression(store.getItem(PROGRESSION_KEY))
    return new Set(unlockKeysForLevel(levelForXp(state.xp)))
  } catch { return new Set() }
}
