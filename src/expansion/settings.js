// Expansion settings, kept in this browser like the other switches.
// Defaults are Nathan's answers: health on, dynamic weather, a 15-minute
// day/night cycle starting at sunset, realistic style, full densities.
export const WEATHERS = ['auto','clear','rain','storm','fog','snow','wind']
export const SKIES = ['cycle','day','sunset','night']
export const DENSITIES = ['full','medium','low','off']
export const STYLES = ['real','comic']
// Spidermiles' hood, up over the mask or down behind the neck. The
// shell is always cut and shown/hidden live (player/hood.js), so a
// change applies at once with no reload.
export const HOODS = ['down','up']
// The view: the third-person boom, or first person from the eyes (V, the
// pause menu's View switch, game/first-person.js). Its field of view,
// look sensitivity and head bob are first person's own, kept here too.
export const VIEWS = ['third','first']
// Dev-only animation comparison: current Mixamo clips, the SupaVoxel/
// Mesh2Motion CC0 clips (player + NPCs), and Mixamo clips with
// Stride-style shaping (player/stride-settings.js).
export const ANIM_LABS = ['mixamo','supavoxel','stride']
export const FP_FOV = {min:60,max:100}
export const FP_SENSITIVITY = {min:.4,max:2}
const defaults = {health:true, weather:'auto', sky:'cycle', traffic:'full', people:'full', style:'real', hood:'down',
  view:'third', fpFov:75, fpSensitivity:1, fpBob:true, fpMotionBlur:true, fpCameraFlip:true, devMode:false, devStats:false, animLab:'mixamo',
  // Accessibility: reduced combat camera shake (seeded from the OS
  // preference on first run, below) and whether the first-crime
  // combat tutorial has been seen.
  reducedShake:false, combatTutorial:false}
const key = 'swing-expansion'

function valid(value) {
  const out = {...defaults}
  if (!value || typeof value !== 'object') return out
  if (typeof value.health === 'boolean') out.health = value.health
  if (WEATHERS.includes(value.weather)) out.weather = value.weather
  if (SKIES.includes(value.sky)) out.sky = value.sky
  if (DENSITIES.includes(value.traffic)) out.traffic = value.traffic
  if (DENSITIES.includes(value.people)) out.people = value.people
  if (STYLES.includes(value.style)) out.style = value.style
  if (HOODS.includes(value.hood)) out.hood = value.hood
  if (VIEWS.includes(value.view)) out.view = value.view
  if (Number.isFinite(value.fpFov)) out.fpFov = Math.round(Math.min(FP_FOV.max,Math.max(FP_FOV.min,value.fpFov)))
  if (Number.isFinite(value.fpSensitivity))
    out.fpSensitivity = Math.round(Math.min(FP_SENSITIVITY.max,Math.max(FP_SENSITIVITY.min,value.fpSensitivity))/.05)*.05
  if (typeof value.fpBob === 'boolean') out.fpBob = value.fpBob
  if (typeof value.fpMotionBlur === 'boolean') out.fpMotionBlur = value.fpMotionBlur
  if (typeof value.fpCameraFlip === 'boolean') out.fpCameraFlip = value.fpCameraFlip
  if (typeof value.devMode === 'boolean') out.devMode = value.devMode
  if (typeof value.devStats === 'boolean') out.devStats = value.devStats
  if (ANIM_LABS.includes(value.animLab)) out.animLab = value.animLab
  if (typeof value.reducedShake === 'boolean') out.reducedShake = value.reducedShake
  if (typeof value.combatTutorial === 'boolean') out.combatTutorial = value.combatTutorial
  return out
}

export function createExpansionSettings(store) {
  let values = {...defaults}
  try {
    const raw = store ? store.getItem(key) : globalThis.localStorage?.getItem(key)
    if (raw) values = valid(JSON.parse(raw))
    else if (typeof matchMedia === 'function' &&
        matchMedia('(prefers-reduced-motion: reduce)').matches)
      values = {...defaults, reducedShake:true, fpMotionBlur:false, fpCameraFlip:false}
  } catch { /* defaults */ }
  const save = () => {
    try {
      const raw = JSON.stringify(values)
      if (store) store.setItem(key,raw)
      else globalThis.localStorage?.setItem(key,raw)
    } catch { /* this page only */ }
  }
  const lists = {weather:WEATHERS, sky:SKIES, traffic:DENSITIES, people:DENSITIES, style:STYLES, hood:HOODS, view:VIEWS, animLab:ANIM_LABS}
  return {
    get values(){ return values },
    get health(){ return values.health },
    get weather(){ return values.weather },
    get sky(){ return values.sky },
    get traffic(){ return values.traffic },
    get people(){ return values.people },
    get style(){ return values.style },
    get hood(){ return values.hood },
    get hoodUp(){ return values.hood === 'up' },
    get view(){ return values.view },
    get firstPerson(){ return values.view === 'first' },
    get fpFov(){ return values.fpFov },
    get fpSensitivity(){ return values.fpSensitivity },
    get fpBob(){ return values.fpBob },
    get fpMotionBlur(){ return values.fpMotionBlur },
    get fpCameraFlip(){ return values.fpCameraFlip },
    get devMode(){ return values.devMode },
    get devStats(){ return values.devStats },
    get animLab(){ return values.animLab },
    get reducedShake(){ return values.reducedShake },
    get combatTutorial(){ return values.combatTutorial },
    set(name,value) {
      values = valid({...values,[name]:value})
      save()
      return values[name]
    },
    toggleHealth() { return this.set('health',!values.health) },
    toggleHood() { return this.set('hood',values.hood === 'up' ? 'down' : 'up') },
    toggleView() { return this.set('view',values.view === 'first' ? 'third' : 'first') },
    toggleFpBob() { return this.set('fpBob',!values.fpBob) },
    toggleFpMotionBlur() { return this.set('fpMotionBlur',!values.fpMotionBlur) },
    toggleFpCameraFlip() { return this.set('fpCameraFlip',!values.fpCameraFlip) },
    toggleDevMode() { return this.set('devMode',!values.devMode) },
    toggleDevStats() { return this.set('devStats',!values.devStats) },
    toggleReducedShake() { return this.set('reducedShake',!values.reducedShake) },
    cycle(name) {
      const list = lists[name]
      if (!list) return values[name]
      return this.set(name,list[(list.indexOf(values[name])+1)%list.length])
    }
  }
}

export const expansionSettings = createExpansionSettings()
export const densityScale = name => ({full:1,medium:.6,low:.3,off:0}[name] ?? 1)
