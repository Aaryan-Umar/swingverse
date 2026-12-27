import { sidewalks } from './street/map.js'
import { concrete } from './street/concrete.js'
import { walk } from './street/walk.js'
import { lamps } from './street/lamps.js'
import { fleet } from './street/fleet.js'
import { optics } from './street/light.js'
import { paving } from './street/paving.js'
import { works } from './street/works.js'
import { cafes } from './street/cafes.js'
import { cycles } from './street/cycles.js'
import { handbills } from './street/handbills.js'
import { edgeYards } from './street/edgeYards.js'

export function street(ctx) {
  const edges=sidewalks(ctx.borough), lights=optics()
  paving(ctx,edges,lights)
  concrete(ctx,edges)
  const print=walk(ctx,edges)
  cafes(ctx,edges)
  works(ctx,edges)
  cycles(ctx)
  lamps(ctx,edges,lights)
  // Before the fleet: the edge yards park their lorries in its reserve.
  edgeYards(ctx)
  const cars=fleet(ctx,edges,lights)
  handbills(ctx,edges,print,lights.traffic)
  // Catch lamps paired along the lower chord of the elevated line.
  const span=ctx.borough?11:4
  for (let k=-span;k<=span;k++) for (const post of [-14,3,21,38]) {
    lights.lamp(82*k+post,-9.583,-44.661,post===-14||post===21 ? 0xffbb7f : 0xbde7e5)
    lights.lamp(82*k+post,-9.583,-39.339,post!==3 ? 0xffbb7f : 0xbde7e5)
  }
  for(const source of ctx.lanterns??[]) lights.lamp(...source)
  if(ctx.crossing) ctx.islandTraffic?.emit?.(lights)
  lights.build(ctx)
  return {cars}
}
