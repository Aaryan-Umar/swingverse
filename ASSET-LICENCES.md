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


## People (MakeHuman MPFB2 + ICT FaceKit)

Playable people other than Rook (Tam, Nia, Kai, Spidermiles, Peter
Parker) are built by the original repo's `scripts/person.py` from:

- **MakeHuman MPFB2** data (`src/mpfb/data`: base mesh, body targets,
  game-engine rig and weights), CC0 1.0.
  https://github.com/makehumancommunity/mpfb2
- **ICT FaceKit** FaceXModel OBJ files (identity/expression shapes for
  scanned heads, used where a person config has a `face` entry), MIT
  licence, (c) 2020 USC Institute for Creative Technologies.
  https://github.com/ICT-VGL/ICT-FaceKit

Only the generated person packs ship with the game; the source data
lives outside the repo. No fan-made character models are used: the
previously integrated model suits were removed at the owner's
direction, and suits are procedural designs painted on these bodies.
