// Who can play. Rook is built in, from the scene pack. Each other person is
// a module and a model of their own (see scripts/person.py), fetched only
// when chosen, so the game loads no more for Rook than before. `picture` is
// their portrait, painted by the game itself (head and shoulders, in their
// own outfit), for the Character panel and its menu entry. `outfit` is the
// one they wear until the player picks another.
export const people = [
  {id:'rook', picture:new URL('../../../art/people/rook.webp',import.meta.url).href, name:'Rook', outfit:'tide'},
  {id:'tam', picture:new URL('../../../art/people/tam.webp',import.meta.url).href, name:'Tam', outfit:'tide', look:()=>import('./tam.js').then(m=>m.look)},
  {id:'nia', picture:new URL('../../../art/people/nia.webp',import.meta.url).href, name:'Nia', outfit:'chalk', look:()=>import('./nia.js').then(m=>m.look)},
  {id:'kai', picture:new URL('../../../art/people/kai.webp',import.meta.url).href, name:'Kai', outfit:'moss', look:()=>import('./kai.js').then(m=>m.look)},
  // Spidermiles is built by scripts/person.py like the others
  // (scripts/people/spidermiles.json): a MakeHuman body on the player's
  // skeleton, pack loaded only when chosen. The full outfit system
  // (suits, jackets, hood, mask rules) works on his body as on Rook's.
  {id:'spidermiles', picture:new URL('../../../art/people/spidermiles.svg',import.meta.url).href, name:'Spidermiles', outfit:'miles', look:()=>import('./spidermiles.js').then(m=>m.look)},
  // Peter's FaceKit pack is not built yet (see ASSET-LICENCES.md), so he
  // still wears Rook's rig with his procedural look until it is.
  {id:'peter', picture:new URL('../../../art/people/peter.svg',import.meta.url).href, name:'Peter Parker', outfit:'classic', base:'rook', look:()=>import('./peter.js').then(m=>m.look)},
]
export const rook = people[0]
export const person = id => people.find(p => p.id === id)
