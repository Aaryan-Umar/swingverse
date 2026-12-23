// CI only: stand-ins for the generated files a build needs but the repo
// does not hold — out/pack.bin (built by scripts/pack.mjs from the
// character model, which is not in the repo; see README) and the score
// in out/sound/ (built by `npm run sound`). With these, `vite build`
// still bundles every module and checks every file it writes, so CI
// catches broken imports and unservable output; the result is NOT a
// playable game and must never be deployed. Existing files are left
// alone, so running this on a developer machine changes nothing.
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {count} from '../src/sound/phrases.js'

mkdirSync('out/sound',{recursive:true})
let made=0
const stub=(path,bytes)=>{
  if(existsSync(path))return
  writeFileSync(path,bytes)
  made++
  console.log('stub',path)
}
// One scene block of plain bytes: the build only splits and hashes it.
stub('out/pack.bin',Buffer.from('swingverse-ci-stub-pack\n'.repeat(64)))
// The build only checks these exist and copies them as assets.
for(const name of ['crossings',...Array.from({length:count},(_,n)=>'rooftops-'+n)])
  stub(`out/sound/${name}.mp3`,Buffer.from('swingverse-ci-stub-audio\n'))
console.log(made?`${made} stub file(s) written — build check only, not playable, do not deploy`
  :'real pack and sound already present, nothing stubbed')
