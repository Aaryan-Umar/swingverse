// The studio keeps six local lights. Use only slots whose static sources
// cannot reach the view or the runner. Their positions and colours will be
// refreshed by the studio on the next frame, including when seeking in time.
const ramp=x=>{
  const t=Math.max(0,Math.min(1,x))
  return t*t*(3-2*t)
}

export function passingLight(ctx,traffic,vehicles,motion) {
  const {lantern,flare,lightCount}=ctx.u
  if(!lantern || !flare || !lightCount || !traffic) return null
  const {active,poses,onBridge}=traffic
  const lamps=lantern.value, colors=flare.value
  const candidates=Array.from({length:3},()=>({gain:0,x:0,y:0,z:0,r:0,g:0,b:0,reach:0}))
  function nominate(x,y,z,reach,r,g,b,gain) {
    if(gain<=candidates[2].gain)return
    const dest=candidates[2]
    let i=2
    while(i>0&&gain>candidates[i-1].gain) {
      candidates[i]=candidates[i-1]
      i--
    }
    candidates[i]=dest
    dest.gain=gain
    dest.x=x;dest.y=y;dest.z=z;dest.reach=reach
    dest.r=r;dest.g=g;dest.b=b
  }
  function fill(slot,c,weight) {
    if(weight<=0) return
    lamps[slot].set(c.x,c.y,c.z,1/(c.reach*c.reach))
    colors[slot].set(c.r,c.g,c.b,c.gain*weight)
    if(slot>=lightCount.value)lightCount.value=slot+1
  }
  return function bounce(frustum,camera,p){
    if(!p || p.y> -7.4 && (!ctx.roadVehicles || Math.abs(p.x+p.z+252)>45)) return
    let first=-1,second=-1,a=0,b=0
    for(let i=0;i<lamps.length;i++){
      let free=1
      if(i<lightCount.value){
        const l=lamps[i]
        const range=1/Math.sqrt(l.w)
        const clear=Math.sqrt((p.x-l.x)**2+(p.y-l.y)**2+(p.z-l.z)**2)-range
        if(clear<=13)continue
        let outside=Math.sqrt((camera.x-l.x)**2+(camera.y-l.y)**2+(camera.z-l.z)**2)-45
        for(const plane of frustum.planes) outside=Math.max(outside,-plane.distanceToPoint(l)-2)
        free=ramp((outside-range)/9)*ramp((clear-13)/9)
      }
      if(free>a){
        b=a;second=first
        a=free;first=i
      }else if(free>b){
        b=free;second=i
      }
    }
    if(!a)return
    for(const c of candidates)c.gain=0
    for(let i=0;i<active.length;i++){
      const id=active[i]
      if(id>=vehicles.length)break
      if(!vehicles[id])continue // own-cars fleet: native ids have no lamp rig
      const x=poses[4*id],z=poses[4*id+1]
      if((x-p.x)**2+(z-p.z)**2>20*20)continue
      const dx=poses[4*id+2],dz=poses[4*id+3]
      const deck=onBridge(id), rise=deck?.rise??0
      const vehicle=vehicles[id], d=vehicle.d, y=(deck?.y??-19.2)+vehicle.h+.23
      const headX=x+dx*(d+1.64),headZ=z+dz*(d+1.64)
      const rearX=x-dx*(d+.78),rearZ=z-dz*(d+.78)
      const head=(headX-p.x)**2+(y-p.y)**2+(headZ-p.z)**2
      const rear=(rearX-p.x)**2+(y-p.y)**2+(rearZ-p.z)**2
      const cool=d>2.6 || (id*.618034)%1>.83
      nominate(headX,y+rise*(d+1.64),headZ,5.8,cool?.75:1,cool?.9:.81,cool?1:.61,.63*ramp(1-head/121))
      nominate(rearX,y-rise*(d+.78),rearZ,4.2,1,.065,.036,(.46+.89*motion[id*2])*ramp(1-rear/121))
    }
    // At equal scores let both candidates fade into the same level.
    // Otherwise an overtake would move a bright point across an entire lane.
    const one=candidates[0],two=candidates[1],third=candidates[2]
    if(!one.gain)return
    const g1=(a-b)*ramp((one.gain-two.gain)/.19)+b*ramp((one.gain-third.gain)/.19)
    const g2=b*ramp((two.gain-third.gain)/.19)
    fill(first,one,g1)
    fill(second,two,g2)
  }
}
