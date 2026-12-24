import test from 'node:test'
import assert from 'node:assert/strict'
import {outfits,outfit,dusk,dress,jacketLogo,logoCoverage,COAT} from '../src/player/wardrobe.js'

const PRINT=11,JACKET=9
const unit=hex=>[(hex>>16)/255,(hex>>8&255)/255,(hex&255)/255]
const jackets=outfits.filter(o=>!o.suit)
const suits=outfits.filter(o=>o.suit)

// Dress synthetic torso-panel vertices: [x,y,z] millimetres in, out
// {rgb,kind} per vertex. The panel as cut is the Dusk jacket blue.
function dressed(set,points){
  const source=Float32Array.from(points.flatMap(()=>[...unit(dusk.jacket),PRINT]))
  const parts=Uint8Array.from(points.map(()=>COAT))
  const positions=Float32Array.from(points.flatMap(p=>p.map(n=>n/1000)))
  const target=source.slice()
  dress(target,source,parts,set,positions)
  return points.map((_,i)=>({rgb:[target[4*i],target[4*i+1],target[4*i+2]],kind:target[4*i+3]}))
}
const near=(rgb,hex,what)=>unit(hex).forEach((v,i)=>
  assert.ok(Math.abs(rgb[i]-v)<.03,what+' channel '+i+': '+rgb+' vs '+hex.toString(16)))
const far=(rgb,hex,what)=>assert.ok(
  unit(hex).some((v,i)=>Math.abs(rgb[i]-v)>.1),what+': '+rgb+' vs '+hex.toString(16))

test('dark jackets get the red elongated logo, light jackets the black chunky one',()=>{
  // Miles' black jacket: red elongated, as in the first reference.
  assert.deepEqual(
    (({shape,colour})=>({shape,colour}))(jacketLogo(outfit('miles'))),
    {shape:'elongated',colour:0xd90429})
  // Chalk's pale jacket: black chunky, as in the second reference.
  assert.deepEqual(
    (({shape,colour})=>({shape,colour}))(jacketLogo(outfit('chalk'))),
    {shape:'chunky',colour:0x101014})
  // The split is jacket lightness: Gold is the only other light jacket,
  // Ember and everything darker take the red elongated spider.
  assert.equal(jacketLogo(outfit('gold')).shape,'chunky')
  for(const id of ['dusk','tide','moss','ember'])
    assert.equal(jacketLogo(outfit(id)).shape,'elongated',id)
  for(const o of jackets){
    const logo=jacketLogo(o)
    assert.ok(logo,o.id+' wears a logo')
    assert.equal(logo.colour,o.backEmblem??(logo.shape==='chunky'?0x101014:0xd90429),o.id)
    assert.ok(logo.centre>1100&&logo.centre<1300,o.id+' centred on the upper-mid back')
  }
  // Suits keep their suit emblems; no jacket logo for them.
  for(const o of suits)assert.equal(jacketLogo(o),null,o.id)
  assert.equal(jacketLogo(null),null)
  assert.equal(jacketLogo(undefined),null)
})

test('the two shapes trace their references: long sweeping legs vs chunky bars',()=>{
  // Elongated: tall upper-leg tips, wide elbows, legs reaching far down.
  assert.ok(logoCoverage('elongated',92,180)>.5,'upper leg tip')
  assert.ok(logoCoverage('elongated',150,62)>.5,'wide elbow')
  assert.ok(logoCoverage('elongated',112,-140)>.5,'long outer leg low down')
  assert.ok(logoCoverage('elongated',0,-120)>.5,'pointed abdomen')
  assert.equal(logoCoverage('elongated',140,-80),0,'no chunky bar')
  // Chunky: blunt vertical bars, a big hexagonal body, nothing far down.
  assert.ok(logoCoverage('chunky',120,140)>.5,'outer bar top')
  assert.ok(logoCoverage('chunky',140,-110)>.5,'outer bar bottom')
  assert.ok(logoCoverage('chunky',40,-80)>.5,'hexagonal abdomen')
  assert.ok(logoCoverage('chunky',0,72)>.5,'round head')
  assert.equal(logoCoverage('chunky',112,-170),0,'no long leg')
  assert.equal(logoCoverage('chunky',0,190),0,'no tall leg')
  // Both are symmetric and empty well outside the back.
  for(const shape of ['elongated','chunky'])
    for(const [x,y] of [[60,40],[120,-60],[30,-100],[150,62]])
      assert.ok(Math.abs(logoCoverage(shape,-x,y)-logoCoverage(shape,x,y))<1e-9,shape+' symmetric')
  assert.equal(logoCoverage('elongated',260,0),0)
  assert.equal(logoCoverage('chunky',0,-260),0)
  // Scale sizes the shape without widening its edge into a blur: a point
  // just outside a leg stays outside at either scale.
  assert.ok(logoCoverage('elongated',56,-100,2)>.5,'scaled leg reaches')
  assert.equal(logoCoverage('elongated',56,-100,1),0)
})

test('every jacket paints its logo large and centred on the back, front untouched',()=>{
  // A synthetic back panel at about the real vertex spacing.
  const points=[]
  for(let y=940;y<=1460;y+=13)for(let x=-180;x<=180;x+=15)points.push([x,y,-120])
  for(const o of jackets){
    const logo=jacketLogo(o)
    const out=dressed(o,points)
    const painted=points.filter((_,i)=>
      unit(logo.colour).every((v,c)=>Math.abs(out[i].rgb[c]-v)<.03))
    // Large: over a hundred vertices at this spacing, spanning most of the
    // back's width and height, centred on x=0.
    assert.ok(painted.length>120,o.id+' logo vertices: '+painted.length)
    const xs=painted.map(p=>p[0]),ys=painted.map(p=>p[1])
    assert.ok(Math.min(...xs)<-110&&Math.max(...xs)>110,o.id+' wide: '+Math.min(...xs)+'..'+Math.max(...xs))
    assert.ok(Math.max(...ys)-Math.min(...ys)>260,o.id+' tall: '+Math.min(...ys)+'..'+Math.max(...ys))
    assert.ok(Math.abs(Math.min(...xs)+Math.max(...xs))<=15,o.id+' centred')
    assert.ok(Math.min(...ys)>900&&Math.max(...ys)<1470,o.id+' stays on the jacket')
    // The bird print is not sampled over the logo or anywhere else.
    for(const v of out)assert.equal(v.kind,JACKET,o.id+' torso group')
    // The front of the same panel takes no logo.
    const [front]=dressed(o,[[0,logo.centre,140]])
    far(front.rgb,logo.colour,o.id+' front')
    assert.equal(front.kind,JACKET,o.id+' front group')
    // A back vertex far from the logo is plain jacket, not logo colour.
    const [corner]=dressed(o,[[-175,960,-60]])
    far(corner.rgb,logo.colour,o.id+' corner')
  }
})

test('Miles and Chalk wear their reference logos; Dusk gains one without changing colour',()=>{
  const [milesBack]=dressed(outfit('miles'),[[0,1185,-140]])
  near(milesBack.rgb,0xd90429,'Miles back spider')
  const [chalkBack]=dressed(outfit('chalk'),[[0,1215,-140]])
  near(chalkBack.rgb,0x101014,'Chalk back spider')
  // Dusk is the figure as first cut: same colours, plus the red logo,
  // and dressing back into it from another set restores exactly that.
  const points=[[0,1185,-140],[0,1185,140],[-175,960,-60]]
  const [back,front]=dressed(dusk,points)
  near(back.rgb,0xd90429,'Dusk back spider')
  near(front.rgb,dusk.jacket,'Dusk front unchanged')
  assert.equal(back.kind,JACKET)
})

test('suits are unaffected by the jacket logo and keep their own emblems',()=>{
  for(const o of suits){
    // Chest and back centres take the suit's emblem colours, never the
    // jacket logo's red or black unless the suit itself calls for it.
    const [chest,back]=dressed(o,[[0,1290,140],[0,1245,-140]])
    // Emblems are fragment-drawn (layers.js suitDetail); the torso dye
    // stays the panel colour and the group names the emblem family.
    near(chest.rgb,o.jacket,o.id+' chest panel')
    near(back.rgb,o.jacket,o.id+' back panel')
    assert.ok((chest.kind>=23&&chest.kind<=28)||chest.kind===29||chest.kind===42||chest.kind===44,o.id+' emblem paint group '+chest.kind)
  }
  // The suit back spider is the elongated shape: its long outer leg
  // reaches a point the old round emblem never covered, in the suit's
  // own back colour (Classic red, not the jacket logo's).
  const classic=outfit('classic')
  const [leg]=dressed(classic,[[87,1136,-140]])
  near(leg.rgb,classic.jacket,'Classic back panel dye')
  assert.equal(leg.kind,29,'Classic baked torso group (Q method)')
})
