# Cloning, building and deploying

Everything needed to recreate this fork — including its Cloudflare
deployment at `swing.kronosdev.workers.dev`, on your own workers.dev
subdomain — from the repository alone. State as of 2026-12-25.

## Branches: stable and testing

| Branch | Role |
| --- | --- |
| `main` | **Stable.** Only promoted, playtested builds land here; the stable deployment is built from this branch. |
| `feat/spidermiles-world-expansion` | **Testing.** The expansion is developed and integrated here first and playtested here; it may be ahead of `main`, unfinished, or broken between rounds. |

Promotion is one-way: when a round on the testing branch passes its
tests and a real playtest, merge it into `main` and deploy the stable
build from `main`, then bring the testing branch up to date with
`main` before the next round. A fix that must reach the stable build
goes onto `main` and is merged back into the testing branch.

Current state (2026-12-25): the first promotion has not happened yet.
`main` still sits at the upstream base the fork started from, so a
clone of `main` alone does not yet contain the expansion — clone the
testing branch to recreate this fork and its current deployment, as
below. Once the first promotion lands, `main` is the branch to clone
for the stable game and the testing branch is for work in progress.

## Prerequisites

- Node 24+ and npm (the only hard requirement with the asset bundle).
- A browser with hardware-accelerated WebGL 2 to play.
- Only without the bundle: FFmpeg with `libmp3lame` (city sounds),
  Blender 5.2 + ImageMagick (character model), Python 3 with numpy
  (the other playable people, optional).
- Only to deploy: a free Cloudflare account. No payment method, no
  environment variables and no secrets are required (below).

## 1. Clone

```sh
git clone https://github.com/Aaryan-Umar/swingverse.git
cd swingverse
git checkout feat/spidermiles-world-expansion   # testing branch: the expansion (main = stable, see above)
npm ci
npm run setup   # checks Node/FFmpeg/Blender and names every missing piece
```

A plain clone lands on the repository's default branch. Choose
deliberately: `git checkout main` for the stable line,
`git checkout feat/spidermiles-world-expansion` for the testing line
with the newest work. The rest of this guide (asset bundle, build,
deploy) describes the testing branch until the first promotion, after
which the same steps apply to `main` for a stable build.

## What is in the clone

Everything except the generated `out/` pieces: all code, every skin,
jacket and outfit (316 files, ~104 MB in `src/player/suit-data/`,
wardrobe in `src/player/wardrobe.js`), KTX2 textures
(`docs/ktx2.md`), subway/interior/train asset binaries
(`src/expansion/glb-data/`), paintings, city data and tests. The
tracked tree is ~173 MB, mostly binary assets. Git LFS is not used;
a plain clone gets everything. (If the repo ever moves to normal
pushes, `*.ktx2`, `src/expansion/glb-data/*.bin` and `*.glb` are the
LFS candidates.)

## What is not, and why

`out/` is gitignored. It holds generated files (scene pack, sounds,
builds, screenshots — several GB locally) and the character model
`out/scans/Carla.glb`. The model is built from two free Renderpeople
downloads (`rp_carla_rigged_001_FBX.zip`,
`rp_nathan_animated_003_walking_FBX.zip`) under Renderpeople's terms,
so it is not redistributed in this repository. Two ways to fill the
gap: the asset bundle (fast) or building it yourself (licence-clean
for anyone).

## 2a. Fast path: the asset bundle (MediaFire)

Download
[swingverse-assets-bundle.zip](https://www.mediafire.com/file/jhndt8b0jp0z75z/swingverse-assets-bundle.zip/file)
(~38 MB) and unzip it at the repository root, so the generated
pieces land in `out/`:

```sh
unzip swingverse-assets-bundle.zip   # creates out/scans, out/pack.bin, out/people, out/sound
ls out/scans/Carla.glb out/pack.bin out/people out/sound/crossings.mp3
npm run setup   # should now report ready (Blender/FFmpeg not needed)
npm run dev     # build + serve at http://127.0.0.1:4173/
```

The bundle holds `out/scans/` (~25 MB, the character model),
`out/pack.bin` (~7 MB, the packed scene), `out/people/` (~1 MB, the
other playable people) and `out/sound/` (~5 MB, city sounds and
score). If your unzip nests them under an extra folder, move that
folder's `out/` to the repository root and re-check the `ls` above.

Licence caution: the bundle contains the Renderpeople-derived
character model. It is a personal-rebuild convenience for people
entitled to those Renderpeople downloads; it does not grant any
redistribution right in the model or in any other asset recorded in
`ASSET-LICENCES.md`. Do not re-upload it as your own.

## 2b. Build it yourself (no bundle)

1. Download the two Renderpeople FBX archives named above from
   renderpeople.com/free-3d-people into one directory, then build
   the model with Blender 5.2 (`scripts/rig.py`; full command in
   README, "Get the character model"). This writes
   `out/scans/Carla.glb`.
2. Optional, the other people (Tam, Nia, Kai, Spidermiles, Peter
   Parker): MPFB2 data (CC0) plus ICT FaceKit heads (MIT), built by
   `scripts/person.py` — full command in README. Without them the
   game builds with Rook alone.
3. Pack and record:

   ```sh
   npm run pack    # out/pack.bin + out/people/ (needs out/scans/Carla.glb)
   npm run sound   # out/sound/crossings.mp3 + score (FFmpeg, ~1 minute)
   npm run dev     # build + serve at http://127.0.0.1:4173/
   ```

After code changes run `npm run build` again, or `npm run preview`
to serve the existing build. Repack after changing the rig or a
painting. `npm run setup` at any point names whatever is still
missing and the exact next step.

## 3. Test (optional)

```sh
npm run test:activity   # unit tests only (test/*.test.mjs), no browser
npm test                # unit tests, then browser checks on a test build
node scripts/combat-check.mjs --balance 5   # bot fights every crime type
node scripts/combat-timing-sheets.mjs --check  # docs/combat-timing.md is current
```

Browser suites need the real pack (bundle or step 2b) and Chromium
(`npx playwright install chromium`, or set `CHROME`). See README,
"Test", for the rest (`test:footing`, `test:race`, `test:course`,
`test:context`, `test:offload`).

## 4. Deploy to Cloudflare (your own workers.dev subdomain)

Deploy from the branch that matches the build you mean to ship:
stable from a clean `main`, testing from
`feat/spidermiles-world-expansion`. There is one Worker (`swing`), so
a deploy from either branch replaces the same live site — a testing
deploy overwrites the stable build and vice versa. Check
`git branch --show-current` (and that the tree is clean for a stable
deploy) before running `npm run deploy`. Until the first promotion
to `main`, deploys of this fork come from the testing branch and are
testing deploys, including the current
`swing.kronosdev.workers.dev`.

This recreates `swing.kronosdev.workers.dev` under your account.
The address is `<worker-name>.<your-subdomain>.workers.dev`: the
worker name is `swing` in `wrangler.jsonc`, and the subdomain is
your account's workers.dev subdomain, chosen once in the Cloudflare
dashboard (Workers & Pages → Settings / subdomain) or offered on
first deploy.

1. Point the baked-in share/canonical URLs at your address: set
   `origin` in `site` at the top of `vite.config.js` to
   `https://swing.<your-subdomain>.workers.dev`. (Skip this and the
   game still plays; only link previews and the canonical URL point
   at the original site. For a custom domain instead, also uncomment
   `routes` in `wrangler.jsonc` — README, "Deploy to Cloudflare".)
2. Log in and deploy:

   ```sh
   npx wrangler login   # opens the browser; free account is enough
   npm run deploy       # pack, build out/edge, wrangler@4.173.1 deploy
   ```

   `npm run deploy` re-runs the pack, so `out/scans/Carla.glb` must
   be present (bundle or step 2b). Wrangler is fetched by `npx` at
   the pinned version; it is not a project dependency.
3. Open `https://swing.<your-subdomain>.workers.dev`. The Eyes Open
   loading screen should blink, hold while the city settles, fade
   onto the character's lenses and arc out to third person. Any key
   or tap skips the intro.

### Environment variables and secrets: none required

A basic deployment needs **no** environment variables, secrets,
databases or bindings:

- `wrangler.jsonc` sets `workers_dev: true`; every binding in it
  (D1 `PLAY`/`STATS` play counts and race leaderboard, R2 `ARCHIVE`,
  Durable Objects `TALLY`/`CROWD_ROOM`, rate limits, cron triggers)
  is commented out and optional. Without them the game plays fully;
  the leaderboard is hidden, best times stay in the browser, and
  `/play` answers 404.
- The `SENTRY_DSN` Worker secret is optional error-report
  forwarding (`docs/integrations.md`); without it reports go to the
  Worker log only.
- Build variables are optional and off by default: `PLAY_ORIGIN`
  (only with play counts set up), `SIGNUP=on` / `SIGNUP_URL` (the
  original author's updates form — leave off in a fork), `HOST` /
  `PORT` (local preview server only).
- CI deployment is separate, manual and off by default; it is the
  only path that uses repository secrets (`CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`, `SWINGVERSE_ASSETS_URL`) — see
  `docs/integrations.md`. Run it from `main` for the stable
  deployment; running it from the testing branch deploys a testing
  build over the same Worker. A local `npm run deploy` uses your
  `wrangler login` instead.

Optional extras, each documented where it lives: play counts and
the race leaderboard (README), a busy site's second database
(`docs/stats.md`), Sentry forwarding and CI (`docs/integrations.md`).

## Licences

- Code and the paintings in `art/`: MIT (`LICENSE`), fork of
  earthtojake/swingverse.
- Third-party assets (Sketchfab/Fab/CGTrader/Mixamo/Mesh2Motion CC0,
  Quixel, Poly Haven, ambientCG and others): every source, licence
  and attribution is recorded in `ASSET-LICENCES.md`, with the CC0
  texture record in `art/textures/LICENSES.md`. Some are
  non-commercial or attribution-required, and the suits are a fan
  work — check there before shipping anything commercial.
- Character model sources: Renderpeople terms (above, not in the
  repo); MPFB2 assets CC0 1.0; ICT FaceKit MIT (notice in README).
- Island tiles: NYC Open Data terms (`data/island/README.md`).
