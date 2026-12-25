// Geometry in metres. Each face has a local X running along the building
// and a local Z pointing from its doors toward the kerb four metres out.
export const asphalt = -19.2, walkY = -19.05
export const crossings = [-120, -42, 35, 109, 183, 257, 331, 405, 479, 553]
export const avenues = [-357, -275, -193, -111, -29, 53, 135, 217, 299, 381]
export const avenue = k => 82 * k - 29
export const halfRoad = z => z === -42 ? 9 : 6
export const bikeway = z => z===405 || z===849

const core = { avenues,crossings,left:-418,right:442,bottom:614 }
const expanded = {
  avenues:Array.from({length:24},(_,i)=>avenue(i-11)),
  crossings:[...crossings,...Array.from({length:9},(_,i)=>627+74*i)],
  left:-992,right:1016,bottom:1280
}
export const grid = borough => borough ? expanded : core

// The inland annex: a narrower grid that carries eighteen of the avenues
// past the last cross street. Low row houses fill the western columns,
// towers around a raised park the rest. Block columns and rows use the
// same numbering as the boroughs. Streets pass beneath the park.
const west=-6, east=10
export const annex = {
  west, east, north:17, south:22,
  heights:{west, east:-1},
  downtown:{west:0, east},
  park:{west:4, east:6, north:18, south:21},
  avenues:Array.from({length:east-west+2},(_,i)=>avenue(west+i)),
  crossings:Array.from({length:6},(_,i)=>1293+74*i),
  left:avenue(west-1), right:avenue(east+2), top:1280, bottom:1724
}
export const inAnnex = (k,n) => k>=annex.west && k<=annex.east && n>=annex.north && n<=annex.south
// The mills: the inland blocks west of the row houses, out to the last
// avenue of the old grid, so the inland edge runs straight across. Its
// streets and pavements are listed after everything older, so the seeded
// details of the rest of the city stay where they were.
export const mills = {
  west:-11, east:annex.west-1, north:annex.north, south:annex.south,
  avenues:Array.from({length:annex.west+11},(_,i)=>avenue(-11+i)),
  crossings:annex.crossings, left:expanded.left, top:annex.top, bottom:annex.bottom
}
export const inMills = (k,n) => k>=mills.west && k<=mills.east && n>=mills.north && n<=mills.south
// The inland district as one rectangle of blocks.
export const inland = {west:mills.west, east:annex.east, north:annex.north, south:annex.south, bottom:annex.bottom}
// The inland elevated line runs above the street south of the park.
const underEl = (j,face) => j===annex.park.south && face==='S' || j===annex.park.south+1 && face==='N'
export const inHeights = (k,n) => inAnnex(k,n) && k<=annex.heights.east
export const inPark = (k,n) => {
  const {west,east,north,south}=annex.park
  return k>=west && k<=east && n>=north && n<=south
}
// Roads covered by the park deck, between its outer kerbs.
export const underPark = (x,z) => {
  const {west,east,north,south}=annex.park
  return x>avenue(west)+9 && x<avenue(east+1)-9 && z>74*north-33 && z<74*south+29
}

// These gaps are deliberate. Leave the viaduct clear, resist lining both
// sides of every street, and keep a view into the canyon by the two alleys.
const planted = {
  '-2/-1': { N: [-18,4], E: [16] },
  '-1/-1': { E: [4, 19] },
  '0/-1':  { E: [-19, 3], W: [17], N: [-17, 6] },
  '1/-1':  { W: [0, 18] },
  '-1/0':  { E: [-19], S: [-17, 5] },
  '0/0':   { W: [-19, 18], S: [-19, 17], E: [-17] },
  '1/0':   { W: [-19], S: [-18] },
  '-1/1':  { N: [-19], E: [6, 19] },
  '0/1':   { N: [-6, 19], E: [6], W: [-19, 4], S: [-19] },
  '1/1':   { W: [16], N: [19] },
  '2/0':   { S: [-18,-6,19] },
  '2/1':   { N: [-17,4], W: [-18] },
  '-2/2':  { E: [-18,5,17], S: [-4,19] },
  '-1/2':  { W: [5,19] },
  '0/2':   { S: [-19,4], W: [-18] },
  '0/3':   { N: [-6,19], E: [-18] },
  '1/3':   { W: [5,19], N: [19] },

  // Small groups in front of the houses and on the sunny sides of the
  // avenue. Keep trees clear of the bridge deck, loading bays and bus stops.
  '-4/-1': { E: [-19,-4] },
  '-3/1':  { E: [-18,6,19] },
  '-4/2':  { S: [-18,-5] },
  '-3/3':  { W: [6,19] },
  '3/-1':  { N: [-18,-6,6], W: [-19,-5] },
  '4/-1':  { W: [-18,-5,7,19] },
  '3/0':   { W: [5,19], S: [-19,-5,7] },
  '3/1':   { E: [-18,5,18] },
  '4/2':   { N: [-19,-5,7], W: [5,19] },
  '3/3':   { E: [-18,-5], N: [-6,6,19] },
  '-4/4':  { S: [-18,-5,7] },
  '-3/4':  { E: [5,19] },
  '-2/4':  { W: [-18,-6,6,19] },
  '-1/4':  { N: [-19,-6] },
  '1/4':   { W: [6,19], S: [-18,-5,7,19] },
  '3/4':   { E: [-18,-5,6] },
  '-4/5':  { E: [-19,-6,7] },
  '-2/5':  { S: [-18,-5] },
  '0/5':   { E: [-19,-6,6,19] },
  '2/5':   { N: [-19,6,18] },
  '4/5':   { W: [-19,-6] },
  '-3/6':  { W: [-18,-6,7,19] },
  '-1/6':  { E: [6,19], N: [-18,-5] },
  '0/6':   { S: [-18,-5,7] },
  '2/6':   { W: [-19,-6,6,19] },
  '3/6':   { N: [-18,-5,7] },
  '-4/7':  { N: [-19,-5,6] },
  '1/7':   { W: [5,19] },
  '3/7':   { E: [-18,-5,6] }
}

// Each pair of shelters serves opposite directions on the same avenue.
const stops = new Set(['-1/1','2/1','0/2','1/2',
  '-3/2','4/0','-2/5','0/4','1/6','3/5'])

// Occasional rows of linden and gingko. Keep a gap in the middle of each
// block where deliveries cross the pavement and the alleys meet the street.
const rows=[[-17,-5],[-19,-6,6,19],[5,19],[-18,6,18],[-18,-6,7],[-17,-6,6,17]]
function plantedRow(x,z,yaw,k,j,face,shelter) {
  if(shelter || z===-55 || z===-29 || k===-5 && j>=0 && j<=3) return []
  const seed=Math.imul(193*k+1171*j+face.charCodeAt(0),0x9e3779b9)
  const v=Math.imul(seed^(seed>>>16),0x21f0aaad)>>>0
  const density=k<=-5 && j<8 ? .083 : k>=5 ? .221 : .165
  if(v/4294967296 > density) return []
  return rows[(v>>>9)%rows.length]
}

// The row-house streets are lined end to end. The shopping avenues
// between them keep a looser rhythm in front of the awnings.
const lined=[[-23,-17,-7,0,7,18,24],[-22,-8,-2,6,18,23],[-24,-18,-6,6,17,23],[-21,-7,1,8,19,24]]
const loose=[[-19,-6,7,19],[-18,6,18],[-20,-7,19]]
function shadedRow(k,j,face,shelter) {
  if(shelter) return []
  const v=Math.imul(Math.imul(311*k+2027*j+face.charCodeAt(0),0x9e3779b9)>>>7,0x21f0aaad)>>>0
  if(face==='N'||face==='S') return lined[v%lined.length]
  return v%5<3 ? loose[(v>>>4)%loose.length] : []
}

function boarding(k,j) {
  if(k<-10||k>11||k===-4 && j>=0 && j<=3) return false
  if(j<=7 && k>=-4 && k<=4) return false
  return (j+2*k+25)%6===2
}

const cafes = new Set(['-1/0/W','1/1/S','-3/2/S','3/1/N',
  '-2/5/E','0/4/S','1/6/S','3/5/N',
  '-7/-1/N','-9/2/S','-11/5/E','-6/4/N','-8/7/W','8/0/N','5/2/S',
  '9/3/N','6/4/W','11/5/N','10/7/S','-9/11/W','-5/10/S','-7/14/S',
  '-3/15/E','-2/9/W','2/11/S','3/14/S','1/16/N','6/10/E','9/9/N',
  '10/15/W','7/14/S'])
const stacks = new Set(['0/1/S','-3/3/E','3/5/E','-7/1/W','-9/7/S',
  '6/2/W','8/6/S','-2/12/E','4/10/W','1/14/N'])
const repairs = new Set(['1/0/E','-2/4/S','-8/5/N','5/3/S','-7/10/E',
  '-4/14/S','10/8/S','7/15/N'])

// The lamps along a pavement's edge, metres from its middle: two to a
// block face, nudged for a shelter, a cafe's tables or a station's
// stairs; a longer face (another map's) carries one about every 26 m.
export function lampOffsets(length,{shelter=false,cafe=false,station=false}={}) {
  if(length<64) return shelter ? [-13, 4] : cafe ? [-13,19] : station ? [-18,18] : [-13,13]
  const n=Math.round(length/26), step=length/n
  return Array.from({length:n},(_,i)=>(i-(n-1)/2)*step)
}

// A face's tree pits, metres from its middle, for another map's faces of
// any length: today's planted rows (plantedRow), one picked a stretch of
// 56 m by seed, and none on a face given to a shelter or a cafe. density:
// the share of stretches planted.
export function treeOffsets(length,seed,{shelter=false,cafe=false,density=.165}={}) {
  if(shelter || cafe || length<14) return []
  const n=Math.max(1,Math.round(length/56)), step=length/n, out=[]
  for(let i=0;i<n;i++) {
    const v=Math.imul(Math.imul(seed+977*i,0x9e3779b9)>>>7,0x21f0aaad)>>>0
    if(v/4294967296 > density) continue
    const mid=(i-(n-1)/2)*step, scale=Math.min(1,step/56)
    for(const t of rows[(v>>>9)%rows.length]) out.push(mid+t*scale)
  }
  return out
}

export function sidewalks(borough=false) {
  const edges = []
  const {crossings}=grid(borough)
  function block(zone,k,j,north,south) {
    const cz = (north + south) / 2
    const cx = 82 * k + 12
    function face(name, x, z, yaw, length) {
      const dist = Math.hypot(x-12,z+2)
      const shelter = zone===2 ?
        name==='E'&&boarding(k+1,j)||name==='W'&&boarding(k,j)
        : name === 'E' ? j===0 && k===-1 || stops.has((k+1)+'/'+j)
        : name === 'W' && (j===0 && k===1 || stops.has(k+'/'+j))
      const address=k+'/'+j+'/'+name
      const cafe=!shelter && cafes.has(address)
      const trees=zone===2 ? cafe || underEl(j,name) ? [] : inHeights(k,j) ? shadedRow(k,j,name,shelter)
        : plantedRow(x,z,yaw,k,j,name,shelter)
        : planted[k+'/'+j]?.[name] ?? []
      const works=stacks.has(address)?1:repairs.has(address)?2:0
      const bike=bikeway(z+10) || bikeway(z-10)
      const station=Math.abs(k)===9 && (z===-55 || z===-29)
      edges.push({
        k,j,x,z,yaw,length,face:name,dist,shelter,cafe,works,bike,station,
        outer:zone>0,borough:zone===2,trees,
        // Avenue faces keep two lamps, staggered across the avenue so
        // no pair stands opposite (the mirrored yaws turn these into
        // a 13 m rhythm); a cross street's face carries one, its
        // opposite number mirrored, a 28 m rhythm between them. Two
        // a face everywhere read as a colonnade down every street.
        lamps: shelter || cafe || station ? lampOffsets(length,{shelter,cafe,station})
          : name==='E' ? [-19,7] : name==='W' ? [6,-20] : [14]
      })
    }
    face('N', cx, north, Math.PI, 56)
    face('S', cx, south, 0, 56)
    face('E', cx+28, cz, Math.PI/2, south-north)
    face('W', cx-28, cz,-Math.PI/2, south-north)
  }
  // Keep the original core in drawing order so the seeded details on its
  // pavements, vehicles and lighting don't shift as new districts come in.
  for (let zone=0; zone<=(borough?2:1); zone++) for (let j=-1;j<crossings.length-2;j++) {
    const north = crossings[j+1] + halfRoad(crossings[j+1]) + 4
    const south = crossings[j+2] - halfRoad(crossings[j+2]) - 4
    const extent=borough?11:4
    for (let k=-extent;k<=extent;k++) {
      if (zone!==(Math.abs(k)>4||j>7 ? 2 : Math.abs(k)>2||j>3 ? 1 : 0)) continue
      block(zone,k,j,north,south)
    }
  }
  // The park keeps its own perimeter walk above the street.
  if (borough) for (let j=annex.north;j<=annex.south;j++) for (let k=annex.west;k<=annex.east;k++) {
    if (!inPark(k,j)) block(2,k,j,74*j-29,74*j+25)
  }
  // The mills come last and say so: lamps and trees take their own turn.
  const older = edges.length
  if (borough) for (let j=mills.north;j<=mills.south;j++) for (let k=mills.west;k<=mills.east;k++) {
    block(2,k,j,74*j-29,74*j+25)
  }
  // The edge columns the completed sheet carries (paving.js): the
  // horizon avenues' outer blocks and the annex's eastern columns,
  // whose roads had no pavement, lamps or parked cars on their outer
  // kerbs and read as empty space. Late, like the mills, so seeded
  // details elsewhere stay put; no buildings stand on them, they are
  // the city's yards.
  if (borough) {
    for (let j=-1;j<crossings.length-2;j++) {
      const north = crossings[j+1] + halfRoad(crossings[j+1]) + 4
      const south = crossings[j+2] - halfRoad(crossings[j+2]) - 4
      block(2,-12,j,north,south)
      block(2,12,j,north,south)
    }
    for (let j=annex.north;j<=annex.south;j++)
      for (const k of [-12,11,12]) block(2,k,j,74*j-29,74*j+25)
  }
  for (let i=older;i<edges.length;i++) edges[i].mills = true
  return edges
}

export function treePits(borough=false) {
  const pits = [], later = []
  for (const { x,z,yaw,trees,mills } of sidewalks(borough)) {
    const dx = Math.round(Math.sin(yaw)), dz = Math.round(Math.cos(yaw))
    for (const p of trees) (mills ? later : pits).push([x+dz*p+3*dx, z-dx*p+3*dz, dx, dz])
  }
  for (const x of [-77,-61,24,94]) pits.push([x,-129,0,-1])
  // A break at each working pier. The older pairs sit opposite the
  // warehouse gates, with room for the promenade behind the grates.
  if (borough) for (const x of [
    -914,-895,-795,-725,-583,-566,-545,-459,-413,-397,
    -248,-232,-217,-166,154,252,269,318,344,427,446,599,648,681,813,838,855,932
  ]) pits.push([x,-129,0,-1])
  return pits.concat(later)
}
