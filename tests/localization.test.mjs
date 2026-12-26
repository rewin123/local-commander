import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {report,t} from '../src/english.ts'
import {actions,battle,cards,conditions,info,num,setup,terms} from '../src/plan.ts'
import {caption} from '../src/signals.ts'

const russian=/[а-яё]/iu
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
function english(message){
 const translated=t(message)
 assert.doesNotMatch(translated,russian,message+' → '+translated)
 assert.equal(t(translated),translated)
 return translated
}

test('English · bundled Russian replay, raw events and displayed captions',()=>{
 // Read the shipped recording as data. Never execute the asset's loader.
 const compressed=source('data/demo.js').split("'")[3]
 const {plan,events}=JSON.parse(gunzipSync(Buffer.from(compressed,'base64')).toString())
 assert.ok(events.length>0&&events.some(e=>russian.test(e.text)))
 assert.ok(events.some(e=>e.kind==='report')&&events.some(e=>e.kind==='contact'))
 const before=JSON.stringify(plan)
 for(const e of events){
  const translated=english(e.text)
  // Preserve unit IDs, signal IDs, post numbers, times and command targets.
  assert.deepEqual(translated.match(/\d+/g),e.text.match(/\d+/g))
  assert.deepEqual(translated.match(/[IVX]+ \/ [A-Z]\d+|\b[TB][1-4]\b/g),
                   e.text.match(/[IVX]+ \/ [A-Z]\d+|\b[TB][1-4]\b/g))
  english(caption(e.text,plan,e.team))
 }
 assert.equal(JSON.stringify(plan),before)
})

test('English · old HQ and current signal sources show the same pattern',()=>{
 const p=setup('FC')
 for(const origin of ['HQ','Штаб']){
  assert.equal(english(caption('T1 · Вперёд · '+origin,p,0)),'Advance · trumpet · Long')
  assert.equal(english(caption('T2 · Натиск · '+origin,p,1)),'Charge · trumpet · Two short')
 }
 assert.equal(english(caption('B1 · Клещи · Знаменосец',p,0)),'Flank · banner · Raise')
})

test('A separator inside a custom call does not become part of the signal source',()=>{
 const p=setup('FC')
 p.calls[0]='Лис · Штаб'
 // Authored text must survive as written. Do not translate the whole caption.
 assert.equal(caption('T1 · Лис · Штаб · Штаб',p,0),'Лис · Штаб · труба · Длинный')
 p.calls[0]='Fox · West'
 assert.equal(english(caption('T1 · Fox · West · HQ',p,0)),'Fox · West · trumpet · Long')
 assert.equal(english(caption('T1 · Fox · West · Пост 2',p,0)),'Fox · West · trumpet · Post 2')
})

test('English · worker errors pass through report with the browser prefix intact',()=>{
 // The worker is shared by both builds. Its diagnostics must enter the UI translator.
 assert.match(source('src/main.ts'),/worker\.onerror\s*=\s*(\w+)\s*=>\s*showError\(report\(\1\.message\)\)/)
 assert.equal(report('Uncaught Error: Для расчёта боя нужны WebGL 2 и EXT_color_buffer_float'),
              'Uncaught Error: Combat requires WebGL 2 with EXT_color_buffer_float.')
 assert.equal(report('Uncaught Error: Потерян контекст расчёта боя'),
              'Uncaught Error: Combat simulation lost its WebGL context.')
})

test('English · army selection, relative dates and live reports',()=>{
 for(const [side,p] of Object.entries(info)){
  for(const s of [battle(side),p.title,p.subtitle,p.note,...p.names])english(s)
 }
 for(const s of [...terms,...conditions,...Object.values(actions)])english(s)
 for(const card of Object.values(cards))english(card.name)
 for(const side of ['Сзади','Прямо','Слева','Справа']){
  for(const type of ['пехота','конница'])english('Дозорный · '+side+' '+type+'!')
 }
 for(const s of [
  'Камень · штаб погиб, нет поддержки · выводит II / N1',
  'Мерный шаг · условие 2 → Сомкнуть щиты',
  'Красный плащ · цель не видна, проверяет фронт и рубеж',
  'Гонец · Долгий шаг · Доложить',
  'Первый копьём · в бою · 26 с назад',
  'Превышен предел 10 000 человек',
  'Цезарь · не хватает '+num(1250)+' очков',
 ])english(s)
 assert.equal(t('Дуб · в бою · 26 с назад'),'Oak · engaged · 26 s ago')
 assert.equal(t('VI / K1 · держим строй · видел в 2 мин 25 с'),
              'VI / K1 · holding formation · last seen at 2 min 25 s')
 assert.equal(t(num(12500)),'12,500')
 assert.equal(t('G-3 · 4.7 m · 0.1 s · 100%'),'G-3 · 4.7 m · 0.1 s · 100%')
})

test('English · debug canvas, graphical presets and engine diagnostics',()=>{
 const modules=readdirSync(new URL('../src/',import.meta.url)).filter(s=>
  /(?:Layer|debug|debugView|graphics|assets|field|gpu|worker|soldiers|history)\.ts$/.test(s))
 for(const file of modules){
  for(const line of source('src/'+file).split('\n')){
   if(!russian.test(line)||line.trim().startsWith('//'))continue
   // Some labels are part of templates rather than quoted strings.
   english(line)
  }
 }
 for(const label of [
  'ПОВТОР    01∶02    2×     /     СВОБОДНАЯ КАМЕРА    ·    АВТО    /    46 м',
  '3    Поединки',
  'Ячейка 4 м  ·  9500 бойцов  ·  6521 близких пар  ·  до 16 соседей',
  'A* 32 м  ·  в пути 4  ·  поле 4 м  II / N1',
  '9910 бойцов  ·  4500 пар в радиусе 3,8 м',
 ])english(label)
})

test('Static English entry, legacy alias and Russian page load their own bundles without redirects',()=>{
 const index=source('index.html')
 assert.equal(index,source('en.html'))
 for(const [html,lang,bundle] of [[index,'en','battle.en.js'],[source('ru.html'),'ru','battle.js']]){
  assert.ok(html.includes('<html lang="'+lang+'">'))
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]),[bundle])
  assert.doesNotMatch(html,/http-equiv=["']refresh/i)
 }
})
