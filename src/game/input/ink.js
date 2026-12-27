import { renderboy } from '../../renderboy.js'

// Separate pen shapes for the solid marks and the lighter, broken outlines.
const marks = {
  gauge: '<path d="M2 17A10 10 0 0 1 22 16.4l-3.2.2A6.9 6.9 0 0 0 5.1 17zm8.6-.2 6-8.3-3 9.3a1.8 1.8 0 0 1-3-1Z"/>',
  grip: '<path d="M1 7C2 25 15 24 19 7 14 19 5 23 1 7ZM21 0c-.5 3.7-1 4-5 5 3.6.3 4.1.5 4.3 4.6.9-3.8 1.6-4 4.7-4.7-3-.4-3.8-1.1-4-4.9ZM2 13q4 14 14 5Q6 29 2 13Z"/>',
  jump: '<path d="m3 13 8.7-11.5 9.1 11.2-8.6-6.2zM10.8 9l2.7.1-1.3 13-.9-9.3zm-4.1 4.2 1.3-1.4.2 6.4zm9.5-1.6 1.4 1.7-1.8 6.1z"/>',
  dive: '<path d="m3 10.4 9 5.3 9-5.7-8.9 10.2zm2.2-6 6.7 3.8 7.4-4-7.2 8.7z"/>',
  // The game's Discord server: its mark.
  discord: '<path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/>',
  pause: '<path d="m6 4 4.4-.5L9 20.6l-4 .5zm8-1 4.6-.3-1 17-4.3.4z"/>',
  play: '<path d="M5 2.3 21.6 12 4.1 22.5z"/>',
  sound: '<path d="m1 9 5.3-.4L12 3.7l-.7 16.6-5.6-4.7-4.8-.2z"/><path class="line" d="M15 8.6q4 3.5-.3 7.2m3.6-10.5q7 6.9-.2 13"/>',
  muted: '<path d="m1 9 5.3-.4L12 3.7l-.7 16.6-5.6-4.7-4.8-.2z"/><path class="line" d="m15.6 9.2 6.5 6m-.2-6.4-6.8 6.9"/>',
  sun: '<path d="M5 15a7 7 0 0 1 14 0zM1 17l22-.5-.2 2-22-.3zm5 4.2 11.6-.7-1 1.9z"/><path class="line" d="m12 5 .2-3M6 7 4 4m14 3 2.5-3M3 11l-2.1-1m20.2 1 2-1"/>',
  moon: '<path d="M21 15A10 10 0 0 1 9 2C-.5 4-.5 18 8.1 21c5.5 2 11-.6 12.9-6Zm-3-14q0 4-5 4 4 1 4 5 1-4 5-4-4-1-4-5Z"/>',
  full: '<path class="line" d="m3 9 .5-5.6L9 3m6 .5h6l-.4 6M3 15l.3 5.8L9 21m6 0 5.7-.5L21 15"/>',
  exit: '<path class="line" d="m3 9 6-.3L9.4 3m6 0v6l5.6.3M3 15l5.7.3L9 21m6 0v-5.7l6-.3"/>',
  reset: '<path d="M4 10A9.2 9.2 0 0 1 21 8.7c4 13-15 18-18 5.1 6.5 11 18.4 4 15-4.4-2.2-5.7-10-4.7-11.8.8l3.9 1-8.4 1.4L1 4z"/>',
  // A course of orbs: two, and the way between them.
  course: '<path class="line" style="stroke-dasharray:2.2 2.6" d="M8.6 14.6Q11 8.6 14.8 8.2"/><circle cx="6.2" cy="17.6" r="3.9"/><circle class="line" cx="17.8" cy="6.4" r="3.6"/>',
  // The Course Builder: three bricks, two laid and one on top across them.
  brick: '<path d="m1.8 13.9 9.4-.3.2 7-9.5.2zm11-.3 9.4.1-.1 7-9.3-.1zM6.7 5.4l10.6-.3.2 6.9-10.7.2z"/>',
  // A map folded in three.
  map: '<path d="M2.2 5.6 7.7 3.3l-.2 15.5-5.4 2.3zM9 3.2l6.1 2.3.1 15.4-6.4-2.2zm7.5 2.2 5.4-2.3-.2 15.5-5.3 2.3z"/>',
  trophy: '<path d="M6 2.6 18.3 2l-.6 5.2c3.9-1.7 4.8 2.9-.9 5.3-1 1.6-2.2 2.7-3.6 3.2l.3 2.8 3.3.4.3 2.6-10.5.3.2-2.8 3.5-.4.1-2.8C8.9 15.1 7.7 14 6.8 12.3 1.3 10.1 1.9 5.3 5.8 7.2zm-.1 6.7C4.6 8.3 4 9.2 6 10.4zm12 .2-.1 1.2c1.8-1.1 1.5-2.1.1-1.2z"/>',
  // The camera assist: a camera marked A, and struck through when off.
  auto: '<path class="line" d="M3.2 7.6 14.2 7.2l.3 9.8-11.3.2ZM14.6 10.9 20.8 8l-.2 8.4-5.8-2.8"/><path class="line" style="stroke-width:1.6" d="M6.5 14.5 8.8 9.6l2.3 4.9M7.4 12.9h2.8"/>',
  manual: '<path class="line" d="M3.2 7.6 14.2 7.2l.3 9.8-11.3.2ZM14.6 10.9 20.8 8l-.2 8.4-5.8-2.8M3 2.8l18 18.4"/><path class="line" style="stroke-width:1.6" d="M6.5 14.5 8.8 9.6l2.3 4.9M7.4 12.9h2.8"/>',
  // Two people: Multiplayer.
  people: '<circle cx="8.5" cy="7" r="3.6"/><circle cx="17" cy="8" r="3"/><path d="M1.5 20.5c.4-4.6 3.2-7.2 7-7.2s6.6 2.6 7 7.2zm14.8 0c-.1-2.4-.9-4.3-2.3-5.7.9-.5 1.9-.8 2.9-.8 3.3 0 5.4 2.2 5.8 6.5z"/>',
  // A gamepad: Controls.
  keys: '<path fill-rule="evenodd" d="M6.5 7.5h11c2.6 0 4.2 2 4.8 5.4l.7 4c.4 2.4-2.2 3.8-3.9 2.1l-2.6-2.5H7.5l-2.6 2.5C3.2 20.7.6 19.3 1 16.9l.7-4C2.3 9.5 3.9 7.5 6.5 7.5ZM5.6 11.4h1.7V9.7h1.6v1.7h1.7V13H8.9v1.7H7.3V13H5.6Zm11.1-1.3a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm2 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"/>',
  // A small radio, and the same struck through: the music on and off.
  radio: '<path fill-rule="evenodd" d="M2.4 9.6 21.4 8.8l-.3 11.4-18.5.5ZM11 14.8a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm3-2.6h4.6v1.4H14Zm0 3.2h4.6v1.4H14Z"/><path class="line" d="M5.6 8.8 17.8 2.6"/>',
  quiet: '<path fill-rule="evenodd" d="M2.4 9.6 21.4 8.8l-.3 11.4-18.5.5ZM11 14.8a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm3-2.6h4.6v1.4H14Zm0 3.2h4.6v1.4H14Z"/><path class="line" d="M2.6 2.8l18.6 18.4"/>',
  // The ways out of a page of the menu: Back to the menu, and an X back to the game.
  back: '<path d="M10.4 4.3 12.6 6 8.3 10.6l12.6-.5.1 3.4-12.8.3 4.6 4.3-2 2.1L2.7 12z"/>',
  close: '<path d="m4.8 3.2 7.4 7.1 7-7.4 2 2.1-6.9 7.4 7 7-2.4 2.3-6.8-7.2-7.2 7.3-2-2.3 6.9-7-7.3-7z"/>',
  heart: '<path d="M12 21C5 15.5 2 11.8 2 7.9 2 4.8 4.4 2.5 7.2 2.5c1.9 0 3.7 1 4.8 2.7 1.1-1.7 2.9-2.7 4.8-2.7 2.8 0 5.2 2.3 5.2 5.4 0 3.9-3 7.6-10 13.1Z"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.2 4.8 4.8 0 0 1 17.5 18Z"/><path class="line" d="m7 20-1 2m6-2-1 2m6-2-1 2"/>',
  car: '<path d="M4 16 5.6 9.5A2 2 0 0 1 7.5 8h9a2 2 0 0 1 1.9 1.5L20 16v4h-2.6v-2H6.6v2H4Zm3.2 0h9.6l-1-5H8.2Zm-.4 2.6a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Zm10.4 0a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z"/>',
  pulse: '<path class="line" d="M8.2 3.4 16 3.2l-.3 17.6-7.4-.2ZM3.6 8.2l-.3 7.6M20.6 8l-.2 7.8"/>',
  still: '<path class="line" d="M8.2 3.4 16 3.2l-.3 17.6-7.4-.2ZM3 2.8l18 18.4"/>',
  code: '<path class="line" d="m8 5-6 7 6 7m8-14 6 7-6 7M14 3l-4 18"/>',
  // A mask lens: the expressive-lenses switch.
  lens: '<path d="M12 3C6 3 2.4 7.6 1.6 12 3.4 17 7.2 20.6 12 20.6S20.6 17 22.4 12C21.6 7.6 18 3 12 3Zm0 14.2a5.4 5.4 0 1 1 0-10.8 5.4 5.4 0 0 1 0 10.8Z"/><circle cx="12" cy="12" r="2.4"/>',
  attack: '<path d="M13.5 2.5 4 13.5h6L8.5 21.5 19 9.5h-6.5z"/>',
  // Combat touch buttons: a roll, a web, a thrown crate, a web burst
  // and a trip line between two anchors.
  dodge: '<path class="line" d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M21.5 2.5 18 7l5.5.6z"/>',
  webShot: '<path class="line" d="M12 12 3 3m9 9 9-9m-9 9-9 9m9-9 9 9M12 5.5 18.5 12 12 18.5 5.5 12Z"/><circle cx="12" cy="12" r="2.2"/>',
  throwProp: '<path d="M4 10.5 12 4l8 6.5v9L12 21l-8-1.5z"/><path class="line" d="M4 10.5h16M12 4v6.5"/>',
  gadget: '<circle cx="12" cy="12" r="3.4"/><path class="line" d="M12 2v4.5M12 17.5V22M2 12h4.5M17.5 12H22M5 5l3.2 3.2M15.8 15.8 19 19M19 5l-3.2 3.2M8.2 15.8 5 19"/>',
  tripWeb: '<path class="line" d="M3 18 21 8"/><circle cx="3.5" cy="18" r="2.4"/><circle cx="20.5" cy="8" r="2.4"/><path d="M10 16.5 13.5 9l2 1-3.5 7.5z"/>',
  // Touch flips: a tucked body (the dot) going round forwards, and
  // the same backwards. The labels under them say which is which.
  flipFront: '<path class="line" d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M21.5 2.5 18 7l5.5.6z"/><circle cx="12" cy="12" r="2.1"/>',
  flipBack: '<path class="line" d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M2.5 2.5 6 7l-5.5.6z"/><circle cx="12" cy="12" r="2.1"/>',
  // Touch crouch and walk: a figure dropped low over the ground, and
  // one mid-stride. The labels under them say which is which.
  crouch: '<circle cx="16.5" cy="5.5" r="2.3"/><path class="line" d="M14.5 8Q9 9 7.5 13.5L13 15.5 13 20M10 11l5 5 1.5 3.5M3 21.5h18"/>',
  walk: '<circle cx="13.5" cy="4" r="2.2"/><path class="line" d="M13 7 11 12l-3.5 6M11 12l3.5 2.5 1 5.5M12 9.5 8 12M12.5 9.5l3.5 2.5M3 21.5h18"/>',
  // Touch emote and dance: a face, and a note of music.
  emote: '<circle class="line" cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/><path class="line" d="M8.5 14.5q3.5 3 7 0"/>',
  dance: '<path d="M9 18.5V6l10-2v11.5h-2.2V6.4L11.2 7.8v10.7z"/><circle cx="6.8" cy="18.5" r="2.7"/><circle cx="16.8" cy="15.5" r="2.7"/>'
}

export const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24">'+marks[name]+'</svg>'

// The head of every page of the menu: its name, and Back to the menu's
// main page where it was reached from there; on a page opened straight from
// play (the HUD's row, a key), an X back to the game instead. The page
// calls the menu's way back on [data-act="back"] and its way out on
// [data-act="close"] (overlay.js).
export const head = (id, title, direct = false) => `<header><h2 id="${id}">${title}</h2><div class="ways">`+
  (direct ? `<button type="button" class="close" data-act="close" aria-label="Close, back to the game">${icon('close')}</button>`
    : `<button type="button" class="back" data-act="back">${icon('back')}<span>Back</span></button>`)+
  '</div></header>'

// The game's Discord server, one of the stub's four links.
export const DISCORD = 'https://discord.gg/WaTgK5aXce'

// The foot of the pause menu and the race card, a grid of four buttons
// read in rows: the game's source on GitHub (Contribute) and its Discord
// server, then RenderBoy (renderboy.js) and the author, each a mark and a
// short name; the last two read out in full ("Made with RenderBoy", "Made
// by @earthtojake"). Each leaves in a tab of its own and is in a gamepad's
// reach (data-pad).
const link = (cls, href, mark, words, said='') => `<a class="${cls}" href="${href}" target="_blank" rel="noopener"${said ? ` aria-label="${said}"` : ''} data-pad>`+
  `${mark}<span>${words}</span></a>`
const X = '<svg class="x" aria-hidden="true" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'
export const credit = '<small class="credit">'+
  link('source','https://github.com/earthtojake/swingverse','<svg class="github" aria-hidden="true" viewBox="0 0 16 16"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>','Contribute')+
  link('server',DISCORD,icon('discord'),'Discord')+
  renderboy('made',true)+
  link('author','https://x.com/earthtojake',X,'earthtojake','Made by @earthtojake')+'</small>'

// The stub (stub.js, stub.css): the same foot on every card that waits for
// the player, a place for Get Updates in a build that has it, then the
// four links above.
export const stubMarkup = signup => `<footer class="stub">${signup ? '<div class="news"></div>' : ''}${credit}</footer>`

export const ring = `<svg class="rim" aria-hidden="true" viewBox="0 0 80 80">
  <path d="M41 3C19 2 4 19 4 40 3 59 20 77 39 77 62 77 76 59 76.5 39 77 19 61 4 41 3Z" fill="#140f28" fill-opacity=".52"/>
  <path d="M20 10C3 23 0 46 11 61 33 91 74 71 75 43 77 23 64 8 45 4 72 6 84 35 73 57 60 82 26 84 10 62-1 46 2 22 20 10ZM7 34Q14 1 49 5C32 1 10 10 7 34ZM38 72c16 1 27-8 31-18-5 14-20 21-31 18Z"/>
</svg>`
