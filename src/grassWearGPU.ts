// The authoritative, seekable grid lives in GrassWear. This scratch grid
// contains only the current batch's increments. Nothing here outlives a seek.
const capacity=32768,group=128
const shader=(width:number)=>/* wgsl */`
struct Changes {
 count: atomic<u32>,
 entries: array<u32>,
}
@group(0) @binding(0) var<storage,read> strokes: array<u32>;
@group(0) @binding(1) var<storage,read_write> pressure: array<atomic<u32>>;
@group(0) @binding(2) var<storage,read_write> changes: Changes;

fn emit(value:u32) {
 let at=atomicAdd(&changes.count,1u);
 changes.entries[at]=value;
}

@compute @workgroup_size(${group})
fn raster(@builtin(global_invocation_id) tid:vec3<u32>){
 let id=tid.x;
 if(id>=strokes[0]){return;}
 let a=strokes[1u+3u*id];
 let b=strokes[2u+3u*id];
 let total=strokes[3u+3u*id]&0x7fffffffu;
 let x=a&65535u;
 let y=a>>16u;
 let dx=i32(b&65535u)-i32(x);
 let dy=i32(b>>16u)-i32(y);
 let ax=max(1u,u32(abs(dx)));
 let ay=max(1u,u32(abs(dy)));
 var nx=select(x%40u,40u-x%40u,dx>0);
 var ny=select(y%40u,40u-y%40u,dy>0);
 if(dx==0){nx=ax;}
 if(dy==0){ny=ay;}
 var cell=i32((y/40u)*${width}u+x/40u);
 var paid=0u;
 // An 8 m segment visits <= 1+ceil(|dx|)+ceil(|dy|) <= 14 cells.
 // Stage the entire stroke so an exceptional tie can be retried exactly.
 var values:array<u32,14>;
 var used=0u;
 for(var j=0u;j<16u;j++){
  let first=nx*ay;
  let second=ny*ax;
  let n=select(ny,nx,first<=second);
  let d=select(ay,ax,first<=second);
  // Q14 distance times a boundary numerator never exceeds 768*16384*320.
  let product=min(n,d)*total;
  let scale=d*16384u;
  let halfScale=scale/2u;
  // A Q14 input has <= 0.5 unit of error. Within one unit of a
  // half-integer, preserve the original CPU's exact IEEE-754 tie break.
  if(abs(i32(product%scale)-i32(halfScale))<=i32(d)){
   emit(id|0x80000000u);
   return;
  }
  let due=(product+halfScale)/scale;
  if(due>paid){
   values[used]=(u32(cell)<<8u)|(due-paid);
   used++;
  }
  paid=due;
  if(n>=d){break;}
  if(first<=second){cell+=select(-1,1,dx>0);nx+=40u;}
  if(second<=first){cell+=select(-${width},${width},dy>0);ny+=40u;}
 }
 for(var i=0u;i<used;i++){
  let k=values[i]>>8u;
  if(atomicAdd(&pressure[k],values[i]&255u)==0u){emit(k);}
 }
}

// Dispatch boundary synchronizes the writers. Consume and clear only
// touched cells, including when a later seek discards this batch's result.
@compute @workgroup_size(${group})
fn pack(@builtin(global_invocation_id) tid:vec3<u32>){
 let id=tid.x;
 if(id>=atomicLoad(&changes.count)){return;}
 let k=changes.entries[id];
 if((k&0x80000000u)==0u){
  let amount=atomicExchange(&pressure[k],0u);
  changes.entries[id]=(k<<8u)|min(255u,amount);
 }
}
`

export class GrassWearGPU {
 readonly strokes=new Uint32Array(1+capacity*3)
 private device:GPUDevice
 private width:number
 private error:(reason:unknown)=>void
 private buffers:GPUBuffer[]=[]
 private passes:{pipeline:GPUComputePipeline,group:GPUBindGroup}[]=[]
 private closed=false
 private busy=false
 private bound=0
 constructor(device:GPUDevice,width:number,error:(reason:unknown)=>void){
  this.device=device;this.width=width;this.error=error
  this.prepare().catch(e=>this.fail(e))
  const ref=new WeakRef(this)
  device.lost.then(info=>ref.deref()?.fail(info))
 }
 private async prepare(){
  const d=this.device
  const module=d.createShaderModule({label:'Grass wear · integer DDA',code:shader(this.width)})
  const pipelines=await Promise.all(['raster','pack'].map(entryPoint=>d.createComputePipelineAsync({
   label:'Grass wear · '+entryPoint,layout:'auto',compute:{module,entryPoint}
  })))
  if(this.closed)return
  const storage=GPUBufferUsage.STORAGE,src=GPUBufferUsage.COPY_SRC,dst=GPUBufferUsage.COPY_DST
  const size=(1+capacity*14)*4
  const buffer=(label:string,size:number,usage:number)=>this.buffers.push(
   d.createBuffer({label:'Grass wear · '+label,size,usage}))
  buffer('strokes',this.strokes.byteLength,storage|dst)
  buffer('pressure',this.width*1200*4,storage)
  buffer('changes',size,storage|dst|src)
  buffer('readback',size,GPUBufferUsage.MAP_READ|dst)
  this.passes=pipelines.map((pipeline,i)=>({pipeline,group:d.createBindGroup({
   layout:pipeline.getBindGroupLayout(0),
   entries:(i?[1,2]:[0,1,2]).map(binding=>({binding,resource:{buffer:this.buffers[binding]}}))
  })}))
 }
 private fail(e:unknown){
  if(this.closed)return
  this.dispose()
  this.error(e)
 }
 dispose(){
  this.closed=true
  for(const buffer of this.buffers)buffer.destroy()
  this.buffers=[];this.passes=[]
 }
 begin(maxStrokes:number){
  if(this.busy||!this.passes.length||maxStrokes>capacity)return false
  this.strokes[0]=0;this.bound=0
  return true
 }
 append(a:number,b:number,gain:number){
  const x=a&65535,y=a>>>16,u=b&65535,v=b>>>16
  const dx=u-x,dy=v-y,q=dx*dx+dy*dy
  const edge=this.width*40,top=1200*40
  if(q>320*320||x>edge||u>edge||y>top||v>top||x===edge&&!dx||y===top&&!dy)return
  const s=this.strokes,k=1+3*s[0]++
  s[k]=a;s[k+1]=b
  s[k+2]=Math.round(Math.sqrt(q)*gain/40*16384)|(gain===96?0x80000000:0)
  // Limit transfer to the worst-case number of cells actually crossed.
  this.bound+=1+Math.abs(Math.floor(x/40)-Math.floor(u/40))+Math.abs(Math.floor(y/40)-Math.floor(v/40))
 }
 // Consume the mapped bytes synchronously inside the callback, then unmap.
 submit(done:(changes:Uint32Array)=>void){
  this.busy=true
  this.run(done).catch(e=>this.fail(e)).finally(()=>{this.busy=false})
 }
 private async run(done:(changes:Uint32Array)=>void){
  const [input,,output,readback]=this.buffers,d=this.device
  const n=this.strokes[0],bytes=(this.bound+1)*4
  d.pushErrorScope('validation')
  let check:Promise<GPUError|null>
  try{
   d.queue.writeBuffer(input,0,this.strokes,0,1+3*n)
   const command=d.createCommandEncoder({label:'Grass wear · sparse update'})
   command.clearBuffer(output,0,4)
   for(let i=0;i<2;i++){
    const pass=command.beginComputePass()
    pass.setPipeline(this.passes[i].pipeline)
    pass.setBindGroup(0,this.passes[i].group)
    pass.dispatchWorkgroups(Math.ceil((i?this.bound:n)/group))
    pass.end()
   }
   command.copyBufferToBuffer(output,0,readback,0,bytes)
   d.queue.submit([command.finish()])
  }finally{check=d.popErrorScope()}
  const [error]=await Promise.all([check,readback.mapAsync(GPUMapMode.READ,0,bytes)])
  if(this.closed)return
  try{
   if(error)throw error
   const words=new Uint32Array(readback.getMappedRange(0,bytes))
   if(words[0]>this.bound)throw new Error('Grass wear: invalid change count')
   done(words)
  }finally{readback.unmap()}
 }
}
