import * as T from 'three'

// Concentric levels share the first n leaves of the same golden-angle fan.
// The stem is a curved strip up close, a single tapered triangle at distance.
// position: height fraction, signed half-width, index in fan. leaf: direction,
// maximum length and spread. No texture cutouts or alpha sorting are needed.
export function grassBlades(count:number,segments:number,roots=1){
 const row:number[]=[],pos:number[]=[],leaf:number[]=[],indices:number[]=[]
 for(let root=0;root<roots;root++)for(let i=0;i<count;i++){
  const angle=i*2.39996323,dx=Math.cos(angle),dy=Math.sin(angle)
  const length=i===0?1.18:.57+.5*((i*.75487766)%1)
  const arc=i===0?.12:.29+.63*((i*.56984029)%1)
  const put=(h:number,side:number)=>{
   row.push(root)
   pos.push(h,side,i)
   leaf.push(dx,dy,length,arc)
  }
  for(let j=0;j<segments;j++){
   const k=pos.length/3,level=j/segments
   put(level,-1);put(level,1)
   indices.push(k,k+1,k+2)
   if(j+1<segments)indices.push(k+2,k+1,k+3)
  }
  put(1,0)
 }
 const g=new T.InstancedBufferGeometry()
 g.setAttribute('rootIndex',new T.Uint8BufferAttribute(row,1))
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('leaf',new T.Float32BufferAttribute(leaf,4))
 g.setIndex(indices)
 return g
}
