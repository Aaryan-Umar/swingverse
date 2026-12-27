// How a pack (the scene, or one person) is cut into the blocks it is
// served in: named by the pack's hash, each block a slice at its offset
// in the pack, so the page reassembles the pack in place
// (src/delivery.js). Used by vite.config.js; kept apart so tests can
// cut synthetic packs without a build.
import {createHash} from 'node:crypto'

// No block is larger than this: a few load in parallel, and a retry
// re-sends one block, not the pack.
export const STEP=4*1024*1024

// Paintings only one city draws, by name: the flight mural hangs in
// Sunset City's roof studio (src/world/studio.js), so Manhattan never
// decodes it (src/main.js passes a null target) — yet as one pack it
// still downloaded its 2 MB. Its range is cut out as its own part,
// tagged with the painting's name, and the page fetches that part only
// when the painting has a target (src/load.js). The pack file itself
// is unchanged, so the asset bundle and `npm run pack` are too.
const OPTIONAL=['flight']

// The optional paintings' ranges in a scene pack, as
// [{name,offset,length}]. Anything that is not a scene pack — a
// person's pack, the CI stub — has none, and is cut plain.
export function optionalPaintings(pack,names=OPTIONAL){
  try{
    const size=pack.readUInt32LE(0)
    if(size<2||4+size>pack.length)return []
    const {paintings}=JSON.parse(pack.subarray(4,4+size))
    if(!Array.isArray(paintings))return []
    const ranges=[]
    let offset=4+size
    for(const [name,length] of paintings){
      if(typeof name!=='string'||!Number.isInteger(length)||length<0||
        offset+length>pack.length)return []
      if(names.includes(name))ranges.push({name,offset,length})
      offset+=length
    }
    return ranges
  }catch{return []}
}

// The parts a pack is served in. Cuts fall at the optional ranges'
// edges as well as every STEP, so an optional range is never shared
// with bytes every city needs; its parts carry `when`, the painting
// that must have a target for the part to be fetched.
export function splitPack(pack,optional=[]){
  const slug=createHash('sha256').update(pack).digest('hex').slice(0,16)
  const cuts=[...new Set([0,pack.length,
    ...optional.flatMap(({offset,length})=>[offset,offset+length])])]
    .filter(at=>at>=0&&at<=pack.length).sort((a,b)=>a-b)
  const parts=[]
  for(let i=0;i+1<cuts.length;i++){
    const from=cuts[i],to=cuts[i+1]
    const when=optional.find(r=>from>=r.offset&&to<=r.offset+r.length)?.name
    for(let offset=from;offset<to;offset+=STEP)
      parts.push({url:'./scene/'+slug+'-'+parts.length,offset,
        length:Math.min(STEP,to-offset),...(when?{when}:{})})
  }
  return parts
}
