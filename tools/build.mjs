import {build} from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import {translator} from '../src/english.ts';
import {simText} from '../src/lexicon-sim.ts';
import {uiText} from '../src/lexicon-ui.ts';

// The simulation runs the same code in both builds. Its serialized events use
// stable strings and are localized by report() only when presented to players.
const worker=await build({entryPoints:['src/worker.ts'],bundle:true,format:'iife',write:false,minify:true});
const translate=translator({...simText,...uiText});
const english={name:'english',setup(build){
 build.onResolve({filter:/^\.\/locale\.ts$/},({importer})=>
  importer.endsWith('english.ts')?undefined:{path:path.resolve('src/english.ts')});
 build.onLoad({filter:/\/src\/\w+\.ts$/},async({path:file})=>{
  const name=path.basename(file);
  if(['english.ts','locale.ts','sim.ts','worker.ts'].includes(name))return;
  const source=await fs.promises.readFile(file,'utf8');
  if(!/[а-яё]/iu.test(source))return;
  const contents=translate(source).replaceAll("'ru-RU'","'en-US'");
  const missing=contents.split('\n').filter(line=>/[а-яё]/iu.test(line));
  if(missing.length)throw Error('Missing translation in '+name+'\n'+missing.join('\n'));
  return {contents,loader:'ts'};
 });
}};
for(const en of [false,true]){
 await build({entryPoints:['src/main.ts'],format:'iife',target:'es2022',bundle:true,
  define:{WORKER_BUILD:JSON.stringify(worker.outputFiles[0].text)},plugins:en?[english]:[],
  outfile:en?'battle.en.js':'battle.js',minify:true});
}
// Keep English as a complete static entry point on file:// and web hosts.
// The old /en.html URL remains usable, including fragment-only replay links.
const page=fs.readFileSync('index.html','utf8');
fs.writeFileSync('en.html',page);
fs.writeFileSync('ru.html',page.replace('lang="en"','lang="ru"')
 .replace('War Council','Военный совет').replace('Battlefield','Поле сражения').replace('battle.en.js','battle.js'));
fs.copyFileSync('node_modules/three/LICENSE','THREE-LICENSE.txt');
