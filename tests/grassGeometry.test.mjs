import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {buildSync} from 'esbuild'
import {DataTexture,RepeatWrapping,Scene,Vector3} from 'three'
import {grassBlades} from '../src/grassBlades.ts'
import {grassHeads} from '../src/grassHeads.ts'
import {meadowNoise} from '../src/meadow.ts'

function checkMesh(g,repeat){
 const p=g.attributes.position,indices=g.index.array
 assert.ok(p.count>0 && indices.length>0 && indices.length%3===0)
 assert.deepEqual(indices,repeat.index.array)
 for(const [name,a] of Object.entries(g.attributes)){
  assert.equal(a.count,p.count)
  assert.ok(a.array.every(Number.isFinite))
  assert.deepEqual(a.array,repeat.attributes[name].array)
 }
 assert.ok(indices.every(i=>i>=0 && i<p.count))
 const vertex=i=>new Vector3().fromBufferAttribute(p,indices[i])
 for(let i=0;i<indices.length;i+=3){
  const a=vertex(i),b=vertex(i+1),c=vertex(i+2)
  assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>0,`degenerate triangle ${i/3}`)
 }
}

const levels=[[13,4],[7,2],[6,1],[5,1]]

test('All four grass LODs retain the same leading leaves as segments decrease',()=>{
 let near
 for(const [count,segments] of levels){
  const g=grassBlades(count,segments),{position,leaf}=g.attributes
  checkMesh(g,grassBlades(count,segments))
  const stride=2*segments+1,fan=[]
  assert.equal(position.count,count*stride)
  assert.equal(g.index.count,3*count*(2*segments-1))
  for(let i=0;i<position.count;i++){
   const id=Math.floor(i/stride),k=i%stride
   const spec=leaf.array.subarray(i*4,i*4+4)
   if(k===0)fan.push(spec)
   assert.deepEqual(spec,fan[id])
   assert.ok(Math.abs(Math.hypot(spec[0],spec[1])-1)<1e-6)
   assert.equal(position.getZ(i),id)
   assert.equal(position.getX(i),Math.fround(Math.floor(k/2)/segments))
   assert.equal(position.getY(i),k===stride-1?0:k%2?1:-1)
  }
  for(let i=0;i<g.index.count;i++)
   assert.equal(Math.floor(g.index.getX(i)/stride),Math.floor(i/(3*(2*segments-1))))
  near??=fan
  assert.deepEqual(fan,near.slice(0,count))
 }
})

// At morph=1 the shader moves each odd row to the preceding row. Keep
// triangle order and winding, skipping collapsed faces and faded leaves.
function triangles(mesh,leaves,morph){
 const {geometry:g,material}=mesh
 const {SEGMENTS:n}=material.defines
 const {position:p}=g.attributes
 const faces=[]
 for(let i=0;i<g.index.count/mesh.material.defines.BATCH;i+=3){
  const face=[]
  for(let j=0;j<3;j++){
   const k=g.index.getX(i+j),leaf=p.getZ(k)
   if(leaf>=leaves)break
   const t=p.getX(k)
   const row=morph&&n>1?t-Math.round(t*n)%2/n:t
   face.push([leaf,row,p.getY(k)])
  }
  if(face.length===3&&new Set(face.map(v=>v.join(','))).size===3)faces.push(face)
 }
 return faces
}

test('Adjacent meadow bands converge to the same triangles and root lattice at every cut',async t=>{
 // Bundle the actual Sward constructor in memory. Node cannot strip its
 // TypeScript parameter properties. No DOM or rendering context is needed.
 const entry=fileURLToPath(new URL('../src/sward.ts',import.meta.url))
 const {contents}=buildSync({entryPoints:[entry],bundle:true,format:'esm',write:false}).outputFiles[0]
 const {Sward}=await import('data:text/javascript;base64,'+Buffer.from(contents).toString('base64'))
 const field=new Sward(new Scene(),new DataTexture(),{size:1200})
 t.after(()=>field.dispose())
 const bands=field.bands.filter(b=>!b.mesh.material.defines.HEAD)
 assert.equal(bands.length,levels.length)
 let inner=0
 for(const [i,{mesh,inner:start,outer}] of bands.entries()){
  const d=mesh.material.defines
  assert.equal(start,inner)
  assert.ok(outer>start)
  inner=outer
  assert.deepEqual([d.LEAVES,d.SEGMENTS],levels[i])
  if(i===0)assert.equal(d.STEP,1)
  assert.equal(d.SIDE*d.STEP,16)
  const {rootIndex:root,tile}=mesh.geometry.attributes
  assert.equal(tile.meshPerAttribute*d.BATCH,d.SIDE**2)
  assert.ok(tile.meshPerAttribute<=16)
  const stride=d.LEAVES*(2*d.SEGMENTS+1)
  assert.equal(root.count,stride*d.BATCH)
  for(let k=0;k<root.count;k++)assert.equal(root.getX(k),Math.floor(k/stride))
  const next=bands[i+1]?.mesh
  if(!next){assert.equal(d.NEXT,0);continue}
  const target=next.material.defines
  assert.equal(d.NEXT,target.LEAVES)
  assert.equal(d.SALT,target.SALT)
  assert.equal(d.THIN,i>0,'the first cut must keep every root')
  assert.equal(target.STEP,d.STEP*(d.THIN?2:1))
  assert.deepEqual(triangles(mesh,d.NEXT,true),triangles(next,d.NEXT,false))
 }
})

test('Seed heads and flowers have normalized heights and anchored roots',()=>{
 for(const flower of [false,true]){
  const g=grassHeads(flower),{position,botanical}=g.attributes
  checkMesh(g,grassHeads(flower))
  const heights=Array.from({length:position.count},(_,i)=>position.getY(i))
  assert.equal(Math.min(...heights),0)
  assert.equal(Math.max(...heights),1)
  heights.forEach((y,i)=>assert.equal(botanical.getZ(i),Number(y===0)))
  assert.ok(botanical.array.some((part,i)=>i%3===0 && part===(flower?3:2)))
 }
})

test('Meadow noise repeats in both axes and regenerates byte for byte',()=>{
 const a=meadowNoise(),b=meadowNoise(),{width,height,data}=a.image
 assert.deepEqual([width,height,data.length],[256,256,256*256*4])
 assert.equal(a.wrapS,RepeatWrapping)
 assert.equal(a.wrapT,RepeatWrapping)
 assert.deepEqual(data,b.image.data)
 for(let c=0;c<4;c++)assert.ok(data.some((v,i)=>i%4===c && v!==data[c]))
})
