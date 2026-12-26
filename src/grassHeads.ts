import * as T from 'three'

// Small, double-sided accent plants. The caller supplies instanceCount,
// world placement, wind and colour. All dimensions are fractions of height.
export function grassHeads(flower:boolean):T.InstancedBufferGeometry {
 const xyz:number[]=[], attributes:number[]=[], index:number[]=[]
 const tau=2*Math.PI
 const vertex=(x:number,y:number,z:number,part:number,light:number)=>{
  attributes.push(part,light,Number(y===0))
  return xyz.push(x,y,z)/3-1
 }
 // The centre line passes through the leaf joints. Continue its final
 // straight segment through the spike so grains never float off the stem.
 const joint=[0,.23,.47,.685,flower?.955:.893]
 function stem(y:number){
  return y<=.23?-.016*y:y<=.47?-.00368+.047*(y-.23):.0076+.085*(y-.47)
 }
 const ring=(y:number,r:number,a:number,k:number,light:number)=>
  vertex(stem(y)+r*Math.cos(a),y,r*Math.sin(a),k,light)
 // Three-sided culm. A shared ring at each bend keeps the stem watertight.
 for(let row=0;row<joint.length;row++){
  const y=joint[row]
  for(let i=0;i<3;i++){
   const j=ring(y,.006-.0028*y,tau*i/3,0,.61+.29*y+.064*i)
   if(row){
    const n=i===2?j-2:j+1
    index.push(j-3,n-3,j,j,n-3,n)
   }
  }
 }
 // Narrow, arched blades on the grass, wider lanceolate leaves on the flower.
 for(let i=0;i<3;i++){
  const y=joint[i+1],a=.68+i*(flower?2.4:2.99)
  const length=(flower?.126:.161)-i*.026
  const width=flower?.025:.014
  const leaf=(reach:number,rise:number,side:number,light:number)=>{
   const along=length*reach,across=width*side
   return vertex(stem(y)+along*Math.cos(a)-across*Math.sin(a),y+length*rise,
     along*Math.sin(a)+across*Math.cos(a),0,light)
  }
  const root=leaf(0,0,0,.68)
  const l=leaf(.27,.44,-1,.86),r=leaf(.29,.48,1,.98)
  const u=leaf(.68,.57,-.62,1.05),v=leaf(.68,.58,.73,1.13)
  const tip=leaf(1,.38+i*.14,.24,1.17)
  index.push(root,r,l,l,r,u,u,r,v,u,v,tip)
 }
 if(!flower){
  // Two interleaved rows of keeled spikelets. Each grain ends in one
  // tapered awn. The lower awns open wider and the upper ones converge.
  for(let i=0;i<11;i++){
   const t=i/10,y=.684+.0175*i,a=i*Math.PI+.59*Math.sin(i*1.72)
   const size=1-.29*t*t,span=.062*size
   const base=ring(y,0,a,1,.64)
   const l=ring(y+.42*span,.016*size,a-.83,1,.84)
   const r=ring(y+.42*span,.016*size,a+.83,1,.98)
   const ridge=ring(y+.53*span,.024*size,a,1,1.17)
   const end=ring(y+span,.017*size,a,1,1.04)
   index.push(base,l,ridge,base,ridge,r,l,end,ridge,ridge,end,r)
   const b=ring(y+span*.95,.017*size,a-.143,2,.97)
   const c=ring(y+span*.95,.017*size,a+.143,2,1.06)
   const awn=ring(y+span+.142-.042*t,.062-.032*t,a+.16,2,1.25)
   index.push(b,c,awn)
  }
  // Loose panicle with hanging spikelets. Alternate plants share the
  // same stem and culling band. Parts 4 and 5 replace parts 1 and 2.
  for(let i=0;i<8;i++){
   const a=i*2.39,y=.684+i*.028,d=.138-.008*i
   const sprig=(reach:number,rise:number,width:number,light:number,part=4)=>{
    const x=reach*d,z=width*.009
    return vertex(stem(y)+x*Math.cos(a)-z*Math.sin(a),y+rise*d,
      x*Math.sin(a)+z*Math.cos(a),part,light)
   }
   const foot=sprig(0,0,0,.62),l=sprig(.52,.61,-.34,.92),r=sprig(.52,.61,.34,1.04)
   const top=sprig(.84,.72,0,1.07)
   const mid=sprig(.955,.55,0,1.1),f=sprig(.87,.5,-1,.78),b=sprig(.87,.5,1,.97)
   const end=sprig(1,.22,0,1.06,5)
   const joint=sprig(.52,.58,0,.79)
   index.push(foot,l,r,r,l,top,foot,joint,r,r,joint,top,top,f,mid,top,mid,b,mid,f,end,mid,end,b)
  }
 }else{
  // A tilted five-petal corolla. The outer lip curves up and rolls
  // unevenly to catch side light, including from eye level.
  const centre=joint[4]
  const flowerPoint=(r:number,a:number,h:number,k:number,light:number)=>{
   const x=r*Math.cos(a),z=r*Math.sin(a)
   return vertex(stem(centre)+x,centre+h+.32*x-.15*z,z,k,light)
  }
  for(let i=0;i<5;i++){
   const a=tau*i/5,r=.061+.005*Math.cos(i*2.7)
   const petal=(radius:number,angle:number,h:number,light:number)=>
    flowerPoint(radius*r,a+angle,h,3,light)
   const base=petal(.08,0,0,.55)
   const l=petal(.58,-.68,.012,.94),m=petal(.62,0,.006,.81),n=petal(.58,.68,.009,1.05)
   const p=petal(.87,-.57,.026,1.19),q=petal(1,-.22,.023,1.12)
   const s=petal(.98,.21,.019,1.06),u=petal(.86,.61,.022,1.22)
   index.push(base,l,m,base,m,n,l,p,q,l,q,m,m,q,s,m,s,n,n,s,u)
  }
  const top=flowerPoint(0,0,.021,1,1.23)
  for(let i=0;i<6;i++){
   const a=tau*i/6
   const inner=flowerPoint(.015,a,.012,1,.98)
   const base=flowerPoint(.018,a,.001,1,.67)
   const next=i===5?top+1:inner+2
   index.push(top,inner,next,inner,base,next,base,next+1,next)
  }
 }
 let maxY=0
 for(let i=1;i<xyz.length;i+=3)maxY=Math.max(maxY,xyz[i])
 for(let i=0;i<xyz.length;i++)xyz[i]/=maxY
 const geometry=new T.InstancedBufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 geometry.setAttribute('botanical',new T.Float32BufferAttribute(attributes,3))
 geometry.setIndex(index)
 return geometry
}
