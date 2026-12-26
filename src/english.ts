import {simText} from './lexicon-sim.ts'

// Match whole words, longest phrase first. Used on the worker's reports and
// on older recordings. Signal names written by players bypass this lookup.
export function translator(lexicon:Record<string,string>){
 const keys=Object.keys(lexicon).sort((a,b)=>b.length-a.length)
 const phrases=keys.map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')
 const expression=new RegExp('(?<![а-яА-ЯёЁ])(?:'+phrases+')(?![а-яА-ЯёЁ])','gu')
 return (value:string)=>value.replace(expression,key=>lexicon[key]).replaceAll('«','“').replaceAll('»','”').replace(/(\d)[\u00a0\u202f](?=\d{3}\b)/g,'$1,')
}
export const t=translator(simText)

export {defaultCalls,fromHQ} from './locale.ts'
export const report=t
export const countOf=(n:number)=>n+(n===1?' unit':' units')
export const drillSummary=(heard:number,total:number,acting:number)=>heard+' of '+countOf(total)+' will receive the signal. '+acting+' will act on it.'
export const decimal='.'
