import * as T from 'three'
import { cuttingTable } from './atelier.js'
import { movement } from './movement.js'
import { spool } from './tailor.js'
import { hairSpring } from './hair.js'
import { cut } from './cut.js'
import { print } from './print.js'
import { denim, redye } from './denim.js'
import { suitTextures } from './suit-material.js'
import { loadFfh, pinFfh, ffhPlaceholder } from './ffh-suit.js'
import { suitShell, suitShellReady } from './suit-shell.js'
import { dusk, outfit, dress } from './wardrobe.js'
import { applyRaisedHood } from './hood.js'
import { expansionSettings } from '../expansion/settings.js'
import { layers, depth } from './layers.js'
import { droplets } from './wet.js'
import { wallContacts } from './climb.js'
import { cadence, poseHold } from './cadence.js'
import { director } from './phases.js'
import { figureShadows } from './shade.js'
import { bounded } from './bounded.js'
import { dance } from './dance.js'
import { createAnimOverlay } from './anim-overlay.js'

const u = value => ({value})

// Release the temporary cutting patterns and scan geometry before play.
// `sewn` is the figure already cut from this model elsewhere (cut.js).
function assemble(asset, uniforms, look, sewn = null) {
  const table = cuttingTable(asset)
  uniforms.scan = u(table.source.material.map)
  const actor = table.finish(layers(uniforms, look.portrait, look.accent), sewn ?? cut(table, look))
  if (look.accent) accent(actor, look.accent)
  actor.castShadow = true
  actor.customDepthMaterial = depth(uniforms)

  // Track each outlet with the same two weights as the tailored cuff.
  const exits = [1,-1].map(side => {
    const {p,w} = spool(table,side)
    const sockets = []
    for(let i=0; i<w.length; i+=2){
      const index = table.index[w[i]]
      const point = p.clone().multiplyScalar(.001).applyMatrix4(actor.skeleton.boneInverses[index])
      sockets.push({point,bone:table.bones[index],weight:w[i+1]})
    }
    return sockets
  })
  return { actor, bones:table.bones, bind:table.bind, exits }
}

// A person's own colour on the jacket's turquoise details (Rook keeps hers).
// The parts are listed so a new outfit can paint them again after dyeing.
const pool = [0x3c,0xde,0xd3]
function accent(actor, hex) {
  const pigment = actor.geometry.getAttribute('pigment').array
  const own = [hex>>16,hex>>8&255,hex&255].map(v=>v/255), at = []
  for (let i = 0; i < pigment.length; i += 4) {
    if (pool.every((v,k) => Math.abs(pigment[i+k]*255-v) < .5)) {
      at.push(i)
      pigment.set(own,i)
    }
  }
  actor.userData.accent = {at, own}
}

// Work in local space with the feet on the floor and forward along +Z.
// `look` is a person other than Rook: their face, skin, hair and painted
// features (see people/). Without one, the player is Rook. `sewn`, if
// given, is their figure cut already (cut.js, away()).
export function makePlayer(asset, shared = {}, look = {}, sewn = null) {
  const root = new T.Group()
  root.name = 'Rook'
  root.add(asset.scene)
  // A person may stand a little taller or shorter: the drawn figure only.
  if (look.height) asset.scene.scale.setScalar(look.height)
  const uniforms = {
    sun:u(new T.Vector3(.26,.225,-.94).normalize()), paint:u(1), wind:u(.65), studio:u(0),
    night:u(0), lit:u(1), time:u(0), ...shared,
    art:u(print()), twill:u(denim()),
    suitFabric:u(suitTextures().fabric), suitMetal:u(suitTextures().metal),
    suitLeather:u(suitTextures().leather),
    ffhMap:u(ffhPlaceholder()), ffhNorm:u(ffhPlaceholder()), ffhReady:u(0), ffhMethod:u(0),
    look:u(new T.Vector4()), motion:u(new T.Vector4()), recognition:u(new T.Vector3()),
    expressiveLenses:u(0), fpBody:u(0),
    flow:u(new T.Vector3()), curlLag:u(new T.Vector3()), damp:u(new T.Vector2(-1e4,0))
  }
  const {actor,bones,bind,exits} = assemble(asset,uniforms,look,sewn)
  // Its own shadow from fewer triangles, once play has begun (shade.js).
  figureShadows.add(actor)
  const feet = [new T.Vector3(), new T.Vector3()]
  const eyes = new T.Vector3()
  const table = {bones,bind}
  const animate = movement({table,root,uniforms,feet,eyes})
  const groove = dance(table.rig)
  const overlay = createAnimOverlay(bones,root)
  const follow = hairSpring(table,root)
  const hold = poseHold(bones)
  const direct = director()
  const bounds = bounded({table,root,feet,eyes})
  const wrists = [new T.Vector3(), new T.Vector3()]
  const where = new T.Vector3()
  const draft = new T.Vector3()
  const up = new T.Vector3(0,1,0)
  let spray,eyesHeld=false
  const player={root,update,wear,setHood,feet,eyes,wrists,action:null,limits:null,wallContacts:wallContacts(table),cadence,pace:hold.pace,
    get outfit(){return worn},
    get hoodUp(){return hoodUp},
    // The customizer's studio light (layers.js): this figure only, so
    // the city and everyone in it keep the hour they are in. Crowd
    // actors share this uniform object; the preview hides the city and
    // switches it off on close, before they are seen again.
    studio(on){uniforms.studio.value=on?1:0},
    // Expressive lenses, own persisted pause toggle (default off;
    // public use): default 0 keeps the shipped lens behaviour exact.
    setExpressiveLenses(on){uniforms.expressiveLenses.value=on?1:0},
    setAnimSource(source){overlay.setSource(source)},
    // Eyes Open intro: lenses open, gaze centred, while the drawn
    // loading lenses land on them (main.js introFrame).
    holdEyesOpen(on){eyesHeld=!!on;if(eyesHeld)uniforms.look.value.set(0,0,0,0)},
    // First-person body (layers.js): 1 while the lens is in first
    // person, so this actual rigged body is drawn with only the
    // head kinds discarded -- arms, hands, chest, legs and feet
    // in the equipped suit (A/B/C alike). The lens drives it from
    // the blend; crowd copies get their own 0.
    setFirstPersonBody(on){uniforms.fpBody.value=on?1:0;overlay.setFirstPerson(on)},
    // Continuous flip/roll/twist angles for the FP camera (acrobat.js).
    bodyTurn:animate.bodyTurn,
    get expressiveLenses(){return uniforms.expressiveLenses.value>0},
    toggleDance:groove.toggle,playDance:groove.play,get danceName(){return groove.current},
    get dancing(){return groove.active},get travel(){return groove.travel},
    flipDance:groove.flip,pattern}
  // An outfit repaints the colours as cut, once, when it changes. The
  // first change keeps a copy of them; until then the figure is untouched.
  let worn = null, cut = null // null: even Dusk paints once, for its back logo
  // The raised hood (hood.js): always cut, shown/hidden live. Seeded
  // from the kept setting; main.js drives later toggles via setHood.
  let hoodUp = expansionSettings.hoodUp
  // A baked suit is worn as the fitted MakeHuman shell (suit-shell.js),
  // swapped in for the tailored figure; until its chunk lands (or if it
  // cannot), the tailored figure's baked paint groups stand in. Every
  // other outfit -- jackets and procedural suits -- is the tailored
  // figure exactly as before, restored by visibility alone.
  const shells = new Map(), shellJobs = new Map()
  let shellWanted = null, wearLoad = null
  const applyShell = () => {
    let shown = false
    for (const [method, mesh] of shells) {
      if (!mesh) continue
      mesh.visible = method === shellWanted
      shown ||= mesh.visible
    }
    actor.visible = !shown
  }
  // {cached, ready} for the shell half of wearing a baked suit:
  // cached when its geometry is already decoded (this actor's mesh
  // or the shared cache), ready once the mesh is in or has failed
  // (the tailored figure then stands in, as before).
  function setShell(method) {
    shellWanted = method
    if (!method) {
      applyShell()
      return {cached:true, ready:Promise.resolve(true)}
    }
    const cached = !!shells.get(method) || suitShellReady(look.id, method)
    if (!shells.has(method)) {
      shells.set(method, null)
      shellJobs.set(method, suitShell(look.id, actor, method).then(mesh => {
        if (!mesh) { shells.delete(method); shellJobs.delete(method); applyShell(); return false }
        shells.set(method, mesh)
        actor.parent.add(mesh)
        figureShadows.add(mesh)
        applyShell()
        return true
      }))
    }
    applyShell()
    return {cached, ready:shellJobs.get(method) ?? Promise.resolve(true)}
  }
  // Wearing a set returns its load state, {cached, ready}, for the
  // customizer's hologram placeholder: a jacket or procedural suit
  // is painted at once (cached), a baked suit is cached only when
  // its textures and shell geometry are both already decoded, and
  // ready resolves when both have landed (or failed to the fallback).
  // Re-wearing the set already on returns the same pending load, or
  // cached once it has settled, so hovering it again shows nothing.
  // `equipped` marks the set actually chosen (equip, restore, first
  // wear) rather than merely previewed: its baked atlas is pinned
  // in the texture cache (ffh-suit.js), so browsing other suits
  // cannot evict it and restoring it never flashes the fallback.
  // The pin is set before the already-on return, because equipping
  // the suit just hovered is exactly that case.
  function wear(set, equipped = false) {
    if (typeof set === 'string') set = outfit(set)
    set ||= dusk
    if (equipped) pinFfh(set.suit?.baked ?? null)
    if (set === worn)
      return wearLoad && !wearLoad.settled ? wearLoad
        : {cached:true, ready:Promise.resolve(true)}
    const pigment = actor.geometry.getAttribute('pigment')
    cut ??= pigment.array.slice()
    dress(pigment.array,cut,actor.userData.parts,set,actor.geometry.getAttribute('position').array)
    applyRaisedHood(pigment.array,cut,actor.userData.parts,set,hoodUp)
    const own = actor.userData.accent
    if (own && !set.suit) for (const i of own.at) pigment.array.set(own.own,i)
    pigment.needsUpdate = true
    if (set.trousers !== worn?.trousers) redye(uniforms.twill.value,set)
    const textures = set.suit?.baked ? loadFfh(uniforms, set.suit.baked)
      : {cached:true, ready:Promise.resolve(true)}
    const shell = setShell(set.suit?.baked ?? null)
    worn = set
    const load = {cached:textures.cached && shell.cached, settled:false,
      ready:Promise.all([textures.ready, shell.ready]).then(() => true)}
    load.ready.then(() => { load.settled = true })
    wearLoad = load
    return load
  }
  // Hood up/down at once, no re-cut and no reload: repaint only the
  // raised shell's paint group on the figure as dressed. Before the
  // first wear there is nothing painted yet; wear() applies it then.
  function setHood(up) {
    hoodUp = !!up
    if (!worn || !cut) return hoodUp
    const pigment = actor.geometry.getAttribute('pigment')
    if (applyRaisedHood(pigment.array,cut,actor.userData.parts,worn,hoodUp))
      pigment.needsUpdate = true
    return hoodUp
  }
  // What others drawn as this person share with this one (crowd/actors.js):
  // the tailored mesh, its colours as cut, the rig's bind pose, the wrist
  // sockets, and the uniforms, with the frame the skeleton hangs in.
  function pattern() {
    root.updateMatrixWorld(true)
    const top = bones.find(b => !b.parent?.isBone)
    const hang = root.matrixWorld.clone().invert().multiply(top.parent.matrixWorld)
    cut ??= actor.geometry.getAttribute('pigment').array.slice()
    return { mesh:actor, bones, bind, exits, uniforms, hang, cut, parts:actor.userData.parts, accent:actor.userData.accent }
  }
  // The offline capture build can measure the rig between replayed ticks.
  if(typeof __CAPTURE__!=='undefined' && __CAPTURE__) {
    player.bones=bones
    player.bind=bind
    player.uniforms=uniforms
    globalThis.rook=player
  }
  // Last finite pose: one transient NaN bone (a division by a
  // zero dt/tension upstream) otherwise enters the pose-hold and
  // the restore path and the model vanishes until reset
  // (Nathan 2026-12-26). Validate after every solver has run;
  // restore the last good pose instead of drawing NaN.
  const goodPose = new Float64Array(bones.length*7)
  let goodPoseReady = false
  function guardFinitePose() {
    let finite = true
    for (let i = 0, k = 0; i < bones.length; i++, k += 7) {
      const {quaternion:q, position:p} = bones[i]
      if (!Number.isFinite(q.x+q.y+q.z+q.w+p.x+p.y+p.z)) { finite = false; break }
      goodPose[k]=q.x; goodPose[k+1]=q.y; goodPose[k+2]=q.z; goodPose[k+3]=q.w
      goodPose[k+4]=p.x; goodPose[k+5]=p.y; goodPose[k+6]=p.z
    }
    if (finite) { goodPoseReady = true; return }
    if (!goodPoseReady) return
    for (let i = 0, k = 0; i < bones.length; i++, k += 7) {
      bones[i].quaternion.set(goodPose[k],goodPose[k+1],goodPose[k+2],goodPose[k+3])
      bones[i].position.set(goodPose[k+4],goodPose[k+5],goodPose[k+6])
    }
    root.updateMatrixWorld(true)
  }
  function update(t,dt,speed,reset,action) {
    player.action=action
    // The solvers read the motor's state through one place: see phases.js.
    action=direct(action,dt,reset)
    bounds.restore()
    hold.restore()
    animate(t,dt,speed,reset,action)
    if(eyesHeld)uniforms.look.value.set(0,0,0,0)
    // G: dance in place. Any step, jump or swing hands the figure back.
    const dancing=groove(dt,!action || action.mode==='ground',speed,reset)
    // Free-movement/swing pose overlay (crouch, emotes, vault, catch...):
    // additive on the solvers' pose, skipped while a dance owns the body.
    if(!dancing && overlay.apply(t,dt,action,reset)) root.updateMatrixWorld(true)
    if(dancing) root.updateMatrixWorld(true)
    follow(dt,reset,uniforms.curlLag.value)
    // A dance holds the whole figure between drawings: the hips move on every
    // beat, and a body held above live hips would shake against them. Only
    // a glide keeps its feet live, as they slide along the floor. The tick
    // the dance hands the motor its half turn is a new drawing: a held pose
    // would face the old way for a frame.
    const still=dancing && !groove.travel
    if(hold.apply(t,dt,reset,action,feet.stunt || (groove.turned ? 'turn' : still ? 'dance' : null))) root.updateMatrixWorld(true)
    // Last, so whatever pose was drawn or held, it stays out of the walls.
    if(player.limits) bounds.apply(dt,reset,action,player.limits)
    guardFinitePose()
    const velocity = action?.velocity || where.set(0,0,speed).applyAxisAngle(up,root.rotation.y)
    draft.lerp(velocity,reset ? 1 : 1-Math.exp(-dt*13))
    uniforms.flow.value.copy(draft).applyAxisAngle(up,-root.rotation.y)
    for(let i=0; i<2; i++) {
      wrists[i].setScalar(0)
      for(const {point,bone,weight} of exits[i]){
        wrists[i].addScaledVector(where.copy(point).applyMatrix4(bone.matrixWorld),weight)
      }
    }
    // Wrists are the real rig's in both views: the web leaves
    // from the actual hand the player sees in first person.
    // Eyes likewise, re-read after overlay/hold/bounds so the
    // first-person camera locks to the head as drawn.
    animate.refreshEyes?.()
    feet.stroke=0
    if(action?.mode==='swim' || spray?.active || (reset && spray)) {
      spray ??= droplets(root,bones,feet,uniforms)
      spray.update(t,dt,reset,action)
    }
  }
  return player
}
