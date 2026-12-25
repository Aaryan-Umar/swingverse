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
