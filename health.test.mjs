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
    return elements[id]??={dataset:{},innerHTML:'',style:{setProperty(){}},addEventListener(){},setAttribute(){},
      focus(){},getBoundingClientRect:()=>({top:0})}
  }
  const p={read,calls:0,cache,html:()=>querySelector('#healthView').innerHTML};
  p.el=querySelector;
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

test('journal is reachable from Progress without occupying a navigation tab',()=>{
  const p=setup(()=>empty);
  assert.doesNotMatch(p.el('#nav').innerHTML,/Журнал/);
  p.go(3);
  assert.match(p.el('#root').innerHTML,/data-go="2".*Журнал/);
  p.go(2);
  assert.match(p.el('#root').innerHTML,/data-go="3".*Прогресс/);
  assert.match(p.el('#nav').innerHTML,/data-go="3"[^>]+aria-current="page"/);
  assert.match(p.el('#root').innerHTML,/Копия данных/);
});

test('archive shows measured days by month and totals workouts without filling gaps',async()=>{
  const p=setup(()=>({...empty,days:[
    {date:'2017-12-01',steps:1200,recovery:11,workoutCount:2},
    {date:'2017-12-31',steps:0,recovery:13,workoutCount:1},
    {date:'2026-03-29',steps:8300,workoutCount:1},
    {date:'2026-03-30',steps:8700},
    {date:'2026-03-31',steps:8900}
  ]}));
  p.go(4);await flush();
  p.span(365);
  assert.match(p.text(p.detail()),/2 из 365/);
  p.span('all');
  assert.match(p.text(p.detail()),/8500 шагов/);
  assert.match(p.text(p.detail()),/2 из 100 с данными/);
  const el=p.el('#healthView');
  el.onchange({target:{id:'hMonth',value:'0'}});
  assert.match(p.text(p.el('#hReading').innerHTML),/600 шагов/);
  assert.match(p.text(p.el('#hDays').innerHTML),/1200 шагов/);
  assert.match(p.text(p.el('#hDays').innerHTML),/0 шагов/);
  p.select('workoutCount');
  assert.match(p.text(p.detail()),/Максимум 3 шт/);
  p.span(7);p.select('recovery');
  assert.match(p.text(p.detail()),/12 уд\/мин/);
  assert.match(p.detail(),/data-hspan="all" aria-pressed="true"/);
  assert.equal(p.calls,1);
});

test('long workout histories render a page at a time and support filtering by year',async()=>{
  const old={start:'2020-03-30T09:00:00+02:00',name:'Swimming',minutes:37};
  const p=setup(()=>({...fixture,workouts:[...fixture.workouts,...Array(1250).fill(old)]}));
  p.go(4);await flush();
  assert.equal(p.html().match(/<article>/g).length,10);
  assert.match(p.html(),/2020<\/option>/);
  p.el('#healthView').onchange({target:{id:'hYear',value:'2020'}});
  const list=p.el('.h-work').outerHTML;
  assert.equal(list.match(/<article>/g).length,10);
  assert.match(list,/1 из 125/);
  assert.doesNotMatch(list,/onerror/);
});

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
