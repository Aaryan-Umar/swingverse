import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formatBytes, formatCount, summarizeFrames} from '../src/dev-stats.js'
import {createExpansionSettings} from '../src/expansion/settings.js'
import {SETTINGS, offered} from '../src/game/input/menu.js'

test('dev stats formatting', () => {
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(1536), '1.5 KB')
  assert.equal(formatBytes(50 * 1024 ** 2), '50.0 MB')
  assert.equal(formatBytes(2 * 1024 ** 3), '2.00 GB')
  assert.equal(formatBytes(NaN), '—')
  assert.equal(formatCount(1234567), '1,234,567')
  assert.equal(formatCount(undefined), '—')
})

test('frame summary: fps, p95, worst, 1% low', () => {
  const times = new Float64Array(240).fill(16.7)
  times[0] = 100; times[1] = 50
  const s = summarizeFrames(times, 240)
  assert.ok(s.fps > 55 && s.fps < 60, `fps ${s.fps}`)
  assert.equal(s.worst, 100)
  assert.ok(s.p95 <= 17)
  assert.ok(s.low1 < 30, `1% low ${s.low1}`)
  assert.deepEqual(summarizeFrames(times, 0), {fps:0, avg:0, p95:0, worst:0, low1:0})
})

test('stats setting persists and defaults off', () => {
  const store = {data:{}, getItem(k){return this.data[k] ?? null}, setItem(k,v){this.data[k] = v}}
  const settings = createExpansionSettings(store)
  assert.equal(settings.devStats, false)
  settings.toggleDevStats()
  assert.equal(createExpansionSettings(store).devStats, true)
})

test('stats switch is Dev Mode only in the pause menu', () => {
  const entry = SETTINGS.find(e => e.do === 'toggleDevStats')
  assert.ok(entry)
  assert.equal(offered(entry, 'keys', {}, {devMode:false}), false)
  assert.equal(offered(entry, 'keys', {}, {devMode:true}), true)
  assert.equal(entry.show({devStats:true}).value, 'On')
  assert.equal(entry.show({devStats:false}).value, 'Off')
})
