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
  {do:'cycleSky', name:'Sky', label:'Sky and day night cycle', choice:true,
    show:s=>({value:title(s.sky||'cycle'), icon:s.sky==='night'?'moon':'sun'})},
  {do:'cycleWeather', name:'Weather', choice:true,
    show:s=>({value:title(s.weather||'auto'), icon:'cloud'})},
  {do:'toggleHealth', name:'Health', label:'Health and fall damage', show:onOff('health','heart','heart')},
  {do:'quality', name:'Graphics', choice:true, show:s=>({value:title(s.quality||'auto'), icon:'gauge'})},
  // The camera assist: on, the view turns by itself to follow the player.
  {do:'toggleAssist', name:'Auto cam', label:'Auto camera, follows you', show:onOff('assist','auto','manual')},
  // First person from the eyes, or the third-person boom (V, or a click
  // of the left stick). A choice, lit both ways.
  {do:'toggleView', name:'View', label:'View, first or third person', choice:true,
    show:s=>({value:s.view==='first'?'First':'Third', icon:s.view==='first'?'manual':'auto'})},
  // One switch for the phone's pulse and the gamepad's rumble: shown where
  // the phone can vibrate (navigator.vibrate, which an iPhone lacks) or the
  // pad in use can rumble.
  {do:'toggleHaptics', name:'Vibrate', label:'Vibration', only:['touch','controller'],
    able:(device,mode)=>mode === 'touch' ? device.pulse : device.rumble, show:onOff('haptics','pulse','still')},
  // Fullscreen for a keyboard or a gamepad, where the browser offers it; a
  // phone's own screen needs none.
  {do:'fullscreen', name:'Fullscreen', only:['keys','controller'], able:device=>device.fullscreen,
    show:onOff('fullscreen','full','full')},
  // The music: the radio, or the game's own score where the radio is not
  // offered (radio/index.js names it then), on or off, as M and the switch
  // under the map do.
  {do:'cycleTraffic', name:'Traffic', label:'Traffic density', choice:true,
    show:s=>({value:title(s.traffic||'full'), icon:'car'})},
  {do:'cyclePeople', name:'People', label:'Pedestrian density', choice:true,
    show:s=>({value:title(s.people||'full'), icon:'people'})},
  {do:'cycleStyle', name:'Style', label:'Graphics style', choice:true,
    show:s=>({value:title(s.style||'real'), icon:'gauge'})},
  {do:'toggleHood', name:'Hood', label:'Hood up or down', show:onOff('hood','sun','moon')},
  {do:'toggleDevMode', name:'Dev mode', label:'Dev mode, show test suit variants A to Q, freeze capture and expressive lenses', show:onOff('devMode','code','code')},
  {do:'copyFreezeReport', name:'Freeze log', label:'Copy freeze report', onlyDev:true, choice:true,
    show:s=>({value:s.freezeCopied?'Copied ✓':s.freezeHitches?`${s.freezeHitches} · copy`:'Copy report',icon:'code'})},
  {do:'toggleDevStats', name:'Stats', label:'Stats overlay, FPS, memory and renderer load', onlyDev:true,
    show:onOff('devStats','gauge','gauge')},
  {do:'cycleAnimLab', name:'Anim lab', label:'Animation lab, compare Mixamo, SupaVoxel and Stride', onlyDev:true, choice:true,
    show:s=>({value:{mixamo:'Mixamo',supavoxel:'SupaVoxel',stride:'Stride'}[s.animLab||'mixamo'],icon:'code'})},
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
