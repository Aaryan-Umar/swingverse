// Expansion settings, kept in this browser like the other switches.
// Defaults are Nathan's answers: health on, dynamic weather, a 15-minute
// day/night cycle starting at sunset, realistic style, full densities.
export const WEATHERS = ['auto','clear','rain','storm','fog','snow','wind']
export const SKIES = ['cycle','day','sunset','night']
export const DENSITIES = ['full','medium','low','off']
export const STYLES = ['real','comic']
// Spidermiles' hood, up over the mask or down behind the neck. Read when
// his figure is cut (people/spidermiles.js), so a change needs a re-cut.
export const HOODS = ['down','up']

const defaults = {health:true, weather:'auto', sky:'cycle', traffic:'full', people:'full', style:'real', hood:'down'}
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
  return out
}

export function createExpansionSettings(store) {
  let values = {...defaults}
  try {
    const raw = store ? store.getItem(key) : globalThis.localStorage?.getItem(key)
    if (raw) values = valid(JSON.parse(raw))
  } catch { /* defaults */ }
  const save = () => {
    try {
      const raw = JSON.stringify(values)
      if (store) store.setItem(key,raw)
      else globalThis.localStorage?.setItem(key,raw)
    } catch { /* this page only */ }
  }
  const lists = {weather:WEATHERS, sky:SKIES, traffic:DENSITIES, people:DENSITIES, style:STYLES, hood:HOODS}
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
    set(name,value) {
      values = valid({...values,[name]:value})
      save()
      return values[name]
    },
    toggleHealth() { return this.set('health',!values.health) },
    toggleHood() { return this.set('hood',values.hood === 'up' ? 'down' : 'up') },
    cycle(name) {
      const list = lists[name]
      if (!list) return values[name]
      return this.set(name,list[(list.indexOf(values[name])+1)%list.length])
    }
  }
}

export const expansionSettings = createExpansionSettings()
export const densityScale = name => ({full:1,medium:.6,low:.3,off:0}[name] ?? 1)
