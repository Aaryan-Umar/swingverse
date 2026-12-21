# Sourced asset licences

Suit material micro-surface tiles (normal + roughness maps, packed and
embedded in `src/player/suit-material.js`) are sourced from ambientCG
under the Creative Commons CC0 1.0 Universal licence (public domain;
commercial use and redistribution allowed, attribution not required):

- **Fabric085** — woven fabric normal/roughness.
  https://ambientcg.com/view?id=Fabric085
  Download used: `Fabric085_1K-JPG.zip` (NormalGL + Roughness maps),
  downscaled to 384px, packed RGB=normal / A=roughness, WebP.
- **Metal032** — brushed metal normal/roughness (Iron suit armour).
  https://ambientcg.com/view?id=Metal032
  Download used: `Metal032_1K-JPG.zip` (NormalGL + Roughness maps),
  processed the same way.
- **Leather009** — leather grain normal/roughness (gloves, boots,
  symbiote sheen).
  https://ambientcg.com/view?id=Leather009
  Download used: `Leather009_1K-JPG.zip` (NormalGL + Roughness maps),
  processed the same way.

Licence text: https://creativecommons.org/publicdomain/zero/1.0/
ambientCG licence page: https://ambientcg.com/license

The procedural suit designs, panel layouts, webbing, emblems and
colours are original work generated in `src/player/layers.js` and
`src/player/wardrobe.js`.

## Model suits (No Way Home and Across outfits)

The model suits' geometry and textures derive from rigged fan-made
models supplied by the project owner (Nathan):

- No Way Home outfit: `spider-man-no-way-home-rigged.zip`
  ("Spider-Man No Way Home - Visiion", Mixamo-rigged FBX), embedded
  in `src/player/suit-model-data.js`.
- Across outfit (Spidermiles' default): 
  `miles-morales-blender-cycles-with-rig.zip` (Rigify-rigged Blender
  scene), embedded in `src/player/suit-miles-data.js`.

Both are processed by `scripts/suit/` (decimation/subdivision,
bind-pose transfer onto the game skeleton, texture atlas with colour
correction). The source archives are not committed. These are fan
assets of Marvel characters: their licence status is unverified, and
public deployment carries the usual fan-work IP risk. They are
included at the owner's direction for his own project.
