import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const read = f=>fs.readFileSync(f,'utf8');
const images={};
for(const name of fs.readdirSync('assets').filter(n=>n.endsWith('.webp')).sort()){
 images[name.slice(0,-5)]=fs.readFileSync('assets/'+name).toString('base64');
}
const html=read('layout.html').replace('/*STYLE*/',()=>read('style.css'))
 .replace('/*ASSETS*/{}',()=>JSON.stringify(images))
 .replace('/*PROGRAM*/',()=>read('program.js'))
 .replace('/*APP*/',()=>read('app.js'));
fs.mkdirSync('docs',{recursive:true});
fs.writeFileSync('docs/index.html',html.replace('/*HISTORY*/null','null'));
const hash=createHash('sha256').update(html).digest('hex').slice(0,12);
fs.writeFileSync('docs/sw.js',read('worker.js').replace('__VERSION__',hash));
fs.writeFileSync('docs/.nojekyll','');
if(process.argv[2]==='--local'){
 const archive=JSON.stringify(JSON.parse(read('../output/history.json'))).replaceAll('<','\\u003c');
 fs.writeFileSync('../output/Ритм.html',html.replace('/*HISTORY*/null',()=>archive));
}
