import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {buildSync} from 'esbuild';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const read = f=>fs.readFileSync(f,'utf8');
const logo=read('assets/plus-one.svg').trim();
const touchIcon=fs.readFileSync('assets/apple-touch-icon.png');
const images={};
for(const name of fs.readdirSync('assets').filter(n=>n.endsWith('.webp')).sort()){
 images[name.slice(0,-5)]=fs.readFileSync('assets/'+name).toString('base64');
}
const {url,key,login}=JSON.parse(read('supabase.public.json'));
const enabled=!!(url||key);
if(enabled){
  if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url))throw Error('Use a project URL without a path.');
  if(!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key))throw Error('Only a publishable key is allowed.');
  if(!['email','github','otp'].includes(login))throw Error('Unknown sign-in method.');
}
const sdk=buildSync({
  stdin:{contents:"export {AuthClient} from '@supabase/auth-js'",resolveDir:process.cwd()},
  bundle:true,platform:'browser',format:'iife',globalName:'RitmAuth',minify:true,write:false,
  target:'es2021',supported:{'template-literal':false},define:{'process.env.NODE_ENV':'"production"'}
}).outputFiles[0].text;
const licenses=['@supabase/auth-js/LICENSE','tslib/LICENSE.txt'].map(x=>read('node_modules/'+x)).join('\n').replace(/\r\n?/g,'\n');
function renderPage(config,archive){
  const script=[config?'/*\n'+licenses+'\n*/\n'+sdk:'','const ritmConfig='+JSON.stringify(config)+';',
    read('merge.js'),read('sync.js'),read('health.js'),read('app.js'),read('cloud.js'),'RitmCloud.start();'].join('\n');
  const html=read('layout.html').replace('/*STYLE*/',()=>['style.css','cloud.css','health.css'].map(read).join('\n'))
    .replace('<!--LOGO-->',()=>logo)
    .replace('@@ICON@@',()=>encodeURIComponent(logo))
    .replace('@@TOUCH_ICON@@',()=>config?'apple-touch-icon.png':'data:image/png;base64,'+touchIcon.toString('base64'))
    .replace('/*ASSETS*/{}',()=>JSON.stringify(images))
    .replace('/*HISTORY*/null',()=>JSON.stringify(archive).replaceAll('<','\\u003c'))
    .replace('/*PROGRAM*/',()=>read('program.js'))
    .replace('/*APP*/',()=>script.replace(/<\/script/gi,'<\\/script'));
  const hash=createHash('sha256').update(html.match(/<script>([\s\S]+?)<\/script>/)[1].replace(/\r\n?/g,'\n')).digest('base64');
  const policy=`default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:${config?" 'self'":''}; worker-src 'self'; connect-src ${config?config.url:"'none'"}; base-uri 'none'; form-action 'none'`;
  return html.replace('<!--CSP-->',()=>`<meta http-equiv="Content-Security-Policy" content="${policy}">`)
}
fs.mkdirSync('docs',{recursive:true});
const html=renderPage(enabled?{url,key,login}:null,null);
fs.writeFileSync('docs/index.html',html);
fs.writeFileSync('docs/apple-touch-icon.png',touchIcon);
const hash=createHash('sha256').update(html).digest('hex').slice(0,12);
fs.writeFileSync('docs/sw.js',read('worker.js').replace('__VERSION__',hash));
fs.writeFileSync('docs/.nojekyll','');
if(process.argv[2]==='--local'){
  const archive=JSON.parse(read('../output/history.json'));
  fs.writeFileSync('../output/ONE MORE.html',renderPage(null,archive),{mode:0o600});
}
