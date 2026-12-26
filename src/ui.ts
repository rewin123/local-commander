import {deploymentObstacle} from './sim.ts'
import {deployment,Survey} from './deployment.ts'
import {normalizePosts,transfer,type Plan,type Post,type Side,type Point,info,cap,baseSigns,battle,planCost,terms,budget,roman,dir,width,cards,team,setup,stress,sig,actions,rhythms,conditions,readSum,valid,num,count,total,money,pt,clamp,dist,Terrain} from './plan.ts'
import {raw} from './assets.ts'
import {patterns,medium,callName,fullCall,markSignal,safe,canBrace,signalTask} from './signals.ts'
import {objective,advice} from './briefing.ts'
import {rehearsalRows} from './rehearsal.ts'
import {Sound} from './sound.ts'
export const by=(s:string)=>document.getElementById(s)!
export const screen=by('ui'),overlay=by('overlay'),sound=new Sound()
export const crest=`<svg width="51" height="46" viewBox="0 0 90 76" fill="currentColor"><path d="M37 20l5-8h14l4 4-10 1-3 10 34-17-4 9-20 11 18-7-6 10-17 5 14-1-5 5-11 1 4 14-9-5-9 5 4-14-11-1-5-5 14 1-17-5-6-10 18 7L13 19l-4-9 34 17-1-7z"/><path d="M31 63q-18-8-20-26 5 15 22 21l8 6-10-1m28 0q18-8 20-26-5 15-22 21l-8 6 10-1"/><circle cx="45" cy="65" r="3"/></svg>`
export const brand=`<div class="brand">${crest}<span>Local Commander</span></div>`
export const button=(id:string,label:string,cls='',disabled=false,title='')=>`<button data-do="${id}" class="${cls}" ${disabled?'disabled':''} title="${title}">${label}</button>`
const esc=(x:string)=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const select=(key:string,options:Record<string,string>,active:string|number)=>`<select title="${esc(options[String(active)]||'')}" aria-label="${key}" data-sel="${key}">${Object.entries(options).map(([v,k])=>`<option value="${v}" ${String(active)===v?'selected':''}>${esc(k)}</option>`).join('')}</select>`
const indexed=(a:string[])=>Object.fromEntries(a.map((x,j)=>[j,x]))
const relayName=(p:Plan,k:number)=>{
 const n=callName(p,k)
 return sig.some((_,i)=>i!==k&&callName(p,i)===n)?n+' · '+patterns[k]:n
}
const councilActions=Object.fromEntries([...baseSigns,'ignore','volley','wall','brace','loose','distance','save','run','guard','escape'].map(k=>[k,actions[k]]))
const unbracedActions=Object.fromEntries(Object.entries(councilActions).filter(([key])=>key!=='brace'))
function orderSelect(key:string,units:string[],active:string,prompt=''){
 const eligible=units.some(canBrace),options=eligible?councilActions:unbracedActions
 return select(key,prompt?{'':prompt,...options}:options,!eligible&&active==='brace'?'ignore':active)
}
const mark=(s:Side)=>`<span class="ensign ${s}">${({FC:'Ⅴ',FP:'Ψ',GR:'Ⅱ',GG:'☉'})[s]}</span>`
let timeout=0
export function toast(text:string,delay=3300){
 const el=by('toast');el.textContent=text;el.classList.add('show')
 clearTimeout(timeout);timeout=window.setTimeout(()=>el.classList.remove('show'),delay)
}
export function readSave(key:string){
 try{return JSON.parse(localStorage.getItem('lc-'+key)||'null')}catch{return null}
}
export function save(key:string,v:unknown){
 try{localStorage.setItem('lc-'+key,JSON.stringify(v));return true}catch{return false}
}
export const help=`<h2>Первый бой</h2><p class="goal">${objective}</p><dl class="guide">
<dt>Совет</dt><dd>Можно сразу начать. На вкладке «Сигналы» выбери знак и проверь доставку кнопкой «Репетиция». В бою сам решай, когда его подать.</dd>
<dt>C → 1 → 1</dt><dd>Удерживай C и дважды нажми 1. Прозвучит длинный сигнал трубы. Для остальных сигналов выбери 1 (труба) или 2 (знамя), затем номер.</dd>
<dt>Tab</dt><dd>Удерживай для сверки плана и донесений. На время чтения или отдачи приказа ход боя возвращается к 1×.</dd>
<dt>W A S D</dt><dd>Идти, Shift ускоряет шаг. Мышь или стрелки поворачивают голову. ПКМ поднимает щит.</dd>
<dt>E</dt><dd>Сесть на коня или спешиться. Пешком у дозорной башни Герговии подняться или спуститься.</dd>
<dt>Ctrl или C</dt><dd>Удерживай, веди мышь к сектору, подтверждай ЛКМ. Для выбора цифрами удерживай C, чтобы браузер не переключил вкладку.</dd>
<dt>3 или 4</dt><dd>Голос рядом или гонец вдаль. Выбери командира, прокрути колесо для отдельной части или нажми в центре и укажи своих взглядом. V меняет способ передачи.</dd>
<dt>Пробел</dt><dd>После выбора адресата открой список команд. Колесо или [ ] меняют действие. Наведись на видимую землю либо отряд. ЛКМ ставит точки пути, ПКМ или Enter отправляет.</dd>
<dt>Фронт</dt><dd>Для движения или удержания зажми ПКМ и сдвинь мышь. Колесо задаёт ширину, отпускание ПКМ отправляет приказ.</dd>
<dt>Backspace</dt><dd>Шаг назад. Отпусти C или Ctrl до отправки, чтобы отменить приказ.</dd>
<dt>P · + · −</dt><dd>Пауза и скорость от 1× до 8×. F открывает полный экран. В паузе можно начать заново с тем же планом.</dd>
<dt>Разбор</dt><dd>Пробел запускает или останавливает повтор. Запятая и точка меняют время на 0,1 с. Стрелки переключают события.</dd>
<dt>F2 · F3</dt><dd>Отладка. F2 показывает слои 1–6, 0 очищает. F3 отделяет камеру. Q/E меняют высоту, G переносит к схватке, F4 включает автоприказы в полёте.</dd>
<dt>F6 · F7</dt><dd>Настроить эффекты и сравнить освещение. В свободной камере повтора H скрывает шкалу.</dd>
</dl>`
export class Council{
 plan=setup('FC');tab=0;focus=0;post=1;side=0;sign=0;aim='group';freeTeam=0;person=-1;selectUnit=-1
 chart=new Survey()
 grids:Record<string,Terrain>={}
 view='title';savedReplay=false
 constructor(public start:(p:Plan,z:Terrain)=>void,public replay:(example?:boolean,exercise?:boolean,trial?:'line'|'wall')=>void){
  const stored=readSave('last')
  if(stored&&info[stored as Side])this.plan=setup(stored)
  this.title()
 }
 get s(){return this.plan.side}
 get g(){return this.plan.groups[this.focus]}
 get own(){return info[this.s]}
 async terrain(){
  const k=this.s[0];return this.grids[k]??=new Terrain(width(this.s),new Int16Array(await raw(k+'Z')))
 }
 set(p:Plan){this.chart.reset();this.sign=0;this.plan=normalizePosts(p);this.focus=0;this.selectUnit=-1;this.post=1;this.aim='group';save('last',this.s)}
 header(back=false){
  const language=document.documentElement.lang==='en'
   ? '<a class="lang" href="ru.html" lang="ru" hreflang="ru">&#1056;&#1091;&#1089;&#1089;&#1082;&#1080;&#1081;</a>'
   : '<a class="lang" href="index.html" lang="en" hreflang="en">English</a>'
  return `<header>${back?button('home','‹ &nbsp; К выбору','flat'):brand}<div class="row">${back?'':language}${button('help','Как играть','flat')}${button('sound',sound.enabled?'Звук включён':'Звук выключен','flat')}</div></header>`
 }
 title(){
  const p=this.plan,S=this.s,f=S[0]==='F'
  this.view='title';overlay.innerHTML='';by('field').hidden=true
  by('landscape').hidden=false;by('landscape').style.backgroundImage='url("data/'+S[0]+'-hero.jpg"),url("data/'+S[0]+'-view.jpg")'
  screen.className='title';screen.innerHTML=this.header()+`<div class="front">
   <section class="intro"><small>Битва при ${f?'Фарсале':'Герговии'} &nbsp; / &nbsp; ${f?'48':'52'} год до н. э.</small>
   <h1>${battle(S)}</h1><p>${f?'У Помпея вчетверо больше конницы. За гребнем её ждёт четвёртая линия Цезаря.':'Над римским лагерем возвышаются стены галлов. Отбой могут услышать только у подножия.'}</p>
   <div class="episodes">${(['FC','GR'] as Side[]).map((s,i)=>button('scenario:'+s,`<img src="data/${s[0]}-view.jpg" alt=""><span><i>0${i+1}</i>${battle(s)}</span>`,S[0]===s[0]?'chosen':'')).join('')}</div>
   </section>
   <aside class="card decision"><small>Выбери сторону</small>
   ${(f?['FC','FP']:['GR','GG']).map(i=>{const s=i as Side;return button('pick:'+s,mark(s)+`<span>${info[s].title}<em>${info[s].subtitle}</em></span><i>${s===S?'◆':'◇'}</i>`,'choice '+(s===S?'picked':''))}).join('')}
   <small>Состав армий</small><div class="segment">${button('historical','Исторический',!p.free?'on':'')}${button('free','Свободный',p.free?'on':'')}</div>
   <div class="summary"><span>${num(count(p.teams[0],'n'))} бойцов</span><span>${num(count(p.teams[1],'n'))} у врага</span></div>
   ${button('council',p.free?'Выбрать войска &nbsp; →':'На военный совет &nbsp; →','gold wide')}
   ${readSave(S+Number(p.free))?button('restore','Прошлый совет','flat wide'):''}
   </aside></div><footer><small>Одна битва &nbsp; · &nbsp; От первого лица</small><div class="row">${button('chargeDrill','Удар конницы','flat')}${button('march','Манёвр строя','flat')}${button('demo','К схватке · повтор','flat')}${this.savedReplay?button('replay','Разобрать прошлый бой &nbsp; ↗','flat'):''}</div></footer>`
  this.bind()
 }
 bind(){
  screen.onclick=e=>{const b=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-do]');if(b)this.click(b.dataset.do!)}
  screen.onchange=e=>{const a=e.target as HTMLSelectElement;if(a.dataset.sel)this.change(a.dataset.sel,a.value)}
 }
 private click(key:string){
  const [op,n,k]=key.split(':'),i=Number(n),p=this.plan
  if(op==='help'){
   overlay.innerHTML=`<div class="veil"><section class="card instructions">${help}${button('close','Понятно','gold wide')}</section></div>`
   overlay.onclick=e=>{if((e.target as HTMLElement).closest('[data-do=close]')||(e.target as HTMLElement).classList.contains('veil'))overlay.innerHTML=''};return
  }
  if(op==='sound'){sound.toggle();this.view==='title'?this.title():this.show();return}
  if(op==='home'){sound.silence();this.title();return}
  if(op==='chargeDrill'){this.replay(true,true,'line');return}
  if(op==='replay'||op==='demo'||op==='march'){this.replay(op!=='replay',op==='march');return}
  if(['free','historical','scenario','pick'].includes(op)){
   const t=setup((n||this.s) as Side);t.free=op==='free'||(op!=='historical'&&p.free);this.set(t);this.title();return
  }
  if(op==='restore'||op==='council'){
   if(op==='restore')this.set(readSave(this.s+Number(p.free)))
   this.tab=p.free&&op!=='restore'?3:0;this.freeTeam=0;this.chart.reset();sound.council(this.s);this.terrain().then(()=>{if(this.view==='plan'&&!screen.querySelector('[data-unit]'))this.show(true)});this.show();return
  }
  if(op==='begin'){
   if(valid(p)){toast(valid(p));return}
   save(this.s+Number(p.free),p)
   this.terrain().then(z=>this.start(structuredClone(p),z));return
  }
  if(op==='save'){toast(save(this.s+Number(p.free),p)?'Совет сохранён на этом устройстве':'Хранилище недоступно');return}
  if(op==='tab'){this.tab=i;this.selectUnit=-1;if(i===2)this.aim='post';else this.aim='group'}
  if(op==='lead'){this.focus=i;this.aim='group';this.selectUnit=-1;if(this.tab>1)this.tab=0}
  if(op==='place')this.aim=n
  if(op==='hear'){if(sound.enabled)void sound.preview(this.sign,this.s==='GG');else toast('Сначала включи звук');return}
  if(op==='sign'){this.sign=i;this.tab=1}
  if(op==='post'){this.post=i;this.tab=2;this.aim='post'}
  if(op==='rule'&&planCost(this.g)<(budget[this.focus]||0))this.g.rules.push({when:0,then:'hold',otherwise:''})
  if(op==='unrule')this.g.rules.splice(i,1)
  if(op==='carry'){
   transfer(p,this.focus,i,this.focus)
  }
  if(op==='transfer'){this.selectUnit=i}
  if(op==='team')this.freeTeam=i
  if(op==='stress'){this.set(stress(this.s))}
  if(op==='reset'){const q=setup(this.s);q.free=p.free;this.set(q)}
  if(op==='equal'){p.equal=!p.equal}
  if(op==='rebuild'){
   const r=p.teams[this.freeTeam]
   while(count(r,'cost')>money(p,this.freeTeam)&&Object.values(r).reduce((x,y)=>x+y,0)>1){
    const t=Object.keys(r).filter(t=>r[t]>0).sort((a,b)=>r[b]-r[a]||cards[b].cost-cards[a].cost||b.localeCompare(a))[0];r[t]--
   }
   this.regroup()
  }
  if(op==='adjust'){
   const r=p.teams[this.freeTeam]
   r[k]=(r[k]||0)+i
   const why=valid(p)
   if(why&&(i>0||count(r,'n')===0)){r[k]-=i;toast(why);return}
   this.regroup()
  }
  if(op==='army')this.tab=0
  if(op==='test'){this.tab=4;this.aim='group'}
  this.show(op==='adjust'||op==='transfer'||op==='rule')
 }
 regroup(){
  const p=this.plan
  this.set({...setup(p.side,...p.teams),free:true,equal:p.equal})
 }
 change(key:string,v:string){
  const [op,n]=key.split(':'),p=this.plan,i=Number(n),g=this.g
  if(op==='move'&&v!==''){
   const j=Number(v)
   if(p.groups[j].units.length>=(cap[j]??Infinity)){toast('У командира нет мест');this.show();return}
   transfer(p,this.focus,i,j);this.selectUnit=-1
  }
  if(op==='task')g.task=v
  if(op==='when')g.rules[i].when=Number(v)
  if(op==='then')g.rules[i].then=v
  if(op==='else'){
   const prev=g.rules[i].otherwise;g.rules[i].otherwise=v
   if(planCost(g)>budget[this.focus]){g.rules[i].otherwise=prev;toast('У командира не хватает пункта на развилку')}
  }
  if(op==='post'){p.posts[this.post].attach=Number(v);normalizePosts(p)}
  if(op==='convert')p.posts[this.post].map[i]=Number(v)
  if(op==='all'&&v){
   for(const a of p.groups)a.signs[this.sign]=v==='brace'&&!a.units.some(canBrace)?'ignore':v
   for(const l of Object.values(p.unitSigns))l[this.sign]=''
  }
  if(op==='name'){
   const k=this.sign
   p.calls[k]=v.trim().slice(0,20)||terms[k]
   const title=callName(p,k)
   screen.querySelector<HTMLInputElement>('[data-sel=name]')!.value=title
   screen.querySelector('[data-do="sign:'+k+'"] span')!.textContent=title
   for(const el of Array.from(screen.querySelectorAll<HTMLSelectElement>('select[data-sel^="echo:"]'))){
    for(const option of Array.from(el.options))if(option.value!=='-1')option.textContent=relayName(p,Number(option.value))
    el.title=el.selectedOptions[0].textContent||''
   }
   return
  }
  if(op==='sign')p.groups[i].signs[this.sign]=v
  if(op==='echo')p.groups[i].echo[this.sign]=Number(v)
  if(op==='part')(p.unitSigns[this.focus+'.'+i]??=[])[this.sign]=v
  if(op==='try')this.sign=Number(v)
  this.show(true)
 }
 point(p:Point){
  const flip=dir(this.s)<0
  return 'left:'+100*(flip?1-p.x/width(this.s):p.x/width(this.s))+'%;top:'+100*(flip?p.y/1200:1-p.y/1200)+'%'
 }
 map(){
  const p=this.plan,base=info[p.side]
  const pos=(b:Post)=>b.attach===-1?base.staff:b.attach>=0?p.groups[b.attach]:b
  const g=this.g,z=this.grids[this.s[0]],w=width(this.s),flip=dir(this.s)<0
  const places:[number,number,string][]=w===1600?[[280,642,'Русло'],[815,670,'Брод'],[990,360,'Гребень']]:[[305,946,'Стена'],[543,948,'Ворота'],[343,531,'Проход'],[700,531,'Проход']]
  const opening=z?deployment(p,z,this.focus):undefined
  const path='M'+g.x+' '+(1200-g.y)+'L'+g.route.x+' '+(1200-g.route.y)
  const map=`<img draggable="false" alt="${battle(this.s)}, вид с высоты" class="${flip?'invert':''}" src="data/${this.s[0]}-survey.jpg">`
  return `<div id="parchment" class="${w===1200?'square':''}" style="aspect-ratio:${w}/1200">${map}
  ${places.map(([x,y,name])=>`<span class="landmark" style="${this.point({x,y})}">${name}</span>`).join('')}
  <svg class="route" viewBox="0 0 ${w} 1200">${g.units.length&&this.tab!==2?`<g transform="${flip?'rotate(180 '+(w*.5)+' 600)':''}">
  <path d="${path}" stroke="#181708cc" stroke-width="9"/><path d="${path}" stroke="#ffe0a2" stroke-width="6" stroke-dasharray="14 8"/>
  <circle cx="${g.route.x}" cy="${1200-g.route.y}" r="11" stroke="#573222" stroke-width="4" fill="#ffd582"/></g>`:''}
  ${opening?.ranks||''}</svg>
  ${[this.s,base.foe].map((s,j)=>`<span class="hq ${j?'foe':''}" title="Штаб · ${info[s].title}" style="${this.point(info[s].staff)}">★</span>`).join('')}
  ${p.groups.map((a,i)=>!a.units.length?'':`<button data-piece="${i}" title="${base.names[i]||'Свободные'} · ${num(count(readSum(a.units),'n'))} чел." style="${this.point(a)}" class="coin ${this.focus===i?'hot':''}">${roman[i]||'·'}</button>`).join('')}
  ${this.tab===2||this.tab===4?p.posts.map((b,i)=>`<button data-do="post:${i}" style="${this.point(opening?.posts[i]??pos(b))}" title="Пост ${i+1}" class="pin ${i===this.post&&this.tab===2?'hot':''}">⚑${i+1}</button>`).join(''):''}</div>
  <div class="map-tip"></div><div class="map-tools" title="Колесо меняет масштаб, ПКМ двигает карту"><button aria-label="Отдалить" data-zoom="out">−</button><button data-zoom="home" aria-label="Всё поле"></button><button data-zoom="in" aria-label="Приблизить">+</button></div>`

 }
 roster(){
  const p=this.plan,j=this.freeTeam,k=team(p,j),r=p.teams[j],qty=count(r,'cost')
  return `<h2>Состав армий</h2><div class="segment">${[0,1].map(n=>button('team:'+n,info[team(p,n)].title,n===j?'on':'')).join('')}</div>
   <div class="summary"><strong>${num(qty)} / ${num(money(p,j))} очков</strong><span>${num(total(p))} / 10 000 чел.</span></div>
   ${Object.entries(info[k].limits).map(([t,max])=>{const c=cards[t]
    return `<div class="slot"><b>${t}</b><span>${c.name}<em>${c.n} чел. · ${c.cost} оч. · ${['новички','обученные','ветераны'][1+c.training]}</em></span>${button('adjust:-1:'+t,'−','small',!r[t])}<i>${r[t]||0}/${max}</i>${button('adjust:1:'+t,'+','small',r[t]>=max)}</div>`
   }).join('')}
   <p>${valid(p)||'Изменение состава вернёт исходную расстановку и план.'}</p>
   <div class="row wrap">${button('reset','Сброс')}${button('equal','Равные бюджеты',p.equal?'on':'')}${button('rebuild','Пересобрать')}${button('stress','Ровно 10 000')}</div>`
 }
 pane(){
  const p=this.plan,g=this.g,j=this.focus,a=this.own,opts={'-1':'Не повторять',...indexed(sig.map((_,k)=>relayName(p,k)))}
  if(this.tab===3)return this.roster()
  if(this.tab===4){
   const z=this.grids[this.s[0]],k=this.sign
   return `<h2>Репетиция</h2>${select('try',indexed(sig.map((_,i)=>fullCall(p,i)+' · '+patterns[i])),k)}
    <p>Проверка с исходных позиций. В бою шум и движение изменят дальность связи.</p>
    ${z?rehearsalRows(p,z,k):'<p>Изучаем местность…</p>'}
    `
  }
  if(this.tab===2){
   const b=p.posts[this.post]
   return `<h2>Сигнальные посты</h2><div class="segment">${p.posts.map((x,i)=>button('post:'+i,'Пост '+(i+1),this.post===i?'on':'')).join('')}</div>
   <p>Знаменосец</p>${select('post',{'-1':'Идёт со свитой','-2':'Стоит на карте',...Object.fromEntries(a.names.map((name,i)=>[i,name] as const).filter(([i])=>p.groups[i].units.length))},b.attach)}
   <p>Укажи место щелчком по карте. Выбери, что пост передаст дальше.</p>
   ${sig.map((x,i)=>`<label class="slot"><b>${markSignal(i)}</b><span>${safe(callName(p,i))}<em>${medium(i)} · ${patterns[i].toLowerCase()}</em></span>${select('convert:'+i,opts,b.map[i])}</label>`).join('')}`
  }
  if(this.tab===1){
   const k=this.sign
   const bank=(lo:number,hi:number)=>`<small>${medium(lo)}</small><div class="call-bank">${sig.slice(lo,hi).map((_,d)=>button('sign:'+(d+lo),markSignal(d+lo)+'<span>'+safe(callName(p,d+lo))+'</span>',lo+d===k?'on':'')).join('')}</div>`
   return `<h2>Сигналы</h2>
   <div class="call-picker">${bank(0,4)}${bank(4,7)}</div>
   <div class="slot call-name"><label>${patterns[k]}${k<4?button('hear','▶ Послушать','flat'):''}</label>
    <input aria-label="Название сигнала" data-sel="name" value="${safe(callName(p,k))}" maxlength="20"></div>
   <div class="slot"><span>Вся армия</span>${orderSelect('all',p.groups.flatMap(group=>group.units),'','Задать всем')}</div><p>Командир · действие · повтор</p>
   ${p.groups.map((v,i)=>!v.units.length?'':`<div class="slot">${button('lead:'+i,(roman[i]||'·')+' '+(a.names[i]||'Свободные'),'small signal-officer '+(j===i?'on':''))}${orderSelect('sign:'+i,v.units,v.signs[k])}${select('echo:'+i,opts,v.echo[k])}</div>`).join('')}
   <p>${a.names[j]||'Свободные'} · отдельные части</p>
   ${g.units.map((key,i)=>`<div class="slot"><span>${key+(i+1)} · ${cards[key].name}</span>${orderSelect('part:'+i,[key],p.unitSigns[j+'.'+i]?.[k]||'',signalTask(key,g.signs[k])===g.signs[k]?'Как группа':actions.ignore+' · Как группа')}</div>`).join('')}`
  }
  return `<div class="officers">${p.groups.map((v,i)=>button('lead:'+i,`<b>${roman[i]||'·'}</b><span>${a.names[i]||'Свободные'}</span><em>${v.units.length}/${cap[i]||'∞'}</em>`,j===i?'on':'')).join('')}</div>
   <div class="row spread"><h2>${a.names[j]||'Без офицера'}</h2><small>${num(count(readSum(g.units),'n'))} чел.</small></div>
   <div class="segment">${button('place:group','Поставить',this.aim==='group'?'on':'')}${button('place:route','Задать рубеж',this.aim==='route'?'on':'')}</div>
   <div class="slot"><span>Первый приказ</span>${orderSelect('task',g.units,g.task)}</div>
   ${g.units.map((k,i)=>`<div class="slot">${button('carry:'+i,!i&&j<6?'◆':'◇','small',j===6,'С кем идёт командир')}<span>${k+(i+1)} · ${cards[k].name}</span>${select('move:'+i,{'':'Передать',...Object.fromEntries(p.groups.map((g,a)=>[a,roman[a]||'Свободные']).filter(([a])=>a!==j))},'')}</div>`).join('')}
   ${j===6?'<p>Свободные части используют базовую тактику.</p>':`<div class="row spread"><small>План · ${planCost(g)} / ${budget[j]}</small>${button('rule','+ Условие','',planCost(g)>=budget[j])}</div>
   ${g.rules.map((r,i)=>`<div class="rule">${select('when:'+i,indexed(conditions),r.when)}${button('unrule:'+i,'×','small')}${orderSelect('then:'+i,g.units,r.then)}${orderSelect('else:'+i,g.units,r.otherwise,'Иначе…')}</div>`).join('')}`}`
 }
 show(keep=false){
  const scroll=keep?by('pane')?.scrollTop||0:0
  this.view='plan';screen.className='war';by('landscape').hidden=false;by('field').hidden=true
  const p=this.plan
  screen.innerHTML=this.header(true)+`<div class="table">
   <div class="board"><div class="row spread"><h2>${battle(this.s)} <em>· ${this.own.title}</em></h2><span class="map-key"><b>Свои</b><b>Враг</b><i>★ Штаб</i></span></div>
    <div class="parch">${this.map()}</div>
    <div class="row spread"><p class="maphelp">${this.aim==='post'?'Укажи место для поста '+(this.post+1):this.aim==='group'?'Перетащи жетон':'Укажи рубеж на карте'}  · Колесо — масштаб · ПКМ — сдвиг</p>${button('save','Сохранить','flat')}</div>
    <p class="intent"><b>Разгроми армию врага и выживи.</b> ${advice(p)}</p></div>
   <aside class="card plan"><nav>${['Части','Сигналы','Посты','Подбор'].map((x,i)=>i===3&&!p.free?'':button('tab:'+i,x,this.tab===i?'on':'')).join('')}</nav>
    <div id="pane">${this.pane()}</div><div class="bottom">${this.tab===3?button('army','К расстановке &nbsp; →','gold wide',!!valid(p)):(this.tab===4?'':button('test','Репетиция'))+button('begin','Начать бой &nbsp; →','gold',!!valid(p))}</div>
   </aside></div>`
  this.bind();by('pane').scrollTop=scroll
  const el=by('parchment')
  this.chart.bind(el)
  let dragging=-1,from=pt(0,0)
  el.onpointerdown=e=>{
   const a=(e.target as HTMLElement).closest<HTMLElement>('[data-piece]')
   if(!a)return
   dragging=Number(a.dataset.piece);from=pt(e.clientX,e.clientY)
   el.setPointerCapture(e.pointerId)
  }
  el.onpointermove=e=>{
   if(dragging<0)return
   const c=el.querySelector<HTMLElement>('[data-piece="'+dragging+'"]')!
   if(dist(from,pt(e.clientX,e.clientY))<6)return
   const bounds=el.getBoundingClientRect()
   c.style.transform='translate(-50%,-50%)';c.style.zIndex='5'
   c.style.left=100*(e.clientX-bounds.left)/bounds.width+'%'
   c.style.top=100*(e.clientY-bounds.top)/bounds.height+'%'
  }
  el.onpointercancel=()=>{if(dragging>=0)this.show(true)}
  el.onpointerup=e=>{
   if(e.button!==0)return
   if((e.target as HTMLElement).closest('[data-do]'))return
   if(dragging>=0){
    this.focus=dragging;this.aim='group';this.tab=0;dragging=-1
    if(dist(from,pt(e.clientX,e.clientY))<6){this.show();return}
   }
   const r=el.getBoundingClientRect(),d=dir(this.s),w=width(this.s),f=w===1600
   const x=clamp(Math.round(w*(.5+d*((e.clientX-r.left)/r.width-.5))),65,w-65)
   const y=clamp(Math.round(1200*(.5-d*((e.clientY-r.top)/r.height-.5))),30,1170)
   const obstacle=this.aim==='route'?undefined:deploymentObstacle(p,this.aim==='post'?-1:this.focus,x,y)
   if(obstacle)toast((this.aim==='post'?'Здесь ':'Часть строя перекрывает ')+(obstacle==='wall'?'стена':'каменная преграда'))
   else if(this.aim==='post')Object.assign(p.posts[this.post],{x,y,attach:-2})
   else if(this.aim==='route')this.g.route={x,y}
   else if(f?(d>0?y<80||y>550:y<700||y>1120):d>0?y<70||y>430:y<550||y>1125||y>700&&y<755)toast('За пределами своей зоны расстановки')
   else if(p.groups.some(a=>a!==this.g&&a.units.length&&dist(a,{x,y})<40))toast('Здесь уже стоит другая группа')
   else Object.assign(this.g,{x,y})
   this.show(true)
  }
 }
}
