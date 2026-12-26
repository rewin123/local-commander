import {report,fromHQ} from './locale.ts'
import {actions,info,sig,terms,type Plan} from './plan.ts'

export const patterns=['Длинный','Два коротких','Короткий и длинный','Три коротких','Поднять','Два наклона','Два взмаха']
export const medium=(k:number)=>k<4?'Труба':'Знамя'
export const digit=(k:number)=>k<4?k+1:k-3
export const safe=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const names=['Вперёд','Натиск','Отбой','Сбор','Обход','Смена линий','Удерживать']
// A mixed command can relay the call even when only some ranks can brace.
// Resolve old plans and transferred units against the current roll.
export const canBrace=(type:string)=>type.length===1&&'VLNWD'.includes(type)
export const signalTask=(type:string,task:string)=>task==='brace'&&!canBrace(type)?'ignore':task
function assigned(p:Plan,i:number,k:number){
 const g=p.groups[i]
 return g.units.map((type,j)=>signalTask(type,p.unitSigns[i+'.'+j]?.[k]||g.signs[k]))
}
export function response(plan:Plan,k:number){
 const rows=new Map<string,string[]>()
 let idle=0
 plan.groups.forEach((g,i)=>{
  const codes=assigned(plan,i,k)
  for(const a of new Set(codes)){
   if(a==='ignore'){idle++;continue}
   const cmd=actions[a],names=rows.get(cmd)||[],label=info[plan.side].names[i]||'Свободные'
   names.push(codes.every(v=>v===a)?label:label+' ('+codes.map((v,j)=>v===a?g.units[j]+(j+1):'').filter(Boolean).join(', ')+')')
   rows.set(cmd,names)
  }
 })
 if(rows.size===1&&!idle)return [...rows.keys()][0]+' — вся армия'
 return [...rows].map(([cmd,list])=>cmd+' — '+list.join(', ')).join('. ')||'Пропускают все группы'
}
// Callsigns are authored by the player. A default is allowed to follow a
// changed order, but an explicitly written name always wins.
export function callName(p:Plan,k:number){
 const title=p.calls[k]
 if(title&&title!==terms[k])return title
 const acts=new Set(p.groups.flatMap((_,i)=>assigned(p,i,k)).filter(a=>a!=='ignore'))
 if(!acts.size)return 'Без приказа'
 if(acts.size===1){
  const first=[...acts][0]
  if(['march','charge','retreat','rally','flank','relieve','hold'][k]!==first)return actions[first]
 }
 if(k===6&&p.side==='GR')return 'Отбой'
 return names[k]
}
export const fullCall=(p:Plan,k:number)=>medium(k)+' · '+callName(p,k)
export function caption(text:string,p:Plan,team:number){
 // Archived battles still have the original signal IDs, including the demo.
 const m=/^([TB][1-4]) · (.*) · (.+)$/.exec(text)
 if(m&&sig.includes(m[1])){
  const k=sig.indexOf(m[1]),name=team?(m[2]===terms[k]?names[k]:report(m[2])):callName(p,k)
  return name+' · '+medium(k).toLowerCase()+' · '+(fromHQ(m[3])?patterns[k]:report(m[3]))
 }
 return report(text).replace(/\b([TB][1-4])\b/g,(old)=>{
  const k=sig.indexOf(old)
  return k<0?old:team?names[k]:callName(p,k)
 })
}
export function markSignal(k:number){
 const forms=['M7 12h34','M7 12h12m10 0h12','M3 12h9m8 0h25','M4 12h7m9 0h7m9 0h7',
  'M16 21V3c6-4 12 4 20 0v9c-9 4-13-4-20 0 M7 18V4M3 8l4-4 4 4',
  'M13 21l8-18 15 7-4 8-14-6 M8 4L3 15m0-5v5h5 M43 8l-5 11m0-5v5h5',
  'M13 21V3l17 1v9l-17-1 M6 20V4m-3 3 3-3 3 3 M39 4v16m-4-4 4 4 4-4']
 return '<svg class="call-icon" viewBox="0 0 48 24" fill="none" stroke="currentColor" stroke-width="'+(k<4?4:1.75)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+forms[k]+'"/></svg>'
}
