// City switching lives only on the Map page's city rows (live.js
// mapPanel): the words there must say which city you are in and that
// the other row switches city by reloading, not just "Default".
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cityRowWords } from '../src/game/live.js'
import { cities } from '../src/map.js'

test('city rows name the current city and the switch, in both directions',()=>{
  for (const here of cities) {
    for (const city of cities) {
      const words = cityRowWords(city,here.name)
      if (city.name === here.name) {
        assert.match(words.by,/You are here/,city.label)
        assert.match(words.label,new RegExp(city.label+': you are here'))
        assert.doesNotMatch(words.by,/Switch city/)
      } else {
        assert.match(words.by,/Switch city · reloads game/,city.label)
        assert.match(words.label,new RegExp('Switch to '+city.label+': reloads the game'))
      }
    }
  }
})

test('the Map page and its top-row button actually use those words',()=>{
  const live = readFileSync(new URL('../src/game/live.js',import.meta.url),'utf8')
  const page = live.slice(live.indexOf('export function mapPanel'))
  assert.match(page,/cityRowWords\(c,here\.name\)/)
  assert.match(page,/row\.querySelector\('\.by'\)\.textContent = words\.by/)
  assert.match(page,/row\.setAttribute\('aria-label',words\.label\)/)
  assert.doesNotMatch(page,/<span class="by">Default<\/span>/)
  // The pill that opens the page says switching city is behind it.
  assert.match(live,/Open the map, courses and switch city/)
})
