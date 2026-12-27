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
// Animation source: 'hybrid' (best-per-move mix) is the default and
// what Dev Mode off forces. The Dev-only Anim lab comparison can
// instead pick Mixamo clips alone, the SupaVoxel/Mesh2Motion CC0
// clips (player + NPCs), or Mixamo clips with Stride-style shaping
// (player/stride-settings.js).
export const ANIM_LABS = ['hybrid','mixamo','supavoxel','stride']
// First-person camera implementations, side by side for Nathan to
// judge. All three draw the actual rigged character body (model,
// skeleton, equipped suit) with only the head hidden -- Nathan
// rejected primitive viewmodel limbs 2026-12-26. They differ only
// in field/roll/eye placement: A Body (eye at the rig's eyes),
// B VR wide (+14 field, stronger head motion), C Bodycam (eye
// lowered toward the chest, stronger roll). Old saved
// 'viewmodel'/'hybrid' values fall back to A.
export const FP_CAMS = ['body','vr','bodycam']
export const FP_FOV = {min:60,max:100}
export const FP_SENSITIVITY = {min:.4,max:2}
const defaults = {health:true, weather:'auto', sky:'cycle', traffic:'full', people:'full', style:'real', hood:'down',
  view:'third', fpFov:75, fpSensitivity:1, fpBob:true, fpMotionBlur:true, fpCameraFlip:true, devMode:false, devStats:false, animLab:'hybrid', expressiveLenses:false, fpCam:'body',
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
  if (typeof value.expressiveLenses === 'boolean') out.expressiveLenses = value.expressiveLenses
  if (ANIM_LABS.includes(value.animLab)) out.animLab = value.animLab
  if (FP_CAMS.includes(value.fpCam)) out.fpCam = value.fpCam
  if (typeof value.reducedShake === 'boolean') out.reducedShake = value.reducedShake
  if (typeof value.combatTutorial === 'boolean') out.combatTutorial = value.combatTutorial
  return out
}

export function createExpansionSettings(store) {
  let values = {...defaults}
  // The OS reduced-motion preference seeds the comfort switches --
  // reduced shake on, head bob, motion blur and camera flips off --
  // until the player sets each one here. A save from before a switch
  // existed has no value for it, so it is seeded the same way; a
  // saved boolean is the player's own choice and is never overridden.
  // No save, an unreadable one and a corrupt one all seed alike: the
  // seeding must not sit inside the parse's try, or a damaged record
  // silently loses the comfort defaults with everything else.
  let calm = false
  try {
    calm = typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch { /* no preference to read */ }
  let parsed = null
  try {
    const raw = store ? store.getItem(key) : globalThis.localStorage?.getItem(key)
    if (raw) parsed = JSON.parse(raw)
  } catch { /* defaults, seeded below */ }
  values = valid(parsed)
  if (calm) {
    const held = parsed && typeof parsed === 'object' ? parsed : {}
    if (typeof held.reducedShake !== 'boolean') values.reducedShake = true
    if (typeof held.fpBob !== 'boolean') values.fpBob = false
    if (typeof held.fpMotionBlur !== 'boolean') values.fpMotionBlur = false
    if (typeof held.fpCameraFlip !== 'boolean') values.fpCameraFlip = false
  }
  const save = () => {
    try {
      const raw = JSON.stringify(values)
      if (store) store.setItem(key,raw)
      else globalThis.localStorage?.setItem(key,raw)
    } catch { /* this page only */ }
  }
  const lists = {weather:WEATHERS, sky:SKIES, traffic:DENSITIES, people:DENSITIES, style:STYLES, hood:HOODS, view:VIEWS, animLab:ANIM_LABS, fpCam:FP_CAMS}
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
    get expressiveLenses(){ return values.expressiveLenses },
    get fpCam(){ return values.fpCam },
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
    toggleExpressiveLenses() { return this.set('expressiveLenses',!values.expressiveLenses) },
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
