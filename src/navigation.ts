import {type Terrain,type Point,pt,clamp,dist} from './plan.ts'

// 1. Slope-weighted A* between 32 m cells and the actual openings in M25–27.
// 2. Reverse Dijkstra tiles shared by everyone heading to the same waypoint.
// 3. Steering samples the tile. The soldier solver handles the last metres.
// Coordinates here are always map metres. No camera or enemy data is consulted.
const macro=32,cell=4,radius=16,N=2*radius+1
const rubble=[[250,393],[417,693],[717,825]]
export function crossesRubble(a:Point,b:Point,pad=1){
 const low=484.57-pad,high=485.43+pad
 if(Math.max(a.y,b.y)<low||Math.min(a.y,b.y)>high)return false
 const dy=b.y-a.y,dx=b.x-a.x
 const x0=a.x+(dy?clamp((low-a.y)/dy,0,1)*dx:0)
 const x1=a.x+(dy?clamp((high-a.y)/dy,0,1):1)*dx
 return rubble.some(([l,r])=>Math.max(x0,x1)>=l-pad&&Math.min(x0,x1)<=r+pad)
}

class Heap{
 ids:number[]=[];costs:number[]=[]
 push(id:number,cost:number){
  const k=this.ids,v=this.costs
  let i=k.length
  while(i>0){
   const j=(i-1)>>1
   if(v[j]<=cost)break
   k[i]=k[j];v[i]=v[j];i=j
  }
  k[i]=id;v[i]=cost
 }
 pop(){
  const k=this.ids,v=this.costs
  const head=k[0],id=k.pop()!,cost=v.pop()!
  if(k.length){
   let i=0
   while(2*i+1<k.length){
    let j=2*i+1
    if(j+1<k.length&&v[j+1]<v[j])j++
    if(v[j]>=cost)break
    k[i]=k[j];v[i]=v[j];i=j
   }
   k[i]=id;v[i]=cost
  }
  return head
 }
}
// A rising, steep cross slope costs more than a level path of equal length.
const effort=(d:number,dz:number)=>d+(dz>0?4.5:2.1)*dz*dz/Math.max(1,d)
const blocked=(land:Terrain,a:Point,b:Point,open:boolean)=>land.size===1200&&(crossesRubble(a,b)||land.wall(a,b,open,.75))
const steps=[1,-1,N,-N,N-1,N+1,-N-1,-N+1]
export class Flow {
 ox:number;oy:number
 cost=new Float32Array(N*N).fill(Infinity)
 next=new Int16Array(N*N).fill(-1)
 tiles:Point[]=[]
 constructor(land:Terrain,goal:Point,open:boolean){
  this.ox=goal.x-radius*cell;this.oy=goal.y-radius*cell
  const z=new Float32Array(N*N)
  for(let i=0;i<N*N;i++){
   const x=this.ox+i%N*cell,y=this.oy+Math.floor(i/N)*cell
   this.tiles.push(pt(x,y))
   z[i]=x<0||x>land.size||y<0||y>1200?NaN:land.z(x,y)
  }
  const done=new Uint8Array(N*N),queue=new Heap(),centre=(N*N-1)/2
  this.cost[centre]=0;queue.push(centre,0)
  while(queue.ids.length){
   const i=queue.pop()
   if(done[i])continue
   done[i]=1
   for(let j=0;j<steps.length;j++){
    const n=i+steps[j]
    if(n<0||n>=N*N||done[n]||!Number.isFinite(z[n])||Math.abs(i%N-n%N)>1)continue
    if(blocked(land,this.tiles[n],this.tiles[i],open))continue
    const c=this.cost[i]+effort(j<4?cell:cell*Math.SQRT2,z[i]-z[n])
    if(c>=this.cost[n])continue
    this.cost[n]=c;this.next[n]=i;queue.push(n,c)
   }
  }
 }
 index(p:Point){
  const x=Math.round((p.x-this.ox)/cell),y=Math.round((p.y-this.oy)/cell)
  return x<0||x>=N||y<0||y>=N?-1:y*N+x
 }
 // A short lookahead damps the 45-degree quantisation of a single grid edge.
 sample(p:Point){
  let i=this.index(p)
  if(i<0||this.next[i]<0)return
  for(let j=0;j<4&&this.next[i]>=0;j++)i=this.next[i]
  return this.tiles[i]
 }
}
type Node=Point&{links:[number,number][],portal?:boolean}
type Route={dest:Point,steps:Point[],open:boolean}
export type NavTrace={aim:Point,anchor?:Point,waypoint:Point,goal:Point}
export class Navigator{
 land:Terrain
 nodes:Node[]=[]
 cache=new WeakMap<Point,Route>()
 fields=new Map<number,Flow>()
 searches=0;integrations=0
 constructor(land:Terrain){
  this.land=land
  const grid:number[][]=[]
  const edge=(a:number,b:number)=>{
   const A=this.nodes[a],B=this.nodes[b]
   A.links.push([b,this.cost(A,B)])
   B.links.push([a,this.cost(B,A)])
  }
  for(let y=16;y<1200;y+=macro){
   const row:number[]=[]
   for(let x=16;x<land.size;x+=macro){
    const i=this.nodes.length,j=row.length
    this.nodes.push({x,y,links:[]})
    for(const k of [row[j-1],grid.at(-1)?.[j-1],grid.at(-1)?.[j],grid.at(-1)?.[j+1]]){
     if(k!==undefined&&this.sameZone(this.nodes[k],this.nodes[i]))edge(k,i)
    }
    row.push(i)
   }
   grid.push(row)
  }
  // Coarse cells do not have to line up with a 6 m gate. Add exact entrance
  // and exit vertices; a path across the closed gate stops at its near bank.
  if(land.size===1200){
   for(const [x,y,r] of [[405,485,17],[705,485,17],[610,901.5,12]]){
    for(const sign of [-1,1]){
     const a:Node={x,y:y+sign*r,links:[],portal:true},i=this.nodes.length
     this.nodes.push(a)
     for(let k=0;k<i;k++){
      const b=this.nodes[k]
      if(!b.portal&&dist(a,b)<52&&this.sameZone(a,b))edge(i,k)
     }
    }
    edge(this.nodes.length-1,this.nodes.length-2)
   }
  }
 }
 sameZone(a:Point,b:Point){
  if(this.land.size!==1200)return true
  if(this.land.wall(a,b,false,.25)||crossesRubble(a,b))return false
  if((a.y-485)*(b.y-485)<0){
   const x=a.x+(b.x-a.x)*(485-a.y)/(b.y-a.y)
   if(x>230&&x<845)return false
  }
  return true
 }
 cost(a:Point,b:Point){
  const d=dist(a,b),steps=Math.max(1,Math.ceil(d/8))
  let z=this.land.z(a.x,a.y),v=0
  for(let j=1;j<=steps;j++){
   const next=this.land.z(a.x+(b.x-a.x)*j/steps,a.y+(b.y-a.y)*j/steps)
   v+=effort(d/steps,next-z);z=next
  }
  return v
 }
 // Connect the actual start and destination to their neighbourhood. No
 // snapping through a wall even when starting a metre from the other side.
 route(start:Point,goal:Point,open:boolean):Route{
  this.searches++
  const dest=pt(goal.x,goal.y),nodes=this.nodes
  if(this.sameZone(start,goal)&&this.cost(start,goal)<dist(start,goal)*1.025)
   return {dest,steps:[dest],open}
  const n=nodes.length,score=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1)
  const queue=new Heap(),visited=new Uint8Array(n)
  for(let i=0;i<n;i++){
   const a=nodes[i]
   if(Math.abs(a.x-start.x)>48||Math.abs(a.y-start.y)>48||!this.sameZone(start,a))continue
   score[i]=this.cost(start,a);queue.push(i,score[i]+dist(a,goal))
  }
  let best=Infinity,finish=-1
  while(queue.ids.length&&queue.costs[0]<best){
   const i=queue.pop(),a=nodes[i]
   if(visited[i])continue
   visited[i]=1
   if(dist(a,goal)<60&&this.sameZone(a,goal)){
    const c=score[i]+this.cost(a,goal)
    if(c<best){best=c;finish=i}
   }
   for(const [j,w] of a.links){
    const c=score[i]+w
    if(visited[j]||c>=score[j])continue
    score[j]=c;prev[j]=i;queue.push(j,c+dist(nodes[j],goal))
   }
  }
  const chain=[dest]
  for(let k=finish;k!==-1;k=prev[k])chain.push(nodes[k])
  chain.reverse()
  // String-pull shortcuts, preserving uphill detours and both portal ends.
  const path:Point[]=[]
  let from=start,i=0
  while(i<chain.length){
   let p=chain[i++],total=this.cost(from,p)
   while(i<chain.length&&!(p as Node).portal){
    const q=chain[i],c=total+this.cost(p,q)
    if(!this.sameZone(from,q)||this.cost(from,q)>c*1.012)break
    total=c;p=q;i++
   }
   path.push(pt(p.x,p.y));from=p
  }
  return {dest,steps:path,open}
 }
 field(anchor:Point,open:boolean){
  const key=(Math.round(anchor.y*2)*4096+Math.round(anchor.x*2))*2+Number(open)
  let f=this.fields.get(key)
  if(!f){
   if(this.fields.size>=96)this.fields.delete(this.fields.keys().next().value!)
   f=new Flow(this.land,anchor,open)
   this.fields.set(key,f);this.integrations++
  }
  return f
 }
 steer(u:Point,goal:Point,open:boolean):NavTrace{
  const dest=pt(goal.x,goal.y),gergovia=this.land.size===1200
  const direct=(p:Point)=>({aim:p,waypoint:p,goal:dest})
  // Crossing the deck requires an axial approach. This also handles a new
  // order to a courier already between the jambs.
  if(gergovia&&Math.abs(u.y-901.5)<14&&(u.y-901.5)*(goal.y-901.5)<=0){
   this.cache.delete(u)
   const dir=goal.y>=901.5?1:-1
   return direct(pt(610,901.5+dir*(open&&Math.abs(u.x-610)<1.9?12:-12)))
  }
  if(gergovia&&Math.abs(u.y-901.5)<12&&Math.abs(u.x-610)<2.5&&open&&Math.abs(goal.y-901.5)>12){
   this.cache.delete(u)
   return direct(pt(610,901.5+Math.sign(goal.y-901.5)*13))
  }
  if(gergovia&&Math.abs(dest.y-901.5)<=2.5){
   dest.x=610;dest.y=u.y>901.5?911:891
   goal=dest
  }
  if(dist(u,goal)<25&&this.sameZone(u,goal))return direct(dest)
  let route=this.cache.get(u)
  if(!route||route.open!==open||dist(route.dest,dest)>16||!this.sameZone(route.dest,dest)){
   route=this.route(u,dest,open);this.cache.set(u,route)
  }
  const path=route.steps
  while(path.length>1&&dist(u,path[0])<4)path.shift()
  let wp=path.length>1?path[0]:dest
  if(gergovia){
   // Clear the throat before turning away, even if a chase target changes.
   if(Math.abs(u.y-485)<17&&Math.abs(goal.y-485)>16){
    for(const x of [405,705])if(Math.abs(u.x-x)<7&&(u.y-485)*Math.sign(goal.y-485)>-15){
     if(Math.abs(u.y-485)<1)this.cache.delete(u)
     return direct(pt(x,485+Math.sign(goal.y-485)*18))
    }
   }

  }
  const range=dist(u,wp)
  if(range<18)return direct(wp)
  // Place overlapping 128 m integration windows ahead of the column. The
  // world-aligned 24 m lattice lets adjoining regiments share field tiles.
  const t=Math.min(1,44/range)
  const anchor=pt(clamp(24*Math.round((u.x+(wp.x-u.x)*t)/24),0,this.land.size),
                  clamp(24*Math.round((u.y+(wp.y-u.y)*t)/24),0,1200))
  if(gergovia&&!this.sameZone(u,anchor))return direct(wp)
  const flow=this.field(anchor,open),p=flow.sample(u)
  if(!p||blocked(this.land,u,p,open))return direct(wp)
  const len=dist(p,u)
  // Retain the exact formation bearing on open terrain, while allowing
  // the local gradient to bias steering on broken ground and uphill.
  const dx=(wp.x-u.x)/range,dy=(wp.y-u.y)/range
  const bend=clamp((flow.cost[flow.index(u)]/Math.max(1,dist(u,anchor))-1.07)*5,0,1)
  const k=.12+.34*bend
  const aim=pt(u.x+len*dx*(1-k)+(p.x-u.x)*k,u.y+len*dy*(1-k)+(p.y-u.y)*k)
  return {goal:dest,anchor,waypoint:pt(wp.x,wp.y),aim:blocked(this.land,u,aim,open)?wp:aim}
 }
}
