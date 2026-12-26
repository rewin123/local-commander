export const graphics={value:4095,high:false,ultra:false}
// Limit the render targets even on high-DPI and ultrawide displays. Keep
// logical dimensions unchanged for mouse projection, the HUD and replays.
export function renderScale(w:number,h:number,dpr:number,ultra=graphics.ultra){
 return ultra?Math.min(Math.max(1.5,dpr),2,3840/w,2160/h):Math.min(dpr,1.6,1920/w,2160/h)
}
const labels=[
 'Шум и неоднородность','Рельеф по нормалям','Карта шероховатости','Затенение в углублениях',
 'Мягкие тени солнца','Подповерхностное рассеяние','Отражение в воде','Каустика на дне',
 'Свет по краям','Объёмный туман','Ореолы ярких источников','Тональная кривая ACES'
]
export class ImagePanel{
 el=document.createElement('section')
 constructor(public close:()=>void,public resize:()=>void){
  const el=this.el
  el.id='image-settings';el.hidden=true;el.setAttribute('aria-label','Освещение и материалы')
  el.innerHTML=`<header><small>ИЗОБРАЖЕНИЕ</small><button aria-label="Закрыть" data-image="close">F6 &nbsp; ×</button></header>
   <div class="presets"><button data-image="full">Все</button><button data-image="fast">Быстрее</button><button data-image="off">Без эффектов</button></div>
   <div class="detail-caption"><span>Детализация</span><output></output></div>
   <div class="quality"><button data-image="standard">Обычная</button><button data-image="high">Высокая</button><button class="ultra" data-image="ultra" title="Высокое разрешение">Ultra</button></div>
   ${labels.map((n,i)=>'<button role="switch" aria-checked="true" data-image="'+i+'"><i>'+String(i+1).padStart(2,'0')+'</i>'+n+'<b></b></button>').join('')}
   <div class="grass-compute"><span>Расчёт травы</span><strong id="grass-processor">CPU</strong></div>
   <footer>F7 &nbsp; Сравнить с исходным светом</footer>`
  document.body.append(el)
  try{
   graphics.ultra=localStorage.getItem('lc.ultra')==='1'
   graphics.high=graphics.ultra||localStorage.getItem('lc.high')==='1'
   const stored=localStorage.getItem('lc.image.2')
   if(stored&&/^\d+$/.test(stored))graphics.value=Number(stored)&4095
  }catch{}
  el.onclick=e=>{
   const k=(e.target as HTMLElement).closest('button')?.dataset.image
   if(!k)return
   if(k==='close')return close()
   const detail=['standard','high','ultra'].includes(k)
   if(detail||k==='fast'||k==='off'){
    // Clicking an active quality level again returns to the default.
    const active=graphics.ultra?'ultra':graphics.high?'high':'standard'
    graphics.ultra=k==='ultra'&&active!==k
    graphics.high=graphics.ultra||k==='high'&&active!==k
    try{
     localStorage.setItem('lc.ultra',graphics.ultra?'1':'0')
     localStorage.setItem('lc.high',graphics.high?'1':'0')
    }catch{}
    this.resize()
    if(detail){this.refresh();return}
   }
   this.compare=false
   if(k==='full')graphics.value=4095
   else if(k==='fast')graphics.value=4095&~(8|16|64|512|1024)
   else if(k==='off')graphics.value=0
   else graphics.value^=1<<Number(k)
   try{localStorage.setItem('lc.image.2',String(graphics.value))}catch{}
   this.refresh()
  }
 }
 compare=false;prev=4095
 swap(){
  if(!this.compare){this.prev=graphics.value;graphics.value=graphics.value===0?4095:0}
  else graphics.value=this.prev
  this.compare=!this.compare;this.refresh()
 }
 refresh(){
  const preset=graphics.ultra?'ultra':graphics.high?'high':'standard'
  for(const button of this.el.querySelectorAll<HTMLButtonElement>('.quality button')){
   button.setAttribute('aria-pressed',String(button.dataset.image===preset))
  }
  const canvas=document.querySelector<HTMLCanvasElement>('#field')!
  this.el.querySelector('output')!.textContent=canvas.width+' × '+canvas.height
  this.el.querySelectorAll<HTMLButtonElement>('[role=switch]').forEach((b,i)=>b.setAttribute('aria-checked',String(!!(graphics.value&(1<<i)))))
 }
}
