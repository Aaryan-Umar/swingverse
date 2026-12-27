// Free-roam health: 100 HP, forgiving fall damage, regeneration after a
// few quiet seconds. Pure logic, unit-tested; play.js feeds it impacts.
export const MAX_HEALTH = 100

export function fallDamage(impact, slide = 0) {
  const vertical = Math.max(0,impact-18)
  const horizontal = Math.max(0,slide-38)
  return Math.min(70, Math.pow(vertical,1.35)*.55 + horizontal*.35)
}

export function impactDamage(deltaSpeed) {
  return deltaSpeed <= 14 ? 0 : Math.min(45,(deltaSpeed-14)*1.15)
}

export function carDamage(relativeSpeed) {
  return relativeSpeed <= 7 ? 0 : Math.min(55,(relativeSpeed-7)*2.1)
}

// Death-screen copy by damage kind: what happened, plus the respawn
// guidance (revive is automatic after ~1.35 s, on a nearby rooftop
// or the summit -- no input is needed or accepted while dead).
// Pure so the wording for every kind the game can deal is testable.
const DEATH_TITLES = {
  fall:'HARD LANDING', water:'HARD SPLASHDOWN', building:'WALL IMPACT',
  car:'HIT BY A CAR', train:'HIT BY A TRAIN', combat:'KNOCKED OUT',
  helicopter:'HELICOPTER IMPACT', rotor:'ROTOR KILL',
  'tail-rotor':'ROTOR KILL'
}
export function deathFeedback(kind) {
  return {title:DEATH_TITLES[kind] ?? 'WASTED',
    guidance:'Respawning…'}
}

export function createHealth() {
  let hp = MAX_HEALTH, quiet = 99, dead = false, lastKind = null
  return {
    get hp(){ return hp },
    get dead(){ return dead },
    get lastKind(){ return lastKind },
    hurt(amount, kind = 'impact') {
      if (dead || !(amount > 0)) return 0
      const dealt = Math.min(hp,amount)
      hp -= dealt
      quiet = 0
      lastKind = kind
      if (hp <= 0) { hp = 0; dead = true }
      return dealt
    },
    // Focus heal (combat.js): returns the HP actually restored, so
    // the caller only spends focus when the heal lands.
    heal(amount) {
      if (dead || !(amount > 0)) return 0
      const restored = Math.min(MAX_HEALTH-hp,amount)
      hp += restored
      return restored
    },
    kill(kind = 'rotor') {
      if (dead) return 0
      const dealt = hp
      hp = 0; dead = true; quiet = 0; lastKind = kind
      return dealt
    },
    step(dt) {
      quiet += dt
      if (!dead && quiet > 4 && hp < MAX_HEALTH)
        hp = Math.min(MAX_HEALTH,hp+9*dt)
      return hp
    },
    revive() { hp = MAX_HEALTH; dead = false; quiet = 99; lastKind = null }
  }
}
