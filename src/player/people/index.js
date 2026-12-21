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
  // Spidermiles reuses Rook's rig (base), cloned before Rook is cut, so he
  // needs no model pack of his own and is always available.
  {id:'spidermiles', picture:new URL('../../../art/people/spidermiles.svg',import.meta.url).href, name:'Spidermiles', outfit:'across', base:'rook', look:()=>import('./spidermiles.js').then(m=>m.look)},
  // Peter Parker likewise reuses Rook's rig (base) with a procedural look,
  // until a FaceKit build (scripts/people/peter.json) gives him his own.
  {id:'peter', picture:new URL('../../../art/people/peter.svg',import.meta.url).href, name:'Peter Parker', outfit:'classic', base:'rook', look:()=>import('./peter.js').then(m=>m.look)},
]
export const rook = people[0]
export const person = id => people.find(p => p.id === id)
