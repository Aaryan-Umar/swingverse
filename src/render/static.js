import {Object3D} from 'three'

// Freeze the local transforms of a built subtree: a prop, an interior
// cell, a helicopter shell. The root itself stays live — pooled props are
// placed by moving their root — but everything under it that the builder
// does not animate stops recomputing its matrix on every scene walk, and
// a frozen group with frozen children is skipped whole when neither it
// nor an ancestor moved. 2210 of 2400 meshes had matrixAutoUpdate on at
// ready, most of them expansion furniture whose local transform never
// changes after the build.
//
// The builder's contract: a node marked userData.dynamic=true (and its
// subtree) is animated and left alone — rotors, trains, doors. Skinned
// meshes, bones, sprites, lights and cameras are never frozen: pose code
// writes their transforms. Everything else under the root must keep the
// local transform it was built with; moving it later without
// updateMatrix() leaves it where it was, by design.
export function freezeStatic(root,{includeRoot=false}={}){
  if(!root?.traverse)return 0
  let frozen=0
  const walk=(o,blocked,isRoot)=>{
    const dynamic=blocked||o.userData?.dynamic===true
    const eligible=!dynamic&&(!isRoot||includeRoot)&&
      !o.isSkinnedMesh&&!o.isBone&&!o.isSprite&&!o.isLight&&!o.isCamera
    if(eligible&&o.matrixAutoUpdate){
      o.updateMatrix()
      o.matrixAutoUpdate=false
      frozen++
      if(o.children.length){
        // Skip the whole subtree while nothing above it moved. A moved
        // ancestor arrives as force, a manual updateMatrix() as
        // matrixWorldNeedsUpdate; both take the ordinary walk.
        o.updateMatrixWorld=function(force){
          if(!force&&!this.matrixWorldNeedsUpdate)return
          Object3D.prototype.updateMatrixWorld.call(this,force)
        }
      }
    }
    for(const child of o.children)walk(child,dynamic,false)
  }
  walk(root,false,true)
  // Settle every world matrix now: a frozen group skips its subtree on
  // later walks, so nothing under it may be left owing an update. A
  // builder that adds to a frozen subtree calls freezeStatic again,
  // which settles the new arrivals the same way.
  root.updateMatrixWorld(true)
  return frozen
}
