# Cloning and building

```sh
git clone https://github.com/Aaryan-Umar/swingverse.git
cd swingverse
npm ci
npm run setup   # checks Node/FFmpeg/Blender and names every missing piece
```

## What is in the clone

Everything except the character model: all code, every skin, jacket
and outfit (316 files, ~104 MB in `src/player/suit-data/`, wardrobe
in `src/player/wardrobe.js`), and KTX2
textures, subway/interior/train asset binaries
(`src/expansion/glb-data/`), paintings, city data and tests. The
tracked tree is ~173 MB, mostly binary assets.

## What is not, and why

`out/` is gitignored. It holds generated files (scene pack, sounds,
builds, screenshots — several GB locally) and the character model
`out/scans/Carla.glb`. The model is built from two free Renderpeople
downloads (`rp_carla_rigged_001_FBX.zip`,
`rp_nathan_animated_003_walking_FBX.zip`) under Renderpeople's terms,
so it is not redistributed here. Build it once with Blender 5.2 and
`scripts/rig.py` — full steps in README "Build it yourself". The other
characters (MPFB2, CC0 assets; ICT FaceKit heads, MIT) are optional:
without them the game builds with Rook alone.

Then:

```sh
npm run pack    # out/pack.bin
npm run sound   # out/sound/crossings.mp3 (FFmpeg, ~1 minute)
npm run dev     # build + serve at http://127.0.0.1:4173/
```

## Licences

- Code: MIT (`LICENSE`), fork of earthtojake/swingverse.
- Third-party assets (Sketchfab/Fab/CGTrader/Mixamo/Mesh2Motion CC0,
  Quixel, Poly Haven, ambientCG and others): every source, licence and
  attribution is recorded in `ASSET-LICENCES.md`. Some are
  non-commercial or attribution-required — check there before shipping
  anything commercial.
- Character model sources: Renderpeople terms (above); MPFB2 assets
  CC0 1.0; ICT FaceKit MIT.

## Git LFS

Not used. The binary assets predate any LFS setup; converting history
would rewrite every commit, and the snapshot-push workflow used for
this fork cannot carry LFS pointers. A plain clone gets everything.
If the repo ever moves to normal pushes, `*.ktx2`,
`src/expansion/glb-data/*.bin` and `*.glb` are the LFS candidates.

## Optional asset bundle (MediaFire)

The generated pieces a clone lacks are small enough for one bundle:
`out/scans/` (~25 MB), `out/pack.bin` (~7 MB), `out/people/`
(~1 MB) and `out/sound/` (~5 MB) — roughly 38 MB zipped. The
maintainer can upload that zip to MediaFire and link it here so a
clone skips Blender/FFmpeg entirely: unzip at the repo root, then
`npm ci && npm run dev`. Licence caution: the bundle contains the
Renderpeople-derived character model, so keep the link private /
for people who have the Renderpeople downloads themselves, unless
their terms clearly allow redistribution. No link is published yet.
