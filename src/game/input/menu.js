// The pause menu's main page: the heading and Resume; six tiles, each the
// way to a page of the menu or a thing to do, in this order: Account (the
// panel the game offers, overlay.js), Multiplayer, the Leaderboard, Map
// (the courses and the big map), Controls and Restart; a row under them,
// shown only with a course from a link on or a test run of the builder;
// and the settings as a row of round switches. Then the stub, Get Updates
// and the four links (ink.js, stub.js), under the page on an upright
// screen and beside it on a wide one (controls.css). Plain markup, kept
// apart from the page so it can be read and tested.
import { icon, stubMarkup } from './ink.js'

export const key = text => '<kbd>'+text+'</kbd>'
// A tile to a page of the menu (overlay.js offer()), hidden until the
// game offers it. Account shows the portrait of the person playing.
const tile = (page, label, glyph) => `
  <button data-panel="${page}" type="button" aria-haspopup="dialog" hidden>
    ${glyph === 'swatch' ? '<i class="swatch"></i>' : icon(glyph)}<span>${label}</span>
  </button>`
const button = (action, label, glyph, code='') => `
  <button data-do="${action}" type="button"${code ? ` aria-keyshortcuts="${code === 'Esc'?'Escape':code}"` : ''}>
    ${icon(glyph)}<span>${label}</span>${code ? key(code) : ''}
  </button>`

// A switch that is on or off: lit when on, faded and struck through when off.
const onOff = (field, on, off) => s => s[field] ? {on:true, value:'On', icon:on} : {on:false, value:'Off', icon:off}
const title = word => word[0].toUpperCase()+word.slice(1)
// A choice's shown value, whitelisted like Graphics/FP cam below: an
// unknown or legacy value reads as the default, never verbatim, blank
// or a crash in title() on a non-string. The lists mirror
// expansion/settings.js (SKIES/WEATHERS/DENSITIES/STYLES), which this
// pure markup module does not import (it reads storage at load); the
// menu test checks every listed value shows and is named in the label.
const choice = (value, list, fallback) => title(list.includes(value) ? value : fallback)

// The FP cam row's value, shared with the toast main.js makes when it
// cycles so the two can never name different cameras. Own-property
// only: a plain `{...}[value] || fallback` lookup inherits Object's
// members, so a legacy/corrupt 'toString', 'constructor' or
// '__proto__' read as a function/object and rendered as such in the
// tile and its aria-label instead of falling back to A.
const fpCamLabels = {body:'A · Body', vr:'B · VR wide', bodycam:'C · Bodycam'}
export const fpCamValue = value =>
  Object.hasOwn(fpCamLabels,value) ? fpCamLabels[value] : fpCamLabels.body

// The Graphics row names the chosen mode and, where the governor has
// actually shed anything, what it shed to: the level below full
// (quality.js levels), the render scale as a percentage of nominal,
// or less detail/crowd distance (effort) when that is the only thing
// shed. At full quality the row reads exactly as it always has --
// Auto, High or Low -- so an undegraded game shows no new clutter,
// and a degraded one no longer hides behind a bare "Auto" (the only
// other readouts were the ?hud panel and Dev Stats). Unknown or
// legacy state reads as the default, never blank or "undefined".
export function graphicsValue(s={}) {
  const mode = ['auto','high','low'].includes(s.quality) ? s.quality : 'auto'
  const parts = [title(mode)]
  // Low is bare by definition; naming it again would say nothing.
  const level = {trim:'Trim', lean:'Lean', bare:'Bare'}[s.qualityLevel]
  if (level && mode !== 'low') parts.push(level)
  const scale = s.qualityScale
  if (Number.isFinite(scale) && scale < .995)
    parts.push(Math.max(1, Math.round(Math.min(1, scale) * 100)) + '%')
  else if (parts.length === 1 && s.qualityEffort > 0)
    parts.push('Detail−')
  return parts.join('·') // No spaces: the tile's value column is narrow.
}

// The settings, in order. Adding one is one entry here: `do` is the action
// a tap invokes, `name` the short word on it and `label` its full name for
// a screen reader when the word is not enough. `show(state)` gives its
// look: `value`, the word under the name; `icon`, a mark from ink.js; and
// `on`, true or false for a switch (its aria-pressed), left out for a
// choice such as the graphics, which is never "off". `choice:true` keeps a
// two-way choice lit both ways. `only` lists the players it is shown to
// ('touch', 'keys', 'controller'; all when left out), and `able(device, mode)`
// false leaves it out where the device cannot do it.
export const SETTINGS = [
  {do:'toggleSound', name:'Sound', show:onOff('sound','sound','muted')},
  // Sky/Weather/Style name every stop of their cycle in the label, as
  // Graphics/FP cam/Anim lab do: the tile alone shows only the current
  // value, so without this a player cannot tell that Sky is the time
  // of day, that Cycle/Auto are the dynamic modes, or what tapping
  // will reach (Weather had no label at all).
  {do:'cycleSky', name:'Sky', label:'Time of day, tap to cycle Cycle, Day, Sunset and Night', choice:true,
    show:s=>({value:choice(s.sky,['cycle','day','sunset','night'],'cycle'),
      icon:s.sky==='night'?'moon':'sun'})},
  {do:'cycleWeather', name:'Weather', label:'Weather, tap to cycle Auto, Clear, Rain, Storm, Fog, Snow and Wind', choice:true,
    show:s=>({value:choice(s.weather,['auto','clear','rain','storm','fog','snow','wind'],'auto'),
      icon:'cloud'})},
  {do:'toggleHealth', name:'Health', label:'Health and fall damage', show:onOff('health','heart','heart')},
  {do:'quality', name:'Graphics', label:'Graphics quality, tap to cycle Auto, High and Low', choice:true,
    show:s=>({value:graphicsValue(s), icon:'gauge'})},
  // The camera assist: on, the view turns by itself to follow the player.
  {do:'toggleAssist', name:'Auto cam', label:'Auto camera, follows you', show:onOff('assist','auto','manual')},
  // First person from the eyes, or the third-person boom (V, or a tap
  // of a gamepad's View button). A choice, lit both ways.
  {do:'toggleView', name:'View', label:'View, first or third person', choice:true,
    show:s=>({value:s.view==='first'?'First':'Third', icon:s.view==='first'?'manual':'auto'})},
  // One switch for the phone's pulse and the gamepad's rumble: shown where
  // the phone can vibrate (navigator.vibrate, which an iPhone lacks) or the
  // pad in use can rumble.
  // Which first-person camera implementation (pause Settings >
  // FP cam): A body, B VR wide, C bodycam -- all the real rigged
  // body, differing in field/roll/eye placement. An unknown or
  // legacy value reads as A, never as a blank/undefined row.
  {do:'cycleFpCam', name:'FP cam', label:'First person camera, tap to cycle A body, B VR wide, C bodycam', choice:true,
    show:s=>({value:fpCamValue(s.fpCam),icon:'manual'})},
  {do:'toggleHaptics', name:'Vibrate', label:'Vibration', only:['touch','controller'],
    able:(device,mode)=>mode === 'touch' ? device.pulse : device.rumble, show:onOff('haptics','pulse','still')},
  // Fullscreen for a keyboard or a gamepad, where the browser offers it; a
  // phone's own screen needs none.
  {do:'fullscreen', name:'Fullscreen', only:['keys','controller'], able:device=>device.fullscreen,
    show:onOff('fullscreen','full','full')},
  // The music: the radio, or the game's own score where the radio is not
  // offered (radio/index.js names it then), on or off, as M and the switch
  // under the map do.
  // Densities name every stop too (incl. Off, the one a player
  // hunting for an empty street needs to know exists), and show via
  // choice(): title(s.traffic||'full') crashed on a booleanised
  // value and showed an unknown one verbatim.
  {do:'cycleTraffic', name:'Traffic', label:'Traffic density, tap to cycle Full, Medium, Low and Off', choice:true,
    show:s=>({value:choice(s.traffic,['full','medium','low','off'],'full'), icon:'car'})},
  {do:'cyclePeople', name:'People', label:'Pedestrian density, tap to cycle Full, Medium, Low and Off', choice:true,
    show:s=>({value:choice(s.people,['full','medium','low','off'],'full'), icon:'people'})},
  {do:'cycleStyle', name:'Style', label:'Graphics style, tap to cycle Real and Comic', choice:true,
    show:s=>({value:choice(s.style,['real','comic'],'real'), icon:'gauge'})},
  {do:'toggleHood', name:'Hood', label:'Hood up or down', show:onOff('hood','sun','moon')},
  // Expressive lenses: own persisted pause toggle, default off,
  // shown to everyone -- not Dev-gated.
  {do:'toggleExpressiveLenses', name:'Lenses', label:'Expressive lenses, mask eyes blink, narrow and track', show:onOff('expressiveLenses','lens','lens')},
  // Stats, Anim lab and Freeze log below exist only while this is
  // on, so the label names them by their tile names: otherwise they
  // are unfindable. It names the V3 suits too (wardrobe.js dev:true,
  // like the A-Q variants): "A to Q" alone left the V3 set, the
  // current suit proofs, undiscoverable from Settings.
  {do:'toggleDevMode', name:'Dev mode', label:'Dev mode, show V3 and A to Q test suits, Stats, Anim lab and Freeze log', show:onOff('devMode','code','code')},
  {do:'copyFreezeReport', name:'Freeze log', label:'Copy freeze report', onlyDev:true, choice:true,
    show:s=>({value:s.freezeCopy==='copied'?'Copied ✓':s.freezeCopy==='failed'?'Copy failed · retry':s.freezeHitches?`${s.freezeHitches} · copy`:'Copy report',icon:'code'})},
  {do:'toggleDevStats', name:'Stats', label:'Stats overlay, FPS, memory and renderer load', onlyDev:true,
    show:onOff('devStats','gauge','gauge')},
  {do:'cycleAnimLab', name:'Anim lab', label:'Animation lab, tap to cycle best mix, Mixamo, SupaVoxel and Stride', onlyDev:true, choice:true,
    show:s=>({value:{hybrid:'Best mix',mixamo:'Mixamo',supavoxel:'SupaVoxel',stride:'Stride'}[s.animLab]||'Best mix',icon:'code'})},
  {do:'toggleMusic', name:'Radio', label:'Radio', show:onOff('music','radio','quiet')}
]

// What a screen reader hears: the name, and for a choice its value too.
// A switch says on or off by its pressed state.
export const spoken = (entry, look) => (entry.label||entry.name)+('on' in look && !entry.choice ? '' : ': '+look.value)

// Whether a setting is offered to this kind of player on this device.
export const offered = (entry, mode, device={}, state={}) =>
  (!entry.onlyDev || !!state.devMode) &&
  (!entry.only || entry.only.includes(mode)) && (!entry.able || !!entry.able(device,mode))

export function setting(entry, state, device={}, mode='keys') {
  const look = entry.show(state)
  const kind = entry.choice ? 'choice' : 'switch'
  const hidden = offered(entry,mode,device,state) ? '' : ' hidden'
  const pressed = 'on' in look ? ` aria-pressed="${look.on}"` : ''
  return `<button data-do="${entry.do}" type="button" class="${kind}"${pressed} aria-label="${spoken(entry,look)}"${hidden}>`+
    `${icon(look.icon)}<span>${entry.name}</span><b>${look.value}</b></button>`
}

// `signup` leaves room for Get Updates; `device` says what this device can
// do ({pulse, fullscreen}), `mode` which kind of player starts ('touch',
// 'keys' or 'controller'), and `state` sets the switches as they start.
export function markup({signup=false, state={}, device={}, mode='keys'}={}) {
  return `
        <div class="page">
        <header class="pause-head">
          <div class="pause-title-wrap">
            <p class="pause-eyebrow">Swingverse</p>
            <h2 id="pause-title">Paused</h2>
            <p class="pause-subtitle">Take a breath. The city can wait.</p>
          </div>
          ${button('resume','Resume','play','Esc')}
        </header>
        <div class="pause-section"><span>Play</span><i></i></div>
        <div class="actions" role="group" aria-label="Menu">
          ${tile('entry','Customizer','swatch')}
          ${tile('crowd','Multiplayer','people')}
          ${button('board','Leaderboard','trophy','Tab')}
          ${tile('map','Map','map')}
          ${tile('controls','Controls','keys')}
          ${button('reset','Restart','reset','R')}
        </div>
        <div class="actions make">
          <button data-do="maker" type="button" hidden>${icon('brick')}<span>Back to builder</span></button>
          <button data-do="leaveCourse" type="button" hidden>${icon('exit')}<span>Leave course</span></button>
          <button data-do="ownCourse" type="button" hidden>${icon('course')}<span>Your course</span></button>
        </div>
        <div class="pause-section settings-head"><span>Settings</span><i></i><small>Saved automatically</small></div>
        <div class="settings" role="group" aria-label="Settings">
          ${SETTINGS.map(entry=>setting(entry,state,device,mode)).join('\n          ')}
        </div>
        </div>
        ${stubMarkup(signup)}`
}
