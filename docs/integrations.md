# Integrations

Three things, all optional and all off or harmless until set up on
purpose: GitHub Actions CI, in-game error reporting, and a CC0 texture
puller. (Cloudflare Web Analytics, itch.io and Discord were considered
and deliberately not done.)

## GitHub Actions CI

`.github/workflows/ci.yml` runs on every push and pull request, with no
secrets. That covers both long-lived branches: `main` (stable — only
promoted, playtested builds) and `feat/spidermiles-world-expansion`
(testing — where the expansion is developed and playtested first;
see README, "Branches"). CI passing on the testing branch is one of
the gates for promotion to `main`, not a deployment by itself:

- **Unit tests** — Node 24, `npm ci`, `npm run test:activity`
  (`test/*.test.mjs`). The browser suites (`npm test` and friends) need
  the real scene pack and a browser, so they stay local for now.
- **Build check (stub pack)** — the character model, scene pack and
  generated score are not in the repo, so `scripts/ci-stub.mjs` writes
  stand-ins for `out/pack.bin` and `out/sound/*.mp3` (only where missing;
  real files are never overwritten) and `vite build --mode edge` runs
  against them. Every module still bundles and the build still refuses
  files the Worker would not serve, but the output is **not playable**
  and is never uploaded or deployed.

### Deploying from CI (manual, off by default)

The `deploy` job runs only when all of these are true:

1. It is started by hand (Actions → CI → Run workflow) — never on push
   or pull request. The branch chosen for the run is the build that
   ships: run it from `main` for the stable deployment. Running it
   from `feat/spidermiles-world-expansion` deploys a testing build,
   and because there is one `swing` Worker it replaces the stable
   build at the same address until `main` is deployed again. (Until
   the first promotion to `main`, this fork's deploys come from the
   testing branch and are testing deploys.)
2. The repository variable `ENABLE_CI_DEPLOY` is set to `true`
   (Settings → Secrets and variables → Actions → Variables).
3. These repository secrets exist (same settings page → Secrets). The
   job fails with a clear message, deploying nothing, if any is missing:
   - `CLOUDFLARE_API_TOKEN` — a Cloudflare API token allowed to edit
     Workers on the account (Cloudflare dashboard → My Profile → API
     Tokens; the "Edit Cloudflare Workers" template fits).
   - `CLOUDFLARE_ACCOUNT_ID` — the account that owns the `swing` Worker.
   - `SWINGVERSE_ASSETS_URL` — a URL serving a `.tar.gz` of the real
     generated files the repo does not hold: `pack.bin` and
     `people/*.bin` (the contents of `out/` from a machine that has the
     character model, e.g. `tar -czf assets.tar.gz -C out pack.bin people`).
     Host it somewhere private; anyone with the URL can download the
     character packs. The job refuses a `pack.bin` under 1 MB, so a stub
     can never be deployed over the live game.

The job then generates the score (`npm run sound`, ffmpeg is preinstalled
on the runner), builds `out/edge`, and deploys with the same wrangler
version as `npm run deploy`. It is attached to the `production`
environment, so required reviewers can be added there if wanted.

Until that is set up, deploys stay as they are: `npm run deploy` from a
machine with the model, from `main` for the stable build or from
`feat/spidermiles-world-expansion` for a testing build. None of this
is needed to recreate the deployment: a basic workers.dev deploy
needs no secrets, variables or bindings at all — see
`docs/cloning.md`.

## In-game error reporting

Uncaught errors and unhandled rejections in the page are reported to the
game's own Worker — no third-party script in the page, no account needed:

- Page hook: `src/error-report.js`, installed from `src/main.js` (never
  in captures; `?errors=off` opts a page out). At most 5 distinct errors
  per page load, duplicates dropped, sent by beacon.
- Endpoint: `POST /errors` (`worker/errors.js`), same-origin only, one
  small JSON report per request. Reports are re-sanitised in the Worker
  and written to the Worker log: Cloudflare dashboard → Workers & Pages
  → `swing` → Logs, filter for `client-error`.
- Rate limits: 10 reports a minute per visitor and 300 a minute per
  isolate in the Worker itself; the optional `ERROR_LIMIT` rate-limit
  binding (commented in `wrangler.jsonc`) adds the platform limiter
  across isolates.
- Privacy: a report holds only the error kind, a sanitised message and
  stack (URLs, email addresses and long tokens stripped, lengths
  capped), the script file name and line, and the city. No user agent,
  player name, position, storage or network address is read, kept or
  forwarded; the connecting address is hashed with the day, held in
  memory only, and used solely for rate limiting. Extra fields a page
  invents are dropped in the Worker.

### Optional: forward to Sentry

For grouping, alerting and a nicer inbox, the Worker can forward the
same sanitised reports to [Sentry](https://sentry.io). This needs a
Sentry account (free tier is enough), created in a browser:

1. Sign up at sentry.io (GitHub or Google sign-in works), create an
   organisation if asked, and create a project: platform **Browser
   JavaScript** (the name is only a label here; no SDK is installed).
2. Copy the project's DSN (Settings → Projects → the project → Client
   Keys (DSN); it looks like `https://<key>@o<org>.ingest.sentry.io/<id>`).
3. Give it to the Worker as a secret — never commit it, and it never
   reaches the page:

   ```sh
   npx wrangler secret put SENTRY_DSN
   ```

4. Deploy as usual. From then on each accepted report is also sent to
   Sentry from the Worker (tags: city, kind, release if set). Sentry
   sees the Worker's egress address, never the player's, and no user or
   request data is attached. Removing the secret
   (`npx wrangler secret delete SENTRY_DSN`) turns forwarding off; the
   Worker log keeps working either way.

## CC0 textures (Poly Haven / ambientCG)

`scripts/textures.mjs` pulls PBR textures from the two big CC0 libraries
through their public APIs — no account or key:

```sh
node scripts/textures.mjs search asphalt            # both libraries
node scripts/textures.mjs search brick --source polyhaven
node scripts/textures.mjs pull                      # the small default set
node scripts/textures.mjs pull polyhaven:asphalt_03 ambientcg:Bricks097
node scripts/textures.mjs pull --dry-run            # resolve and price only
node scripts/textures.mjs pull --res 2k --size 1024 polyhaven-search:concrete wall
```

- Specs: `polyhaven:<id>`, `ambientcg:<Id>`, or
  `polyhaven-search:<words>` (best match, then pinned in the manifest).
- Defaults are perf-safe for a browser game: 1k originals, kept as
  512px WebP colour/normal(OpenGL)/roughness maps in `art/textures/`.
  `--res` above 2k needs `--allow-large`; `--size 0` keeps full size.
- Downloads and API answers are cached in `out/texture-cache/`
  (gitignored; API answers for a week, files for good, Poly Haven files
  checked against their md5), so re-pulls are fast and offline-friendly.
- Every pull updates `art/textures/manifest.json` and
  `art/textures/LICENSES.md`. Both libraries are **CC0 1.0**: free to
  use, change and redistribute with no attribution owed; sources,
  authors, pages and file hashes stay on record anyway. Poly Haven's
  API terms additionally ask for a User-Agent naming the app (the script
  sends one) and a visible credit for the content (in `LICENSES.md` and
  here: textures from [Poly Haven](https://polyhaven.com) and
  [ambientCG](https://ambientcg.com), via their public APIs).

The set on disk is now ten textures (see `art/textures/manifest.json`
for the pinned list): the original Poly Haven Asphalt 03 and Dark
Brick Wall plus ambientCG Paving Stones 036 and Bricks 097, and
later pulls for interiors and landmarks (marble/terrazzo/interior
tiles, wooden floor, concrete wall, carpet). They are adopted:
landmark and interior materials load them as PBR sets
(`src/expansion/landmarks.js`, `src/expansion/interiors.js`), so
they ship in the build. Colour maps are sRGB; normal and roughness
maps are linear data, as usual.
