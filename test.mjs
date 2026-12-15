import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=f=>fs.readFileSync(f,'utf8');
const page=read('docs/index.html');
assert.ok(page.includes('const initial=null;'));
assert.ok(page.includes('<title>ONE MORE · Тренировки</title>'));
assert.ok(page.includes(read('assets/plus-one.svg').trim()+'ONE MORE</button>'));
assert.ok(page.includes('rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png"'));
assert.deepEqual(fs.readFileSync('docs/apple-touch-icon.png'),fs.readFileSync('assets/apple-touch-icon.png'));
assert.ok(!/Ритм|@@(?:TOUCH_)?ICON@@/.test(page));
assert.ok(page.includes("a.download='one-more-'"));
assert.ok(page.includes("const storageKey='ritm.gym.v1'"));
assert.ok(!page.includes('ritm-archive-1","sessions"'));
new vm.Script(page.match(/<script>([\s\S]+?)<\/script>/)[1]);
const ctx=vm.createContext({assert});
const source=read('app.js');
const core=source.slice(source.indexOf('const dateKey'),source.indexOf('const blank'))+
 source.slice(source.indexOf('const newDraft'),source.indexOf('function previous'))+
 source.slice(source.indexOf('function validNumber'),source.indexOf('function commitSet'))+
 source.slice(source.indexOf('const str=x'),source.indexOf("$('#importer').addEventListener"));
vm.runInContext(read('program.js')+'\nconst db={phase:0,sessions:[]};\n'+core,ctx);
vm.runInContext(`
for(let day=0;day<3;day++){
 const d=newDraft(day);
 for(const phase of [0,1,2]){
  d.phase=phase;
  assert.equal(goal(d),[12,14,16][phase]);
  d.quick=true;assert.equal(goal(d),8);d.quick=false;
 }
 for(const id of ids(d)){
  assert.ok(exercises[id]);
  d.sets[id]=[{done:true,w:exercises[id][8]==='кор'?'':'12,5',r:'10',rir:'3'}];
 }
 assert.equal(count(d),6);
 validateSession(d,true);
 d.id='sample-'+day;
 db.sessions.push(d);
}
assert.equal(side('bird'),true);assert.equal(side('lunge'),true);assert.equal(side('legs'),false);
assert.ok(validRow({w:'',r:'8',rir:''},'dead'));
assert.ok(!validRow({w:'',r:'8',rir:''},'legs'));
assert.ok(!validRow({w:'x',r:'8',rir:''},'legs'));
assert.ok(!validRow({w:'25',r:'-2',rir:'2'},'press'));
assert.ok(!validRow({w:'25',r:'10',rir:'12'},'press'));
const copy={...db,format:'ritm-1',archive:[],day:0,walks:[],weights:[{date:'2026-01-02',value:79.3}],drafts:{0:newDraft(0)}};
assert.equal(validateBackup(JSON.parse(JSON.stringify(copy))).sessions.length,3);
assert.throws(()=>validateBackup({...copy,sessions:[{id:'bad'}]}));
assert.equal(mergeRecords(copy.sessions,copy.sessions,(a,b)=>a.id===b.id).length,3);
assert.equal(mergeRecords([],[1,1,2],(a,b)=>a===b).length,2);
assert.equal(shift(-1,'2026-01-01'),'2025-12-31');
`,ctx);
if(process.argv[2]==='--local'){
 ctx.past=JSON.parse(read('../output/history.json'));
 vm.runInContext("assert.equal(validateBackup(past).archive.length,4);assert.equal(validateBackup(past).weights.length,1)",ctx);
 for(const s of ctx.past.sessions)assert.ok(!page.includes(s.note));
}
console.log('OK: 3 days, 3 phases, short workouts, set validation, JSON restore, duplicate handling, production page.');
