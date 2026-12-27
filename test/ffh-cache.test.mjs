import test from 'node:test'
import assert from 'node:assert/strict'

// The baked-suit texture cache is bounded: walking the customizer
// through many methods must not hold every 2048 set on the card for
// the session. Evicted sets dispose; the worn set never does, and
// re-wearing an evicted set loads it again.
globalThis.Image = class {
  set src(value) { this._src = value; queueMicrotask(() => this.onload?.()) }
  get src() { return this._src }
}
globalThis.innerWidth = 1400
const {loadFfh,pinFfh} = await import('../src/player/ffh-suit.js')

const uniforms = () => ({
  ffhMethod:{value:0}, ffhMap:{value:null}, ffhNorm:{value:null},
  ffhReady:{value:0}
})

test('suit texture cache evicts beyond the last few, never the worn set', async () => {
  const u = uniforms()
  const worn = {}
  for (const method of ['q','homecoming','across','iron','classic','symbiote']) {
    const load = loadFfh(u, method)
    assert.equal(await load.ready, true, method)
    worn[method] = u.ffhMap.value
    assert.ok(worn[method], method + ' applied')
  }
  // The applied atlas is sampled sharply at the customizer's close
  // framing (hover and equip share this one load, no preview LOD).
  assert.equal(worn.symbiote.anisotropy, 8)
  // Six sets worn in turn, four kept: the worn and recent sets are
  // cached, the first is evicted and loads again on re-wear.
  assert.equal(loadFfh(u,'symbiote').cached, true)
  assert.equal(loadFfh(u,'classic').cached, true)
  const again = loadFfh(u,'q')
  assert.equal(again.cached, false)
  assert.equal(await again.ready, true)
  assert.ok(u.ffhMap.value && u.ffhMap.value !== worn.q)
})

test('previewing other suits never evicts the equipped (pinned) suit', async () => {
  // Continues the cache above: iron/symbiote/classic/q kept, q applied,
  // iron the oldest. Pin iron as equipped, then preview two suits
  // that are no longer cached: the previews evict each other, and
  // restoring iron is the same decoded atlas at once -- no reload,
  // so no fallback flash on close. The pin counts inside the bound.
  const u = uniforms()
  const iron = loadFfh(u,'iron')
  assert.equal(iron.cached,true)
  const ironMap = u.ffhMap.value
  pinFfh('iron')
  for (const method of ['homecoming','across']) {
    const load = loadFfh(u,method)
    assert.equal(load.cached,false,method+' preview loads')
    assert.equal(await load.ready,true,method)
  }
  const restored = loadFfh(u,'iron')
  assert.equal(restored.cached,true,'equipped suit still cached after previews')
  assert.equal(u.ffhMap.value,ironMap,'same atlas, not disposed and reloaded')
  assert.equal(loadFfh(u,'symbiote').cached,false,'a preview was evicted instead')
  await loadFfh(u,'symbiote').ready
  // Equipping another suit moves the pin: iron becomes evictable
  // again, so the bound still holds over a long browse.
  pinFfh('symbiote')
  for (const method of ['classic','q','homecoming']) {
    const load = loadFfh(u,method)
    if (!load.cached) assert.equal(await load.ready,true,method)
  }
  const evicted = loadFfh(u,'iron')
  assert.equal(evicted.cached,false,'old equipped suit evicts once unpinned')
  assert.equal(await evicted.ready,true)
  pinFfh(null)
})
