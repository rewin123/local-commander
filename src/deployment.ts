import {Battle} from './sim.ts'
import {footprint} from './formation.ts'
import {cards,dir,info,num,team,width,type Plan,type Terrain,clamp} from './plan.ts'

// The map is a snapshot of deployment only. Instantiate the exact same
// battlefield constructor as the worker, including corrections for overlaps.
export function deployment(p:Plan,z:Terrain,focus:number){
 const w=width(p.side),flip=dir(p.side)<0
 const {s}=new Battle(p,z)
 const px=(x:number)=>flip?w-x:x,py=(y:number)=>flip?y:1200-y
 const ranks=s.units.map(u=>{
  const b=footprint(u,z),x=px(b.x),y=py(b.y),card=cards[u.type]
  const half=Math.max(9,b.h),span=Math.max(12,b.w)
  const owner=info[team(p,u.side)],role=owner.names[u.g]||'Свободные'
  const description=[u.side?'Противник':'Свои',role,card.name,num(u.n)+' чел.'].join(' · ')
  const symbol=card.mounted?'M-10 5 0-5 10 5':card.range>40?'M-5 0H5':'M-7 4L7-4M7 4L-7-4'
  return `<g class="rank ${u.side?'foe':u.g===focus?'own active':'own'}" data-unit="${u.id}" data-rank="${description}" transform="translate(${x} ${y}) rotate(${(u.angle+(flip?Math.PI:0))*180/Math.PI})">
  <path class="token" d="M${-span} ${half}V${-half}H-6L0 ${-half-7} 6 ${-half}H${span}V${half}Z"/><path class="arm" d="${symbol}"/></g>`
 }).join('')
 return {ranks,posts:s.posts[0]}
}

export class Survey{
 scale=1;left=0;top=0
 reset(){this.scale=1;this.left=this.top=0}
 bind(map:HTMLElement){
  const clip=map.parentElement!,label=clip.querySelector<HTMLElement>('.map-tip')!,readout=clip.querySelector<HTMLButtonElement>('[data-zoom="home"]')!
  const apply=()=>{
   const limitX=Math.max(0,(map.offsetWidth*this.scale-clip.clientWidth)/2)
   const limitY=Math.max(0,(map.offsetHeight*this.scale-clip.clientHeight)/2)
   this.left=clamp(this.left,-limitX,limitX);this.top=clamp(this.top,-limitY,limitY)
   map.style.setProperty('--map-inverse',String(1/this.scale))
   map.style.transform='translate('+this.left+'px,'+this.top+'px) scale('+this.scale+')'
   readout.textContent=Math.round(100*this.scale)+'%'
  }
  const zoom=(factor:number,x=0,y=0)=>{
   const next=clamp(this.scale*factor,1,4)
   this.left=x+(this.left-x)*next/this.scale;this.top=y+(this.top-y)*next/this.scale
   this.scale=next;apply()
  }
  apply()
  clip.onwheel=e=>{
   e.preventDefault()
   const r=clip.getBoundingClientRect()
   zoom(e.deltaY<0?1.25:.8,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
  }
  clip.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach(button=>button.onclick=()=>{
   const k=button.dataset.zoom
   if(k==='home'){this.reset();apply()}else zoom(k==='in'?1.25:.8)
  })
  let pan=false
  clip.oncontextmenu=e=>e.preventDefault()
  clip.addEventListener('pointerdown',e=>{
   if(e.button!==2&&e.button!==1)return
   pan=true;clip.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation()
  },true)
  clip.addEventListener('pointermove',e=>{
   if(pan){this.left+=e.movementX;this.top+=e.movementY;apply();return}
   const item=(e.target as Element).closest<SVGElement>('[data-rank]')
   label.textContent=item?.dataset.rank||''
   label.style.top=e.clientY-clip.getBoundingClientRect().top<80?'auto':'10px'
   label.style.bottom=label.style.top==='auto'?'10px':'auto'
  })
  clip.onpointerleave=()=>label.textContent=''
  clip.addEventListener('pointerup',e=>{if(pan){pan=false;e.stopPropagation()}},true)
  clip.onpointercancel=()=>{pan=false}
 }
}
