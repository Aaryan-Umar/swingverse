# Graphics: High quality + Real style (PC grade)

Nathan's direction (2026-12-26): on High mode with Real style the game
should read as a PC game, not a browser game, against his reflective
glass-tower references. The PC grade is gated by `extra.w`, which
`src/render/look.js` sets only at the full quality level in Real style;
lower levels and Comic are unchanged, and the quality governor sheds
the grade with the level.

Techniques adapted from the MIT-licensed
[marginsystems/threejs-game-rendering](https://github.com/marginsystems/threejs-game-rendering)
skills (rendering, polyhaven-sky, performance), reworked for
swingverse's custom shaders and dynamic day/night cycle. No code was
copied; the recipes were followed as guidance:

- **Reflections** (`wash.frag`, `planar.js`): analytic environment
  probe for glass towers — sky gradient, drifting cloud bands,
  reflected skyline with lit windows, mullion streaks, fresnel weight,
  sun glint path — plus a real planar reflection pass: the actual
  scene rendered mirrored about the ground plane into a 512x288
  target every second frame (silhouette override with lit-window
  hash, discard below the plane), sampled screen-space by glass and
  wet puddles. Gated on extra.w, camera below 420 m; lower levels
  and Comic never run it. Cost is one extra cheap city draw at
  quarter resolution on alternate frames, High+Real only.
- **Light probes** (`wash.frag`): six-direction hemisphere irradiance
  reduced by squared normal components. The skill's Cycles bake is
  static; here the six probe colours are analytic and keyed to sun
  elevation so bounce tracks the day/night cycle. Bounce replaces part
  of the flat ambient rather than stacking on it.
- **Sky** (`sky.js`): procedural deck (second cloud deck with sun-lit
  edges, sun corona, horizon city glow) plus a real photographic
  HDRI — Poly Haven qwantani_dusk_2_puresky (CC0), 4K equirect
  tonemapped to `art/sky-hdri.webp` — blended on the PC grade,
  rotated so its dusk glow tracks the true sun azimuth, weighted
  strongest at dusk and faded at noon/night/storm so the dynamic
  cycle and weather still own the sky.
- **Finish pass** (`finish.frag`): depth-based ambient occlusion
  (eight taps, radius grows with distance), stronger bloom from the
  existing aura pyramid, ACES-style filmic shoulder, saturation,
  vignette. Scene buffer is already 4x MSAA at full quality.
- **Textures**: up to 16x anisotropy, capped by the device. The five
  Quixel Megascans sets from Nathan's Fab library (smooth concrete,
  asphalt, red brick, corrugated metal, subway tiles; Fab Standard,
  free 2026-12-23) are processed to 1024 WebP + KTX2 under
  `art/textures/megascans-*/` and wired into landmark brick/stone/
  steel and interior concrete/asphalt/tile materials, replacing the
  512 CC0 sets there. Rooftop density raised (budget 84->150,
  10-13 fixtures per block, more hatches; distance stages shed).

Performance: every addition is in-shader on existing passes; draw
calls are unchanged. Frame cost is fragment work on High+Real only.
Headless SwiftShader cannot verify High-tier FPS — Nathan's GPU
verdict decides look and frame rate.

## Performance audit vs the ali.builds.things reel (2026-12-26)

Nathan asked whether the reel's four techniques (frustum culling,
light baking, mesh quantization, procedural generation; claimed
16->60fps, 147MB->1.4MB) help swingverse. Per technique:

1. Frustum culling — already done, beyond the reel. Merged city
   meshes are cut into ground squares (island/perf/chunks.js) so
   off-screen squares are skipped triangle-identically; merged
   stores rewrite their index for view/distance culling
   (island/perf/merged.js, runs.js); interiors/subway load and
   cull by distance bands. Remaining frustumCulled=false meshes
   are small dynamic systems (crowd, web lines, route markers)
   whose bounds move every frame. No occlusion-culling pass:
   the city is mostly open skyline, where frustum + distance
   already removes the bulk; an occlusion pass would cost a
   depth prepass for little gain. Gap: none worth taking now.
2. Mesh quantization — already done for attributes. pack.js:
   colour float32->uint8 normalized, surface float32->float16,
   normals int16 normalized (pad.js int8 on folded meshes),
   suit-shell geometry deduped (5.00->1.06 MiB). Positions stay
   float32 deliberately: world coordinates span kilometres and
   half/quantized positions would jitter visibly at street
   level (the reel's trash can is one small prop). Shipped
   binary bulk is textures/suits (suit-data ~137MB on disk,
   KTX2-compressed on GPU), not vertex data, so further mesh
   quantization would not move download or FPS materially.
3. Light baking — adapted, not literal. A static bake cannot
   follow the 15-minute day/night cycle or dynamic weather.
   The six-direction probe above is the dynamic equivalent
   outdoors; interiors/subway use fixed interior lighting
   (static by construction). Baking 40 lamps maps to the
   existing fixed light pools (intensity-only, no recompile).
4. Procedural generation — already core. Both cities, traffic,
   NPCs, weather and dressing are seed/procedure-generated at
   runtime; shipped geometry is only what procedure cannot
   make: character/suit data, sourced interior/subway props,
   paintings. No shipped city geometry to seed-replace.

The reel's numbers come from an unoptimized baseline (one
9MB prop, 40 real-time lamps); swingverse already sits on the
far side of all four techniques, so no 16->60 style jump is
available from them. The High+Real additions in this round
are fragment work on existing passes: draw calls unchanged
(verified in capture records), governor sheds them with
quality level, lower modes and Comic untouched.

## Head-bone mount sanity check (hh-hang three-player-controller)

Compared against our FP mount: theirs attaches the camera to a
named head bone plus a fixed firstPersonCameraOffset. Ours reads
the rig eyes after the final pose each tick (refreshEyes in
player/index.js, lens locks same tick in play.js animate-before-
lens), which is the same principle with two advantages: the
offset is the character's actual eye position per suit/person,
and overlay/hold/bounds adjustments are included, so no
one-tick lag. Their fixed offset would need per-person tuning
and would miss pose-driven head motion. No change taken.
Foot IK / spring camera: foot planting already exists in the
movement solvers; a spring-lagged FP camera would reintroduce
the body-ahead-of-camera drift Nathan rejected, so not adopted.

## Bundle v3

Nathan directed skipping v2: bundle v3 (527 files) adds the 30
Megascans texture files (15 WebP + 15 KTX2) and `art/sky-hdri.webp`
to the v2 composition. `scripts/download-assets.mjs` expects the v3
counts/checksum; its URL still points at the old upload until Nathan
uploads `swingverse-mediafire-bundle-v3.zip` and sends the link, at
which point only the URL swaps. Until then fresh-clone
`npm run assets` cannot fetch v3 (use `--file` with a local copy).

## marginsystems performance + model-loading guides (2026-12-26)

Performance guide (count draw calls across EVERY pass before
batching): already satisfied. `renderer.info.autoReset=false`
and `ctx.render` resets once per frame before the tick list
(planar reflection), shadow pass, main draw and finish pass,
so Dev Stats / study `calls` is the all-passes total, planar
included on frames it runs (every second frame, High+Real).
No batching change taken: city geometry is already merged/
chunked, and the planar pass is silhouette-override at
quarter res.

Model-loading guide (clone each character from one shared GLB
load): not our shape. Characters are person.py packs loaded
lazily per person (dynamic import, one chunk each), crowd
actors share the player's pattern mesh/uniforms, suit shells
share cached geometry per method. No duplicate character
loads and no SkeletonUtils-style clone in the player path, so
clone bugs do not explain a disappearing model; the
2026-12-26 disappearance holes were non-finite pose values
(guarded in anim-overlay.js + player/index.js).
