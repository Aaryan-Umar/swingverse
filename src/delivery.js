// Scene requests are bound to an origin. Each tab uses a fresh, non-exportable
// private key. Block paths are authenticated so responses cannot be swapped.
const curve={name:'ECDH',namedCurve:'P-256'}
const aes={name:'AES-GCM',length:256}
export async function identity(){
  const pair=await crypto.subtle.generateKey(curve,false,['deriveKey'])
  const bytes=await crypto.subtle.exportKey('raw',pair.publicKey)
  return {bytes,privateKey:pair.privateKey}
}

export async function agree(key,other,usage){
  const peer=await crypto.subtle.importKey('raw',other,curve,false,[])
  return crypto.subtle.deriveKey({name:'ECDH',public:peer},key,aes,false,[usage])
}

export function context(path,iv){
  return {name:'AES-GCM',iv,additionalData:new TextEncoder().encode(path)}
}

// The parts worth fetching: a part tagged `when` holds a painting
// only one city draws, and a null target is that city saying it never
// draws it (src/load.js). Its bytes stay a zero-filled gap in the
// reassembled pack, at the offsets everything after it expects.
export function wantedParts(parts,targets={}){
  return parts.filter(p=>!p.when||targets[p.when]!==null)
}

export async function loadPack(parts,progress){
  // Sized to the pack's end, not the fetched bytes: a skipped part
  // (wantedParts) leaves a gap the later parts still land after.
  // Progress counts fetched bytes, so it reaches its share either way.
  const total=parts.reduce((sum,p)=>sum+p.length,0)
  const file=new ArrayBuffer(parts.reduce((end,p)=>Math.max(end,p.offset+p.length),0))
  const tab=__EDGE__?await identity():null
  let read=0,next=0
  async function load(){
    while(next<parts.length){
      const {url,offset,length}=parts[next++]
      const path=new URL(url,location.href)
      const response=await fetch(path,tab?{method:'POST',body:tab.bytes,cache:'no-store'}:{})
      if(!response.ok)throw new Error('Scene resource unavailable')
      let data=new Uint8Array(await response.arrayBuffer())
      if(tab){
        const key=await agree(tab.privateKey,data.subarray(0,65),'decrypt')
        const open=context(path.pathname,data.subarray(65,77))
        data=new Uint8Array(await crypto.subtle.decrypt(open,key,data.subarray(77)))
      }
      if(data.length!==length)throw new Error('Incomplete scene resource')
      new Uint8Array(file,offset,length).set(data)
      read+=length
      progress(.71*read/total)
    }
  }
  await Promise.all([load(),load(),load()])
  return file
}
