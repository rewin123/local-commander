import type {Plane} from 'three'
import type {Terrain} from './plan.ts'

// The six bits follow the Sward band order (four blade rings, ears, flowers).
// Stable row order matters at depth ties. Each workgroup emits 16 disjoint
// words rather than appending visible tiles with unordered global atomics.
const shader=/* wgsl */`
struct View {
  planes: array<vec4f,6>,
  eye: vec4f,   // relative to the first tile centre, in cm; height^2; frustum radius
  grid: vec4u,  // first i,j; columns; rows
  limits: vec4u,// terrain samples per row, tile stride in bytes
  nearA: vec4f,
  farA: vec4f,
  farB: vec4f,
}
@group(0) @binding(0) var<uniform> v: View;
@group(0) @binding(1) var<storage,read> land: array<u32>;
@group(0) @binding(2) var<storage,read_write> masks: array<u32>;
var<workgroup> bits: array<u32,64>;

// Signed Int16 centimetres. The source terrain has one point every 2 m.
fn cm(n:u32)->f32{
  let pair=land[n>>1u];
  return f32(bitcast<i32>(pair << ((1u-(n&1u))*16u)) >> 16u);
}
fn height(tile:vec2u)->f32{
  let p=tile*192u+vec2u(96u);
  let edge=vec2u(v.limits.x-1u,600u);
  let base=min(p/200u,edge-vec2u(1u));
  let f=min(vec2f(p-base*200u)*.005,vec2f(.9999));
  let a=base.y*v.limits.x+base.x;
  let b=a+v.limits.x;
  return mix(mix(cm(a),cm(a+1u),f.x),mix(cm(b),cm(b+1u),f.x),f.y)*.01;
}
fn classify(index:u32)->u32{
  let local=vec2u(index%v.limits.y,index/v.limits.y);
  if(any(local>=v.grid.zw)){return 0u;}
  // Relative centimetres avoid cancellation near the far edge of the map.
  let d=(vec2f(local*192u)-v.eye.xy)*.01;
  let q=dot(d,d)+v.eye.z;
  if(q>v.farA.w){return 0u;}
  let p=vec3f(d.x,height(v.grid.xy+local)+.25,-d.y);
  for(var i=0u;i<6u;i++){
    let plane=v.planes[i];
    if(dot(plane.xyz,p)+plane.w < -v.eye.w){return 0u;}
  }
  let r=vec4f(q);
  let bands=select(vec4u(0u),vec4u(1u,2u,4u,8u),(r>=v.nearA)&(r<v.farA));
  return bands.x|bands.y|bands.z|bands.w|select(0u,16u,q<v.farB.x)|select(0u,32u,q<v.farB.y);
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) k:u32){
  bits[k]=classify(id.x);
  workgroupBarrier();
  if(k<16u){
    let j=4u*k;
    masks[(id.x-k)/4u+k]=bits[j]|(bits[j+1u]<<8u)|(bits[j+2u]<<16u)|(bits[j+3u]<<24u);
  }
}`

const pitch=1.92,ends=[5.5,14,34,72,18,12]
const maxCells=128*128 // supports both profiles with room for conservative motion bounds
type Ready=(tiles:Uint32Array,stride:number)=>void

export class GrassTilesGPU{
 private params=new Float32Array(48)
 private integers=new Uint32Array(this.params.buffer)
 private scratch=new Uint32Array(maxCells)
 private buffers:GPUBuffer[]=[]
 private group?:GPUBindGroup
 private pipeline:Promise<GPUComputePipeline|undefined>
 private busy=false
 private dead=false

 constructor(private device:GPUDevice,private land:Terrain,private onError?:(error:unknown)=>void){
  this.pipeline=this.create().catch(error=>{this.fail(error);return undefined})
  const owner=new WeakRef(this)
  void device.lost.then(info=>owner.deref()?.fail(info))
 }

 private async create(){
  const device=this.device
  const buffer=(label:string,size:number,usage:GPUBufferUsageFlags)=>{
   const b=device.createBuffer({label:'Grass tiles · '+label,size,usage})
   this.buffers.push(b);return b
  }
  const u=GPUBufferUsage
  const uniform=buffer('camera',this.params.byteLength,u.UNIFORM|u.COPY_DST)
  const data=this.land.data
  const grid=new Int16Array(data.length+(data.length&1))
  grid.set(data)
  const terrain=buffer('terrain',grid.byteLength,u.STORAGE|u.COPY_DST)
  device.queue.writeBuffer(terrain,0,grid)
  const masks=buffer('masks',maxCells,u.STORAGE|u.COPY_SRC)
  buffer('readback',maxCells,u.COPY_DST|u.MAP_READ)
  const module=device.createShaderModule({label:'Grass tile culling and LOD',code:shader})
  const pipeline=await device.createComputePipelineAsync({
   label:'Grass tiles',layout:'auto',compute:{module,entryPoint:'main'}
  })
  if(this.dead)return
  this.group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
   entries:[uniform,terrain,masks].map((buffer,binding)=>({binding,resource:{buffer}}))})
  return pipeline
 }

 // One request in flight. CPU callers keep the previous list (or fall back)
 // until mapAsync resolves. Results own their data, so they can be retained.
 // Each u32 is i | (j << 10) | (bandMask << 20), stride 1.
 submit(planes:readonly Plane[],view:{x:number,y:number,h:number},scale:number,onReady:Ready,padding=0):boolean{
  if(this.dead||this.busy||planes.length!==6||padding<0||scale<=0)return false
  const {x,y,h}=view,range=72*scale+padding
  const x0=Math.max(0,Math.floor((x-range)/pitch)),y0=Math.max(0,Math.floor((y-range)/pitch))
  const cols=Math.ceil(Math.min(this.land.size,x+range)/pitch)-x0
  const rows=Math.ceil(Math.min(1200,y+range)/pitch)-y0
  const stride=(cols+3)&~3,groups=Math.ceil(stride*rows/64)
  if(!(cols>0&&rows>0&&groups<=maxCells/64))return false
  const p=this.params
  for(let i=0;i<6;i++){
   const {normal:n,constant}=planes[i]
   p[i*4]=n.x;p[i*4+1]=n.y;p[i*4+2]=n.z
   p[i*4+3]=constant+n.x*x-n.z*y
  }
  p[24]=x*100-(x0*192+96);p[25]=y*100-(y0*192+96);p[26]=h*h;p[27]=2.3+padding
  this.integers.set([x0,y0,cols,rows,this.land.size/2+1,stride],28)
  for(let i=0;i<6;i++){
   if(i<4)p[36+i]=Math.max(0,(i?ends[i-1]:0)*scale-1.37-padding)**2
   p[40+i]=(ends[i]*scale+1.37+padding)**2
  }
  this.busy=true
  void this.run(x0,y0,rows,stride,groups,onReady).catch(error=>this.fail(error))
  return true
 }

 private async run(x0:number,y0:number,rows:number,stride:number,groups:number,ready:Ready){
  const pipeline=await this.pipeline
  if(!pipeline||!this.group||this.dead)return
  const [uniform,,masks,readback]=this.buffers,device=this.device
  device.queue.writeBuffer(uniform,0,this.params)
  const encoder=device.createCommandEncoder({label:'Grass visibility'})
  const pass=encoder.beginComputePass()
  pass.setPipeline(pipeline);pass.setBindGroup(0,this.group);pass.dispatchWorkgroups(groups);pass.end()
  const size=rows*stride
  encoder.copyBufferToBuffer(masks,0,readback,0,size)
  device.queue.submit([encoder.finish()])
  await readback.mapAsync(GPUMapMode.READ,0,size)
  if(this.dead)return
  let count=0
  try{
   const words=new Uint32Array(readback.getMappedRange(0,size))
   // Skip four rejected cells at once. All visibility and LOD decisions
   // already live in the bytes returned by the compute pass.
   for(let j=0,k=0;j<rows;j++){
    const start=x0+((y0+j)<<10)
    for(let i=0;i<stride;i+=4){
     let word=words[k++]
     for(let id=start+i;word;id++,word>>>=8){
      if(word&255)this.scratch[count++]=id|((word&255)<<20)
     }
    }
   }
  }finally{readback.unmap()}
  this.busy=false
  ready(this.scratch.slice(0,count),1)
 }

 private fail(error:unknown){
  if(this.dead)return
  this.dispose()
  this.onError?.(error)
 }

 dispose(){
  this.dead=true;this.busy=false
  for(const b of this.buffers)b.destroy()
  this.buffers=[];this.group=undefined
 }
}
