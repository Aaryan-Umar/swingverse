import * as T from 'three'

// The expansion's real lights, created with the stage before anything is
// compiled. three.js puts the scene's light counts in every material's
// program key — even the city's custom shaders, which ignore the lights —
// so a light added after the city is primed recompiles every program in
// the scene and leaves the first set behind: 332 programs at ready, about
// half of them duplicates under the pre-expansion count of zero. The rig
// holds the final counts from the first compile; each system claims its
// lights instead of making new ones, configures them, and parents them
// where it likes (the subway's pools live in its local frame). Counts are
// the expansion's: hemi + subway ambient, the sun, subway pool 10 +
// interiors 6 + train glow 2 + entrance globes 5, train spots 2 +
// helicopter searchlight 1. An unclaimed light stays dark at the origin;
// a claim past the rig (standalone tools, tests) makes a new light, as
// before.
export const RIG_COUNTS={hemi:2,dir:1,point:23,spot:3}

export function lightRig(scene){
  const pools={
    hemi:Array.from({length:RIG_COUNTS.hemi},()=>new T.HemisphereLight(0xffffff,0x000000,0)),
    dir:Array.from({length:RIG_COUNTS.dir},()=>new T.DirectionalLight(0xffffff,0)),
    point:Array.from({length:RIG_COUNTS.point},()=>new T.PointLight(0xffffff,0)),
    spot:Array.from({length:RIG_COUNTS.spot},()=>new T.SpotLight(0xffffff,0))
  }
  for(const pool of Object.values(pools))
    for(const light of pool){
      light.visible=true
      scene.add(light)
      if(light.target)scene.add(light.target)
    }
  const used={hemi:0,dir:0,point:0,spot:0}
  return {
    pools,
    get claimed(){return {...used}},
    // The next dark light of a kind, or null when the rig is spent.
    claim(kind){
      const pool=pools[kind]
      if(!pool||used[kind]>=pool.length)return null
      return pool[used[kind]++]
    }
  }
}

// Claim and configure in one step for the common shapes. `make` builds the
// fallback when there is no rig or it is spent (tests, standalone units).
// The caller parents the light; a claimed light is already in the scene,
// so adding it elsewhere reparents it without changing the count.
export function rigLight(ctx,kind,make,configure){
  const light=ctx?.rig?.claim(kind)??make()
  configure?.(light)
  return light
}
