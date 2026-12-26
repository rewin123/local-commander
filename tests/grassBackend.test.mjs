import test from 'node:test'
import assert from 'node:assert/strict'
import {Frustum,PerspectiveCamera,Matrix4} from 'three'
import {GrassBackend} from '../src/grassBackend.ts'
import {GrassRegion,terrainBound} from '../src/grassRegion.ts'

test('CPU override skips the adapter and unsupported devices fail closed',async()=>{
 for(const [choice,requestAdapter,reason] of [
  ['cpu',()=>assert.fail('requested GPU'),'forced'],
  [null,async()=>null,'no-adapter'],
  [null,async()=>{throw Error('disabled')},'error'],
  [null,async()=>({info:{isFallbackAdapter:true}}),'software'],
  [null,async()=>({requestDevice:async()=>{throw Error('out of memory')}}),'error'],
 ]){
  const b=new GrassBackend()
  await b.init(choice,{requestAdapter})
  assert.equal(b.mode,'cpu');assert.equal(b.device,null);assert.equal(b.status,reason)
 }
})

test('A timeout closes a late GPU request and never changes the session backend',async()=>{
 const b=new GrassBackend()
 let respond,asks=0
 const requested=new Promise(resolve=>{respond=resolve})
 const api={requestAdapter:()=>{asks++;return requested}}
 const pending=b.init(null,api,10)
 assert.equal(b.init(null,api),pending)
 await pending
 let devices=0
 respond({requestDevice:()=>{devices++}})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(asks,1);assert.equal(devices,0)
 assert.equal(b.status,'timeout');assert.equal(b.device,null)
})

test('Stale tile lists never cover teleports, large turns or changes of quality',()=>{
 const camera=new PerspectiveCamera(65,1.8,.1,2200)
 const pose=(x,h=1.65,yaw=0)=>{
  camera.position.set(x,14+h,-185)
  camera.rotation.y=yaw
  camera.updateMatrixWorld()
  const pv=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  return [{x,y:185,h},1,pv,new Frustum().setFromProjectionMatrix(pv)]
 }
 const a=pose(600),exact=new GrassRegion(...a,0),expanded=new GrassRegion(...a,1.5)
 const z=terrainBound({data:new Int16Array([-4700,200])})
 assert.equal(z,47.5)
 assert.ok(exact.covers(...a,z))
 assert.ok(!exact.covers(...pose(600.1),z))
 assert.ok(expanded.covers(...pose(600.1,1.68,.005),z))
 for(const vector of [pose(602),pose(600,1.65,.3),pose(600,4)])assert.ok(!expanded.covers(...vector,z))
 a[1]=1.18
 assert.ok(!expanded.covers(...a,z))
})
