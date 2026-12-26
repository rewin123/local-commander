import {test} from 'node:test'
import assert from 'node:assert/strict'
import {UniformGrid} from '../src/grid.ts'
import {Tape,Player,blend} from '../src/tape.ts'
const put=(p,j,x,y)=>p.set([x,y,0,0,0,0,0,1,-1,0,0,0],j*12)
test('Сетка · границы ячеек, павшие и 16 ближайших из плотного узла',()=>{
 const n=118,g=new UniformGrid(n),p=new Float32Array(12*n)
 for(let i=0;i<n;i++)put(p,i,9+4*Math.sin(i*84.21),8+3*Math.sin(i*31.49))
 p[7]=0;g.build(p)
 assert.equal(g.count[0],0)
 for(let i=1;i<n;i++){
  const dist=j=>(p[i*12]-p[j*12])**2+(p[i*12+1]-p[j*12+1])**2
  const sorted=Array.from({length:n-1},(_,j)=>j+1).filter(j=>i!==j&&dist(j)<=14.44).sort((a,b)=>dist(a)-dist(b)).slice(0,16)
  assert.deepEqual(Array.from(g.ids.subarray(i*16,i*16+g.count[i])),sorted)
 }
})
test('Сетка · два фронта и 9 960 человек без квадратичного поиска по армии',()=>{
 const g=new UniformGrid(9960),p=new Float32Array(9960*12)
 for(let i=0;i<9960;i++)put(p,i,300+i%120*1.17,322+Math.floor(i/120)*1.2)
 g.build(p);let expected=0;for(let dx=-3;dx<=3;dx++)for(let dy=0;dy<=3;dy++)if((dy||dx>0)&&(dx*1.17)**2+(dy*1.2)**2<=3.8**2)expected+=(120-Math.abs(dx))*(83-dy);assert.equal(g.pairs,expected)
})
test('Архив · бойцы, цели, дистанция шага и смерть при произвольной перемотке',()=>{
 const a=new Float32Array(128*12),t=new Tape(),rows=[]
 for(let i=0;i<128;i++)put(a,i,1599-i,1199)
 for(let i=0;i<41;i++){
  a[12]=345+i*.23;a[15]=13+i*1.1;a[18]=.25;a[20]=117;a[21]=1;a[22]=(i%12)*.1
  if(i>=19){a[7]=0;a[9]=5;a[10]=Math.min(4,(i-19)*.4)}
  rows.push(t.sample(i*.4,a))
 }
 const r=new Player(rows,128)
 for(let i of [17,21,2,38,7,8,40,19,17,0]){
  const p=r.read(i*.4)
  assert.ok(Math.abs(345+i*.23-p[12])<.013)
  assert.ok(Math.abs(13+i*1.1-p[15])<=.016)
  assert.equal(p[7]===0,i>=19);assert.equal(p[9]===5,i>=19)
  assert.equal(p[18],.25);assert.equal(p[20],117)
 }
 assert.ok(rows[3].data.length<rows[0].data.length*.1)
})
test('Архив · интерполяция угла и момент попадания',()=>{
 const a=new Float32Array(12),b=new Float32Array(12)
 put(a,0,1,1);put(b,0,2,1);a[2]=3.13;b[2]=-3.13;b[7]=0;b[9]=5;b[10]=.1
 const p=blend(a,b,.5,.4)
 assert.ok(Math.abs(p[2]-Math.PI)<.001);assert.equal(p[7],1);assert.equal(p[0],1.5)
 assert.equal(blend(a,b,.8,.4)[7],0)
})
test('Архив · частичный ряд, переход через границу счётчика пути и последний снимок',()=>{
 const p=new Float32Array(129*12),t=new Tape()
 for(let j=0;j<129;j++)put(p,j,15+j,45)
 p[3]=2047.75
 const start=t.sample(0,p)
 p[3]=2048.25;p[128*12+7]=-10
 const end=t.sample(.4,p)
 const r=new Player([start,end],129)
 assert.equal(r.read(.2).length,129*12)
 assert.equal(r.read(.2)[3],2048)
 assert.equal(r.read(.4)[128*12+7],-10)
 assert.equal(r.read(0)[128*12],143)
 assert.equal(new Player([start],129).read(0)[128*12+7],1)
})
