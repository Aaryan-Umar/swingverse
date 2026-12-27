// The pause menu's main page: six tiles (Account, Multiplayer, the
// Leaderboard, Map, Controls and Restart), the settings from one list as
// round switches, the radio's among them, and no list of controls, which
// have a page of their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { markup, SETTINGS, setting, offered, fpCamValue } from '../src/game/input/menu.js'
import { SKIES, WEATHERS, DENSITIES, STYLES } from '../src/expansion/settings.js'

const css = readFileSync(new URL('../src/game/input/controls.css',import.meta.url),'utf8')
const everything = {pulse:true, fullscreen:true}
const html = markup({signup:true, state:{sound:true, night:false, quality:'auto', assist:true, haptics:true}, device:everything, mode:'touch'})
// The buttons in the order they come, which is the order focus takes.
const order = text => [...text.matchAll(/<button\b([^>]*)>/g)].map(([,attrs])=>
  attrs.match(/data-do="([^"]+)"/)?.[1] || attrs.match(/data-panel="([^"]+)"/)?.[1] || attrs.match(/class="([^"]+)"/)?.[1])
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)))

test('the card reads: Resume, the six tiles, the settings, then the stub with Get Updates and the links',()=>{
  assert.deepEqual(order(html),['resume','entry','crowd','board','map','controls','reset','maker','leaveCourse','ownCourse',...SETTINGS.map(s=>s.do)])
  const at = needle => html.indexOf(needle)
  assert(at('<header class="pause-head">') < at('class="actions"'))
  assert(at('class="actions"') < at('class="settings"'))
  assert(at('class="settings"') < at('class="news"'))
  assert(at('class="news"') < at('class="credit"'))
  // The page, then the stub after it, the card's last part.
  assert(at('class="page"') < at('<header class="pause-head">'))
  assert(at('class="settings"') < at('<footer class="stub">'))
  assert(at('<footer class="stub">') < at('class="news"'))
  assert(html.trimEnd().endsWith('</small></footer>'))
  // The tiles' names, in order: Customizer (once Account), Multiplayer, the
  // Leaderboard, Map (once the course list), Controls and Restart.
  const tiles = between(html,'class="actions"','class="actions make"')
  assert.deepEqual([...tiles.matchAll(/<span>([^<]+)<\/span>/g)].map(m=>m[1]),['Customizer','Multiplayer','Leaderboard','Map','Controls','Restart'])
  // Restart and the Leaderboard have their keys.
  assert.match(tiles,/data-do="reset"[^>]*aria-keyshortcuts="R"[\s\S]*<span>Restart<\/span><kbd>R<\/kbd>/)
  assert.match(tiles,/data-do="board"[^>]*aria-keyshortcuts="Tab"[\s\S]*<span>Leaderboard<\/span><kbd>Tab<\/kbd>/)
  // The four pages open as the game offers them.
  for (const page of ['entry','crowd','map','controls'])
    assert.match(tiles,new RegExp('<button data-panel="'+page+'" type="button" aria-haspopup="dialog" hidden>'),page)
  // Under them, a row hidden until a course gives it something: Back to
  // builder in a test run, the way out of a linked course, its page.
  const make = between(html,'class="actions make"','class="settings"')
  assert.match(make,/<button data-do="maker" type="button" hidden>[\s\S]*<span>Back to builder<\/span>/)
  assert.match(make,/<button data-do="leaveCourse" type="button" hidden>/)
  assert.match(css,/^\.ink-controls \.actions\.make:not\(:has\(>:not\(\[hidden\]\)\)\) \{display:none\}$/m)
  assert.match(make,/<button data-do="ownCourse" type="button" hidden>[\s\S]*<span>Your course<\/span>/)
  // Without SIGNUP=on there is no room for the form.
  assert(!markup({signup:false}).includes('class="news"'))
})

test('each setting is a labelled switch that shows its state',()=>{
  for (const entry of SETTINGS) {
    for (const state of [{sound:true, night:true, quality:'high', assist:true, haptics:true, fullscreen:true},
      {sound:false, night:false, quality:'low', assist:false, haptics:false, fullscreen:false}]) {
      const button = setting(entry,state,everything)
      const look = entry.show(state)
      assert.match(button,new RegExp('^<button data-do="'+entry.do+'" type="button"'),entry.do)
      assert.match(button,/aria-label="[^"]+"/,entry.do+' has no label')
      assert.match(button,new RegExp('<span>'+entry.name+'</span><b>'+look.value+'</b>'),entry.do)
      assert(look.icon && button.includes('<svg'),entry.do+' has no mark')
      if ('on' in look) assert(button.includes('aria-pressed="'+look.on+'"'),entry.do)
      // A switch says On or Off, and a choice what it is set to.
      if (!entry.choice) assert.equal(look.value,look.on?'On':'Off',entry.do)
    }
  }
  const pick = name => SETTINGS.find(s=>s.do === name)
  assert.equal(pick('cycleSky').show({sky:'cycle'}).value,'Cycle')
  assert.equal(pick('cycleSky').show({sky:'night'}).value,'Night')
  assert.equal(pick('cycleWeather').show({weather:'storm'}).value,'Storm')
  assert.equal(pick('cycleTraffic').show({traffic:'low'}).value,'Low')
  assert.equal(pick('cycleStyle').show({style:'real'}).value,'Real')
  assert.deepEqual(['auto','high','low'].map(quality=>pick('quality').show({quality}).value),['Auto','High','Low'])
  assert(!('on' in pick('quality').show({quality:'auto'})),'Graphics is a choice, not a switch')
  assert.match(setting(pick('quality'),{quality:'low'}),/aria-label="Graphics quality, tap to cycle Auto, High and Low: Low"/)
  assert.match(setting(pick('toggleAssist'),{assist:true}),/aria-pressed="true" aria-label="Auto camera, follows you"/)
})

test('Graphics shows what Auto actually shed to, and nothing extra at full quality',()=>{
  const pick = SETTINGS.find(s=>s.do === 'quality')
  const value = state => pick.show(state).value
  // Undegraded: exactly the old labels, whatever the mode.
  assert.equal(value({quality:'auto',qualityLevel:'full',qualityScale:1,qualityEffort:0}),'Auto')
  assert.equal(value({quality:'high',qualityLevel:'full',qualityScale:1,qualityEffort:0}),'High')
  assert.equal(value({quality:'low',qualityLevel:'bare',qualityScale:1,qualityEffort:0}),'Low')
  assert.equal(value({}),'Auto')
  // Resolution shed first, then the level: both are named.
  assert.equal(value({quality:'auto',qualityLevel:'full',qualityScale:.8,qualityEffort:0}),'Auto·80%')
  assert.equal(value({quality:'auto',qualityLevel:'lean',qualityScale:.72,qualityEffort:0}),'Auto·Lean·72%')
  assert.equal(value({quality:'auto',qualityLevel:'bare',qualityScale:.54,qualityEffort:2}),'Auto·Bare·54%')
  // High pins the level but the governor still sheds resolution; Low
  // is bare by definition, so only its scale is added.
  assert.equal(value({quality:'high',qualityLevel:'full',qualityScale:.7,qualityEffort:0}),'High·70%')
  assert.equal(value({quality:'low',qualityLevel:'bare',qualityScale:.6,qualityEffort:1}),'Low·60%')
  // Main-thread effort alone (shorter detail/crowd distance) shows too.
  assert.equal(value({quality:'auto',qualityLevel:'full',qualityScale:1,qualityEffort:1}),'Auto·Detail−')
  // Unknown or legacy state never renders blank, "undefined" or NaN.
  for (const bad of [{quality:true},{quality:'banana',qualityLevel:'weird',qualityScale:NaN,qualityEffort:'x'},
      {quality:'auto',qualityScale:Infinity},{quality:'auto',qualityScale:-2}])
    assert.match(value(bad),/^Auto(·\d+%)?$/,JSON.stringify(bad))
  // The degraded value reaches the row and the screen reader, and
  // main/controls actually feed the live fields through.
  assert.match(setting(pick,{quality:'auto',qualityLevel:'lean',qualityScale:.72}),
    /aria-label="Graphics quality, tap to cycle Auto, High and Low: Auto·Lean·72%"[^>]*>[\s\S]*<span>Graphics<\/span><b>Auto·Lean·72%<\/b>/)
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert(main.includes('qualityLevel:quality.name,qualityScale:quality.scale,qualityEffort:quality.effort'),
    'main syncs the live quality state')
  const controls = readFileSync(new URL('../src/game/controls.js',import.meta.url),'utf8')
  for (const seed of ["qualityLevel:'full'","qualityScale:1","qualityEffort:0"])
    assert(controls.includes(seed),seed+' seeded at its default')
})

test('Sky, Weather, Traffic, People and Style name every stop of their cycle and show the current one',()=>{
  const pick = name => SETTINGS.find(s=>s.do === name)
  const title = word => word[0].toUpperCase()+word.slice(1)
  // Every value settings.js can persist is shown as itself and named
  // in the label, so the cycle's stops (Cycle/Auto = the dynamic
  // modes, the densities' Off, Real vs Comic) are findable before
  // tapping through them; Weather previously had no label, none of
  // them named its options, and Traffic/People showed their value
  // unwhitelisted (a boolean crashed title(), an unknown value
  // showed verbatim), unlike Graphics/FP cam/Anim lab.
  for (const [doName,field,list,fallback] of [
      ['cycleSky','sky',SKIES,'Cycle'],['cycleWeather','weather',WEATHERS,'Auto'],
      ['cycleTraffic','traffic',DENSITIES,'Full'],['cyclePeople','people',DENSITIES,'Full'],
      ['cycleStyle','style',STYLES,'Real']]) {
    const entry = pick(doName)
    assert.deepEqual(list.map(value=>entry.show({[field]:value}).value),list.map(title),doName)
    for (const value of list) assert(entry.label.includes(title(value)),doName+' label names '+value)
    assert.match(entry.label,/tap to cycle/,doName)
    // Unknown/legacy state reads as the default, never verbatim,
    // blank, "undefined" or a crash on a non-string.
    for (const bad of [undefined,true,'banana'])
      assert.equal(entry.show({[field]:bad}).value,fallback,doName+' '+String(bad))
    // Offered to every player with no Dev mode, as a choice (lit both
    // ways, no pressed state) showing name and current value.
    for (const mode of ['touch','keys','controller'])
      assert.equal(offered(entry,mode,everything,{devMode:false}),true,doName+' '+mode)
    const button = setting(entry,{[field]:list.at(-1)})
    assert.match(button,new RegExp('aria-label="'+entry.label+': '+title(list.at(-1))+'"'),doName)
    assert(button.includes('<span>'+entry.name+'</span><b>'+title(list.at(-1))+'</b>'),doName)
    assert(!button.includes('aria-pressed'),doName+' is a choice, not a switch')
  }
  assert.match(setting(pick('cycleSky'),{sky:'night'}),
    /aria-label="Time of day, tap to cycle Cycle, Day, Sunset and Night: Night"/)
  assert.match(setting(pick('cycleStyle'),{style:'comic'}),
    /aria-label="Graphics style, tap to cycle Real and Comic: Comic"/)
  assert.match(setting(pick('cycleTraffic'),{traffic:'off'}),
    /aria-label="Traffic density, tap to cycle Full, Medium, Low and Off: Off"/)
  assert.match(setting(pick('cyclePeople'),{people:'medium'}),
    /aria-label="Pedestrian density, tap to cycle Full, Medium, Low and Off: Medium"/)
})

test('a setting is one entry in the list',()=>{
  const entry = {do:'toggleTest', name:'Test', show:s=>s.test?{on:true,value:'On',icon:'sound'}:{on:false,value:'Off',icon:'muted'}}
  SETTINGS.push(entry)
  try {
    const card = markup({state:{test:true}})
    assert.match(between(card,'class="settings"','class="credit"'),/<button data-do="toggleTest" type="button" class="switch" aria-pressed="true" aria-label="Test">/)
    // Shown to one kind of player: one more field.
    entry.only = ['controller']
    assert.match(markup({state:{}, mode:'keys'}),/data-do="toggleTest"[^>]* hidden>/)
    assert.doesNotMatch(markup({state:{}, mode:'controller'}),/data-do="toggleTest"[^>]* hidden>/)
  } finally { SETTINGS.pop() }
})

test('each setting shows only to the players it is for, where the device can do it',()=>{
  const pick = name => SETTINGS.find(s=>s.do === name)
  const assist = pick('toggleAssist'), vibrate = pick('toggleHaptics'), full = pick('fullscreen')
  // The camera assist is for everyone.
  assert.deepEqual(['touch','keys','controller'].map(mode=>offered(assist,mode,everything)),[true,true,true])
  // Vibration: on a phone that can vibrate, or with a pad that can rumble; never for the keyboard.
  assert.equal(offered(vibrate,'touch',{pulse:true}),true)
  assert.equal(offered(vibrate,'touch',{pulse:false, rumble:true}),false,'A phone without navigator.vibrate')
  assert.equal(offered(vibrate,'controller',{rumble:true}),true)
  assert.equal(offered(vibrate,'controller',{pulse:true, rumble:false}),false,'A pad that cannot rumble')
  assert.equal(offered(vibrate,'keys',{pulse:true, rumble:true}),false)
  // Fullscreen for the keyboard and a gamepad where the browser has it;
  // never on a touch screen, which needs none.
  for (const mode of ['keys','controller']) {
    assert.equal(offered(full,mode,{fullscreen:true}),true)
    assert.equal(offered(full,mode,{fullscreen:false}),false)
  }
  assert.equal(offered(full,'touch',{fullscreen:true}),false)
  // Multiplayer is not a switch here: the count of players opens its panel.
  assert(!SETTINGS.some(s=>/multiplayer/i.test(s.do+s.name)))
  // One Sound switch for everything heard, and the radio's own, last.
  assert.deepEqual(SETTINGS.filter(s=>/sound|music|effects/i.test(s.do)).map(s=>s.do),['toggleSound','toggleMusic'])
  assert.equal(SETTINGS.at(-1).do,'toggleMusic')
  // What each player is offered with everything the device can do.
  const shown = (mode, device) => SETTINGS.filter(s=>offered(s,mode,device)).map(s=>s.name)
  assert.deepEqual(shown('touch',everything),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','FP cam','Vibrate','Traffic','People','Style','Hood','Lenses','Dev mode','Radio'])
  assert.deepEqual(shown('touch',{pulse:false, fullscreen:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','FP cam','Traffic','People','Style','Hood','Lenses','Dev mode','Radio'])
  assert.deepEqual(shown('keys',{...everything, rumble:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','FP cam','Fullscreen','Traffic','People','Style','Hood','Lenses','Dev mode','Radio'])
  assert.deepEqual(shown('controller',{...everything, rumble:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','FP cam','Vibrate','Fullscreen','Traffic','People','Style','Hood','Lenses','Dev mode','Radio'])
  assert.deepEqual(shown('controller',{...everything, rumble:false}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','FP cam','Fullscreen','Traffic','People','Style','Hood','Lenses','Dev mode','Radio'])
  // The card starts as the first player sees it.
  const hidden = (card, name) => new RegExp('data-do="'+name+'"[^>]* hidden>').test(card)
  const keys = markup({state:{}, device:everything, mode:'keys'})
  assert(!hidden(keys,'toggleAssist') && hidden(keys,'toggleHaptics') && !hidden(keys,'fullscreen'))
  const thumbs = markup({state:{}, device:everything, mode:'touch'})
  assert(!hidden(thumbs,'toggleAssist') && !hidden(thumbs,'toggleHaptics') && hidden(thumbs,'fullscreen'))
  const iphone = markup({state:{}, device:{pulse:false, fullscreen:false}, mode:'touch'})
  assert(!hidden(iphone,'toggleAssist') && hidden(iphone,'toggleHaptics') && hidden(iphone,'fullscreen'))
})

test('the radio switch says On or Off, and the radio mark is struck through when off',()=>{
  const radio = SETTINGS.find(s=>s.do === 'toggleMusic')
  assert.deepEqual(radio.show({music:true}),{on:true,value:'On',icon:'radio'})
  assert.deepEqual(radio.show({music:false}),{on:false,value:'Off',icon:'quiet'})
  assert.match(setting(radio,{music:false}),/aria-pressed="false" aria-label="Radio"/)
})

test('the tiles are three to a row, each its mark over its name, five sharing the rows evenly',()=>{
  const rule = (text, selector) => text.match(new RegExp(selector.replace(/[.[\]="()]/g,'\\$&')+' \\{([^}]+)\\}'))?.[1]
  assert.match(rule(css,'.ink-controls .actions'),/display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
  assert.match(rule(css,'.ink-controls .actions button'),/flex-direction:column;/)
  assert.match(css,/\.ink-controls \.actions\[data-n="5"\] button:last-child \{grid-column:span 2\}/)
  // A name too long for its tile is cut short, never wrapped over its mark.
  assert.match(css,/^\.ink-controls \.actions span \{max-width:100%;overflow:hidden;text-overflow:ellipsis;/m)
})

test('the redesigned settings are readable cards with large targets and a Dev mode switch',()=>{
  assert.match(html,/class="pause-eyebrow">Swingverse/)
  assert.match(html,/class="pause-section"><span>Play/)
  assert.match(html,/class="pause-section settings-head"><span>Settings/)
  const dev = SETTINGS.find(s=>s.do==='toggleDevMode')
  assert.deepEqual(dev.show({devMode:false}),{on:false,value:'Off',icon:'code'})
  assert.deepEqual(dev.show({devMode:true}),{on:true,value:'On',icon:'code'})
  assert.match(setting(dev,{devMode:true}),/aria-pressed="true" aria-label="Dev mode, show V3 and A to Q test suits, Stats, Anim lab and Freeze log"/)
  assert.match(css,/dialog>article:first-child \.settings \{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
  assert.match(css,/dialog>article:first-child \.settings button \{[^}]*min-height:54px/)
  assert.match(css,/\[data-do="toggleDevMode"\]\[aria-pressed="true"\]/)
  const lenses = SETTINGS.find(s=>s.do==='toggleExpressiveLenses')
  assert.deepEqual(lenses.show({expressiveLenses:false}),{on:false,value:'Off',icon:'lens'})
  assert.deepEqual(lenses.show({expressiveLenses:true}),{on:true,value:'On',icon:'lens'})
  assert.equal(offered(lenses,'keys',everything,{devMode:false}),true,
    'lenses toggle findable without Dev mode')
  assert.match(setting(lenses,{expressiveLenses:true}),
    /aria-pressed="true" aria-label="Expressive lenses, mask eyes blink, narrow and track"/)
  const freeze = SETTINGS.find(s=>s.do==='copyFreezeReport')
  assert.equal(offered(freeze,'keys',everything,{devMode:false}),false,'freeze log hidden with Dev mode off')
  assert.equal(offered(freeze,'keys',everything,{devMode:true}),true,'freeze log shown only in Dev mode')
  assert.match(markup({state:{devMode:false}}),/data-do="copyFreezeReport"[^>]* hidden>/)
  assert.doesNotMatch(markup({state:{devMode:true}}),/data-do="copyFreezeReport"[^>]* hidden>/)
})

test('FP cam, Lenses, Dev mode, Stats and Anim lab each show their current state',()=>{
  const pick = name => SETTINGS.find(s=>s.do === name)
  // Choices name the current value in the row and to a screen reader.
  assert.deepEqual(['body','vr','bodycam'].map(fpCam=>pick('cycleFpCam').show({fpCam}).value),
    ['A · Body','B · VR wide','C · Bodycam'])
  assert.match(setting(pick('cycleFpCam'),{fpCam:'vr'}),
    /aria-label="First person camera, tap to cycle A body, B VR wide, C bodycam: B · VR wide"[^>]*>[\s\S]*<span>FP cam<\/span><b>B · VR wide<\/b>/)
  assert.deepEqual(['hybrid','mixamo','supavoxel','stride'].map(animLab=>pick('cycleAnimLab').show({animLab}).value),
    ['Best mix','Mixamo','SupaVoxel','Stride'])
  assert.match(setting(pick('cycleAnimLab'),{devMode:true,animLab:'stride'}),
    /aria-label="Animation lab, tap to cycle best mix, Mixamo, SupaVoxel and Stride: Stride"[^>]*>[\s\S]*<span>Anim lab<\/span><b>Stride<\/b>/)
  // Cycling also toasts the new source, as FP cam does: the
  // comparison only shows back in play, where the pause row naming
  // it is gone. The toast labels are the row's values, in cycle order.
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/cycleAnimLab\(\)\{if\(expansionSettings\.devMode\)\{expansionSettings\.cycle\('animLab'\);game\.actor\.setAnimSource\?\.\(expansionSettings\.animLab\);[\s\S]*?ui\.say\('Anim lab '\+\(\{hybrid:'Best mix',mixamo:'Mixamo',supavoxel:'SupaVoxel',stride:'Stride'\}\[expansionSettings\.animLab\]\|\|'Best mix'\),2600\);sync\(\)\}\}/)
  // Lenses toasts its new state the same way: the effect is on the
  // mask (unseen in first person), so the row alone leaves nothing
  // naming it back in play. The toast reads the persisted setting,
  // never Dev mode, so it cannot disagree with the row.
  assert.match(main,/toggleExpressiveLenses\(\)\{expansionSettings\.toggleExpressiveLenses\(\);game\.actor\.setExpressiveLenses\?\.\(expansionSettings\.expressiveLenses\);[\s\S]*?ui\.say\('Expressive lenses '\+\(expansionSettings\.expressiveLenses\?'on':'off'\),2600\);sync\(\)\}/)
  // Those toasts are made in the pause menu, where say() never draws
  // over the card: it must keep the latest note and show it on
  // resume, or every one of them (FP cam, Anim lab, Lenses) is
  // silently dropped -- as they all were.
  const overlay = readFileSync(new URL('../src/game/input/overlay.js',import.meta.url),'utf8')
  assert.match(overlay,/if \(state\.paused\) \{\s+const own = queued = \{text,time\}/,
    'a note made in the menu is queued, not dropped')
  assert.match(overlay,/if \(queued && !state\.paused && !state\.hide && !state\.boundary\) \{[\s\S]*?queued = null\s+say\(text,time\)/,
    'the queued note shows on resume')
  // A legacy/unknown choice never renders a blank or "undefined" row.
  // Inherited Object names count as unknown too: a plain label-map
  // lookup returned the toString/constructor functions (and the
  // __proto__ object) for them, which the tile and aria-label then
  // rendered verbatim instead of falling back to A.
  for (const bad of [undefined,true,'viewmodel','hybrid','nope',
      'toString','constructor','valueOf','hasOwnProperty','__proto__'])
    assert.equal(pick('cycleFpCam').show({fpCam:bad}).value,'A · Body',String(bad))
  // The cycle toast shares the row's label lookup (fpCamValue), so
  // toast and row cannot drift apart or fall back differently.
  assert.deepEqual(['body','vr','bodycam','viewmodel','toString'].map(fpCamValue),
    ['A · Body','B · VR wide','C · Bodycam','A · Body','A · Body'])
  assert.match(main,/import \{fpCamValue\} from '\.\/game\/input\/menu\.js'/)
  assert.match(main,/cycleFpCam\(\)\{expansionSettings\.cycle\('fpCam'\);\s+ui\.say\('FP cam '\+fpCamValue\(expansionSettings\.fpCam\),2600\);sync\(\)\}/)
  for (const bad of [undefined,true,'nope'])
    assert.equal(pick('cycleAnimLab').show({animLab:bad}).value,'Best mix',String(bad))
  // Switches: On/Off in the row, pressed state for a screen reader.
  for (const [doName,field] of [['toggleExpressiveLenses','expressiveLenses'],
      ['toggleDevMode','devMode'],['toggleDevStats','devStats']]) {
    assert.equal(pick(doName).show({[field]:true}).value,'On',doName)
    assert.equal(pick(doName).show({[field]:false}).value,'Off',doName)
    assert.match(setting(pick(doName),{devMode:true,[field]:true}),/aria-pressed="true"[\s\S]*<b>On<\/b>/,doName)
    assert.match(setting(pick(doName),{devMode:true,[field]:false}),/aria-pressed="false"[\s\S]*<b>Off<\/b>/,doName)
  }
  // Stats/Anim lab are Dev-only, and Dev mode's label says so, so
  // they can be found; FP cam and Lenses need no Dev mode.
  for (const doName of ['toggleDevStats','cycleAnimLab']) {
    assert.equal(offered(pick(doName),'keys',everything,{devMode:false}),false,doName)
    assert.equal(offered(pick(doName),'keys',everything,{devMode:true}),true,doName)
  }
  for (const doName of ['cycleFpCam','toggleExpressiveLenses'])
    assert.equal(offered(pick(doName),'keys',everything,{devMode:false}),true,doName)
  assert.match(pick('toggleDevMode').label,/Stats, Anim lab/)
  // The label names every Dev-only tile by its tile name (Freeze log,
  // not "freeze capture") and the V3 suit proofs as well as A-Q:
  // wardrobe.js marks the V3 set dev:true, so a label naming only
  // A-Q left them undiscoverable from Settings.
  for (const entry of SETTINGS.filter(s=>s.onlyDev))
    assert(pick('toggleDevMode').label.includes(entry.name),
      `Dev mode label names the ${entry.name} tile`)
  assert.match(pick('toggleDevMode').label,/\bV3\b/)
  const wardrobe = readFileSync(new URL('../src/player/wardrobe.js',import.meta.url),'utf8')
  assert.match(wardrobe,/id:'ffhv3', dev:true, name:'Far From Home V3'/)
  // Regression (Nathan, 2026-12-25: FP cam cycled without showing
  // which mode): controls.js sync coerced every field not on its
  // pass-through list to a boolean, and fpCam was not on it, so the
  // row's value lookup got `true` and showed nothing. Sync now
  // coerces only the fields seeded as booleans and passes every
  // other field through, so no choice can be booleanised by being
  // left off a list. Choices are still seeded at their defaults.
  const controls = readFileSync(new URL('../src/game/controls.js',import.meta.url),'utf8')
  assert.match(controls,/const switches = new Set\(Object\.keys\(state\)\.filter\(key => typeof state\[key\] === 'boolean'\)\)/)
  assert.match(controls,/const value = switches\.has\(key\) \? !!next\[key\] : next\[key\]/)
  for (const seed of ["quality:'auto'","view:'third'","weather:'auto'","sky:'cycle'",
      "traffic:'full'","people:'full'","style:'real'","animLab:'hybrid'","fpCam:'body'","freezeHitches:0"])
    assert(controls.includes(seed),seed+' seeded at its default')
})

test('the main page lists no controls: the Controls page has them',()=>{
  for (const gone of ['class="guide"','class="more"','More controls','<dl','Move into walls'])
    assert(!html.includes(gone),gone)
  assert.match(html,/data-panel="controls"/)
})

test('the stub ends the card: Get Updates, then four links, each a mark and a short name',()=>{
  const line = html.slice(html.indexOf('class="credit"'))
  const links = [...line.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map(([,attrs,inner])=>
    [attrs.match(/href="([^"]+)"/)[1],inner.replace(/<[^>]+>/g,''),attrs,inner])
  // Read in order: Contribute and Discord, then RenderBoy and the author.
  assert.deepEqual(links.map(([href,text])=>[href,text]),
    [['https://github.com/earthtojake/swingverse','Contribute'],['https://discord.gg/WaTgK5aXce','Discord'],
      ['https://renderboy.dev/?ref=swingverse','RenderBoy'],['https://x.com/earthtojake','earthtojake']])
  // The last two read out in full.
  assert.deepEqual(links.map(([,,attrs])=>attrs.match(/aria-label="([^"]+)"/)?.[1]),
    [undefined,undefined,'Made with RenderBoy','Made by @earthtojake'])
  // Each opens apart from the game, without a hold on it, and a gamepad
  // reaches each. The words name it; its mark is hidden from a screen reader.
  for (const [,,attrs,inner] of links) {
    assert.match(attrs,/target="_blank" rel="noopener"/)
    assert.match(attrs,/\bdata-pad\b/)
    assert.match(inner,/^<svg class="[^"]+" aria-hidden="true"|^<svg aria-hidden="true"/)
    assert.match(inner,/<span>.+<\/span>$/)
  }
  // Only the corner's Discord link is the .discord one.
  assert(!line.includes('class="discord"'))
  // The stub's own look (stub.css): a dark ink band, the label in the
  // heading face in the sun's colour, a field 16px or more so a phone does
  // not zoom, Join and the links a thumb's height, the links two to a row
  // and four in a row once the stub is 400 pixels wide, wherever it is.
  const stub = readFileSync(new URL('../src/game/input/stub.css',import.meta.url),'utf8')
  const block = selector => stub.match(new RegExp('^'+selector.replace(/[.[\]="()]/g,'\\$&')+' \\{([^}]+)\\}','m'))?.[1] ?? ''
  assert.match(block('.stub'),/container:stub \/ inline-size;/)
  assert.match(block('.stub'),/background:var\(--stub-ink\);/)
  assert.match(block('.stub .signup label'),/font:italic 800 26px\/\.95 'Barlow Condensed'/)
  assert.match(block('.stub form.signup input'),/font:500 16px\/1 Barlow/)
  assert.match(block('.stub form.signup input'),/height:44px;/)
  assert.match(block('.stub form.signup button'),/min-height:44px;/)
  assert.match(block('.stub .credit'),/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(stub,/@media \(pointer:coarse\) \{\n  \.stub \.credit a \{height:44px\}\n\}/)
  assert.match(stub,/@container stub \(min-width:400px\) \{\n  \.stub \.credit \{grid-template-columns:repeat\(4,auto\)/)
})

// The stub, built from one place, is on two cards only: the pause menu's
// main page and the race's results card. The leaderboard, the menu's other
// pages, a course's cards and the loading screen have none (the loading
// screen has the RenderBoy link alone, renderboy.test.mjs).
test('the stub is on the pause card and the results alone',()=>{
  const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
  assert.match(read('src/game/input/menu.js'),/\$\{stubMarkup\(signup\)\}`/)
  const panel = read('src/game/routes/panel.js')
  assert.match(panel,/<\/section>\n  \$\{stubMarkup\(__SIGNUP__\)\}`/)
  assert.match(panel,/fill\(get\(':scope > \.stub'\), 'results'\)/)
  assert.doesNotMatch(panel,/class="news"/)
  // Shown with the results, hidden with the board.
  assert.match(panel,/get\('\.board \.back'\)\.hidden = direct\n    get\(':scope > \.stub'\)\.hidden = true/)
  assert.match(panel,/host\.dataset\.from = 'results'\n    get\(':scope > \.stub'\)\.hidden = false/)
  // And back with them from the board, by its Back.
  assert.match(panel,/results\.hidden = false\n      \/\/ [^\n]*\n      get\(':scope > \.stub'\)\.hidden = false/)
  assert.match(read('src/game/routes/race.css'),/\.ink-controls \.race>\.stub\[hidden\] \{display:none\}/)
  const main = read('src/main.js')
  assert.doesNotMatch(main,/signup-loading|stub\(/)
  const card = read('src/game/courses/card.js')
  assert.doesNotMatch(card,/stub/)
  for (const page of ['src/game/live.js','src/crowd/card.js','src/game/input/guide.js','src/game/input/outfits.js'])
    assert.doesNotMatch(read(page),/stubMarkup|stub\(/,page)
  // Only 'menu' and 'results' are sent: the two sources the list takes.
  for (const source of [panel,read('src/game/input/overlay.js')])
    for (const [,said] of source.matchAll(/(?:stub|fill)\([^)]*?'(\w+)'\)/g)) assert(['menu','results'].includes(said),said)
})

test('every page of the menu stands in the middle of the height: at the right edge on a desktop, in the middle on a touch screen',()=>{
  const race = readFileSync(new URL('../src/game/routes/race.css',import.meta.url),'utf8')
  const dialog = css.match(/^\.ink-controls dialog \{([^}]+)\}/m)[1]
  assert.match(dialog,/margin:auto;/)
  assert.match(dialog,/inset:var\(--top\) var\(--right\) var\(--bottom\) var\(--left\);/)
  assert.match(dialog,/width:min\(440px,calc\(100% - var\(--left\) - var\(--right\) - 20px\)\);/)
  // A desktop, 720 pixels wide or more: at the right edge, the row's, but
  // the results card and the big map.
  assert.match(css,/@media \(min-width:720px\) \{\n  \.ink-controls:not\(\.touch\) dialog:not\(:has\(>\.race\[data-from="results"\]:not\(\[hidden\]\),>\.atlas:not\(\[hidden\]\)\)\) \{\n    margin-right:calc\(var\(--gx\) - 9px\);/)
  // No lid over the row: paused, the row steps back.
  assert.doesNotMatch(css+race,/--lid/)
  // Held sideways, wide: the stub beside the page, its holes down its edge.
  const wide = css.slice(css.indexOf('@media (min-width:520px) and (min-aspect-ratio:1/1) {'))
  const block = wide.slice(0,wide.indexOf('\n}\n'))
  assert.match(block,/dialog>article:first-child \{grid-template-columns:minmax\(0,1fr\) 232px\}/)
  assert.match(block,/>\.stub::before \{inset:0 auto 0 -1px;/)
  const raceWide = race.slice(race.indexOf('@media (min-width:520px) and (min-aspect-ratio:1/1) {'))
  assert.match(raceWide.slice(0,raceWide.indexOf('\n}\n')),/\.ink-controls \.race>\.stub \{flex:0 0 284px;/)
})

test('paused, the HUD steps back: the map, the clock, the row, the radio and the credit',()=>{
  assert.match(css,/^body:has\(\.ink-controls dialog\[open\]\) :is\(\.ink-route,\.ink-controls \.corner,\.ink-live,\.ink-city,#made-with,\.ink-radio:not\(\.open\)\) \{display:none!important\}$/m)
})

test('the results keep their height and the card scrolls, so the stub never covers their buttons',()=>{
  const race = readFileSync(new URL('../src/game/routes/race.css',import.meta.url),'utf8')
  assert.match(race,/^\.ink-controls \.race \.results:not\(\[hidden\]\) \{flex-shrink:0\}$/m)
  assert.match(race,/^\.ink-controls \.race>\.stub \{flex:none\}$/m)
  assert.match(race,/article\.race:not\(\[hidden\]\) \{[^}]*overflow-y:auto/)
  assert.match(race,/^\.ink-controls \.race \.results footer \{position:sticky;bottom:0;/m)
  // The card's own footers are its sections': the stub is a footer too, and
  // none of their rules reach it.
  assert.doesNotMatch(race,/\.ink-controls \.race footer/)
})
