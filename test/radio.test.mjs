import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stations, band, dial, nearest, signal, playable, perHour, country, allowed } from '../src/radio/stations.js'
import worker, { country as told } from '../worker/index.js'

test('every station plays from its own HTTPS stream and links to its own site', () => {
  const ids = new Set()
  for (const s of stations) {
    assert.ok(!ids.has(s.id), s.id)
    ids.add(s.id)
    assert.match(s.listen, /^https:\/\//)
    assert.ok(s.listen.includes(s.site.replace(/^www\./,'')), s.id)
    assert.ok(s.mhz >= band.low && s.mhz <= band.high && Math.round(s.mhz*10)%2 === 1, s.id+' is not an FM channel')
    assert.ok(s.streams.length > 0, s.id)
    for (const stream of s.streams) {
      assert.match(stream.url, /^https:\/\//, s.id)
      assert.ok(['audio/aac','audio/mpeg'].includes(stream.type), s.id)
      assert.ok(stream.kbps > 0 && stream.kbps <= 192, s.id)
    }
    // Lightest first, for phones.
    const rates = s.streams.map(x => x.kbps)
    assert.deepEqual(rates, [...rates].sort((a,b) => a-b), s.id)
  }
  // Along the dial, low to high, and one station to start on.
  const along = stations.map(s => s.mhz)
  assert.deepEqual(along, [...along].sort((a,b) => a-b))
  assert.equal(stations.filter(s => s.home).length, 1)
})

// Made-up stations, for a dial of more than one.
const made = (id, mhz) => ({id, name:id.toUpperCase(), mhz, kind:'Test', site:'example.com', listen:'https://example.com/',
  streams:[{url:`https://example.com/${id}.aac`, type:'audio/aac', kbps:48}, {url:`https://example.com/${id}`, type:'audio/mpeg', kbps:128}]})
const several = [made('test-c', 104.3), made('test-a', 88.1), made('test-b', 96.5)]

test('the dial holds WFUV alone, the station it starts on, and more stations along it by frequency', () => {
  assert.deepEqual(dial().map(s => s.id), ['wfuv'])
  assert.ok(dial()[0].home)
  assert.deepEqual(dial(several).map(s => s.id), ['test-a','test-b','test-c'])
  assert.equal(several[0].id, 'test-c', 'The dial changed the list it was given')
})

test('the needle finds the nearest station, which comes in as it nears', () => {
  const near = nearest(90.6, stations)
  assert.equal(near.station.id, 'wfuv')
  assert.ok(Math.abs(near.off-.1) < 1e-9)
  assert.equal(nearest(105, several).station.id, 'test-c')
  assert.equal(nearest(92, several).station.id, 'test-a')
  assert.equal(nearest(93, several).station.id, 'test-b')
  assert.equal(signal(0), 1)
  assert.equal(signal(.3), 0)
  assert.equal(signal(2), 0)
  assert.ok(signal(.05) > signal(.15) && signal(.15) > 0)
})

test('a browser without AAC gets the MP3 streams alone', () => {
  const none = () => ''
  for (const s of [...stations, ...several]) assert.ok(playable(s, none).every(x => x.type === 'audio/mpeg'), s.id)
  const wfuv = stations.find(s => s.id === 'wfuv')
  assert.deepEqual(playable(wfuv, () => 'probably').map(x => x.kbps), [64,128])
})

test('an hour at 64 kbps is under thirty megabytes', () => {
  assert.equal(perHour(64), 29)
  assert.equal(perHour(128), 58)
})

test('the radio stays off in the UK, the EU and the rest of the EEA', () => {
  for (const code of ['GB','IE','FR','DE','NL','ES','IT','PL','SE','NO','IS','LI','JE','T1'])
    assert.equal(allowed(code, 'America/New_York'), false, code)
  for (const code of ['US','CA','AU','JP','BR','CH','IN'])
    assert.equal(allowed(code, 'Europe/London'), true, code)
  // No country said: a clock in a European zone counts as Europe.
  assert.equal(allowed(null, 'Europe/Berlin'), false)
  assert.equal(allowed('XX', 'Atlantic/Canary'), false)
  assert.equal(allowed(null, 'America/Chicago'), true)
  assert.equal(allowed(null, ''), true)
})

test('the page reads its country from its own Server-Timing header', () => {
  assert.equal(country([{serverTiming:[{name:'cfL4',description:'x'},{name:'country',description:'GB'}]}]), 'GB')
  assert.equal(country([{serverTiming:[{name:'country',description:'gb'}]}]), 'GB')
  assert.equal(country([{serverTiming:[]}]), null)
  assert.equal(country([{}]), null)
  assert.equal(country([]), null)
  assert.equal(country([{serverTiming:[{name:'country',description:'<b>'}]}]), null)
})

test('the Worker names the country on the page alone, and ?country= only off Cloudflare', async () => {
  const ASSETS = {async fetch(){ return new Response('<!doctype html><title>game</title>',{headers:{'Content-Type':'text/html'}}) }}
  const timing = async (url, cf) => {
    const request = new Request(url)
    if (cf) Object.defineProperty(request, 'cf', {value:cf})
    return (await worker.fetch(request, {ASSETS})).headers.get('Server-Timing')
  }
  assert.equal(await timing('https://example.com/', {country:'US'}), 'country;desc=US')
  // Cloudflare's word stands: the address cannot change it.
  assert.equal(await timing('https://example.com/?country=GB', {country:'US'}), 'country;desc=US')
  // Served on a computer, with no Cloudflare: ?country= tries another.
  assert.equal(await timing('https://example.com/?country=gb'), 'country;desc=GB')
  assert.equal(await timing('https://example.com/'), null)
  assert.equal(await timing('https://example.com/?country=<x>'), null)
  assert.equal(told(new Request('https://example.com/'), new URL('https://example.com/')), null)
})

test('U opens the tuner, nothing else in the game uses it, and a gamepad reaches it with LT+D-pad up', () => {
  const src = p => readFileSync(new URL('../src/'+p, import.meta.url), 'utf8')
  const controls = src('game/controls.js')
  assert.equal(controls.match(/KeyU/g)?.length, 1)
  assert.match(controls, /KeyU:'openRadio'/)
  assert.equal(controls.match(/'openRadio'/g)?.length, 1)
  // A pad's LT+D-pad up/down are U/M, in play and paused (the tuner
  // pauses the game, so the chord must close it too; gamepad.test.mjs).
  const pad = src('game/input/gamepad.js')
  assert.equal(pad.match(/invoke\('openRadio'\)/g)?.length, 2)
  assert.equal(pad.match(/invoke\('toggleMusic'\)/g)?.length, 2)
  // The pill is kept through a pause with keep(), whose pieces a gamepad's
  // D-pad walks to by default.
  assert.match(src('game/input/keep.js'), /pad = true/)
  assert.match(src('radio/index.js'), /aria-keyshortcuts="U"/)
})

test('the soundtrack is a station beside the radio\'s, and alone where the radio is not offered', () => {
  const src = p => readFileSync(new URL('../src/'+p, import.meta.url), 'utf8')
  const radio = src('radio/index.js')
  assert.match(radio, /const SCORE = \{id:'score', name:'Soundtrack', kind:'Swingverse', score:true\}/)
  assert.match(radio, /const list = allowed\(country\(\)\) \? dial\(\) : \[\]/)
  assert.match(radio, /const sources = \[\.\.\.list, SCORE\]/)
  // The station where the radio is offered, unless the score was chosen.
  assert.match(radio, /let tuned = sources\.find\(s => s\.id === read\(\)\) \?\? home \?\? SCORE/)
  assert.match(radio, /sound\.soundtrack\(true\)/)
  assert.match(radio, /sound\.soundtrack\(false\)/)
  // Without the radio, as in a capture, the score is the music.
  assert.match(src('main.js'), /if\(!tuner\)sound\.soundtrack\(true\)/)
})

test('the radio makes no crackle, and no static as a station is asked for', () => {
  const grain = readFileSync(new URL('../src/radio/grain.js', import.meta.url), 'utf8')
  const radio = readFileSync(new URL('../src/radio/index.js', import.meta.url), 'utf8')
  assert.doesNotMatch(grain + radio, /crackle/i)
  assert.match(radio, /const noise = !on \? 0 : \(moving \? STATIC\*\(1-near\) : 0\)\+BED\*clear/)
})

test('the source holds only the stations in the game, with nothing to strip as it is built', () => {
  const source = readFileSync(new URL('../src/radio/stations.js', import.meta.url), 'utf8')
  assert.equal(source.match(/\bid:'/g).length, stations.length)
  assert.doesNotMatch(readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8'), /radio/i)
})

test('under the map, as wide as it: an On/Off switch for the radio and the tuner\'s button; the pause menu has the switch too', () => {
  const src = p => readFileSync(new URL('../src/'+p, import.meta.url), 'utf8')
  const overlay = src('game/input/overlay.js'), styles = src('game/input/controls.css')+src('game/live.js')
  // No music button in the top row.
  assert.doesNotMatch(overlay, /class="music"/)
  assert.doesNotMatch(styles, /\.music\b/)
  // M is the music's switch, the radio or the soundtrack.
  assert.match(src('game/controls.js'), /KeyM:'toggleMusic'/)
  assert.match(src('main.js'), /toggleMusic\(\)\{sound\.toggleMusic\(\);sync\(\)\}/)
  const radio = src('radio/index.js'), css = src('radio/radio.css')
  // The switch: a real button, pressed when on, named in words and saying
  // On or Off on its face, with M as its key.
  assert.match(radio, /<button type="button" class="radio-switch" aria-pressed="false" aria-keyshortcuts="M">/)
  assert.match(radio, /onOff\.setAttribute\('aria-pressed',String\(on\)\)/)
  assert.match(radio, /onOff\.setAttribute\('aria-label',`\$\{name\}: \$\{on \? 'On' : 'Off'\}`\)/)
  assert.match(radio, /onOff\.querySelector\('span'\)\.textContent = on \? 'On' : 'Off'/)
  assert.match(radio, /onOff\.addEventListener\('click',e=>\{\n    music\(\)/)
  // As wide as the map, each button 44 pixels tall, the switch 46 wide,
  // with a ring round the one the keyboard is on.
  assert.match(css, /^  width:var\(--map\);$/m)
  assert.match(css, /\.ink-radio \.radio-bar \{display:flex;align-items:center;gap:2px;width:100%;height:44px;container:radio\/inline-size\}/)
  // The tuner is placed as the menu's pages are, fixed to the screen: the
  // bar's container holds no fixed card (it would make it the card's box).
  assert.doesNotMatch(css.match(/^\.ink-radio \{[^}]+\}/m)[0], /container/)
  assert.match(css, /\.ink-radio \.radio-tuner \{\n  position:fixed;\n  top:50%;\n  left:50%;/)
  assert.match(css, /width:min\(380px,calc\(100vw - var\(--left\) - var\(--right\) - 2\*var\(--gx\)\)\)/)
  assert.doesNotMatch(css, /--edge/)
  assert.match(css, /\.ink-radio \.radio-bar button \{\n  position:relative;\n  isolation:isolate;\n  height:44px;/)
  assert.match(css, /\.ink-radio \.radio-switch \{flex:none;width:46px;/)
  assert.match(css, /\.ink-radio \.radio-bar button:focus-visible::before \{box-shadow:0 0 0 2px var\(--pop\)\}/)
  // Off, both stay, dimmed, and opening the tuner turns the radio on.
  assert.match(radio, /WORD = \{off:'Off'/)
  assert.match(radio, /on \? tuned\.name : name/)
  assert.match(radio, /if \(!sound\.music\) music\(\)/)
  assert.match(css, /\[data-status="off"\] \.radio-bar button::before \{background:/)
  assert.match(css, /\[data-status="off"\] \.lamp \{background:#262236/)
  // The pause menu's settings end with the same switch.
  assert.match(src('game/input/menu.js'), /\{do:'toggleMusic', name:'Radio', label:'Radio', show:onOff\('music','radio','quiet'\)\}\n\]/)
})
