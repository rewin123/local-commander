import {UniformGrid,cell,limit} from './grid.ts'
import type {DebugView} from './debugView.ts'
let grid:UniformGrid|undefined
export function draw(d:DebugView){
 const p=d.s.people,{view,ctx}=d
 if(!p)return d.stat('У старого повтора нет индивидуальной траектории')
 if(!grid||grid.n!==p.length/12)grid=new UniformGrid(p.length/12)
 grid.build(p)
 let picked=-1,best=Infinity,count=0
 const cx=innerWidth*.5,cy=innerHeight*.54
 for(let i=0;i<grid.n;i++){
  const j=i*12
  if(p[j+7]<=0)continue
  count++
  const at=d.project(p[j],p[j+1],1.45)
  if(!at)continue
  const dx=at.x-cx,dy=at.y-cy,q=dx*dx+dy*dy+.08*((p[j]-view.x)**2+(p[j+1]-view.y)**2)
  if(q<best){best=q;picked=i}
 }
 if(picked<0)return d.stat(count+' бойцов  ·  '+grid.pairs+' пар в радиусе 3,8 м')
 const x=p[picked*12],y=p[picked*12+1],u=Math.floor(x/cell)*cell,v=Math.floor(y/cell)*cell
 for(let r=-6;r<=7;r++){
  const line=r>=-1&&r<=2?'#f5d490b0':'#b0eee455'
  for(let k=-6;k<7;k++){
   d.line({x:u+r*cell,y:v+k*cell},{x:u+r*cell,y:v+(k+1)*cell},line)
   d.line({x:u+k*cell,y:v+r*cell},{x:u+(k+1)*cell,y:v+r*cell},line)
  }
 }
 for(let r=-1;r<2;r++)for(let q=-1;q<2;q++){
  const pts=[[0,0],[1,0],[1,1],[0,1]].map(([a,b])=>d.project(u+(r+a)*cell,v+(q+b)*cell,.1))
  if(pts.every(Boolean)){
   ctx.beginPath();for(const a of pts)ctx.lineTo(a!.x,a!.y)
   ctx.fillStyle=r||q?'#56e3c343':'#ffb05b70';ctx.fill()
  }
 }
 for(let j=0;j<grid.count[picked];j++){
  const k=grid.ids[picked*limit+j]*12
  const a=d.project(p[k],p[k+1],1.5)
  d.line({x,y},{x:p[k],y:p[k+1]},'#85fff1',1.5,1.35)
  if(a){ctx.fillStyle='#befff8';ctx.beginPath();ctx.arc(a.x,a.y,3,0,Math.PI*2);ctx.fill()}
 }
 d.text({x,y},'#'+picked+'  ·  '+grid.count[picked]+' рядом','#ffda86',2.45)
 d.stat('Ячейка 4 м  ·  '+count+' бойцов  ·  '+grid.pairs+' близких пар  ·  до 16 соседей')
}
