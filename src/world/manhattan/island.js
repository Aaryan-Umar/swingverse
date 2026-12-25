import { terraces } from './terraces.js'
import { Block } from '../borough/plan.js'
import { build } from '../borough/build.js'
import { riverfront, ornaments, patina } from './haze.js'
import { iron, makeIron } from '../borough/iron.js'
import { paving } from './paviors.js'

// Heights along the six avenues, measured from the studio roof across
// the river. The old exchange, radio hall and glazed sail stand proud of
// the shoulders of the bank. The low valley keeps the last sunlight.
const profile=[
  [ 39, 25, 49, 29, 53, 30, 27, 42, 31, 16, 20, 37, 47, 38, 47, 25],
  [ 65, 85, 61, 78, 46, 58, 63, 51, 40, 29, 26, 66, 45, 72, 78, 63],
  [ 94, 28,122, 93,134, 67,126, 86, 75, 53, 39,102,152, 45,124, 81],
  [142,174,140,114,143,170,112,174, 35, 66, 58, 76,166,293,143,156],
  [175,193,221,214,187,165,335,152,117, 75, 65, 74,138,209, 42,224],
  [212,198,324,170,212,253,202,169,139, 67, 72, 68,198,238,159,243]
]

const squares=new Set([11,12,28,29,45,33,56,78])
// Blocks carrying an expansion landmark (SUNSET_LANDMARKS in
// expansion/landmarks.js: NYPL, Flatiron, Grand Central, Empire
// State, One WTC, the two brownstone rows). The landmark shell and
// its explorable interior own the block; backdrop masses here put
// a shop row across the landmark's street door (QA walk-in probe),
// so the block stays a paved plaza around the shell.
export const landmarkSlots=new Set([3,4,9,10,22,49,92])
function district(k,n){
  const slot=16*n+k
  if(landmarkSlots.has(slot))return 'landmark'
  if(slot===70||slot===61||slot===82)return 'royal'
  if(squares.has(slot))return 'gardens'
  if(n<2)return 'seaport'
  return k<5?'battery':k<10?'bourse':'orchestra'
}

function address(ctx,k,n,name,layout){
  const p=new Block(ctx,k,n,name,layout)
  p.benches=ctx.benches??=[]
  p.cafe=ctx.cafe??=[]
  p.carts=ctx.carts??=[]
  return p
}

function* sites(ctx,program){
  const {art}=program
  for(let n=0;n<6;n++)for(let k=0;k<16;k++){
    const name=district(k,n)
    const p=address(ctx,k,n,name,{
      x:-920+118*k,z:-775-96*n,width:94,depth:72,
      seed:0x39791a+Math.imul(18739,n)+Math.imul(16987,k)
    })
    p.cap=profile[n][k]
    art[name]?.(p)
    yield p
  }

  yield* terraces(ctx)
  const parcels=[]
  for(const section of ['roads','wharf']){
    function plot(x,z,width,depth){
      const k=parcels.length
      const p=address(ctx,k,-1,section,{x,z,width,depth,pave:false,seed:0x653e05+k*59723})
      parcels.push(p)
      return p
    }
    art[section]?.(ctx,plot)
  }
  yield* parcels
}

export function island(ctx,art){
  let lanes
  function decorate(p){
    if(!p.pave)return
    art.commerce?.(p)
    if(p.district==='terrace')return
    art.fixtures?.(p)
    art.fresco?.(p)
    iron(p)
    art.rooftops?.(p)
    if(p.district!=='gardens'&&p.district!=='royal'&&p.district!=='landmark'){
      art.alleys?.(p)
      lanes.dress(p)
    }
  }
  function materials(ctx){
    const solid=ornaments(ctx)
    lanes=paving(ctx)
    const palette={solid,quay:solid,decks:patina(ctx,lanes.material)}
    for(const [name,fn] of Object.entries(art)){
      if(name.endsWith('Material'))palette[name.slice(0,-8)]=fn(ctx)
    }
    return palette
  }
  build(ctx,{name:'Island',art,sites,fronts:riverfront,makeIron,materials,decorate})
  art.transit?.(ctx)
}
