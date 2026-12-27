# swingverse

**[Play the original in your browser: swingverse.app](https://swingverse.app/)**

An open-world, third-person rope-swinging game in a painterly Brooklyn at dusk. Swing between towers, dive down avenues, climb walls, ride the trains, ferries and aerial tram, and race the clock from the summit through checkpoints of light, round the city and across the bridge. The whole city is built in code and painted by custom shaders in Three.js.

This fork (live at
[swing.kronosdev.workers.dev](https://swing.kronosdev.workers.dev))
adds a free-roam expansion on top of the original: selectable
characters and suits with a full outfit customizer, first person,
dynamic weather and day/night, health and fall damage, helicopters,
seamless explorable landmark interiors (Grand Central, NYPL, Empire
State, Chrysler and Flatiron — visible from the sidewalk, walked
into and out of with no teleport or fade), a rideable subway, street
life and traffic reactions (street benches on ordinary pavements in
both cities, cars indicating for junction turns), and progression —
XP levels from stopping crimes, suit unlocks, rooftop backpacks,
photo spots and a district tracker. Crime combat was deliberately
cut on 2026-12-25 to a small core set done well — 3-hit combo,
launcher, air combo and slam, web-shot, web-strike gap-closer,
perfect-dodge counter, finisher and style ranks; the older throws,
gadgets, sweep, spin and yank moves remain in the tables for
compatibility but no input reaches them. A crime briefs you before
you engage: the spawn note and the HUD objective line name its waves
and hostile count and flag the threats that need a distinct answer
(brute, shield, gunner), derived from the fight's own wave table.
One of the five crime types is different: witness protection is a
defend objective — two melee attackers per wave go for the witness
instead of you, hitting or webbing one peels it onto you for a few
seconds, a HUD bar tracks the witness's health, and the crime fails
with no reward if the witness goes down (a health-scaled bonus pays
for keeping them up).
Loading is the Eyes Open transition: blinking mask lenses hold while
the city settles, fade onto the character's real lenses, then arc
out to the third-person gameplay camera (from where a saved
first-person view blends in). Full controller support, a Dev Mode
stats overlay and GPU-compressed KTX2 textures are in as of
2026-12-25 (below). Sourced third-party assets and their licences
are recorded in [`ASSET-LICENCES.md`](ASSET-LICENCES.md); combat
move timings are reviewed in
[`docs/combat-timing.md`](docs/combat-timing.md); cloning, the asset
bundle and recreating the deployment from scratch are in
[`docs/cloning.md`](docs/cloning.md).

[![Leaping off a Brooklyn rooftop at sunset](docs/screenshot.jpg)](https://swingverse.app/)

[![Swinging through the city](docs/preview.webp)](https://swingverse.app/)

[Watch the 30-second trailer](https://x.com/earthtojake/status/2131870709098107222) · [Join the Discord](https://discord.gg/WaTgK5aXce)

## Branches

This fork has two long-lived branches:

| Branch | Role |
| --- | --- |
| `main` | **Stable.** Only promoted, playtested builds land here; the stable deployment is built from this branch. No experimental work goes straight onto it. |
| `feat/spidermiles-world-expansion` | **Testing.** The expansion is developed and integrated here first. It may be ahead of `main`, unfinished, or broken between rounds, and it is what gets playtested before anything is promoted. |

Work flows one way: build and test on
`feat/spidermiles-world-expansion`, and when a round passes its tests
and a real playtest, promote it by merging that branch into `main`,
then deploy the stable build from `main`. Bring the testing branch up
to date with `main` before the next round. A fix that must reach the
stable build goes onto `main` and is merged back into the testing
branch so the two never silently diverge.

Current state (2026-12-25): the first promotion has landed — `main`
holds the stable expansion snapshot and is the branch to clone to
recreate the stable game (see [`docs/cloning.md`](docs/cloning.md)).
The testing branch carries work in progress since then and may be
ahead of, behind, or broken relative to `main`. There is one Worker
(`swing`), so a deploy from either branch replaces the same live
site; the branch you deploy from is what decides whether that deploy
is the stable build or a testing build.

## Controls

You start on top of the tallest tower. Hold **W + E** to leap and catch a line. It stays on for as long as you hold it: let go of **E** on the upswing to launch, and press it again to catch the next one. Each press catches one line: if it comes off with **E** still down, at a landing or where it can no longer hold, nothing new is cast until you let go and press again. Only a line lost in mid-dive, still falling fast, leaves a held **E** another catch. For a faster dive, sprint with **W + Shift**, jump with **Space** and hold **Q**, then switch to **E** near the rooftops and release on the upswing for height. Move into a wall to climb.

Speed builds over a chain of well-timed releases: let go early on the upswing to be thrown forward, later to be thrown up. In the air your momentum is your own: the stick only bends the flight, so use a rope zip to change direction, or to reach a roof edge ahead and spring off it. Near a building's corner, a hard turn on the line with the stick or the keys, or a flick of Swing on a touch screen, whips you round it at full speed. A turn of the view alone never trades a held line for another. Fly into a wall and you run up it on the speed you brought. Meet one at a glance with no line on, on foot or in the air below swinging speed, and you run along it instead, keeping your pace and coming down slowly: **Space** kicks off it, away and up, letting the stick go hops off, and holding the stick into the wall climbs it. Land fast and you roll it out.

On a touch screen the three action buttons sit together under the right thumb: Swing where it rests, Jump above it and Dive below. The thumb finds them by feel, from well outside their drawn edges, and after a jump or a dive can slide back down onto Swing without lifting, to catch a line again. A thumb on Swing stays on Swing however far it drags to aim. A pressed button lights up and, where the phone can, gives a short pulse; **Vibration** in the pause menu turns that off, and reduced motion silences it.

A **camera assist** can turn the view for you, on a keyboard, a touch screen or a gamepad. It is off until you turn on **Auto cam** in the pause menu, and the browser remembers it. The view then comes round by itself to sit behind the way you are going, on foot, in the water, in the air and on a line, in a race as in free roam: gently at a walk, quicker at speed, and not at all for a small turn or a wobble on the line. It stays put while you stand still, run along a wall, or come back toward the camera. Where a wall would push the view up against you it holds its turn until there is room, or turns to the free side. Drag the view, or move the mouse or the right stick, and it is yours at once; a moment after you let go it eases back behind. It turns only the view, as your hand would: the checkpoint is still yours to find with its arrow or **F**. The assist rests in first person, where the view is yours alone.

**First person** (**V**, or **View** in the pause menu) puts the camera in the head, locked to the rig's eyes every tick after the actor animates, so swing momentum can never carry the body in front of a stationary camera. The body you see is the actual character — same rigged model, skeleton and equipped-suit materials as third person — with only the head hidden: arms enter from the real shoulders, and looking down shows your chest, torso, legs and feet in the equipped suit, grounded or airborne. **FP cam** in the pause menu chooses between three implementations, switchable live and remembered, all drawing that same real body: **A · Body** (the default, eye at the rig's eyes), **B · VR wide** (a wider field of view and stronger head motion) and **C · Bodycam** (the eye dropped toward the chest, stronger roll, feet in frame more often). A saved choice from the removed primitive-viewmodel variants falls back to A. The view bobs a little with your stride, leans into a swing and a wall-run, looks a little way into the flight, goes round with flips and rolls, and the lens opens with speed; there is no zoom in first person. The Controls page sets its field of view, look sensitivity and head bob, and the browser remembers all of it.

| Action | Keyboard and mouse | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Move (camera-relative) | WASD | Drag from lower left | Left stick |
| Slow walk / sprint | Hold C / Shift | Walk button (toggle) / push farther to run | Tilt gently / hold LT |
| Crouch / slide | Hold X (tap to latch; sprint + X slides) | Crouch button (hold, tap to latch; running + Crouch slides) | Hold LB (tap to latch) |
| Dodge roll / perfect dodge | Z (with WASD for direction; at the last moment for slow-mo, then J counters) | Dodge button | Click the left stick |
| Attack combo (far: web-strike in) | J, or left mouse captured; hold J to launch/finish | Attack button (tap combo, hold to launch/finish) | X (hold to launch/finish) |
| Web-shot / heavy | K / L, or right mouse captured for web-shot | Web button | RB / hold X |
| Focus heal (50 focus) | Hold K, or X+L | Hold Web | Hold RB |
| Strafe / backpedal facing | Hold Alt + WASD | — | — |
| Emotes / dance | 1 wave, 2 point, 3 selfie, 4 thumbs up; hold Y + WASD for the wheel; G dances | Emote button cycles wave/point/selfie/thumbs up (while dancing, next dance); Dance button on/off | D-pad emotes; LT+Y dance |
| Front / back flip | F / B (on a swing, queues for the release; in the air, flips now; on the ground, face checkpoint / hood) | Front flip / Back flip buttons (same queue/flip/ground behaviour; tap with the other thumb while holding Swing) | LT+A / LT+B |
| Vault | Run at a waist-high obstacle (or jump into it) | Run at it | Run at it |
| Look | Click to capture the mouse, right drag or arrow keys | Drag on the right | Right stick |
| Zoom | Wheel | Pinch above the sticks | Hold right stick + LB / RB |
| First / third person | V | Pause, then View | Pause, then View |
| Face the next checkpoint in a race | F on the ground (T or middle click too; F flips in the air) | Tap the arrow that points to it, or Front flip on the ground | Click the right stick |
| Jump | Space | Jump | A |
| Swing | Hold E | Hold Swing and drag to aim | Hold RT |
| Dive | Hold Q or Ctrl | Hold Dive | Hold B |
| Rope zip | Space in mid-air | Jump in mid-air | A in mid-air |
| Point launch | Space again as a zip reaches a ledge or roof edge | Jump again as it lands | A again as it lands |
| Corner swing | Hold E and steer hard with A or D | Hold Swing and flick it sideways | Hold RT and push the stick sideways |
| Big map of the city | N, or click the map in the corner | Tap the map in the corner | Y (B also closes it) |
| Pause and controls | Esc, P or / | Pause | Menu |

Keyboard shortcuts:

| Key | Action |
| --- | --- |
| R | Restart on the summit; during a race or on its results card, a clean retry |
| V | First person, from the eyes, or back to third person; the browser remembers it |
| Tab | Leaderboard (Tab again to close; Shift+Tab moves between buttons) |
| F | Front flip in the air; on the ground, face the next checkpoint (T works too) |
| B | Back flip in the air; on the ground, hood up or down |
| J / K / L | Attack combo / web-shot (hold K to focus-heal) / heavy launcher-finisher |
| Z / X | Dodge roll (perfect dodge at the last moment) / crouch (tap to latch, sprint+X slides) |
| N | Big map (N again, Esc or a click outside it to close) |
| P, Esc or / | Pause |
| M | Music on or off, the radio or the soundtrack (also the switch in its tuner) |
| U | The radio's tuner (U again or Esc closes it) |

Sound and the radio are on from your first key or tap, and one **Sound** switch in the pause menu turns both off and on again; M, or the radio's own switch (below), turns off the music alone. The browser remembers both. Pause ends the row of pills at the top right, with Discord before it on a touch screen, and the Discord mark opens the game's [Discord server](https://discord.gg/WaTgK5aXce) in a new tab. The city's name at the top right opens to the two cities, Manhattan and Sunset City, in play and in the pause menu alike: choosing the other loads it, ending a run under way, and the browser remembers it. The pause menu offers each setting only where it does something; on a keyboard or gamepad the controls themselves are on the strip shown at the start, a longer one on a wide desktop screen; a phone shows only its buttons. In the pause menu, use the D-pad or left stick to move, A to select, B to go back, LB/RB to switch tabs and the right stick to scroll; on the big map the left stick pans a centre-ring cursor, the right stick zooms, A picks and A again goes there, X clears the pin. LT is the chord modifier (LT+A/B flips, LT+Y dance, LT+Menu leaderboard, LT+click right stick hides the HUD; bare LT sprints), prompts name the pad's own buttons, and View tapped toggles first/third person while View held restarts on the summit, as R does. Xbox, PlayStation and Switch pads work over USB or Bluetooth — press any button once so the browser sees the pad. **Character** in the pause menu chooses who plays (Rook, Tam, Nia, Kai, Spidermiles or Peter Parker, each in an outfit of their own), the outfit and the rope color; the rope is white until you pick another, and the browser remembers what you pick. **Lenses** in the pause menu toggles expressive mask lenses (blink, narrow, track; off by default, independent of Dev mode). **FP cam** chooses the first-person camera implementation: A Body (the real rigged body, eye at the rig's eyes), B VR wide, or C Bodycam (chest-mounted) — switchable live, remembered. **Dev mode** in the pause menu (persisted in the browser) reveals the test suit variants — the originals, the FFH A–Q set, Black Symbiote, and the V3 proofs (Far From Home, Homecoming, Classic, Across, Iron Spider and Symbiote) plus the new Integrated Suit, all Dev-only while the V2 set stays the visible default and a worn V3 or Integrated migrates back with Dev mode off — and freeze capture, and unlocks an **Anim lab** (compare the default best-per-move mix against pure Mixamo, SupaVoxel/Mesh2Motion and Stride; with Dev mode off the mix always plays) and a **Stats** toggle: a top-left overlay with FPS, frame p95/worst/1%-low, CPU step vs render time, draw calls, triangles, programs, geometry/texture counts, estimated GPU and JS-heap memory, people/car/enemy counts, resolution/DPR/quality/city, position/speed/mode and hitch/freeze counts, plus a frame-time graph. It exists only while Dev mode and Stats are both on — off, there is no DOM and no per-frame work. A gamepad that can rumble gives a short pulse on a catch, a corner, a launch, a hard landing and each checkpoint; **Vibration** in the pause menu, the same switch as on a phone, turns it off.

### The radio

The game's music is live radio from New York: WFUV, a public station, played straight from its own stream, in your browser, from your first key or tap. A pill under the map is the radio's one control: it shows the station, its frequency and a lamp that is red while it is on the air, in play and in the pause menu alike, and with the radio off it stays, dimmed, as Radio off with its lamp dark. Tap it, or press U, and the tuner opens under it, the game paused while it is open, and the radio comes on if it was off; Esc, B, a tap outside it or U again closes it and play goes on. On a gamepad the pill is one of the stops the D-pad reaches in the pause menu. In the tuner, the switch turns the radio off and on, as M does; drag or tap the needle along the FM dial, use the arrow keys on it, or pick a preset, and soft static fills the band between stations as the needle moves. A station fades in once it comes in. Beside the stations is **Soundtrack**, the game's own score: chosen, it fades in as the station fades out, and the browser remembers the choice. Its sixteen files are fetched only once it is chosen, never for the radio. The station's own site is linked beside its name. A stream is only fetched while the radio plays and the page is on show, about 29 MB an hour. If a station stops sending, the pill says No signal and the game carries on with its own sounds. The radio is not offered in the United Kingdom or the European Union: there the pill is the soundtrack's, the tuner holds it alone with no dial, and M turns it off and on. The stations are in `src/radio/stations.js`, only those whose terms let their stream be played in a player like the game's; another is one more entry there. `?radio=0` leaves the radio out, and served on your own computer `?country=GB` shows the page as it is in another country.

### The race

The race starts on the summit where you arrive, facing the river, and the clock starts the moment you leave the roof, however you leave it. Hit each checkpoint of light in turn: down the avenue to the water, out over the river where the air tram's cable and the mooring masts give you something to swing from, back to the waterfront, round the city with a block to set up each hard turn, then onto the bridge: beside it, under its deck twice, over it, and down its length to finish on the far bank. A checkpoint counts from any side the moment you touch it, with a bell that climbs a note each time. Miss one and the game says so at once: turn back for it. The checkpoint to reach is bright, keeps its true size and shows through buildings as a faint outline; the one after it is a small faint preview; a map in the corner shows the streets and turns with you (click or tap it, or press **N**, for a big map of the whole city, north up, with its districts and landmarks named and the course drawn on it, to drag and zoom while the game waits; click or tap a spot on it and **Go here** takes you there, standing on the nearest roof or street, in free roam; during a run, a player's course's too, the button reads **End run & go here**, and the run ends there, with no time and nothing on the board), and an arrow at the edge of the screen gives the way and the distance when the checkpoint is out of view. Press **T**, or tap the arrow, and the view turns to face that checkpoint: the view only, so the flight stays yours. **Restart** (**R**, or Restart in the pause menu) takes you back to the summit, and during a run it retries. Out of a run, where the clock shows in one, the corner says **Free roam**, with **R** to start the course, or **Ready** on the summit while the clock waits. Your best run's splits are saved in the browser. If the site has a leaderboard (see [Race leaderboard](#race-leaderboard)), every finished run goes on it at once, under your name: the first time, one the game picks for you, which it keeps. The results card gives your time, your rank with the players just above and below you, and your name, which **Change** edits in place. **Retry** (**R**) starts again from the summit; **Free roam** (**Esc**) keeps playing where you finished, with no course: the checkpoints come back only when you restart.

### Courses

The pill at the top right names the course raced now: the city's name on the city's own course, a community course's name, or **Custom** while a course of your own is tried. It opens the one list of courses: each city's own course first ("Default"), which in the other city takes you there, then the courses players have published in either city, the most finished first and then the newest, fifty at most, each with its name, its author's name on the boards, its city, the best time on its board and how many players have finished it. Choosing one races it from its start, in its own city; choosing the city's own goes back to the summit. Every course starts from a gold orb, its clock waiting until you leave it.

**Make a course** in the list, or **Course Builder** in the pause menu, opens the course maker in the city you are in, so choose the city first. Fly, and place the gold start where players begin, then up to 30 orbs in order, each where you are, then **Try it**. **Publish** opens once a test run of exactly that course has finished, and closes again when the start or an orb changes. It puts the course on the list under a name of up to 24 letters, checked as board names are, with your best test run as the first time on its leaderboard; a player with no name on the boards yet gives one there. The server takes that run only on a ticket the game asked for this very course as the run began, and with the checks every run on a board passes. Then the same card gives the course's link to copy, **Play course** and **Back to the city**. A published course is not edited again and stays on the list: the maker starts afresh. It races exactly as the city's own does, with its own leaderboard on the same results card, and its link names it so its runs go on that board. Its author finds its card again on the pause menu while racing it. One browser publishes at most 50 courses a day, and the same course published twice is one course.

## How it works

- **Three.js 0.180** with hand-written GLSL. Every building, street, bridge, train and passer-by is generated at load time ([`src/world/`](src/world)). The [material](src/render/light.js) layers [surface patterns](src/render/swatches.js), [brush marks](src/render/paper.js), light and shadows in [`wash.frag`](src/render/wash.frag). The [final pass](src/render/finish.frag) adds ink, color separation and depth effects. Some districts ([`offloaded.js`](src/world/offloaded.js)) build in Web Workers while the main thread builds the rest; each joins the scene at its own place in the build order, so both ways make the same city ([`workshop.js`](src/world/workshop.js)).
- **Player**: a rigged human model with a retargeted walk, re-dressed in code ([`src/player/`](src/player)). Swinging, climbing, parkour and swimming live in [`src/game/`](src/game). Animation is a best-per-move hybrid by default ([`docs/animation.md`](docs/animation.md)): Mixamo clips for locomotion, Mesh2Motion CC0 clips for the combat set and the slots Mixamo lacks, Stride-style shaping on the ground, vault and climb, and procedural poses where no clip beats them (the launcher) and as the fallback before a clip chunk loads. The Dev Mode Anim lab compares the three pure sources; outside Dev Mode the hybrid always plays. Two boundaries keep her out of the city's solids: the motor sweeps one upright cylinder ([`body.js`](src/game/motion/body.js)), and everything that reaches past it (shoes, knees, hands, elbows, head) is held to the limits in [`limits.js`](src/game/motion/limits.js) by the last step of the pose ([`bounded.js`](src/player/bounded.js)), which never changes where she goes.
- **Audio**: the score, a bass-and-drums loop in half-time at 144 BPM, and the city sounds are synthesized offline in plain JavaScript ([`scripts/sound/`](scripts/sound)) and encoded to MP3 with FFmpeg. No samples. The game's music is the radio (below), or the score, the radio's **Soundtrack**. The score is sixteen files of eight bars, fetched once it is chosen; the browser decodes each a little before its turn and holds two at a time, not the whole song ([`phrases.js`](src/sound/phrases.js)). The city sounds are one sheet, fetched and decoded as the page starts, while it holds little, so that the first key or tap has only to start them; an iPhone or iPad, which lost its graphics more often while loading with that, decodes them at the first touch.
- **Textures**: each kind of painted sheet reaches the card at a share of its painted size, one line a kind in [`budget.js`](src/render/budget.js), from the graphics tier and the screen's real pixels. A line drops below full size only where the screen cannot show the difference, so on today's phones and computers every share is 1. To compare on one device, `?textures=0.5` sends every kind at half size, `?textures=ground:0.5,weave:0.25` only those kinds, and `?textures=full` holds everything at full size.
- **KTX2 textures**: shipped raster images (suit sets, referenced PBR sets, paintings, GLB-embedded subway/interior/train images) are KTX2 UASTC at source resolution, so the GPU holds 1 byte/texel instead of 4-byte RGBA; WebP sources stay in the repo as the runtime fallback. See [`docs/ktx2.md`](docs/ktx2.md).
- **Loading (Eyes Open)**: drawn mask lenses blink over the loading screen and hold opaque (Buffering) while warm poses and a settle gate run behind them; they then fade by opacity alone onto the character's real lenses, already solved to sit exactly behind the drawn pair, and the camera arcs out to the third-person gameplay pose. The health bar appears only after. Any key or tap skips.
- **Landmarks**: the five explorable landmarks are hollow at ground level — perimeter shells with glazed facades and open doorways, interiors inside the footprint — so they are seen from the sidewalk and walked into seamlessly in both cities, with no teleport, fade cell or loading seam.
- **Deferred downloads**: heavy sourced assets wait until they can be seen. The subway's underground stages load only on a low approach to an entrance (or underground), and the landmark/interior PBR sets only within 900 m of a door, instead of all firing at spawn; the procedural stand-ins cover the wait, so nothing visible changes.
- **Memory**: each device gets one budget as the page starts ([`budget.js`](src/budget.js)): the bytes of the streamed city it keeps on the graphics card, and how many of the city's workers stay in play, from its graphics tier, its cores, its card and its screen, by a small table of classes. It holds the same on every visit: a page the browser ended, a graphics context it took away or a reload never leaves the pages after it with less. With its class's own budget a device asks for the city by distance alone; with less it spends the budget on the parts worth most ([`reach.js`](src/island/reach.js)): the facades' richer layers no eye can reach yet are held back first, then those in sight from the farthest in, then tiles past the near ring, and never a tile the player could touch. To compare on one device, `?budget=150` asks for 150 MB.
- **Vite** builds the client. The paintings ([`art/`](art)) and the character are packed into one binary scene file.
- **Cloudflare Worker** ([`worker/`](worker)) serves the build. Scene blocks are sent only to same-origin POSTs and encrypted per request with ephemeral ECDH and AES-GCM ([`src/delivery.js`](src/delivery.js)). It also accepts optional, anonymous play counts (see [Play counts](#play-counts)).

## Build it yourself

You need Node 24, npm, and a browser with hardware-accelerated WebGL 2. A GitHub clone holds the code but not the binary assets (suits, subway/interior/train data, textures) or the generated `out/` pieces (character model, people, scene pack, sounds); one command downloads that bundle from MediaFire and unzips it into place. [`docs/cloning.md`](docs/cloning.md) is the complete version, including building everything yourself instead (Blender 5.2, ImageMagick and FFmpeg with `libmp3lame`) and the full steps to recreate the Cloudflare deployment on your own workers.dev subdomain.

Pick the branch first (see [Branches](#branches)): `main` is the
stable line, `feat/spidermiles-world-expansion` is the testing line
where the expansion is developed.

```sh
git checkout main   # stable; feat/spidermiles-world-expansion = testing
npm ci
npm run assets  # downloads the MediaFire asset bundle and installs it
npm run setup   # verifies everything is present
npm run dev     # builds and serves at http://127.0.0.1:4173/
```

The bundle is [swingverse-mediafire-bundle.zip on MediaFire](https://www.mediafire.com/file/rbsqb1e2krq5tds/swingverse-mediafire-bundle.zip) (152 MB, 426 files); `npm run assets` fetches, checksum-verifies and extracts it, so there is nothing to unzip by hand. **Stale as of 2026-12-26:** that uploaded bundle predates the Dev-only V3/Integrated suit files added on the testing branch since, so it does not yet recreate the current testing build exactly and `npm run setup` on that branch may report the newer files missing until a refreshed bundle is uploaded. The steps below are the build-it-yourself alternative for the character model and generated pieces.

### 1. Get the character model

The character model is not included in this repository. It is built from two free models by [Renderpeople](https://renderpeople.com/free-3d-people/), used under their [terms](https://renderpeople.com/general-terms-and-conditions/). Download the FBX archives `rp_carla_rigged_001_FBX.zip` and `rp_nathan_animated_003_walking_FBX.zip` into one directory. The [rig script](scripts/rig.py) transfers the walk onto the rigged model and writes `out/scans/Carla.glb`, which the game uses:

```sh
ARCHIVES=/path/to/the/zips
BLENDER=/path/to/blender   # Blender 5.2 with FBX import; ImageMagick's convert on PATH
mkdir -p out/scans
"$BLENDER" -b -noaudio -t 4 --factory-startup --disable-autoexec --python-exit-code 1 \
  -P scripts/rig.py -- "$ARCHIVES" out/scans
```

The other people in the Character panel are built on that skeleton from the MakeHuman base body ([MPFB 2](https://github.com/makehumancommunity/mpfb2), its assets CC0 1.0). Download its source and point the [person script](scripts/person.py) at its `src/mpfb/data` directory, once for each person in [scripts/people](scripts/people) (needs Python with numpy). A person with a `face` entry (Kai) takes the head from the [ICT Face Model](https://github.com/ICT-VGL/ICT-FaceKit) (MIT License, see [License](#license)): download that repository too and pass its `FaceXModel` directory as well. Without them the game still builds, with Rook alone:

```sh
MPFB=/path/to/mpfb2/src/mpfb/data
FACEKIT=/path/to/ICT-FaceKit/FaceXModel
mkdir -p out/scans/people
for f in scripts/people/*.json; do
  python3 scripts/person.py "$MPFB" out/scans/Carla.glb "$f" out/scans/people/$(basename "$f" .json).glb "$FACEKIT"
done
```

### 2. Pack, record and run

```sh
npm run pack    # out/pack.bin: paintings, compressed mesh, color map and walk; out/people/
npm run sound   # out/sound/crossings.mp3, the city's sounds (takes about a minute)
npm run dev     # builds out/build and serves it through the Worker
```

Open <http://127.0.0.1:4173/>. After code changes, run `npm run build` again, or `npm run preview` to serve the existing build. Repack after changing the rig or a painting.

### Add a painted prop

Use [`Batch`](src/world/batch.js) in a [world builder](src/world.js) before the shadow bake. It accepts a static Three.js mesh in metres:

```js
import { Batch } from './batch.js'

export function addProp(ctx, source) {
  source.updateWorldMatrix(true, false)
  const batch = new Batch()
  batch.mesh(source.geometry, { color: 0xb7513d, kind: 'brick', ao: 0.94 }, source.matrixWorld)
  return batch.build(ctx, { name: 'Chimney' })
}
```

The batch copies positions, normals and UVs and adds vertex color, surface kind, glow and occlusion. Use one batch per `map`, as in the [studio](src/world/studio.js). Set `dynamic: true` on moving batches and register collisions with `ctx.solid` or `ctx.box`. A batch that is not drawn on again can be built for the last time, `batch.build(ctx, options, true)` or `batch.geometry(true)`: the arrays it drew into are then given back as they are copied, not left beside the geometry for the collector, and using it again throws.

## Test

```sh
npm test               # all unit tests, then browser checks on a test build
npm run test:footing   # movement and climbing against the real city geometry
```

`npm test` runs every unit test (`test/*.test.mjs`, including the [play-count tests](test/activity.test.mjs) and [race attempt tests](test/attempts.test.mjs) on Node's SQLite), builds `out/test` and drives it in headless Chromium through a temporary local Worker ([`test/browser.mjs`](test/browser.mjs)): delivery, keyboard, mouse, simulated touch in both orientations, the race, audio and the visual toggles. The leaderboard's own tests ([`test/race.test.mjs`](test/race.test.mjs), and [`test/race-names.test.mjs`](test/race-names.test.mjs) for the boards kept by name) run with the unit tests. `npm run test:activity` runs the unit tests alone. Screenshots go to `out/shots/`. Playwright's Chromium is used if installed (`npx playwright install chromium`); otherwise set `CHROME` to a Chromium executable. Software WebGL works but is slow, so allow several minutes.

`node scripts/combat-check.mjs` fights every crime type with a bot
through the real combat sim (aim, leash and token checks included;
`--balance N` averages N runs per crime, `--shots` renders fight
frames). `node scripts/progression-check.mjs` exercises XP, levels,
gadgets and collectibles, `node scripts/qa-playtest.mjs` plays the
built game end to end in headless Chromium, and
`node scripts/combat-timing-sheets.mjs --check` verifies
[`docs/combat-timing.md`](docs/combat-timing.md) still matches the
move tables.

`npm run test:course` flies the race with two scripted pilots, a newcomer holding Swing and a practised one releasing on the upswing, zipping and swinging round corners, and fails if either cannot finish or the times drift out of range ([`test/course.mjs`](test/course.mjs)). Run it after moving a checkpoint or retuning the movement.

`npm run test:race` builds `out/capture` and plays the race in a browser from the start to the leaderboard ([`test/race.mjs`](test/race.mjs)): a missed checkpoint, leaving the course, the run sent at the finish, the record of each attempt, the results card, names, play without a database, touch, gamepad and the count of who is playing.

`npm run test:context` builds `out/test` and loses the graphics context as it is made and later in the load ([`test/context.mjs`](test/context.mjs)): a page whose context starts lost opens another ([`src/render/open.js`](src/render/open.js)), the tries end, and the page reloads by itself when the browser gives the context back, once for a loss while loading and twice in ten minutes for losses in play, only in sight and with a run under way ended and recorded as `lost`.

`npm run test:offload` builds `out/capture` and builds the city three times: with some districts in Web Workers (the default), with every district on the main thread (`?workers=0`), and as a browser without `OffscreenCanvas` would. It fails unless all three send the same vertex, index and light buffers to WebGL and make the same collision shapes and the same scene, and the first two the same atlases ([`test/offload.mjs`](test/offload.mjs)). Run it after changing a district that builds in a worker ([`src/world/offloaded.js`](src/world/offloaded.js)).

`npm run test:footing` builds `out/capture`, which adds a deterministic `?proof` clock, and checks individual physics steps. [`scripts/replay.mjs`](scripts/replay.mjs) uses the same build to render scripted input to PNG frames; run it with `--help`.

## Deploy to Cloudflare

Deploy from the branch that matches the build you mean to ship (see
[Branches](#branches)): the stable deployment is built from a clean
`main`, and a deploy from `feat/spidermiles-world-expansion` is a
testing deploy. Both go to the same `swing` Worker, so either one
replaces the live site — check `git branch --show-current` before
deploying, and do not deploy a dirty working tree as the stable
build. The live site is whichever branch was deployed last.

The [Worker config](wrangler.jsonc) serves `out/edge`. The page, the scene, play counts, the race and the crowd go through [`worker/index.js`](worker/index.js) (`run_worker_first`); every other file is sent by Cloudflare's asset host without running the Worker, with the type, caching and framing rules the Worker would give it, which the build writes into `out/edge/_headers` from [`worker/files.js`](worker/files.js). A file missing there still reaches the Worker, which answers 404. The build stops if it writes a file that would be served any other way.

```sh
npx wrangler login
npm run deploy    # packs, builds out/edge, then runs wrangler deploy
```

No environment variables or secrets are required for this basic
deployment: `wrangler.jsonc` has `workers_dev: true` and every
binding (D1 play counts/leaderboard, R2 archive, Durable Objects,
rate limits, cron) is commented out and optional, as is the
`SENTRY_DSN` Worker secret and the `PLAY_ORIGIN` / `SIGNUP` build
variables. The Worker name in `wrangler.jsonc` (`swing`) becomes the
first label of the address and your account's workers.dev subdomain
(chosen in the Cloudflare dashboard, Workers & Pages settings, on
first use) the rest: this fork is `swing` on the `kronosdev`
subdomain. To recreate it on your own subdomain, set `origin` in
`site` at the top of [`vite.config.js`](vite.config.js) to your
`https://swing.<your-subdomain>.workers.dev` address before
deploying (canonical/share URLs are baked in), then run the two
commands above. [`docs/cloning.md`](docs/cloning.md) walks through
the whole thing from a fresh clone.

To use your own domain, uncomment `routes` in `wrangler.jsonc` and set `origin` in `site` at the top of [`vite.config.js`](vite.config.js): link previews need absolute URLs, so the page title, description, share image ([`share/card.jpg`](share/card.jpg)) and icons ([`share/`](share)) are written into the HTML for that address. Other apps show a large image card for the link; on X it is a player card that plays the game inside the post. The page tells for itself when it is framed: it then shows the share image with a tap-to-play button and loads nothing heavy until the tap, and opened directly it starts the game at once. The page may be framed by itself and by X (`frame-ancestors` in [`worker/index.js`](worker/index.js)), and must stay so, as posts keep framing the link they were made with; every other path refuses framing. Set `player` in `site` to `null` for a large image card on X too. If you turn on Cloudflare Web Analytics for the site, `node test/browser.mjs https://your.domain/ --edge` checks the live deployment, including the analytics beacon.

To move the game to a new address, serve it at both (add the new one to `routes`) and set `HOME` in `vars` to the new origin, e.g. `"vars": {"HOME": "https://new.example.com"}`. The page asked for at any other address then answers `301` to the same path and query at `HOME` (the files it loads are sent where they are asked for, by the asset host), while play counts, load counts and race requests are still answered where they arrive, so games opened before the move finish their sessions. Build with `PLAY_ORIGIN` set to the new origin.

Built with `SIGNUP=on`, the game shows a **Get Updates** form in the pause menu and on the results card, which sends the email address, where in the game it was entered and the anonymous play ID to api.earthtojake.com, to send news about new things the author makes.

### Play counts

The game can report anonymous session totals (active time, swings, jumps, distance and so on) to `/play` on first movement, every 30 seconds of play and when play stops. A random browser ID lasts 90 days, and the Worker hashes both IDs before storage. There are no positions, keystrokes or network addresses, and no endpoint reads them back row by row: the only figures read back are three counts: how many browsers have played and how many have started a race, for the race leaderboard, and the number playing now (below).

Reporting is off unless you set it up:

1. `npx wrangler d1 create swing-play`, then uncomment `d1_databases` in `wrangler.jsonc` and paste the database ID.
2. `npx wrangler d1 execute swing-play --remote --file worker/play.sql`, and the same with `worker/vitals.sql`, `worker/attempts.sql` and `worker/history.sql`
3. Deploy with your site's origin: `PLAY_ORIGIN=https://your.domain npm run deploy`

**What is kept, and for how long.** Session records and race attempt records (below) are kept for good, and hold only what is said here: hashed IDs, the day and times of the reports, the input type, the look and the anonymous totals. With the schedule on (step 3 of [Race leaderboard](#race-leaderboard)), the Worker keeps totals up from them every ten minutes, reading only the records changed since its last pass ([`history.js`](worker/history.js), tables in [`history.sql`](worker/history.sql)), so nothing on a schedule or a request reads every record:

- `play_players`: each browser that has played, once, by its hashed ID, with the first and last day it played and its lifetime sums (sessions, active time, race starts and finishes, in all and per input type). Kept for good.
- `play_day_totals`: per day and input type, the browsers, new browsers, sessions, browsers with two or more sessions, with a minute or more of play, that swung, raced or finished, the top speed and the sums of every count. Kept for good.
- `player_days`: each browser's sums per day and input type, for 90 days, so totals over any range up to 90 days count each browser once.
- `attempt_days`: race attempts, finishes and the best time per day, course, input type and look. Kept for good.

With an archive bound (`r2_buckets` in `wrangler.jsonc`), records older than 60 days move out of the database, a day at a time, into one gzip file of JSON lines per table and day (`history/play_sessions/2026-12-12.ndjson.gz`; further parts of a day, for a day of more than 50,000 records or a record that changed later, as `2026-12-12.1.ndjson.gz` and so on, where a record's later part holds its later revision). Each file is read back and its row count and SHA-256 checked before the rows leave the database, and a manifest row in `history_archive` says what each file holds. Without an archive, every record stays in the database.

A database made before these tables needs `worker/history.sql` applied once, before the Worker that keeps them is deployed. It fills them from every record already stored, so the counts stay where they were; records that arrive while it runs, or before the deploy, are read by the Worker's first pass. Running it again changes nothing:

```sh
npx wrangler d1 execute swing-play --remote --file worker/history.sql
```

The game shows how many are playing now, a count only, from 100 up, asking twice a minute while the tab is on show: `/play/live` answers with the number of browsers whose last report in the past 75 seconds said they were in play, or, where it is more, everyone in the multiplayer rooms (the Multiplayer panel's list, a paused or hidden page in a room included), counted at most once every ten seconds for the whole game through the `play_recent` index (run `worker/play.sql` again to add it to an existing database) and stored in `race_stats`, so each location reads one stored row at most once in ten seconds.

The same switches cover load counts at `/vitals`: daily tallies of how many pages reached each loading stage (scene downloaded, city built, first frame, first input), load-time buckets, lost graphics contexts, with what the page was doing, its city and whether it was in sight, on an iPhone or iPad which step of the load it failed in and the step after which the card first reported no memory left, on an Android phone or tablet in Manhattan for a loss in play how many seconds into it, what was last done on the card (new buffers, a shadow map, a tile of the city), how long the page had had no turn to draw and whether Auto was at its lowest, each in bands, and those a page opened again by itself, error messages (a hash and the first 80 characters, with addresses cut to a file name) and, once a page has played for half a minute, its average frame rate over that time in 5 fps bands, with the city it was played in and, on a phone or tablet, whether it started at full quality, lower, or where it last settled, and in Manhattan, for the phones and tablets that drew it one way or the other at random, whether it drew only what is in view or all within reach (desktops draw only what is in view). Half of pages in Manhattan, computers, phones and tablets alike, at random, also start the workers that build the city as the page opens, the other half after its first stages; each half is counted the moment it is drawn (before the page opens its graphics, so a page lost before then counts too), once its graphics card is known, when the city is built and at the first frame, with its load-time bucket. With the rate also goes the main thread's own average time per frame, in bands, which says whether the page waited on its graphics card or on its own work. At the first frame each city's page also counts where its load's time went, each phase in bands of seconds with the load's own time band: the download of its script and its scene, the stage and its materials, the city's build, sending the city to the graphics card, the hidden first draws that compile its programs, and the rest; a page that was hidden for part of its load counts only that it was, and a page hidden or closed before its first frame counts the phase it was in and how long it had waited. In Manhattan, from a third of phones and desktops, it also carries the first view's frame, timed under the loading screen at the page's own size and at a small one, the share of it that does not shrink with the pixels, and the main thread's share of it. Half of those pages take it at Auto's lightest level and smallest size instead, and go back to their own before anything is shown. A page the browser ended while it was in sight (as a phone does a page that holds too much) is counted by the page that follows it in the tab: while in sight a page keeps a note in the tab's session storage of its city, the last loading stage it reached and when, takes it away when hidden or left, and a note found still there is counted, with the seconds from that stage in bands and whether the page before was ended too. In the note also goes the last heavy thing the page was about to do and when, written before it begins: the picture made again at another size or level of detail, a tile sent to the graphics card, the city's light baked again, the other players made, a builder of the city started or let go, the sound started, parts of the city let go. A page ended after its first frame is counted with the one it began within two seconds of its last word, or as idle. A page also keeps count of the bytes it has asked the graphics card to hold in buffers, textures and renderbuffers: once it has played for half a minute it counts the band they fall in (ten bands, from under 200 MB to 1.5 GB and over) with its city, and the same band goes in its note, so a page the browser ended is counted with what it held at its last word. The bytes themselves never leave the page. At its first frame a page also counts the budget its device gave it ([`budget.js`](src/budget.js)): its class, one of six, or only that the budget was asked for by hand. The browser ends about half the pages an iPhone opens in Manhattan, and to tell which iPhones and which browsers, a page on an iPhone or iPad counts twice more, each time with a city, its screen and its browser: at its first frame, and for the page before it in the tab if the browser ended that one (the same device and browser, so the second over the first is how often they lose a page). The screen is its short side in CSS pixels where that is one of Apple's eighteen, the browser Safari's major version or only that the user agent named none, as inside another app or another browser on iOS; no more of the user agent leaves the page. Each tally is keyed only by day, device class (phone, tablet, desktop) and GPU family, and no request leaves a row of its own.

Race starts, finishes and shares are counted with the other totals. A database made before shares were counted keeps working; to start counting them, add the column once:

```sh
npx wrangler d1 execute swing-play --remote --command "ALTER TABLE play_sessions ADD COLUMN shares INTEGER NOT NULL DEFAULT 0"
```

Each report and each race attempt record (below) also says who was playing, in which outfit and with which rope color, as the game's short ids (`tam`, `tide`, `white`). The Worker stores only ids it knows. A page loaded before these were sent reports none, and its rows keep them empty. A database made before them needs the columns added once, before the Worker that sends them is deployed:

```sh
npx wrangler d1 execute swing-play --remote --file worker/look.sql
```

Each race attempt also leaves one record, sent to `/play/attempt` when it ends ([`attempts.js`](worker/attempts.js)). An attempt runs from the moment the clock starts to the finish, a restart (**R**, Restart, Retry), the race calling it off (too far from the next checkpoint, or too long without one), a minute with no input and no checkpoint, or the page being hidden or closed (sent as a beacon). A run ended by going somewhere from the big map is sent as a restart, as leaving the course is. The record holds the time at each checkpoint reached, in hundredths of a second from the start, how the attempt ended, the time on its clock then, how many times it was left and taken up again, how many rings it flew past outside the rim (a course of spheres has none), the course and movement versions, the input type, whether camera assist was on, the graphics tier, the attempt's number in the play session, whether the browser had finished the course before and the look it was run in. An attempt left and taken up again keeps its ID, and its later record replaces the first. The IDs are hashed as for the play counts, with the attempt's own random ID, so an attempt joins its session. There are no positions, keystrokes or network addresses, nothing about the player's path between checkpoints, and no read endpoint. Records are kept for good (see what is kept, above). A database without the `race_attempts` table drops the records until `worker/attempts.sql` is applied.

### A busy site

Two optional bindings keep the play records from crowding out the race:

- **STATS**, a second D1 database for the play records and their totals (`play_sessions`, `race_attempts`, `load_counts` and the tables of `history.sql`), while the first keeps the race (boards, names, tickets, published courses). Create it and apply `worker/play.sql`, `worker/vitals.sql`, `worker/attempts.sql`, `worker/history.sql` and `worker/stats.sql`. The schedule keeps the totals there and copies the two counts the leaderboard shows into the race's database. To move the records of a database that already has them, follow [docs/stats.md](docs/stats.md).
- **TALLY**, a Durable Object ([`tally.js`](worker/tally.js)). Reports to `/play`, `/play/attempt` and `/vitals` are checked as before and answered at once; the records wait in one of a few objects (by session; load tallies by device and GPU family) for about five seconds, the load tallies for up to a minute, merged as the database would merge them, and go in as one batch per table. A tally reached by many pages in that minute is written once, not every few seconds. At most 400 different error messages a day are kept, as before, without counting them on every request. What is held may be lost when an object restarts (a deploy): a few seconds of records, up to a minute of load tallies. Race times never go this way. Set `"BUFFER": "off"` in `vars` to write each report as it comes, as without the object.

Without either, everything works as above, in one database. The load tallies' 90 days are kept by the schedule.

### Race leaderboard

With a database bound, every finished run goes on today's board and the all-time board from its results card, and the pause menu gains a **Leaderboard**. Without one, the leaderboard is hidden and best times stay in the browser. **Username**, at the top of **Character** in the pause menu, sets or changes the name at any time. Where the game is hosted with other players in the city, that name is also shown over you to them, only after it has passed the same checks as a name on the board; your browser ID is sent with it for that check and is neither kept nor passed on.

1. Bind the same D1 database as the play counts (step 1 above), then `npx wrangler d1 execute swing-play --remote --file worker/race.sql`, and the same with `worker/community.sql` for the course list and published courses' boards (run it after `race.sql`; it is safe to run again, and running it again after a deploy recounts how many players have finished each course from the boards)
2. Optional: uncomment `ratelimits` in `wrangler.jsonc` to limit writes per browser at the edge.
3. Optional: uncomment `triggers` in `wrangler.jsonc`. Every ten minutes the Worker keeps the totals of the play counts up from what changed since its last pass (see [Play counts](#play-counts)), among them how many browsers have played and how many have started a race, in either city, and stores both in `race_stats`; the leaderboard shows the first at the top ("17,573 total players"). Each pass reads only what changed, however many records are stored, and a board read only looks the numbers up; a database made before `race_stats` needs `worker/race.sql` applied again (it only adds what is missing).
4. Deploy. Board reads are cached at the edge for ten seconds, so a busy day doesn't reach the database on every view (the Cache API works on a custom domain, not on `workers.dev`).

A database made before rows recorded the movement's version keeps working, and stores runs without it; to start recording it, add the column once, before you deploy (rows from before it read as empty, and were all set on 2.5):

```sh
npx wrangler d1 execute swing-play --remote --command "ALTER TABLE race_times ADD COLUMN physics TEXT"
```

**How a board is read.** Beside `race_times`, the database keeps the row each name shows on each board (`race_names`) and how many names each board holds (`race_boards`), and keeps both in step with every change to `race_times` itself, whether the Worker makes it or you do (see [`race.sql`](worker/race.sql)). So a board's list reads the 50 rows it shows and its count, however many have raced, on every course; a rank counts the names ahead, up to the 1,000 a board counts to; and clearing old days reads only what it clears. A database made before these tables needs `worker/race.sql` applied again before this Worker is deployed: it adds them and fills them from the stored times, and applied again it changes nothing. A Worker from before keeps working while it is applied, and runs that arrive meanwhile are kept in step. Once this Worker is live, drop the index it no longer reads:

```sh
npx wrangler d1 execute swing-play --remote --file worker/race.sql        # before you deploy
npx wrangler d1 execute swing-play --remote --command "DROP INDEX IF EXISTS race_board"   # once it is live
```

To try it locally, `npm run preview -- --board` keeps a board in memory until the server stops.

**What is stored.** One row per browser, per course version and per board, each city's course under its own key ([`courses.js`](worker/courses.js)): the player's name (one the game picked, until they change it), the time and its splits, the input type (keyboard, touch or gamepad), the version of the movement the time was set on and a hash of a random browser ID. The name is the only identifying thing stored. There are no accounts, network addresses or paths through the city. Nothing about a run goes on a board until it is finished: the run and the name are sent from the results card. The anonymous record of each attempt is kept apart from the boards and holds no name (see [Play counts](#play-counts)). Daily boards older than five weeks are deleted as players arrive.

**One row per name.** A board shows each name once: names that differ only in case, spaces, `_` or `-` are one name, so one player on two browsers, or two players who chose the same name, share a row. It holds the best visible time set under the name, the earlier one on a tie, spelled as that row is. A rank counts the names ahead, so the rank on the results card is the row's place on the board. Nothing is merged in the database: every browser keeps its own row, and hiding one leaves the name's other rows on the board. The board lists the top 50 ("Top 50", or "12 players" when every name fits), and the results card gives the rank alone. The leaderboard is the one of the course raced now, a city's or a community course's. At the top it says how many have played, in either city, ("17,573 total players"): browsers with play counts, whether they raced or not, recounted every ten minutes, one count for the whole game. It counts every browser seen since play counts began, and never falls. Until a count is stored, that line is left out.

**Checks.** The Worker trusts nothing the game says: names are 3 to 12 letters, digits, spaces, `_` or `-`, folded to ASCII, with no links and no word from a short list ([`words.js`](src/game/routes/words.js)), read through case, accents, repeated letters, digits and symbols for letters, v for u, separators and camelCase ([`names.js`](src/game/routes/names.js)). Slurs and words no real word or name contains are refused anywhere in a name, with a few real words and names that hold one spared; ordinary swear words are refused only as a word of their own, so Scunthorpe, Dickens and Nazir stay. The game runs the same check as the player types and asks for another name; a name the board refuses keeps the old one, and a run sent under a refused name waits to go under a new one. A run must pass every checkpoint in order, with no split and no total faster than the course allows and under an hour, and is accepted once, on a signed ticket the game asks for at the finish, and not within seconds of the browser's last entry. The run's own clock is what is checked, so a slow phone, a long wait on the summit or a run sent minutes after it ended all count. If the board can't be reached at the finish, the card keeps the run and the name, says so, and sends them when the board is back while the page is open. A new name moments after a run waits a few seconds for the board to take it.

**Moderation.** Hide a name from both boards at once, in every spelling the boards count as the same name (lower case without spaces, `_` or `-`):

```sh
npx wrangler d1 execute swing-play --remote --command "UPDATE race_times SET hidden=1 WHERE lower(replace(replace(replace(name,' ',''),'_',''),'-',''))='somename'"
```

A browser with a hidden row stays hidden under any new name. To refuse a name from now on, add it in lower case without spaces, `_` or `-` (lookalikes with digits for letters are refused too); to refuse a browser, add its hashed ID:

```sh
npx wrangler d1 execute swing-play --remote --command "INSERT OR IGNORE INTO race_bans (entry) VALUES ('somename')"
npx wrangler d1 execute swing-play --remote --command "INSERT OR IGNORE INTO race_bans SELECT DISTINCT player_id FROM race_times WHERE name='Some Name'"
```

Boards show the change within ten seconds. `UPDATE race_times SET hidden=0 ...` and `DELETE FROM race_bans ...` undo it. Change `race_times` as you need to: the boards follow it. Never write `race_names` or `race_boards` by hand; should they ever be wrong, applying `worker/race.sql` again mends them.

**Reserved names.** A few names that would speak for the game (admin, moderator, official, staff and the like, listed in [`names.js`](src/game/routes/names.js)) are refused to everyone except a browser listed for that name in the `race_owners` table. The list lives only in the database, never in the code. The game sends a reserved name like any other and the Worker decides, comparing names as the boards do; without the table no one is listed. The word list still applies to a listed browser. To let a browser use a reserved name, add its hashed ID, as its rows in `race_times` hold it, with the name:

```sh
npx wrangler d1 execute swing-play --remote --command "INSERT OR IGNORE INTO race_owners (player_id,name) SELECT DISTINCT player_id,'admin' FROM race_times WHERE name='Some Name'"
```

`DELETE FROM race_owners ...` takes the name back; the browser's rows keep the name until it sends another.

**Course versions.** The checkpoints live in [`course.js`](src/game/routes/course.js). Its `version` keys the boards and the best times kept in the browser, and never changes, even when the course itself does: boards and stored bests are kept for good, and a test holds both cities' keys. Retuning the movement never empties a board: bump `PHYSICS_VERSION` in [`motor.js`](src/game/motor.js) and `physics` in `course.js` (a test keeps them in step), and the boards and best times carry over. Each row records the physics its time was set on. The server's floors on a run come from the course alone, so they hold for any movement that stays far below their top speed.

## Layout

| Path | Contents |
| --- | --- |
| `src/` | The game: [`main.js`](src/main.js), `world/` (the city), `player/`, `game/` (movement, camera, input, race), `render/` (shaders), `sound/`, `expansion/` (this fork: combat, subway, landmarks, interiors, helicopters, street life, progression), [`progression.js`](src/progression.js) |
| `art/` | Sky and mural paintings, packed into the scene |
| `share/` | The share image and icons shown when a link is posted |
| `scripts/` | Pack, rig, audio recorder, local server and replay tool |
| `worker/` | Cloudflare Worker, play counter, race leaderboard and their schemas |
| `test/` | Unit and browser tests |
| `out/` | Everything generated or downloaded (ignored by git) |

## License

Code and the paintings in `art/` are released under the [MIT License](LICENSE). Sourced third-party assets used by this fork (models, textures, animation clips) keep their own licences, recorded asset by asset in [`ASSET-LICENCES.md`](ASSET-LICENCES.md) — that file, not this section, is the licence record for them. The island's tiles in `data/island/` are derived from NYC Open Data, published by the City of New York under its [Terms of Use](https://opendata.cityofnewyork.us/overview/#termsofuse) (see [`data/island`](data/island)). The Renderpeople models are not included and remain under their publisher's license. The refused words in [`words.js`](src/game/routes/words.js) are a shortened selection, with additions, from the [List of Dirty, Naughty, Obscene, and Otherwise Bad Words](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words) by Shutterstock, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Kai's head is built from the [ICT Face Model](https://github.com/ICT-VGL/ICT-FaceKit) (ICT-FaceKit), used under its MIT License:

```
MIT License

Copyright (c) 2020 USC Institute for Creative Technologies

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
