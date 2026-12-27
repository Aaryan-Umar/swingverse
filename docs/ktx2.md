# KTX2 UASTC textures

Shipped raster images are encoded KTX2 UASTC at source resolution
(`node scripts/ktx2.mjs`, Basis Universal via `ktx2-encoder`, effort 1,
Zstd supercompression, generated mipmaps). The GPU then holds
1 byte/texel (BC7 on desktop, ASTC/ETC2 elsewhere, RGBA32 fallback)
instead of 4-byte RGBA: a 75% cut for every converted texture, same
resolution, same sampling.

Converted: suit albedo/normal sets (`src/player/suit-data/*.ktx2`),
referenced PBR sets (`art/textures/**/*.ktx2`), the three paintings
(packed by `scripts/pack.mjs`), GLB embedded images in the subway /
interior / train assets (`KHR_texture_basisu`, per-slot sRGB / normal /
linear), and `SUBWAY_TEX`. Those GLBs and textures ship as binary
files under `src/expansion/glb-data/` (served from `glb/`), not base64
in JS chunks: base64 KTX2 chunks OOMed the build and inflated download
by a third. WebP sources stay in the
repo and are the runtime fallback where KTX2 loading fails.

Runtime: `src/render/ktx2.js` — one shared `KTX2Loader`, transcoder
served from `ktx2/` (copied from three's examples at build time,
served by `worker/files.js`). Support is probed on a throwaway WebGL2
context so paintings can transcode before the renderer exists.
Orientation: WebP textures relied on `flipY`, which compressed
textures ignore, so non-GLB images are encoded Y-flipped; GLB images
keep glTF's flipY=false convention.

Encoding is a format change only: licences and attributions are
unchanged (`ASSET-LICENCES.md`, `art/textures/LICENSES.md`), and the
WebP sources remain the fallback wherever KTX2 loading fails.
`node scripts/ktx2.mjs` regenerates everything; `--only
suit|pbr|paintings|glb|subwaytex` one set, `--force` re-encodes.

Regenerating an asset module (`scripts/subway-assets.mjs` etc.) drops
its KTX2 conversion; re-run `node scripts/ktx2.mjs --only glb`.

## Census (source resolution, with mipmaps)

| set | images | file | GPU RGBA | GPU UASTC |
| --- | ---: | ---: | ---: | ---: |
| suit-data (all variants; 4 sets kept resident) | 115 | 13.4MB webp | 581MB if all resident | 145MB |
| PBR referenced | 24 | ~1MB webp | ~30MB | ~7.5MB |
| paintings | 3 | 5.8MB webp | 24MB | 6MB |
| GLB embedded (subway/interior/train) | 125 | 1.6MB embedded | 74.6MB | 18.6MB |

Resident saving in a typical session (worn + previewed suits, PBR,
paintings, underground/interior GLBs): roughly 200MB of GPU texture
memory becomes roughly 50MB. Canvas-generated textures (facades,
signage, NPC faces) are not shipped images and are unaffected; they
are the remaining bulk of the ~970MB census.

## Quality / cost

- Quality: suit albedo rendered KTX2 vs WebP in headless Chromium
  (ETC2 transcode, the weakest common target): PSNR 46.5dB, RMSE
  1.20/255. BC7/ASTC targets are closer to the UASTC source.
- Download: UASTC files are larger than WebP (suit 2048 albedo
  ~107KiB webp -> ~1.17MB ktx2; paintings ~+20%). That is the trade
  for GPU memory; loads are lazy per suit, and the heavy sourced
  sets wait until they can be seen — the subway's underground stages
  on a low approach to an entrance, the landmark/interior PBR sets
  within 900 m of a door — rather than firing at spawn. Decode is
  transcoder-worker work instead of image decode + upload of 4x the
  bytes.
- Perf: sampling compressed textures is cheaper on the GPU
  (bandwidth), upload is 1/4 the bytes. Transcode happens once per
  texture in a worker.
