import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=['program.js','health.js','app.js'].map(name=>fs.readFileSync(name,'utf8')).join('\n');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const empty={lastSync:null,days:[],workouts:[]};
const fixture={
  lastSync:'2026-03-30T12:00:00+02:00',
  days:[
    {date:'2026-03-15',weight:75.5},
    {date:'2026-03-17',weight:76.25},
    {date:'2026-03-23',steps:8000},
    {date:'2026-03-26',steps:0},
    {date:'2026-03-28',steps:1234},
    {date:'2026-03-29',steps:null,pulse:87},
    {date:'2026-03-30',steps:1043,sleep:422}
  ],
  workouts:[{name:'<img src=x onerror=alert(1)>',minutes:37,start:'2026-03-30T09:00:00+02:00'}]
};
// Fix "today" just after Berlin's daylight-saving change.
class Clock extends Date {
  constructor(...args){super(...(args.length?args:[Clock.now()]))}
  static now(){return Date.parse('2026-03-30T10:00:00Z')}
}

function setup(read){
  const cache=new Map(),elements={};
  function querySelector(id){
    if(id==='#healthView'&&!elements['#root']?.innerHTML?.includes('id="healthView"'))return null;
    return elements[id]??={dataset:{},innerHTML:'',addEventListener(){},setAttribute(){},
      focus(){},getBoundingClientRect:()=>({top:0})}
  }
  const p={read,calls:0,cache,html:()=>querySelector('#healthView').innerHTML};
  p.text=(html=p.html())=>html.replace(/<[^>]*>/g,' ').replace(/[\u00a0\u202f]/g,'').replace(/\s+/g,' ');
  p.detail=()=>querySelector('#hDetail').innerHTML;
  p.select=value=>querySelector('#healthView').onchange({target:{id:'hKey',value}});
  p.span=n=>querySelector('#healthView').onclick({target:{closest:()=>({dataset:{hspan:String(n)}})}});
  const context={
    initial:null,illustrations:{},Date:Clock,navigator:{onLine:true},queueMicrotask,
    setTimeout,clearTimeout,setInterval(){},
    RitmCloud:{requestHealth:async()=>{p.calls++;return p.read()}},
    localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v)},
    window:{addEventListener(){},scrollTo(){}},
    document:{querySelector,querySelectorAll:()=>[],addEventListener(){},documentElement:{classList:{toggle(){}}}}
  };
  const {Health,go}=vm.runInNewContext(source+'\n;({Health,go})',context);
  assert.match(querySelector('#nav').innerHTML,/Здоровье/);
  return Object.assign(p,{Health,go})
}

test('health loads on demand and leaves the persisted diary alone',async()=>{
  const p=setup(()=>fixture),before=new Map(p.cache);
  p.Health.resume();
  await flush();
  assert.equal(p.calls,0);
  p.go(4);
  await flush();
  assert.equal(p.calls,1);
  assert.match(p.html(),/Шаги/);
  assert.deepEqual(p.cache,before);
  p.go(0);p.go(4);
  await flush();
  assert.equal(p.calls,1)
});

test('sign-in, network failures and a valid empty response have different views',async()=>{
  const failures={signin:/data-cloud="panel"/,offline:/сети|интернет/i,server:/не удалось|ошибк/i};
  for(const [code,expected] of Object.entries(failures)){
    const p=setup(()=>{throw Object.assign(new Error('private error detail'),{code})});
    p.go(4);
    await flush();
    assert.match(p.html(),expected);
    assert.doesNotMatch(p.html(),/private error detail/);
    p.read=()=>empty;
    p.Health.resume();
    await flush();
    assert.match(p.text(),/нет данных|пока нет|нет замеров|появятся/i);
    assert.doesNotMatch(p.html(),/data-cloud="panel"/)
  }
});

test('zero is measured, missing and null days are excluded, workout names render safely',async()=>{
  const p=setup(()=>fixture);
  p.go(4);
  await flush();
  assert.match(p.text(),/1043 шага/);
  assert.match(p.text(),/Среднее 759 шагов/); // (0 + 1234 + 1043) / 3
  assert.match(p.text(),/Минимум 0 шагов/);
  assert.match(p.text(),/Максимум 1234 шага/);
  assert.match(p.text(),/Значения по дням 3 из 7/);
  assert.match(p.html(),/role="slider"[^>]+aria-valuemax="3"/);
  assert.match(p.text(),/37 мин/);
  assert.match(p.html(),/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(p.html(),/<img\b|\bNaN\b|\bInfinity\b/i)
});

test('switching metrics preserves gaps and expands the period for old measurements without another read',async()=>{
  const p=setup(()=>fixture);
  p.go(4);
  await flush();
  p.select('weight');
  assert.match(p.text(p.detail()),/76,25 кг/);
  assert.match(p.text(p.detail()),/Значения по дням 2 из 30/);
  // Two isolated points must not become a line through a day with no weight.
  assert.match(p.detail(),/<path d="M[\d. ]+M[\d. ]+" fill="none"/);
  p.span(7);
  assert.match(p.text(p.detail()),/замеров нет/);
  assert.doesNotMatch(p.detail(),/role="slider"/);
  p.select('sleep');
  assert.match(p.text(p.detail()),/7 ч 2 мин/);
  p.select('steps');
  for(const n of [30,90,365]){
    p.span(n);
    assert.ok(p.text(p.detail()).includes('Значения по дням 4 из '+n));
    assert.match(p.text(p.detail()),/Максимум 8000 шагов/)
  }
  assert.equal(p.calls,1)
});

test('sign-out clears the current view and ignores an in-flight reply',async()=>{
  const p=setup(()=>fixture);
  p.go(4);
  await flush();
  assert.match(p.html(),/Шаги/);
  p.Health.clear();
  assert.doesNotMatch(p.html(),/Шаги/);
  assert.match(p.html(),/data-cloud="panel"/);
  let release;
  p.read=()=>new Promise(resolve=>{release=resolve});
  p.Health.resume();
  await flush();
  assert.equal(p.calls,2);
  p.Health.clear();
  release(fixture);
  await flush();
  assert.doesNotMatch(p.html(),/Шаги/);
  assert.match(p.html(),/data-cloud="panel"/)
});
