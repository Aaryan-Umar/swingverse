// The pause menu's main page: six tiles (Account, Multiplayer, the
// Leaderboard, Map, Controls and Restart), the settings from one list as
// round switches, the radio's among them, and no list of controls, which
// have a page of their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { markup, SETTINGS, setting, offered } from '../src/game/input/menu.js'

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
  assert.match(setting(pick('quality'),{quality:'low'}),/aria-label="Graphics: Low"/)
  assert.match(setting(pick('toggleAssist'),{assist:true}),/aria-pressed="true" aria-label="Auto camera, follows you"/)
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
  assert.deepEqual(shown('touch',everything),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','Vibrate','Traffic','People','Style','Hood','Dev mode','Radio'])
  assert.deepEqual(shown('touch',{pulse:false, fullscreen:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','Traffic','People','Style','Hood','Dev mode','Radio'])
  assert.deepEqual(shown('keys',{...everything, rumble:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','Fullscreen','Traffic','People','Style','Hood','Dev mode','Radio'])
  assert.deepEqual(shown('controller',{...everything, rumble:true}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','Vibrate','Fullscreen','Traffic','People','Style','Hood','Dev mode','Radio'])
  assert.deepEqual(shown('controller',{...everything, rumble:false}),['Sound','Sky','Weather','Health','Graphics','Auto cam','View','Fullscreen','Traffic','People','Style','Hood','Dev mode','Radio'])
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
  assert.match(setting(dev,{devMode:true}),/aria-pressed="true" aria-label="Dev mode, show test suit variants A to Q, freeze capture and expressive lenses"/)
  assert.match(css,/dialog>article:first-child \.settings \{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
  assert.match(css,/dialog>article:first-child \.settings button \{[^}]*min-height:54px/)
  assert.match(css,/\[data-do="toggleDevMode"\]\[aria-pressed="true"\]/)
  const freeze = SETTINGS.find(s=>s.do==='copyFreezeReport')
  assert.equal(offered(freeze,'keys',everything,{devMode:false}),false,'freeze log hidden with Dev mode off')
  assert.equal(offered(freeze,'keys',everything,{devMode:true}),true,'freeze log shown only in Dev mode')
  assert.match(markup({state:{devMode:false}}),/data-do="copyFreezeReport"[^>]* hidden>/)
  assert.doesNotMatch(markup({state:{devMode:true}}),/data-do="copyFreezeReport"[^>]* hidden>/)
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
