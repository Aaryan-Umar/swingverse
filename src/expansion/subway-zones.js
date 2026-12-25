// Registry of underground volumes, read by the motion body so its
// street-level floor clamp does not teleport a player who has walked
// down a subway stair back to the surface. The subway builder fills
// this in once it has placed its network; until then it is empty and
// the clamp behaves exactly as before.
let zones = []
export function setUndergroundZones(list) { zones = list || [] }
export function undergroundZones() { return zones }
// A zone is a rotated rectangle: centre x/z, yaw, half extents along
// the local u (hu) and v (hv) axes, and the y band it covers.
export function undergroundAt(p) { return zoneAt(p,null) }
// Entrance shafts: the small footprints where the street surface
// itself must give way so the stair can descend through it.
export function shaftAt(p) { return zoneAt(p,'shaft') }
function zoneAt(p,kind) {
  if (!p || p.y > -18.6) return false
  for (const z of zones) {
    if (kind && z.kind !== kind) continue
    if (p.y < z.y0 || p.y > z.y1) continue
    const dx = p.x-z.x, dz = p.z-z.z
    const c = Math.cos(z.yaw), s = Math.sin(z.yaw)
    const u = dx*c-dz*s, v = dx*s+dz*c
    if (Math.abs(u) <= z.hu && Math.abs(v) <= z.hv) return true
  }
  return false
}
