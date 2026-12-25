# Animation and free movement

The character is posed procedurally: `src/player/movement.js` (ground
gait, landing), `src/player/acrobat.js` (swing, flips, dive, climb,
swim) and the free-movement layer added 2026-12-23:

- `src/player/free-move.js` — pure state machine and blend weights:
  locomotion tiers (walk 2.55 / jog 7.6 / sprint 17.4 m/s, matching
  the motor paces), strafe/backpedal direction, crouch (hold or
  tap-latch), emotes, idle tiers, turn-in-place, perch, jump coil,
  landing recovery, and swing pose weights (catch, tension, release,
  flip, dive, landing prep) derived from the motor's own bookkeeping.
  Swing physics and feel are untouched; these weights only shape the
  body.
- `src/player/anim-overlay.js` — additive bone poses consuming those
  weights, applied after the solvers in `src/player/index.js`. Because
  it acts on the shared skeleton, every suit shell and first-person
  hands (the same bones) inherit it. It skips while a dance owns the
  body, and drops the free-movement state if it stops ticking (a race
  starting), while swing poses keep applying from the action itself.
- `src/expansion/parkour.js` — feeds the state machine from the motor
  each tick in free roam, publishes it as `action.free`, and owns the
  movement effects: crouch slows to a walk, sprint+crouch slides,
  directional dodge roll, vaulting waist-high obstacles with clear
  ground beyond, Alt strafe/backpedal facing, emote movement lock,
  plus the older ground roll, air flip, ceiling crawl and swing bank.

Controls: WASD move (camera-relative), C walk, Shift sprint, X crouch
(hold, tap to latch, sprint+X to slide), Z dodge roll, Alt strafe
facing, 1–4 emotes (wave/point/selfie/thumbs up), Y+WASD emote wheel,
G dance. Combat is the reduced core set (2026-12-25): J 3-hit combo
(far: web-strike in; hold to launch/finish), K web-shot (hold to
focus-heal), L heavy (launcher / air slam / finisher by context),
Z perfect-dodge then J counter; mouse left/right captured are
attack/web-shot. Throws, gadgets, sweep, spin and yank are
unreachable legacy table entries. Gamepad: X attack (hold = heavy),
RB web-shot (hold = heal), LB crouch, left-stick click dodge, D-pad
emotes, LT chords (flips, dance, leaderboard, hide HUD; bare LT
sprints), zoom on right-stick-hold + LB/RB in third person, View tap
first/third person and View hold restart, menu/map fully stick- and
cursor-driven. Touch has Attack/Dodge/Web buttons but no
crouch/emote buttons yet; the contextual poses still apply.
First person draws no real body: `src/player/viewmodel.js` poses
camera-space arms/hands/feet from clamped targets, so combat and
traversal poses above are third-person only in first person. Combat move timings (windup/strike/recovery/chain
windows, enemy tells) are sheeted in `docs/combat-timing.md`,
generated from the move tables by
`scripts/combat-timing-sheets.mjs`; enemy stride phase is
speed-matched through `gaitRate` (streetlife.js) as pedestrians are.

## Mixamo clips

Mixamo FBX downloaded from the owner's account (free) is baked by
`scripts/mixamo-bake.mjs` into `src/player/mixamo-clips.js`:
per-bone world-space delta quaternions from the Mixamo bind pose plus
hip translation, int16-quantized (~117 KB for twenty clips, lazy-loaded).
The overlay composes `root * delta * game-bind-world` and blends by
the state weights, with legs at partial weight during locomotion so
the gait solver keeps foot planting. Live slots: idle (Breathing),
walk, run (jog, rate-scaled), sprint, strafe_l, turn, wave, talk
(long idle), sit (perch), crouch, climb/climbup/hang, vault, roll
tuck, swing body arc, flip tuck, jump, fall, hard landing.
Procedural poses remain for backpedal, slide, dodge direction, other
emotes, idle variation and swing catch/tension/release shaping, and
as fallback before the clip chunk loads.
`CLIP_SLOTS` in `free-move.js` names the remaining slots (vault, roll,
strafe, swim, swing catch/release...) for later downloads: drop the
FBX in a directory, re-run the bake script, record the download in
`ASSET-LICENCES.md`.

Tests: `test/free-move.test.mjs` (blends/state), 
`test/anim-overlay.test.mjs` (bone poses on a fake rig),
`test/parkour-free.test.mjs` (dodge/crouch/vault/strafe/emote/slide
against a fake motor).
