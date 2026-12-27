import {perf} from './perf.js'

// A frame-time readout for testing, shown with ?hud in the address.
export function createHud(quality,renderer,governor){
  const panel=document.createElement('pre')
  panel.id='frame-hud'
  panel.setAttribute('aria-hidden','true')
  panel.style.cssText='position:fixed;left:8px;top:8px;z-index:5;margin:0;padding:6px 8px;pointer-events:none;'+
    'font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#ffedcf;background:#18152fcc;white-space:pre'
  document.body.append(panel)
  const size=120,times=new Float32Array(size),sorted=new Float32Array(size)
  const sums={step:0,world:0,shadow:0,draw:0,render:0}
  let at=0,filled=0,frames=0,shown=0
  const ms=value=>value.toFixed(1).padStart(5)
  return {
    // seconds since the previous drawn frame
    frame(seconds,now){
      times[at]=seconds*1000
      at=(at+1)%size
      filled=Math.min(size,filled+1)
      frames++
      for(const key in sums)sums[key]+=perf.frame[key]
      if(now-shown<250)return
      shown=now
      sorted.set(times)
      const list=sorted.subarray(0,filled).sort()
      let total=0
      for(const value of list)total+=value
      const {width,height}=renderer.domElement,{render}=renderer.info
      const cpu=key=>ms(sums[key]/frames)
      // Narrow enough for a phone held upright.
      panel.textContent=
        `${(1000*filled/total).toFixed(0).padStart(3)} fps ${ms(total/filled)} ms  p95 ${ms(list[Math.floor(filled*.95)])}  max ${ms(list[filled-1])}\n`+
        `cpu${ms((sums.step+sums.render)/frames)}  step${cpu('step')} world${cpu('world')}\n`+
        `     shadow${cpu('shadow')}  draw${cpu('draw')}\n`+
        `${quality.mode} ${quality.name} ×${quality.scale.toFixed(2)} ${width}×${height} msaa ${quality.samples}\n`+
        `${render.calls} draws ${(render.triangles/1000).toFixed(0)}k tris  best ${governor.peak.toFixed(0)} fps`
      for(const key in sums)sums[key]=0
      frames=0
    }
  }
}

// ---- entry guidance: prompt chip, first-time toast, map legend ----
// Pure wording, so tests can pin it: state is {kind, name, room,
// exitDir} from the landmark interiors guide (streetDoor / inside /
// exit / near), or null when nothing should show. exitDir is the
// compass end the doorway is at, per building and city; without it
// the wording stays direction-neutral.
export function entryPrompt(state) {
  if (!state?.kind) return null
  const name = state.name ?? 'this landmark'
  const room = state.room ? ` — ${state.room}` : ''
  const away = Number.isFinite(state.dist) && state.dist > 6
    ? ` · ${Math.round(state.dist / 5) * 5} m` : ''
  switch (state.kind) {
    case 'streetDoor':
      return `Enter ${name}${room} — walk through the glowing street door${away}`
    case 'inside':
      return state.exitDir
        ? `Inside ${name}${room} — leave through the glowing doorway at the ${state.exitDir} end`
        : `Inside ${name}${room} — leave through the glowing doorway you came in by`
    case 'exit':
      return `Walk through the doorway to leave ${name} for the sidewalk`
    case 'near':
      return `${name} is explorable${room} — follow the glowing street door${away}`
    default: return null
  }
}
// localStorage key for the once-ever toast. (This was referenced
// but never defined, so the ReferenceError was swallowed by the
// try below and the toast re-showed every session.)
export const TOAST_KEY = 'swingverse-entry-toast'
export const ENTRY_TOAST =
  'Explorable landmarks: Grand Central, the NYPL Rose Reading Room and the ' +
  'Empire State, Chrysler and Flatiron lobbies are open — walk through the ' +
  'glowing street door at ground level to go inside, and back out the same way.'
// DOM side. One chip reused for prompt/toast (toast wins while it
// shows), plus a legend chip shown while the big map is open. All
// pointer-events none; text only changes when the wording does.
export function createEntryGuide(legendText) {
  if (typeof document === 'undefined')
    return {prompt() {}, toastOnce() {}, mapLegend() {}}
  const chip = document.createElement('div')
  chip.id = 'entry-guide'
  chip.setAttribute('aria-hidden', 'true')
  chip.style.cssText = 'position:fixed;left:50%;bottom:86px;transform:translateX(-50%);' +
    'z-index:7;max-width:min(560px,92vw);padding:9px 16px;border-radius:99px;' +
    'background:rgba(16,14,28,.82);border:1px solid rgba(255,196,86,.75);' +
    'color:#fff3d6;font:700 14px/1.35 system-ui,sans-serif;text-align:center;' +
    'pointer-events:none;display:none'
  const legend = document.createElement('div')
  legend.id = 'entry-map-legend'
  legend.setAttribute('aria-hidden', 'true')
  legend.textContent = legendText ?? ''
  legend.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);' +
    'z-index:60;max-width:min(720px,94vw);padding:8px 14px;border-radius:14px;' +
    'background:rgba(20,15,40,.88);border:1px solid rgba(255,196,86,.7);' +
    'color:#fff3d6;font:700 13px/1.4 system-ui,sans-serif;text-align:center;' +
    'pointer-events:none;display:none'
  document.body.append(chip, legend)
  let shown = '', toastUntil = 0, toastSeen = false
  const paint = text => {
    if (text === shown) return
    shown = text
    chip.textContent = text
    chip.style.display = text ? '' : 'none'
  }
  return {
    prompt(state, now = performance.now()) {
      if (now < toastUntil) return
      paint(entryPrompt(state) ?? '')
    },
    // First approach to any explorable building, once per browser.
    toastOnce(now = performance.now()) {
      if (toastSeen) return false
      toastSeen = true
      try {
        if (localStorage.getItem(TOAST_KEY)) return false
        localStorage.setItem(TOAST_KEY, '1')
      } catch { /* private mode: still show it this session */ }
      toastUntil = now + 9000
      paint(ENTRY_TOAST)
      return true
    },
    mapLegend(open) {
      const display = open && legendText ? '' : 'none'
      if (legend.style.display !== display) legend.style.display = display
    }
  }
}

// ---- swing release grade chip ----
// The strand grades every recorded release by flight angle -- dive
// (let go falling), speed (at the bottom), height (late, on the way
// up) -- and scores its timing 0..1, but nothing ever showed either:
// the player could not learn what a good release was. This chip
// surfaces the pair for a moment after a release the player chose.
// Pure wording/opacity, so tests can pin it; the DOM side below only
// paints what this returns.
//
// Thresholds are measured, not guessed (probe swing, anchor 45 m up):
// a well-timed manual release saturates quality at 1, a merely good
// one lands ~.4, and a dive scores ~0 by construction (the timing
// window opens on the upswing), so a dive is shown on speed instead --
// letting go early at pace is a choice, letting go early slowly is
// just dropping the line. A line that lets go by itself (manual
// false, quality capped ~.55) earns no chip: holding on is not timing.
export const RELEASE_CHIP_SECONDS = 1.15
export function releaseChip(action) {
  if (!action?.releaseManual || !action.releaseGrade) return null
  const age = action.releaseAge, quality = action.releaseQuality ?? 0
  if (!(age >= 0 && age < RELEASE_CHIP_SECONDS)) return null
  const grade = action.releaseGrade
  let text, tone
  if (grade === 'dive') {
    const v = action.velocity
    const speed = v ? Math.hypot(v.x, v.y, v.z) : 0
    if (speed < 20) return null
    text = 'Dive release'; tone = 'dive'
  } else {
    if (quality < .45) return null
    const tier = quality >= .85 ? 'Perfect' : quality >= .65 ? 'Clean' : 'Good'
    text = `${tier} ${grade} release`; tone = tier.toLowerCase()
  }
  // Quick in, held, then out over the last third of a second.
  const opacity = Math.min(1, age/.08, (RELEASE_CHIP_SECONDS-age)/.35)
  return {text, tone, opacity: Math.max(0, opacity)}
}
const RELEASE_TONES = {
  perfect: ['#ffd76a', 'rgba(255,196,86,.9)'],
  clean: ['#fff3d6', 'rgba(255,243,214,.55)'],
  good: ['#e8e2d0', 'rgba(232,226,208,.4)'],
  dive: ['#bfe3ff', 'rgba(150,200,255,.55)'],
}
// DOM side: one chip above the entry-guide chip, pointer-events none.
// Text/display/tone only change when the wording does; opacity is
// quantised so a fade is a handful of style writes, not one a frame.
export function createReleaseChip() {
  if (typeof document === 'undefined') return {step() {}}
  const chip = document.createElement('div')
  chip.id = 'release-chip'
  chip.setAttribute('aria-hidden', 'true')
  chip.style.cssText = 'position:fixed;left:50%;bottom:126px;transform:translateX(-50%);' +
    'z-index:7;padding:6px 14px;border-radius:99px;background:rgba(16,14,28,.72);' +
    'border:1px solid rgba(255,243,214,.55);color:#fff3d6;' +
    'font:700 13px/1.35 system-ui,sans-serif;letter-spacing:.04em;text-align:center;' +
    'pointer-events:none;display:none'
  document.body.append(chip)
  let shown = '', shownOpacity = -1
  return {
    step(action) {
      const next = releaseChip(action)
      const text = next?.text ?? ''
      if (text !== shown) {
        shown = text
        chip.textContent = text
        chip.style.display = text ? '' : 'none'
        if (next) {
          const [color, border] = RELEASE_TONES[next.tone]
          chip.style.color = color
          chip.style.borderColor = border
        }
        shownOpacity = -1
      }
      if (!next) return
      const opacity = Math.round(next.opacity*20)/20
      if (opacity !== shownOpacity) {
        shownOpacity = opacity
        chip.style.opacity = String(opacity)
      }
    }
  }
}
