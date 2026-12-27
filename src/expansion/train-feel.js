// Speed feel for a subway ride: car sway, a small shake, roll and a
// field-of-view opening, all tied to the train's actual speed, plus
// the 0..1 amount the sound cue turns into tunnel wind. The rider is
// pinned to the car (subway.js), so without this the tunnel slides
// past a perfectly still camera and the 16 m/s reads as a cutscene.
//
// Measured, not arcade: the K line peaks at 16.4 m/s (164 m station
// pitch, 15 s leg, smoothstep rate peaking at 1.5x the mean), so the
// envelope is full there and nothing here is tuned for a faster train
// than the timetable runs. Amplitudes are centimetres and fractions
// of a degree -- a real car's hunting sway felt through the seat, not
// a camera effect. The terminus crossover peaks near 8.6 m/s, so it
// lands at about half strength on its own; its lateral slide earns a
// little extra sway on top.
//
// One reused state object, no allocation per tick. subway.js is the
// only writer (it owns the ride and the timetable); the lens reads
// sway/heave/roll/fov/axis, the sound cue reads amount. Boarding and
// alighting only happen at a dwell (speed 0), and the envelope eases
// in and out regardless, so nothing pops at either end of the ride
// and a teleport that clears the ride just lets it settle.

export const TRAIN_FEEL_PEAK_SPEED = 16.4 // m/s, the timetable's peak
// Caps, exported so tests pin the measured budget rather than the
// exact waveform: sway/heave in metres, roll in radians, fov in
// degrees added at full speed in first person (the lens spends less
// of it on the boom, whose framing already widens with planar speed).
export const TRAIN_FEEL_CAPS = {sway:.026, heave:.009, roll:.008, fov:3.6}

const clamp = (v,a,b) => Math.min(b,Math.max(a,v))
const smooth = (v,a,b) => { const k = clamp((v-a)/(b-a),0,1); return k*k*(3-2*k) }
const approach = (a,b,rate,dt) => b+(a-b)*Math.exp(-rate*dt)

export function createTrainFeel() {
  const state = {amount:0, sway:0, heave:0, roll:0, fov:0,
    axisX:0, axisZ:-1}
  let phase = 0, calm = 1
  function reset() {
    state.amount = state.sway = state.heave = state.roll = state.fov = 0
    phase = 0; calm = 1
    return state
  }
  // `speed` is the train's signed timetable speed, `turning` the
  // terminus crossover, `axisX/axisZ` the train's forward in the
  // world (unit, either sign of travel) so the lens can lay the sway
  // across the car and sign the roll by where the player is looking.
  function update(dt,{riding=false,speed=0,turning=false,
      reducedShake=false,axisX,axisZ}={}) {
    const step = Number.isFinite(dt) ? clamp(dt,0,.1) : 0
    const pace = riding && Number.isFinite(speed) ? Math.abs(speed) : 0
    const target = riding ? smooth(pace,1.2,TRAIN_FEEL_PEAK_SPEED) : 0
    // The speed itself eases over the leg, so the envelope mostly
    // follows it; the smoothing is for the ends (board, alight,
    // teleport) and for the crossover's direction change.
    state.amount = approach(state.amount,target,
      target>state.amount ? 1.6 : 2,step)
    if (state.amount < .0005 && target === 0) state.amount = 0
    // Reduced shake keeps a trace of the sway (the car still moves)
    // and less than half the field opening; eased so flipping the
    // switch mid-ride settles instead of snapping.
    calm = approach(calm,reducedShake ? .3 : 1,6,step)
    if (riding && Number.isFinite(axisX) && Number.isFinite(axisZ)) {
      const len = Math.hypot(axisX,axisZ)
      if (len > .001) { state.axisX = axisX/len; state.axisZ = axisZ/len }
    }
    if (riding && step > 0) {
      // Sway cadence rises with speed: bogie hunting and rail joints
      // at roughly 0.45 Hz pulling away, 1 Hz at line speed. The
      // phase only advances aboard, so it resumes where it left off
      // rather than jumping to a new pose at the next departure.
      phase += step*2*Math.PI*(.45+.035*pace)
    }
    const a = state.amount, shake = a*calm
    // Two incommensurate sines for the sway so it never reads as a
    // metronome, plus a millimetre-scale shake an octave-plus up.
    state.sway = clamp(shake*(turning ? 1.3 : 1)*
      (.016*Math.sin(phase)+.005*Math.sin(phase*2.63+1.7)+
       .0015*Math.sin(phase*7.3+.6)),
      -TRAIN_FEEL_CAPS.sway,TRAIN_FEEL_CAPS.sway)
    state.heave = clamp(shake*
      (.006*Math.sin(phase*2+.9)+.002*Math.sin(phase*7.7)),
      -TRAIN_FEEL_CAPS.heave,TRAIN_FEEL_CAPS.heave)
    state.roll = clamp(shake*
      (.0055*Math.sin(phase+.8)+.002*Math.sin(phase*3.1+2.2)),
      -TRAIN_FEEL_CAPS.roll,TRAIN_FEEL_CAPS.roll)
    state.fov = TRAIN_FEEL_CAPS.fov*Math.pow(a,1.15)*
      (reducedShake ? .4 : 1)
    return state
  }
  return {state,update,reset}
}
