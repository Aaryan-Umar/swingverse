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
// Pure wording, so tests can pin it: state is {kind, name} from the
// interiors guide (streetDoor / pavilion / door / hatch / lift /
// inside / near), or null when nothing should show.
export function entryPrompt(state) {
  if (!state?.kind) return null
  const name = state.name ?? 'this building'
  // Distance in 5 m buckets so the chip text (and DOM paint) only
  // changes a few times on approach, not every frame.
  const away = Number.isFinite(state.dist) && state.dist > 6
    ? ` · ${Math.round(state.dist / 5) * 5} m` : ''
  switch (state.kind) {
    case 'streetDoor':
      return `Enter via the glowing door — ${name} ground floor, lobby and lift inside${away}`
    case 'ground':
      return `${name} ground floor — explore the lobby and room; stairs and lift are at the south-west core`
    case 'groundLift':
      return `${name} lift — jump to ride up to the upper floor`
    case 'pavilion':
      return `${name} ground floor — stairs and lift are at the south-west core`
    case 'door':
      return `Enter via the glowing door — ${name} (or drop through the roof hatch)${away}`
    case 'hatch':
      return `Roof hatch — drop in to enter ${name}; the stairs inside lead back up`
    case 'lift':
      return `${name} lift — jump to ride down to the ground floor`
    case 'inside':
      return `Inside ${name} — exit via the glowing south door, the lift cab ` +
        '(SW corner, jump to ride down to the ground floor), or the east stairs to the roof hatch'
    case 'near':
      return `${name} is explorable — follow the glowing door / roof hatch${away}`
    default: return null
  }
}
export const ENTRY_TOAST =
  'Explorable buildings: follow the glowing door. At street level, walk ' +
  'into its ground floor, explore the lobby, then jump at the lift/stairs to ride up; on the roof, use the glowing ' +
  'door, drop through the roof hatch, or swing through a window fast ' +
  'enough to break it. Inside, jump in the lift cab to leave.'
const TOAST_KEY = 'swing-entry-guide-seen'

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
