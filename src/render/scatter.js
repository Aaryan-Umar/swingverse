import { DataTexture, LinearFilter } from 'three'

// Pools of colour above the neighbourhoods. A lit street is narrow from
// the pavement but fills the lower part of its canyon with reflected light.
// Store the plan once and integrate it up to the visible wall in dust.frag.
// Rose was the most saturated dye (green .11) and read neon magenta
// against the others, especially pooled over whole districts in the
// island plan; lifted toward a lit-sign pink. Still the rose accent.
export const dyes={cyan:[.04,.66,1],blue:[.03,.21,1],rose:[1,.20,.36],
  violet:[.55,.18,1],apricot:[1,.47,.19],peach:[1,.31,.18]}

// A plan n cells wide over span metres, centred on the origin, and rows
// cells deep (a shallower plan keeps the rows from the top: z is counted
// from the middle of the square one). light() lays an elliptic pool of one
// dye, r across x and w across z.
export function plan(n,rows=n,span=5600){
  const ink=new Uint8Array(n*rows*4)
  function light(x,z,r,w,dye,level){
    const a=n*(.5+x/span),b=n*(.5+z/span),u=n*r/span,v=n*w/span
    const hi=Math.min(n,a+u),end=Math.min(rows,b+v)
    for(let j=Math.max(0,Math.floor(b-v));j<end;j++){
      const dz=(j+.5-b)/v
      let i=Math.max(0,Math.floor(a-u))
      for(;i<hi;i++){
        const dx=(i+.5-a)/u
        const q=dx*dx+dz*dz
        if(q>=1)continue
        const m=level*255*(1-q)*(1-q)/(1+1.7*q)
        const index=(j*n+i)*4
        for(let c=0;c<3;c++)ink[index+c]=Math.min(255,ink[index+c]+Math.round(m*dye[c]))
      }
    }
  }
  return {ink,light}
}

export function scatter(){
  const n=448
  const {ink,light}=plan(n)
  let seed=9851023
  const rand=()=>((seed=Math.imul(16807,seed)+1|0)>>>0)/4294967296
  const {cyan,blue,rose,violet,apricot,peach}=dyes
  // High glass downtown, a warmer waterfront across from it, violet
  // manufacturing blocks under and to either side of the elevated line.
  light(193,122,339,427,blue,.85)
  light(135,197,112,291,cyan,1.1)
  light(58,319,120,184,rose,.76)
  light(-142,111,243,347,violet,.72)
  light(-275,-31,241,195,cyan,.67)
  light(-40,-883,1092,546,apricot,1.33)
  light(598,-912,466,346,apricot,.99)
  light(-130,-773,204,261,peach,1.7)
  light(-674,-934,381,381,cyan,.55)
  light(1381,512,381,313,rose,.58)
  light(900,1053,583,461,blue,.73)
  light(-386,1471,347,474,cyan,.7)
  light(-773,648,542,462,rose,.49)
  const street=[blue,cyan,violet,blue,rose,apricot,cyan,peach]
  for(let z=-17;z<24;z++)for(let x=-21;x<=21;x++){
    const a=x*82+53,b=z*74+35
    if(b< -116&&b> -690||rand()<.74)continue
    const dye=b< -690 && rand()<.66 ? apricot : street[Math.floor(rand()*street.length)]
    const r=92+111*rand()
    const along=rand()<.48
    light(a,b,r*(along?1.27:.66),r*(along?.57:1.3),dye,.18+.74*rand())
    if(rand()<.39)light(a,b,along?93:25,along?23:166,dye,.62)
  }
  const map=new DataTexture(ink,n,n)
  map.magFilter=map.minFilter=LinearFilter
  map.name='Street light on haze'
  map.needsUpdate=true
  return {value:map}
}
