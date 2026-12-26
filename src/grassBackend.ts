// One compute device per page, independent of the WebGL renderer's lifetime.
// All user-visible state is retained on the host. A device may disappear
// between submitting work and mapping its result.
type Reason='idle'|'checking'|'forced'|'unavailable'|'no-adapter'|'software'|'timeout'|'error'|'lost'|'ready'
export class GrassBackend{
 mode:'cpu'|'webgpu'='cpu'
 status:Reason='idle'
 device:GPUDevice|null=null
 pending:Promise<void>=Promise.resolve()
 private failure?:()=>void
 private stats?:()=>number
 tileJobs=0
 get wearJobs(){return this.stats?.()??0}
 private publish(reason:Reason){
  this.status=reason
  this.mode=reason==='ready'?'webgpu':'cpu'
  if(typeof document!=='undefined'){
   const label=document.getElementById('grass-processor')
   if(label){label.textContent=this.device?'WebGPU':'CPU';label.dataset.status=reason}
  }
 }
 bind(onFailure:()=>void,stats:()=>number){
  this.failure=onFailure;this.stats=stats;this.tileJobs=0
  return ()=>{if(this.failure===onFailure){this.failure=undefined;this.stats=undefined}}
 }
 fail=(error:unknown)=>{
  if(this.device)this.fallback('error')
 }
 private fallback(reason:Reason){
  const device=this.device
  this.device=null;this.publish(reason)
  if(device){
   this.failure?.()
   if(reason!=='lost')device.destroy()
  }
 }
 init(choice:string|null=null,api?:GPU,limit=3000):Promise<void>{
  if(this.status!=='idle')return this.pending
  if(choice==='cpu'){this.publish('forced');return this.pending}
  try{api??=globalThis.navigator?.gpu}catch{this.publish('error');return this.pending}
  if(!api){this.publish('unavailable');return this.pending}
  const gpu=api
  this.publish('checking')
  let device:GPUDevice|undefined
  const attempt=async()=>{
   try{
    const adapter=await gpu.requestAdapter({powerPreference:'high-performance'})
    if(this.status!=='checking')return
    if(!adapter){this.publish('no-adapter');return}
    if(choice!=='webgpu'&&adapter.info?.isFallbackAdapter){this.publish('software');return}
    device=await adapter.requestDevice({label:'Grass compute'})
    const d=device
    d.lost.then(()=>{if(this.device===d)this.fallback('lost')})
    d.addEventListener('uncapturederror',event=>{
     event.preventDefault()
     if(this.device===d)this.fail(event.error)
    })
    if(this.status!=='checking'){d.destroy();return}
    // An exposed interface alone is not sufficient. Exercise the exact
    // storage, dispatch, copy and mapped readback path used by both kernels.
    await probe(d)
    if(this.status!=='checking'){d.destroy();return}
    this.device=d;this.publish('ready')
   }catch{
    if(this.status==='checking')this.fallback('error')
    device?.destroy()
   }
  }
  this.pending=new Promise<void>(resolve=>{
   const timer=setTimeout(()=>{
    if(this.status==='checking'){this.fallback('timeout');device?.destroy()}
    resolve()
   },limit)
   void attempt().finally(()=>{clearTimeout(timer);resolve()})
  })
  return this.pending
 }
}
async function probe(device:GPUDevice){
 const module=device.createShaderModule({code:`
  @group(0) @binding(0) var<storage,read_write> word:array<u32>;
  @compute @workgroup_size(1) fn main(){word[0]=0x5ca1u;}
 `})
 const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}})
 const result=device.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
 const stage=device.createBuffer({size:4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
 try{
  const encoder=device.createCommandEncoder()
  const pass=encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:result}}]}))
  pass.dispatchWorkgroups(1);pass.end()
  encoder.copyBufferToBuffer(result,0,stage,0,4)
  device.queue.submit([encoder.finish()])
  await stage.mapAsync(GPUMapMode.READ)
  const value=new Uint32Array(stage.getMappedRange())[0]
  stage.unmap()
  if(value!==0x5ca1)throw new Error('Invalid compute result')
 }finally{stage.destroy();result.destroy()}
}
export const grassBackend=new GrassBackend()
