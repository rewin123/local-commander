// These keys are persisted in plans. Use the same defaults in both languages.
export const defaultCalls=['Вперёд','Натиск','Отбой','Сбор','Клещи','Смена','Стой']
export const fromHQ=(s:string)=>s==='HQ'||s==='Штаб'||s==='Знаменосец'
export const report=(text:string)=>text
export const countOf=(n:number)=>n+' '+(n%10===1&&n!==11?'часть':n%10>=2&&n%10<=4&&(n<12||n>14)?'части':'частей')
export const drillSummary=(heard:number,total:number,acting:number)=>'Получат сигнал '+heard+' из '+total+' частей. По плану выполнят приказ '+acting+'.'
export const decimal=','
