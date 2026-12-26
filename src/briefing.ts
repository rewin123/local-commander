import {type Plan,setup,actions,battle,clock,info,roman,sig} from './plan.ts'
import {medium,patterns,callName,response,caption,markSignal} from './signals.ts'
import type {Entry} from './sim.ts'

const esc=(x:string)=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export const objective='Обрати в бегство или уничтожь все части противника. Перевес 100 к 1 тоже решает бой. Твоя гибель означает поражение.'
export const vantage={
 FC:'Поезжай правее центра к гребню. Дай свите догнать тебя перед сигналом.',
 FP:'Подъедь к стрелкам левее штаба. Держи конницу на фланге в поле зрения.',
 GR:'Следуй за первой линией вверх по склону. Вдали от штаба дожидайся трубача.',
 GG:'Впереди справа дозорная башня. Подойди пешком к основанию и нажми E.'
}
export function advice(p:Plan){
 const base=setup(p.side)
 if(p.free||Object.values(p.unitSigns).some(row=>row.some(Boolean))||p.groups.some((g,i)=>g.signs.some((v,k)=>v!==base.groups[i]?.signs[k])||g.units.join()!==base.groups[i]?.units.join()))
  return 'Проверь свой план на репетиции. В бою удерживай Tab, чтобы свериться с ним.'
 if(p.side==='GG')return 'Стена закроет часть знамён. Проверь «'+esc(callName(p,5))+'» на репетиции или назначь резерву звук трубы.'
 if(p.side==='GR')return 'Прикрой фланги на подъёме. Если скат заглушит отбой, передай «'+esc(callName(p,6))+'» знаменем через пост на уступе.'
 if(p.side==='FC')return 'Вымани конницу к гребню. Дай Лису знак «'+esc(callName(p,4))+'», когда она откроет бок. Для свежей линии оставь «'+esc(callName(p,5))+'».'
 return 'Свяжи центр стрелками. Сначала выведи Бурана, затем дай Коршуну сигнал «'+esc(callName(p,4))+'». Ударную конницу береги до сигнала «'+esc(callName(p,1))+'».'
}
export function opening(p:Plan){
 return `<div class="brief"><small>Замысел · ${info[p.side].title}</small>
 <p>${advice(p)}</p>
 <p>${vantage[p.side]}</p>
 <div class="first-call"><span><kbd>C</kbd> удерживай &nbsp; <kbd>1</kbd> <kbd>1</kbd></span><b>Труба · ${esc(callName(p,0))}</b><p>${response(p,0)}</p></div>
 <div class="brief-keys"><span><kbd>Tab</kbd> План и донесения</span><span><kbd>E</kbd> ${p.side==='GG'?'Башня':'Конь'}</span><span><kbd>P</kbd> Пауза</span></div></div>`
}
// Only a pre-battle plan and what was actually heard at HQ belong on this page.
// Never read the current battle state, enemy positions or internal delivery log.
export function dispatches(plan:Plan,events:Entry[]){
 const heard=events.filter(e=>e.team===0&&e.local&&e.kind!=='relay')
 const reports=heard.filter(e=>!['order','signal'].includes(e.kind)).slice(-6).reverse()
 const orders=heard.filter(e=>['order','signal'].includes(e.kind)).slice(-4).reverse()
 const log=(items:Entry[])=>items.map(e=>`<li><time>${clock(e.time)}</time><span>${esc(caption(e.text,plan,0))}</span></li>`).join('')
 return `<div class="notes-top"><h2>${battle(plan.side)} <em>· ${info[plan.side].title}</em></h2><small>Бой идёт · 1×</small></div>
 <div class="notes-body">
 <section><small>Решения совета</small>${sig.map((tag,k)=>`<div class="sign-note"><b>${markSignal(k)}</b><div><strong>${esc(callName(plan,k))}</strong> <i>${medium(k)} · ${patterns[k].toLowerCase()}</i><p>${response(plan,k)}</p></div></div>`).join('')}</section>
 <section><small>Услышано в штабе</small>
 <ul>${log(reports)||'<li>Донесений пока нет. Пошли гонца с приказом «Доложить».</li>'}</ul>
 <small>Твои приказы</small><ul>${log(orders)||'<li>Удерживай C и дважды нажми 1, чтобы подать первый сигнал трубы.</li>'}</ul>
 <p>Подача сигнала не подтверждает доставку. Ответ гонца описывает момент его встречи с отрядом.</p></section></div>
 <div class="notes-foot">Отпусти Tab, чтобы вернуться в бой &nbsp; · &nbsp; Колесо прокручивает записи</div>`
}
