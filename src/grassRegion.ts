import type {Frustum,Matrix4} from 'three'
import type {Terrain,Point} from './plan.ts'

type Eye=Point&{h:number}
// A completed compute pass can arrive a frame late. For every current
// candidate, bound the change in signed distance to each of the six planes.
// A camera cut, teleport, fast turn or quality change must never reuse a
// mask that could have discarded one of today's visible clumps.
export class GrassRegion{
 private x:number
 private y:number
 private h:number
 private scale:number
 private pv:Matrix4
 private planes:Frustum
 readonly padding:number
 tiles:Uint32Array=new Uint32Array(0)
 constructor(view:Eye,scale:number,pv:Matrix4,frustum:Frustum,padding:number){
  this.x=view.x;this.y=view.y;this.h=view.h;this.scale=scale
  this.pv=pv.clone();this.planes=frustum.clone();this.padding=padding
 }
 covers(view:Eye,scale:number,pv:Matrix4,frustum:Frustum,vertical:number){
  if(this.scale!==scale)return false
  if(this.h===view.h&&this.pv.equals(pv))return true
  const allowed=this.padding-.005
  if(allowed<=0||Math.hypot(view.x-this.x,view.y-this.y,view.h-this.h)>allowed)return false
  const radius=72*scale+1.37
  for(let i=0;i<6;i++){
   const past=this.planes.planes[i],current=frustum.planes[i]
   const x=past.normal.x-current.normal.x,y=past.normal.y-current.normal.y,z=past.normal.z-current.normal.z
   const centre=x*view.x-z*view.y+past.constant-current.constant
   if(centre-Math.hypot(x,z)*radius-Math.abs(y)*vertical < -allowed)return false
  }
  return true
 }
}
export function terrainBound(terrain:Terrain){
 let maximum=0
 for(const height of terrain.data)maximum=Math.max(maximum,Math.abs(height))
 return maximum*.01+.5
}
