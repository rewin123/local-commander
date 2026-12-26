// Fixed 4 m cells. Enumerate each local pair once and keep the nearest contacts
// even when the queue at a gate is much deeper than the shader's work budget.
export const cell=4, width=408, limit=16
export class UniformGrid{
 heads=new Int32Array(width*308)
 next:Int32Array; count:Uint8Array; ids:Float32Array; distance:Float32Array
 pairs=0; saturated=0
 n:number
 constructor(n:number){
  this.n=n
  this.next=new Int32Array(n);this.count=new Uint8Array(n)
  this.ids=new Float32Array(n*limit);this.distance=new Float32Array(n*limit)
 }
 insert(i:number,j:number,r:number){
  const k=i*limit,ds=this.distance,ids=this.ids
  let m=this.count[i]
  if(m===limit){if(ds[k+limit-1]<=r)return;m--}
  else this.count[i]++
  while(m&&ds[k+m-1]>r){ds[k+m]=ds[k+m-1];ids[k+m]=ids[k+m-1];m--}
  ids[k+m]=j;ds[k+m]=r
 }
 build(a:Float32Array){
  const h=this.heads,next=this.next
  h.fill(-1);this.count.fill(0);this.ids.fill(-1);this.pairs=0;this.saturated=0
  for(let i=0;i<this.n;i++){
   const k=i*12
   if(!(a[k+7]>0))continue
   const x=a[k],y=a[k+1],b=Math.max(1,Math.min(width-2,Math.floor(x/cell)+3))+width*Math.max(1,Math.min(306,Math.floor(y/cell)+3))
   for(let z=b-width;z<=b+width;z+=width)for(let l=z-1;l<=z+1;l++){
    for(let j=h[l];j!==-1;j=next[j]){
     const dx=a[j*12]-x,dy=a[j*12+1]-y,d=dx*dx+dy*dy
     if(d>14.44)continue
     this.pairs++
     this.insert(i,j,d);this.insert(j,i,d)
    }
   }
   next[i]=h[b];h[b]=i
  }
  for(const n of this.count)if(n===limit)this.saturated++
  return this.ids
 }
}
