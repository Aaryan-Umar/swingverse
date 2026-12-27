// Stride-style locomotion settings: shaping in the default 'hybrid'
// animation mix, and the Dev Anim lab's pure 'stride' source.
//
// The control scheme (ids, labels, ranges, steps, defaults) mirrors
// Stride by Jake (@jakeackerm), patch.gg/jakey/stride, release 0.2.3,
// read from its public API (GET patch.gg/api/v1/projects/jakey/stride,
// latest_release.block.controls). Stride is MIT-licensed; credit to
// Jake / jakey/stride. No Stride code is bundled — this module is an
// original implementation of the same controls as additive shaping on
// top of the game's clips (anim-overlay.js). The default 'hybrid'
// mix already uses its ground/vault/climb presets; the Dev lab
// compares that mix vs Mixamo vs SupaVoxel/Mesh2Motion vs Stride.
// Licence record: ASSET-LICENCES.md.

// id, label, min, max, step, default (, unit) — as published by the API.
export const STRIDE_CONTROLS = [
  {id:'weight',label:'Weight',min:-1,max:1,step:.05,default:0,essential:true},
  {id:'presentation',label:'Feminine to masculine',min:-1,max:1,step:.05,default:0,essential:true},
  {id:'handling',label:'Responsiveness',min:0,max:1,step:.05,default:1,essential:true},
  {id:'height',label:'Height',min:145,max:207,step:1,default:175,unit:'cm'},
  {id:'build',label:'Build',min:-1,max:1,step:.05,default:0},
  {id:'proportions',label:'Proportions',min:-1,max:1,step:.05,default:0},
  {id:'footwork',label:'Light feet',min:-1,max:1,step:.05,default:0},
  {id:'cadence',label:'Cadence',min:-1,max:1,step:.05,default:0},
  {id:'swing',label:'Arm swing',min:-1,max:1,step:.05,default:0},
  {id:'elbow',label:'Elbow bend',min:-1,max:1,step:.05,default:0},
  {id:'carriage',label:'Arm spacing',min:-1,max:1,step:.05,default:0},
  {id:'energy',label:'Energy',min:-1,max:1,step:.05,default:0},
  {id:'swagger',label:'Swagger',min:-1,max:1,step:.05,default:0},
  {id:'confidence',label:'Confidence',min:-1,max:1,step:.05,default:0},
  {id:'bank',label:'Turn lean',min:-1,max:1,step:.05,default:0},
  {id:'stride',label:'Stride length',min:-1,max:1,step:.05,default:0},
  {id:'posture',label:'Forward lean',min:-1,max:1,step:.05,default:0},
  {id:'bounce',label:'Vertical motion',min:-1,max:1,step:.05,default:0},
  {id:'relax',label:'Arm looseness',min:-1,max:1,step:.05,default:0},
  {id:'pace',label:'Run speed',min:-1,max:1,step:.05,default:0},
  {id:'lean',label:'Running lean',min:-1,max:1,step:.05,default:0}
]
const CONTROL = new Map(STRIDE_CONTROLS.map(c => [c.id,c]))

// Validate a partial settings object against the API ranges: unknown
// ids dropped, values clamped and snapped to the published step.
export function strideSettings(overrides={}) {
  const out = {}
  for (const c of STRIDE_CONTROLS) {
    let v = overrides?.[c.id]
    if (!Number.isFinite(v)) v = c.default
    v = Math.min(c.max,Math.max(c.min,v))
    out[c.id] = Math.round(Math.round(v/c.step)*c.step*1e4)/1e4
  }
  return out
}

// Tuned for this game (GTA/PS5-Spider-Man read: athletic, heavy enough
// to feel planted, quick handling so turns stay responsive). Ground is
// the everyday gait; vault carries the same style over obstacles with
// more energy and reach; climb slows cadence, adds weight and presses
// posture into the wall.
export const STRIDE_PRESETS = {
  ground: strideSettings({weight:.35,presentation:.3,handling:.85,
    height:178,build:.2,footwork:.25,cadence:.15,swing:.3,elbow:.4,
    carriage:-.2,energy:.5,swagger:.1,confidence:.6,bank:.45,
    stride:.45,posture:.2,bounce:-.2,relax:-.3,pace:.2,lean:.55}),
  vault: strideSettings({weight:.1,presentation:.3,handling:1,
    height:178,build:.2,footwork:.55,cadence:.3,swing:.6,elbow:.25,
    carriage:.15,energy:.85,swagger:0,confidence:.75,bank:.2,
    stride:.7,posture:.55,bounce:.3,relax:-.1,pace:.35,lean:.7}),
  climb: strideSettings({weight:.55,presentation:.3,handling:.7,
    height:178,build:.2,footwork:-.15,cadence:-.35,swing:.2,elbow:.55,
    carriage:.3,energy:.3,swagger:0,confidence:.5,bank:0,
    stride:-.2,posture:.35,bounce:-.5,relax:-.45,pace:-.2,lean:.15})
}

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v

// Pure shaping parameters for one frame. ctx: {speed (m/s), turn
// (-1..1 signed turn/strafe lean input), phase (gait phase radians,
// advanced by the caller at cadenceHz), airborne 0..1}. Angles are
// radians in the overlay's character-space convention (+X torso
// forward, +Z abducts the left limb); the overlay applies them as
// additive turns so clips underneath keep their footwork.
export function stridePose(s,ctx={}) {
  const speed = Math.max(0,ctx.speed || 0)
  const sp = clamp01(speed/14)                 // sprint-normalised
  const run = clamp01((speed-3)/8)             // jog->sprint blend
  const ph = ctx.phase || 0, sin = Math.sin(ph), cos = Math.cos(ph)
  const amp = clamp01(speed/2.5)               // gait fades in from rest
  const weight = (s.weight+1)/2                // 0 light .. 1 heavy
  return {
    // Gait clock: cadence and pace trade step rate against stride
    // length; heavier bodies step slower, light feet quicker.
    cadenceHz: (1.55+1.15*sp)*(1+.28*s.cadence+.12*s.pace-.14*s.weight
      +.1*s.footwork),
    // Torso: posture is the standing forward lean, lean adds with
    // run speed, confidence opens the chest back up.
    torsoLean: (.05+.14*s.posture+.24*s.lean*run+.1*weight*sp
      -.07*s.confidence)*amp,
    headPitch: (-.04-.1*s.lean*run+.05*s.confidence)*amp,
    // Turn bank: lean into direction change, scaled by handling so a
    // responsive character banks sooner.
    bank: (ctx.turn || 0)*(.06+.18*s.bank)*(.5+.5*s.handling)*amp,
    // Pelvis: weight shift over the planted foot, swagger exaggerates
    // the roll, presentation narrows/widens the sway.
    hipRoll: sin*(.035+.05*weight+.06*Math.max(0,s.swagger)
      -.02*s.presentation)*amp,
    hipYaw: -sin*(.06+.09*s.stride+.05*sp)*amp,
    // Vertical motion: bounce control plus weight (heavy = deeper
    // dip, less air), footwork lifts the recovery.
    hipBob: -(Math.abs(cos)*(.012+.03*weight+.025*s.bounce)
      -.012*s.footwork*run)*amp,
    // Shoulders counter-rotate against the pelvis; energy and stride
    // length drive the amplitude.
    shoulderYaw: sin*(.1+.16*s.stride+.12*s.energy+.08*sp)*amp,
    // Arms: swing amplitude, elbow carriage, spacing from the ribs,
    // looseness as a phase-lagged flop.
    armSwing: (.25+.55*sp)*(1+.5*s.swing+.25*s.energy)*amp,
    armPhase: ph,
    elbowBend: (.35+.65*run)*(1+.55*s.elbow)-.3*s.relax,
    carriage: .06+.16*s.carriage-.05*s.build,
    armFlop: Math.sin(ph-.9)*.18*Math.max(0,s.relax)*amp,
    // Legs: stride length stretches the swing, footwork adds knee
    // lift through swing-through, weight plants the stance leg.
    legSwing: (.3+.6*sp)*(1+.35*s.stride-.15*s.cadence)*amp,
    kneeLift: (.25+.75*run)*(1+.4*s.footwork+.2*s.energy)*amp,
    // Handling as a blend rate for the caller (per second): snappier
    // characters reach the shaped pose faster.
    blendRate: 4+9*s.handling
  }
}
