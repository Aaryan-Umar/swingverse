// A stand-in for the browser's audio graph, for tests of what the sound sets
// on the audio clock. It records every source started, and decodes when told.
import {lengths} from '../src/sound/scene.js'

// audio.started: every source, as {when, offset, phrase (-1: the city's sheet),
// stopped (the audio time it was told to stop, or Infinity), fade (the time a
// fade-in of its own begins), at (the audio time start() was called)}.
// audio.hold: true keeps decodes waiting until audio.release().
// audio.extra: seconds a decoder without gapless support leaves in a file.
// audio.broken: a phrase whose file will not decode.
// audio.asked: how each fetch was to be ranked beside the others, or undefined;
// audio.benches: the rate of every context made only to decode, in order;
// audio.rates: the rate of the context each decode was asked of.
// audio.refused: true and no context that only decodes can be made.
// audio.missing: true and no file can be fetched.
// audio.gains, audio.mergers, audio.limiters: every such node made, in
// order; a node's `out` is what it last connected to, `disconnected`
// whether disconnect() was called, and a parameter's `target` the last
// value setTargetAtTime was asked for.
// offline: false for a browser with no context that only decodes.
// compressor: false for a browser with no DynamicsCompressor.
export function fakeAudio({rate=48000,time=5,offline=true,compressor=true}={}){
  const audio={started:[],decodes:[],fetched:[],hold:false,extra:0,broken:null,warnings:[],ctx:null,
    asked:[],benches:[],rates:[],refused:false,missing:false,gains:[],mergers:[],limiters:[]}
  const waiting=[]
  audio.release=()=>{for(const go of waiting.splice(0))go()}
  const param=node=>({value:1,setTargetAtTime(v){this.target=v},setValueAtTime(v,when){if(!v)node.fade=when},linearRampToValueAtTime(){}})
  const node=extra=>({connect(to){this.out=to;return to},disconnect(){this.disconnected=true},...extra})
  const gain=()=>{const made=node({kind:'gain'});made.gain=param(made);audio.gains.push(made);return made}
  // A file is known by its size: the city's sheet one byte, phrase n of the
  // score n+2. Decoding takes the bytes away, as a browser does, and what is
  // decoded is at the rate of the context asked.
  function decode(at,file){
    const phrase=file.byteLength-2
    structuredClone(file,{transfer:[file]})
    audio.decodes.push(phrase)
    audio.rates.push(at.sampleRate)
    const decoded=()=>{
      if(phrase===audio.broken)throw Error('Unable to decode')
      return {duration:phrase<0?0:lengths.music+audio.extra,phrase,sampleRate:at.sampleRate}
    }
    return audio.hold?new Promise(done=>waiting.push(done)).then(decoded):Promise.resolve().then(decoded)
  }
  // A context that only decodes: it has no clock to start and makes no source.
  class OfflineAudioContext{
    constructor(channels,frames,rate){
      if(audio.refused)throw Error('NotSupportedError')
      this.sampleRate=rate
      audio.benches.push(rate)
    }
    decodeAudioData(file){return decode(this,file)}
  }
  class AudioContext{
    currentTime=time
    sampleRate=rate
    state='running'
    destination=node({kind:'destination'})
    constructor(){
      audio.ctx=this
      if(!compressor)this.createDynamicsCompressor=undefined
    }
    resume(){return Promise.resolve()}
    suspend(){return Promise.resolve()}
    decodeAudioData(file){return decode(this,file)}
    createGain(){return gain()}
    createChannelMerger(){const made=node({kind:'merger'});audio.mergers.push(made);return made}
    createDynamicsCompressor(){
      const made=node({kind:'limiter'})
      for(const name of ['threshold','knee','ratio','attack','release'])made[name]=param(made)
      audio.limiters.push(made)
      return made
    }
    createBufferSource(){
      const ctx=this
      const source=node({playbackRate:param({}),
        start(when,offset=0){
          Object.assign(source,{when,offset,phrase:source.buffer.phrase,stopped:Infinity,at:ctx.currentTime,fade:source.out?.fade})
          audio.started.push(source)
        },
        stop(when=ctx.currentTime){source.stopped=Math.min(source.stopped,when)}})
      return source
    }
  }
  // Sets the stand-in in place of the browser's; the function returned puts back what was there.
  audio.install=()=>{
    const names=['AudioContext','OfflineAudioContext','document','fetch'], before=names.map(name=>globalThis[name]), warn=console.warn
    globalThis.AudioContext=AudioContext
    globalThis.OfflineAudioContext=offline?OfflineAudioContext:undefined
    globalThis.document={hidden:false,addEventListener(){}}
    globalThis.fetch=async (url,options)=>{
      const name=String(url).split('/').pop(), phrase=/^rooftops-(\d+)\.mp3$/.exec(name)
      audio.fetched.push(name)
      audio.asked.push(options?.priority)
      if(audio.missing)return {ok:false,status:503}
      return {ok:true,arrayBuffer:async()=>new ArrayBuffer(phrase?2+Number(phrase[1]):1)}
    }
    console.warn=(...words)=>audio.warnings.push(words)
    return ()=>{
      names.forEach((name,i)=>{globalThis[name]=before[i]})
      console.warn=warn
    }
  }
  return audio
}

// Lets fetches and decodes that are ready come back.
export const settle=()=>new Promise(done=>setImmediate(done))
