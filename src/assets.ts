const loads=new Map<string,(b:ArrayBuffer)=>void>()
const cache=new Map<string,Promise<ArrayBuffer>>()
;(globalThis as any).loadLC=(key:string,b64:string)=>{
 const binary=(Uint8Array as any).fromBase64?.(b64)??Uint8Array.from(atob(b64),x=>x.charCodeAt(0))
 loads.get(key)?.(binary.buffer);loads.delete(key)
}
export function raw(key:string):Promise<ArrayBuffer>{
 if(!cache.has(key))cache.set(key,new Promise((resolve,reject)=>{
  const e=document.createElement('script')
  e.src='data/'+key+'.js'
  e.onerror=()=>{cache.delete(key);reject(new Error('Не загружен набор '+key))}
  loads.set(key,resolve);e.onload=()=>e.remove();document.head.append(e)
 }))
 return cache.get(key)!
}
export async function pack(k:string){
 const buf=await raw(k),n=new DataView(buf).getUint32(0,true)
 const meta=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,n)))
 return {buf,meta,start:4+n}
}
