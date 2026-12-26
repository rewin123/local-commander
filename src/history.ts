import type {State,Entry} from './sim.ts'
import type {Plan} from './plan.ts'
export type Archive={version:1,tape?:import("./tape.ts").Sample[],plan:Plan,frames:State[],events:Entry[]}
// Keep the original "last" key readable. A long battle can exceed the
// browser's per-value limit even when the origin has gigabytes free.
// 48 full tape samples at 10,000 soldiers are about 6 MiB. Issue one
// structured clone at a time, keeping replacement in a single transaction.
type Stored=Archive&{chunks?:number}
type Part={kind:'frames'|'events'|'tape',rows:unknown[]}
function* parts(a:Archive):Generator<Part>{
 for(const [kind,count] of [['frames',32],['events',1024],['tape',48]] as const){
  const source=a[kind]
  if(source)for(let i=0;i<source.length;i+=count)yield {kind,rows:source.slice(i,i+count)}
 }
}

export function archive(write?:Archive):Promise<Archive|undefined>{
 return new Promise((resolve,reject)=>{
  const op=indexedDB.open('LocalCommander',1)
  op.onupgradeneeded=()=>op.result.createObjectStore('records')
  op.onerror=()=>reject(op.error)
  op.onsuccess=()=>{
   const db=op.result,tr=db.transaction('records',write?'readwrite':'readonly')
   const store=tr.objectStore('records')
   let result:Stored|undefined,problem:unknown
   tr.onabort=()=>{db.close();reject(problem||tr.error||new Error('Не удалось открыть повтор'))}
   tr.oncomplete=()=>{db.close();resolve(write||result)}
   // A synchronous error (e.g. DataCloneError) does not roll back earlier
   // puts on its own. Always abort so the previous replay survives.
   function attempt(step:()=>void){
    try{step()}catch(e){problem=e;tr.abort()}
   }
   if(write){
    const sequence=parts(write)
    let i=0
    const next=()=>attempt(()=>{
     const item=sequence.next()
     if(item.done){
      const header:Stored={version:write.version,plan:write.plan,frames:[],events:[],tape:write.tape?[]:undefined,chunks:i}
      store.put(header,'last')
     }else store.put(item.value,['last',i++]).onsuccess=next
    })
    attempt(()=>{store.delete(IDBKeyRange.bound(['last',0],['last',Number.MAX_SAFE_INTEGER])).onsuccess=next})
   }else{
    const header=store.get('last')
    header.onsuccess=()=>attempt(()=>{
     result=header.result
     if(!result||result.chunks===undefined)return // Original single-record archive.
     const count=result.chunks
     delete result.chunks
     let i=0
     const next=()=>{
      if(i===count)return
      const req=store.get(['last',i++])
      req.onsuccess=()=>attempt(()=>{
       const part:Part=req.result
       if(!part||!Array.isArray(part.rows))throw Error('Повреждён фрагмент повтора')
       const dest=result![part.kind] as unknown[]
       dest.push(...part.rows)
       next()
      })
     }
     next()
    })
   }
  }
 })
}
export function lookup(frames:State[],t:number){
 let i=0,j=frames.length-1
 while(j-i>1){let k=(i+j)>>1;if(frames[k].time>t)j=k;else i=k}
 const a=frames[i],b=frames[j]
 if(t<=a.time)return a
 if(t>=b.time)return b
 const f=(t-a.time)/(b.time-a.time),lerp=(x:number,y:number)=>x+(y-x)*f
 const facing=(x:number,y:number)=>x+Math.atan2(Math.sin(y-x),Math.cos(y-x))*f
 const between=<T extends {x:number,y:number}>(x:T,y:T)=>({...x,x:lerp(x.x,y.x),y:lerp(x.y,y.y)})
 const travel=(x?:number,y?:number)=>lerp(x||0,y??x??0)
 return {...a,time:t,escorts:a.escorts?.map((row,team)=>row.map((p,i)=>{
  const q=b.escorts?.[team][i]||p
  return {...between(p,q),speed:lerp(p.speed,q.speed),travel:travel(p.travel,q.travel),yaw:facing(p.yaw,q.yaw)}
 })),runners:a.runners.map(r=>{
  const v=b.runners.find(q=>q.serial===r.serial)
  return v?between(r,v):r
 }),posts:a.posts.map((arr,i)=>arr.map((r,j)=>between(r,b.posts[i][j]))),units:a.units.map((u,k)=>({...u,travel:travel(u.travel,b.units[k].travel),x:lerp(u.x,b.units[k].x),y:lerp(u.y,b.units[k].y),angle:facing(u.angle,b.units[k].angle)})),
 chief:a.chief.map((u,k)=>({...u,travel:travel(u.travel,b.chief[k].travel),heading:facing(u.heading??u.yaw,b.chief[k].heading??b.chief[k].yaw),x:lerp(u.x,b.chief[k].x),y:lerp(u.y,b.chief[k].y),yaw:facing(u.yaw,b.chief[k].yaw),pitch:lerp(u.pitch,b.chief[k].pitch)}))}
}
