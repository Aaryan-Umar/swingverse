import { createScene, durations, lengths, starts, guard } from './sound/scene.js'
import { count, held, file, entry } from './sound/phrases.js'

// priority: how the browser is to rank the download beside its others
// ('low': behind them), where it ranks them at all.
async function fetched(url,priority) {
  const response = await fetch(url,priority ? {priority} : undefined)
  if (!response.ok) throw new Error('Audio unavailable ('+response.status+')')
  return response.arrayBuffer()
}

async function decode(ctx,bytes,seconds) {
  const buffer = await ctx.decodeAudioData(bytes)
  // Decoders without gapless MP3 support leave the encoder/decoder delay.
  const delay = buffer.duration-seconds>.022 ? 1105/48000 : 0
  return {buffer,delay}
}

// The samples a second the city's sheet is recorded at (scripts/sound), and
// kept at once decoded, on every device.
const RATE = 48000

// What decodes the city's sheet: a context that plays nothing, so one a
// page may make before any key or tap, of a single frame at the sheet's own
// rate. The sheet it decodes plays in the context a tap makes whatever that
// one's rate: every place in it is given in seconds, and a source reads it
// at its own rate. null where the browser has none: the sheet is then
// decoded by the context that plays it.
function bench() {
  try { return new OfflineAudioContext(1,1,RATE) } catch { return null }
}

// The city's sheet is decoded once and kept. at: the context that decodes
// it; early: fetched behind the page's other downloads.
async function load(at,early) {
  const bytes = await fetched(new URL('../out/sound/crossings.mp3',import.meta.url),early ? 'low' : undefined)
  return {city:await decode(at,bytes,lengths.city)}
}
// The score, once it is chosen on the radio's tuner and not before: its
// phrases are kept as they come, a few megabytes of MP3, and decoded as the
// song reaches them. All of them are fetched at once: once the music plays,
// no phrase waits on the network.
function loadScore() {
  return Promise.all(Array.from({length:count},(_,i)=>fetched(new URL(`../out/sound/rooftops-${i}.mp3`,import.meta.url))))
}

// One Sound switch for the score and everything else, on unless turned off
// in this browser. A browser that turned either off when they were two
// switches ('swing-music') starts with it off.
const key = 'swing-sound', older = 'swing-music'
// The music's own switch (the radio's tuner, and M), kept in its own setting.
const tuneKey = 'swing-tune'
const score = new Set(['music','lift','drive'])
function stored(on) {
  try {
    if (on === undefined) return localStorage.getItem(key) !== 'off' && localStorage.getItem(older) !== 'off'
    localStorage.removeItem(older)
    if (on) localStorage.removeItem(key)
    else localStorage.setItem(key,'off')
  } catch { /* Storage unavailable. This page only. */ }
  return true
}

function tuned(on) {
  try {
    if (on === undefined) return localStorage.getItem(tuneKey) !== 'off'
    if (on) localStorage.removeItem(tuneKey)
    else localStorage.setItem(tuneKey,'off')
  } catch { /* Storage unavailable. This page only. */ }
  return true
}

// Call start, toggle or set synchronously inside a user gesture. Before then
// there is no AudioContext and no per-frame audio work. The city's sheet
// alone may be there already: ahead() fetches and decodes it without one.
export function createSound({act = null} = {}) {
  const cue = createScene()
  const playing = new Map()
  const heard = stored()
  // Two levels, the music and the rest. Sound is both; Music, the music
  // alone, which is the radio (radio/index.js) unless the score is chosen.
  let tune = tuned()
  const on = { music:heard && tune, effects:heard }
  let ctx, master, mix, bank, loading, last, generation=0
  let enabled = false, audible = false
  // A page that makes no sound (silence): no audio clock, nothing fetched.
  let silent = false
  // Whether the score is the music; until when it plays on, fading out,
  // once it is not; and its phrases, fetched the first time it is chosen.
  let chosen = false, until = 0, scoring = null, notes = null
  const playsScore = () => chosen && on.music
  // The score's level: up as it is chosen, down as it is left, a gentle
  // crossfade with the radio's own.
  function level(time = .011) {
    if (!audible) return
    const now = ctx.currentTime
    mix.effects.level.gain.setTargetAtTime(+on.effects,now,.011)
    mix.music.level.gain.setTargetAtTime(+playsScore(),now,playsScore() ? Math.max(time,.011) : time)
    if (!chosen) until = Math.max(until,now+Math.max(time*6,.1))
  }
  function fetchScore() {
    if (!chosen || !enabled) return
    scoring ??= loadScore().then(music=>{ notes = music }).catch(error=>{
      scoring = null
      console.warn('Could not load the score',error)
    })
  }
  function stop() {
    if (!audible) return
    audible = false
    const end = ctx.currentTime+.075
    master.gain.setTargetAtTime(0,ctx.currentTime,.011)
    for (const {source} of playing.values()) source.stop(end)
    playing.clear()
    const fading = master
    setTimeout(()=>fading.disconnect(),130)
  }
  // The city's sheet, asked for once: ahead of any tap (ahead), or by the
  // first one where that came sooner, or where nothing decodes without it.
  // One that could not be had is asked for again by the tap after.
  function sheet(early = false) {
    if (loading) return
    const at = bench() ?? ctx
    if (!at) return
    loading = load(at,early).then(data=>{
      bank = data
    }).catch(error=>{
      loading = null
      // A tap had started the sound: it waits for another.
      if (enabled) {
        enabled = false
        ctx.suspend()
      }
      console.warn('Could not load sound',error)
    })
  }
  // The sheet fetched and decoded before the first key or tap, which then
  // has only the audio clock to start. Decoded, its 220 seconds are 42 MB of
  // the page's memory, and more than that again while they are decoded: the
  // most the sound ever asks for at once, and a first tap is when the rest
  // of the page asks most. Called as the page starts, it is over while
  // the page still holds little. It is fetched behind the page's other
  // downloads, and nothing waits for it. With the sound off nothing is
  // fetched, as ever.
  function ahead() {
    if ((on.music || on.effects) && globalThis.AudioContext) sheet(true)
  }
  // No sound on this page, whatever its switches say: said before ahead()
  // or the first key or tap, so that no audio clock is ever started and
  // nothing is fetched or decoded. The switches read off and stay off, and
  // what the browser keeps of them is not written: the page after has the
  // player's own.
  function silence() {
    if (ctx || loading) return
    silent = true
    on.music = on.effects = false
  }
  function start() {
    if (silent) return false
    if (!on.music && !on.effects) {
      if (enabled) {
        enabled = false
        stop()
        setTimeout(()=>{ if (!enabled) ctx.suspend() },160)
      }
      return enabled
    }
    if (!globalThis.AudioContext || enabled && ctx.state === 'running') return enabled
    act?.('sound')
    ctx ??= new AudioContext({latencyHint:'interactive'})
    enabled = true
    // Without a user gesture the context stays suspended until the next one.
    ctx.resume().catch(() => {})
    sheet()
    fetchScore()
    return enabled
  }
  // The Sound switch: everything on or off, the score only if it is wanted.
  function set(value) {
    if (silent) return false
    on.effects = value
    on.music = value && tune
    stored(value)
    level()
    return start()
  }
  // The radio's tuner: the score as the music, or not, faded in or out.
  function soundtrack(value) {
    if (chosen === !!value) return
    chosen = !!value
    level(.15)
    // Chosen in a pause, it is fetched then, to be ready as play goes on.
    fetchScore()
  }
  function toggle() {
    return set(!on.effects)
  }
  // The music's switch. With the sound off, it turns both on.
  function toggleMusic() {
    if (silent) return false
    tune = !on.music
    tuned(tune)
    return set(on.effects || tune)
  }
  // A sound made on the spot, such as the checkpoint bell: play(context, output).
  function effect(play) {
    if (audible && on.effects && ctx.state === 'running') play(ctx,mix.effects.level)
  }

  // The score's voice has no one source. Each phrase is decoded as the one
  // before it begins, set on the audio clock to follow it, and let go once it
  // has played: two phrases are held, never the song.
  function scored(at,now,left) {
    const gain = ctx.createGain()
    gain.gain.value = left
    gain.connect(mix.music.level)
    // The song's first bar falls on a whole sample frame of the audio clock.
    const zero = Math.round((now-at)*ctx.sampleRate)
    const phrases = new Map()
    const source = {loop:true,stop(when) {
      for (const {source} of phrases.values()) source?.stop(when)
      phrases.clear()
    }}
    return {source,gain,left,rate:1,at:now-zero/ctx.sampleRate,began:now,zero,phrases}
  }
  // Called on every frame of the score. The phrase after the one sounding is
  // on the audio clock some thirteen seconds before its turn, so frames that
  // come seconds late leave no hole.
  function follow(voice,now) {
    const {phrases,zero} = voice
    const first = held(voice.at+now-voice.began)
    for (const n of phrases.keys()) if (n<first) phrases.delete(n)
    for (const n of [first,first+1]) {
      if (phrases.has(n)) continue
      const turn = {}
      phrases.set(n,turn)
      // Decoding empties the bytes it is given: it gets a copy.
      decode(ctx,notes[file(n)].slice(0),lengths.music).then(({buffer,delay})=>{
        // The voice stopped, or the phrase went by, while it was decoding.
        if (phrases.get(n)!==turn) return
        const cue = entry(n,zero,ctx.currentTime,ctx.sampleRate)
        if (!cue) return
        const source = turn.source = ctx.createBufferSource()
        source.buffer = buffer
        let out = voice.gain
        if (cue.skip>guard/2) {
          // Part-way in, as the music starts or after a stall: no click.
          out = ctx.createGain()
          out.gain.setValueAtTime(0,cue.when)
          out.gain.linearRampToValueAtTime(1,cue.when+.03)
          out.connect(voice.gain)
        }
        source.connect(out)
        source.onended = ()=>source.disconnect()
        source.start(cue.when,delay+cue.skip)
      }).catch(error=>console.warn('Could not load sound',error))
    }
  }

  function submit(id,name,at,rate,loop,left,right) {
    const now = ctx.currentTime
    // The score and its overdubs only while it is chosen, or fading out;
    // with Music off it keeps its place, silent, as before.
    if (score.has(name) && !(notes && (chosen || now < until))) return
    let voice = playing.get(id)
    if (!voice && name==='music') {
      voice = scored(at,now,left)
      playing.set(id,voice)
    } else if (!voice) {
      const {pair} = mix[score.has(name)?'music':'effects']
      const {buffer,delay} = bank.city
      const start = starts[name]+delay
      const duration = durations[name]
      // An overdub joins the score where the audio clock has it: the game's
      // clock falls behind whenever frames are dropped. Eight bars divide the song.
      const lead = playing.get('music')
      if (lead && (name==='lift' || name==='drive')) at = (lead.at+now-lead.began)%duration
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.playbackRate.value = rate
      const gain = ctx.createGain()
      gain.gain.value = left
      source.connect(gain)
      const other = ctx.createGain()
      other.gain.value = right
      gain.connect(pair,0,0)
      source.connect(other).connect(pair,0,1)
      if (loop) {
        source.loopStart = start
        source.loopEnd = start+duration
        source.loop = true
        source.start(now,start+at)
      } else {
        if (at<.05) at=0
        source.start(now,start+at)
        source.stop(now+(duration-at)/rate)
      }
      voice = {source,gain,other,left,right,rate,at,began:now}
      playing.set(id,voice)
    } else {
      if (Math.abs(voice.left-left)>.0004) {
        voice.gain.gain.setTargetAtTime(left,now,.016)
        voice.left = left
      }
      if (voice.other && Math.abs(voice.right-right)>.0004) {
        voice.other.gain.setTargetAtTime(right,now,.016)
        voice.right = right
      }
      if (Math.abs(voice.rate-rate)>.0002) {
        voice.source.playbackRate.setTargetAtTime(rate,now,.026)
        voice.rate = rate
      }
    }
    if (voice.phrases) follow(voice,now)
    voice.tick = generation
  }

  function update(state) {
    if (!enabled || !bank) return
    if (state.paused || document.hidden) { stop(); return }
    const now = ctx.currentTime
    if (audible && (state.t<last || state.t-last>.55)) stop()
    if (!audible) {
      master = ctx.createGain()
      master.gain.value = 0
      master.gain.setTargetAtTime(1,now,.068)
      master.connect(ctx.destination)
      // A limiter on the whole mix, before the master gain: a cast at
      // the ear over full wind and the score can sum past full scale,
      // and this holds those peaks under it. The threshold is high
      // (-2 dB, hard knee, 20:1) so nothing quieter is touched, and
      // the 2 dB of headroom covers the attack's overshoot, there
      // being no lookahead. The master gain stays last, so the fade
      // in and out and muting silence whatever the limiter lets
      // through, and stopping still disconnects the one node. A
      // browser with no compressor gets the mix as it was.
      const limiter = ctx.createDynamicsCompressor?.()
      if (limiter) {
        limiter.threshold.value = -2
        limiter.knee.value = 0
        limiter.ratio.value = 20
        limiter.attack.value = .002
        limiter.release.value = .15
        limiter.connect(master)
      }
      mix = {}
      for (const part in on) {
        const level = ctx.createGain(), pair = ctx.createChannelMerger(2)
        level.gain.value = part === 'music' ? +playsScore() : +on[part]
        level.connect(limiter ?? master)
        pair.connect(level)
        mix[part] = {level,pair}
      }
      audible = true
    }
    last = state.t
    generation++
    cue(state,submit)
    for (const [id,voice] of playing) {
      if (voice.tick!==generation) {
        if (voice.source.loop) voice.source.stop()
        playing.delete(id)
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop() })
  return { ahead, silence, start, toggle, toggleMusic, soundtrack, set, effect, update, get enabled(){return enabled},
    get on(){return on.effects},
    get music(){return on.music},
    // Whether the score's phrases are here, fetched once it was chosen.
    get scored(){return !!notes},
    // The audio context, once a tap has made one: the radio plays through it.
    get context(){return ctx} }
}
