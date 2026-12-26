import type {State} from './sim.ts'
import type {Point,Terrain} from './plan.ts'
export interface DebugView{
 s:State;land:Terrain;ctx:CanvasRenderingContext2D
 view:Point&{h:number,yaw:number,pitch:number}
 project:(x:number,y:number,h?:number)=>Point|null
 line:(a:Point,b:Point,color:string,h?:number,width?:number)=>void
 text:(p:Point,label:string,color:string,h?:number)=>void
 stat:(label:string)=>void
}
