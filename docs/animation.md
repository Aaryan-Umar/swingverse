# Animation and free movement

The character is posed by solvers plus a clip overlay:
`src/player/movement.js` (ground gait, landing),
`src/player/acrobat.js` (swing, flips, dive, climb, swim) and the
free-movement layer added 2026-12-23, with baked clips blended over
the top (the hybrid default, below):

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
  it acts on the shared skeleton, every suit shell inherits it.
  (First person draws this same body with only the head hidden,
  so these poses are the arms/legs seen from the eyes — below.) It skips while a dance
  owns the body, and drops the free-movement state if it stops
  ticking (a race starting), while swing poses keep applying from
  the action itself.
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
cursor-driven. Touch has Attack/Dodge/Web buttons plus Emote
(cycles wave/point/selfie/thumbs up; while dancing, the next dance),
Dance, Front flip / Back flip (queue on a swing, flip in the air),
Crouch (hold, tap to latch; running + Crouch slides) and Walk
(tap to toggle slow walking) buttons; the contextual poses still
apply.
First person draws the actual rigged body in all three FP cam
variants (A Body, the default; B VR wide; C Bodycam — differing
only in field, roll and eye placement): the same model, skeleton
and equipped-suit materials as third person, with head kinds
discarded in the shader (`src/player/layers.js`, fpBody) and the
eye locked to the rig's eyes after the actor animates each tick
(`src/game/play.js` orders animate before the lens;
`src/game/first-person.js` eyeAt). Looking down shows the real
chest, torso, legs and feet; the web leaves from the real wrist.
Combat move timings (windup/strike/recovery/chain
windows, enemy tells) are sheeted in `docs/combat-timing.md`,
generated from the move tables by
`scripts/combat-timing-sheets.mjs`; enemy stride phase is
speed-matched through `gaitRate` (streetlife.js) as pedestrians are.

## Clip libraries and the hybrid default

Since 2026-12-25 the default animation source is a best-per-move
hybrid (`animSource: 'hybrid'` in `anim-overlay.js`, labelled
**Best mix** in the menu), and it is what always plays with Dev Mode
off. Mixamo clips carry locomotion; Mesh2Motion CC0 clips (the
SupaVoxel set, `src/player/supavoxel-clips.js`) carry the combat set
(jab, cross, hook, counter, finisher, ground pound, the air combo,
web-strike) and the slots Mixamo lacks (backpedal, crouch-walk, swim,
slide, wall-run, crawl); Stride-style shaping
(`src/player/stride-settings.js`) rides on ground movement, vault and
climb. The launcher stays procedural — its Mesh2Motion clip barely
moves — as do dodge direction, the other emotes, idle variation and
swing catch/tension/release shaping, and procedural poses are the
fallback before a clip chunk loads. Combat clip time is remapped so
each clip's strike peak lands on the move's hit frame, not after it.
The Dev Mode **Anim lab** compares the pure sources — Best mix,
Mixamo, SupaVoxel, Stride — and only exists while Dev Mode is on;
turning Dev Mode off returns to the hybrid.

Mixamo FBX downloaded from the owner's account (free) is baked by
`scripts/mixamo-bake.mjs` into `src/player/mixamo-clips.js`, and the
Mesh2Motion GLBs by `scripts/supavoxel-bake.mjs` into the same format:
per-bone world-space delta quaternions from the source bind pose plus
hip translation, int16-quantized and lazy-loaded. The overlay
composes `root * delta * game-bind-world` and blends by the state
weights, with legs at partial weight during locomotion so the gait
solver keeps foot planting. Mixamo live slots: idle (Breathing),
walk, run (jog, rate-scaled), sprint, strafe_l, turn, wave, talk
(long idle), sit (perch), crouch, climb/climbup/hang, vault, roll
tuck, swing body arc, flip tuck, jump, fall, hard landing.
`CLIP_SLOTS` in `free-move.js` names the locomotion/traversal slots
the state weights can drive; a new clip for one is a bake-script run
plus a record of the download in `ASSET-LICENCES.md`.

Tests: `test/free-move.test.mjs` (blends/state), 
`test/anim-overlay.test.mjs` (bone poses on a fake rig),
`test/parkour-free.test.mjs` (dodge/crouch/vault/strafe/emote/slide
against a fake motor).
