import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
const sandbox={setTimeout,clearTimeout,AbortController};
const {exchange,transport,SyncError}=vm.runInNewContext(read('merge.js')+'\n'+read('sync.js')+'\nRitmSync',sandbox);
const empty=()=>({sessions:[],archive:[],weights:[],walks:[]});
const session={user:{id:'test-user'},access_token:'test-session'};
const data=(value,date='2024-01-02')=>({...empty(),weights:[{date,value}]});
const row=(data,revision=1)=>({data,revision});
const options=(local,remote)=>({remote,session,getLocal:()=>local,validate:d=>assert.equal(Object.keys(d).length,4),guard:()=>{}});
function fake(initial=null){
  return {
    entry:initial,reads:0,writes:0,
    async get(){this.reads++;return {diary:structuredClone(this.entry),plan:null}},
    async write(s,r,d){this.writes++;assert.equal(r,this.entry?.revision??0);return this.entry=row(d,r+1)}
  }
}
test('first upload keeps drafts, auth and unrelated local fields off the server',async()=>{
  const api=fake(),local={...data(77),drafts:{0:{note:'not uploaded'}},extras:'skip',cloud:{enabled:true}};
  const r=await exchange(options(local,api));
  assert.equal(r.revision,1);assert.equal(r.data.weights[0].value,77);
  assert.deepEqual(Object.keys(api.entry.data).sort(),Object.keys(empty()).sort());
  await exchange({...options(local,api),base:r.data});
  assert.equal(api.writes,1)
});
test('new device reads an existing remote record without overwriting it',async()=>{
  const api=fake(row(data(72)));
  const r=await exchange(options(empty(),api));
  assert.equal(r.data.weights[0].value,72);assert.equal(api.writes,0)
});
test('an offline edit on another device is merged, revision conflict retries',async()=>{
  const api=fake(),write=api.write;
  api.write=async function(...args){
    if(!this.entry){this.entry=row(data(65,'2024-01-01'));throw new SyncError('retry')}
    return write.apply(this,args)
  };
  const r=await exchange(options(data(66),api));
  assert.equal(r.revision,2);assert.equal(r.data.weights.length,2)
});
test('competing weights wait for an explicit choice, stale choice ignored',async()=>{
  const api=fake(row(data(71),2)),local=data(72),args={...options(local,api),base:data(70)};
  const conflict=await exchange(args);
  assert.equal(conflict.conflicts.length,1);assert.equal(api.writes,0);
  const resolve={...conflict,choices:{[conflict.conflicts[0].key]:'local'}};
  api.entry=row(data(73),3);
  assert.equal((await exchange({...args,resolve})).conflicts.length,1);assert.equal(api.writes,0);
  const choice=await exchange({...args,resolve:{...resolve,revision:3}});
  assert.equal(choice.data.weights[0].value,72);assert.equal(choice.revision,4)
});
test('offline failure keeps the original; changes during upload are not lost',async()=>{
  const api=fake(),write=api.write,local=data(69);
  api.write=async()=>{throw Error('offline')};
  await assert.rejects(exchange(options(local,api)),/offline/);
  assert.equal(local.weights[0].value,69);
  api.write=async function(...args){
    local.weights[0].value=70;return write.apply(this,args)
  };
  const r=await exchange(options(local,api));
  assert.equal(r.data.weights[0].value,70);assert.equal(api.writes,2)
});
test('no upload on invalid data or disconnected account',async()=>{
  const api=fake(row(empty()));
  await assert.rejects(exchange({...options(data(60),api),validate(){throw Error()}}),/invalid/);
  await assert.rejects(exchange({...options(data(60),api),guard(){throw new SyncError('cancel')}}),/cancel/);
  assert.equal(api.writes,0)
});
test('owner RPC must confirm before fetching any personal data',async()=>{
  const calls=[];
  const remote=transport({url:'https://mock.invalid',key:'test'},async(url,params)=>{
    calls.push(url);assert.equal(params.headers.Authorization,'Bearer test-session');
    return {ok:true,json:async()=>false}
  });
  await assert.rejects(exchange(options(data(60),remote)),/denied/);
  assert.equal(calls.length,1);assert.ok(calls[0].endsWith('/rpc/ritm_can_sync'))
});
test('updates use the exact previous revision and existing id only',async()=>{
  const remote=transport({url:'https://mock.invalid',key:'test'},async(url,p)=>{
    assert.match(url,/user_id=eq.test-user&revision=eq.4$/);
    assert.equal(p.method,'PATCH');assert.deepEqual(JSON.parse(p.body),row(data(76),5));
    return {ok:true,json:async()=>[]}
  });
  await assert.rejects(remote.write(session,4,data(76)),/retry/)
});
test('offline app and deployable HTML have an intact script and CSP',()=>{
  const html=read('docs/index.html');
  const js=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash=createHash('sha256').update(js.replace(/\r\n?/g,'\n')).digest('base64');
  assert.ok(html.includes('sha256-'+hash));new vm.Script(js);
  assert.ok(!html.includes('sb_secret_'));assert.ok(!html.includes('service_role_key'));
  assert.ok(html.includes('const initial=null;'));
});
test('all workout cards open by default for all days and both volumes',()=>{
  const app=read('app.js');
  const parts=[read('program.js'),app.slice(0,app.indexOf('const blank=')),
    app.slice(app.indexOf('const btn='),app.indexOf('const emergency=')),
    app.slice(app.indexOf('function exerciseCard'),app.indexOf('function planRules'))];
  const render=vm.runInNewContext(parts.join('\n')+'\nconst db={sessions:[],archive:[],phase:0},illustrations={};(day,quick)=>exerciseList({...newDraft(day),quick},true)');
  for(const d of [0,1,2])for(const quick of [true,false]){
    const html=render(d,quick),n=quick?4:6;
    assert.equal(html.match(/<details class="card exercise"[^>]+ open>/g).length,n);
    assert.equal(html.match(/data-cell=/g).length,6*n)
  }
});
test('warm-up and cool-down checkboxes are visible only in the workout form',()=>{
  const app=read('app.js');
  const src=[read('program.js'),app.slice(0,app.indexOf('const blank=')),
    app.slice(app.indexOf('const btn='),app.indexOf('const emergency=')),
    app.slice(app.indexOf('function routine('),app.indexOf('function hero('))].join('\n');
  const render=vm.runInNewContext(src+'\nconst illustrations={};(active)=>[routine("prep","a","b",prep,active,{checks:{}}),routine("ending","a","b",ending,active,{checks:{}})]');
  for(const [i,html] of render(true).entries()){
    assert.match(html,/^<details [^>]+ open>/);
    assert.equal(html.match(/data-move=/g).length,[5,4][i])
  }
  for(const html of render(false))assert.doesNotMatch(html,/ open>|data-move=/)
});

test('an owner can sign in, save, reconnect offline and restore the plan on a second device',async()=>{
  let stored=null,writes=0;
  const project='https://unit-test.invalid';
  const site='https://ealipkin.github.io/ritm-gym/';
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  async function server(url,request){
    assert.ok(url.startsWith(project+'/rest/v1/'));
    assert.equal(request.headers.Authorization,'Bearer test-session');
    const reply=body=>({ok:true,json:async()=>structuredClone(body)});
    if(url.endsWith('/rpc/ritm_can_sync'))return reply(true);
    if(url.includes('/ritm_plan?'))return reply([row({targets:{pull:{kg:24,reps:'8–10'}}})]);
    if(request.method==='GET')return reply(stored?[stored]:[]);
    const next=JSON.parse(request.body);
    assert.equal(next.revision,(stored?.revision??0)+1);
    writes++;stored=next;return reply([stored])
  }
  async function device(){
    const cache=new Map([['ritm.sync.request',String(Date.now())]]);
    const events={},ui={},timers=[];
    const el=key=>ui[key]??={dataset:{},setAttribute(){},addEventListener(){},open:false};
    const context=vm.createContext({
      URL,AbortController,structuredClone,fetch:server,queueMicrotask,
      setTimeout:(f,n)=>{if(n<10000)timers.push(f)},clearTimeout(){},setInterval(){},
      navigator:{onLine:true},location:{href:site+'?code=test',hash:''},
      localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
      document:{querySelector:el,querySelectorAll:()=>[],addEventListener(){},documentElement:{classList:{toggle(){}}}},
      window:{history:{replaceState(){}},addEventListener:(k,fn)=>events[k]=fn},
      ritmConfig:{url:project,key:'fake'},initial:null,illustrations:{},
      RitmAuth:{AuthClient:class {
        async initialize(){return {error:null}}
        async exchangeCodeForSession(code){assert.equal(code,'test');return this.getSession()}
        async getSession(){return {data:{session}}}
      }}
    });
    const run=source=>vm.runInContext(source,context);
    run(['program.js','merge.js','sync.js','app.js','cloud.js'].map(read).join('\n')+'\nRitmCloud.start();');
    await flush();
    assert.equal(el('#cloudTop').dataset.state,'synced');
    return {run,events,ui,timers}
  }
  const first=await device();
  assert.equal(first.run('coachTarget("pull").kg'),24);
  first.run('draft().note="draft";save()');await flush();
  assert.equal(first.timers.length,0);
  assert.equal(writes,1);
  first.run('navigator.onLine=false;db.weights.push({date:"2025-01-03",value:77});save()');await flush();
  assert.equal(first.ui['#cloudTop'].dataset.state,'offline');assert.equal(writes,1);
  first.run('navigator.onLine=true');first.events.online();
  await first.timers.pop()();await flush();
  assert.equal(writes,2);
  assert.equal(first.ui['#cloudTop'].dataset.state,'synced');
  const second=await device();
  assert.equal(second.run('db.weights[0].value'),77);
  assert.equal(second.run('draft().note'),'');assert.equal(writes,2)
});

// A returning device with a pending weight. Only the browser, Auth and HTTP are fakes.
async function returningDevice({query='',linkAgeMin,firstError,missing=false,reject='',rotated=false,owner=session.user.id}={}){
  const project='https://unit-test.invalid',site='https://ealipkin.github.io/ritm-gym/';
  const local={...data(77),format:'ritm-1',day:0,phase:0,drafts:{},cloud:{enabled:true,project,owner:session.user.id}};
  const cache=new Map([['ritm.gym.v1',JSON.stringify(local)]]),timers=new Set(),events={},ui={};
  if(linkAgeMin!=null)cache.set('ritm.sync.request',String(Date.now()-linkAgeMin*60000));
  const el=k=>ui[k]??={dataset:{},setAttribute(){},addEventListener(){}};
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const phone={writes:[],checks:0,refreshes:0,exchanges:0,state:()=>el('#cloudTop').dataset.state,
    async tick(){for(const f of [...timers])if(timers.delete(f))f();await flush()},
    async restore(){events.pageshow?.({persisted:true});await flush();await this.tick()}
  };
  let current=missing?null:session,stored=null;
  class AuthClient {
    async initialize(){return {error:null}}
    async exchangeCodeForSession(){phone.exchanges++;return {error:Error('used code')}}
    async getSession(){
      if(firstError){const error=firstError;firstError=null;return {data:{session:null},error}}
      return {data:{session:current},error:null}
    }
    async refreshSession(){
      phone.refreshes++;current={user:{id:owner},access_token:'renewed'};
      return {data:{session:current},error:null}
    }
  }
  async function server(url,request){
    const reply=body=>({ok:true,json:async()=>structuredClone(body)});
    if(url.endsWith('/rpc/ritm_can_sync')){
      if(++phone.checks>4)throw Error('repeated auth loop');
      if(reject==='always'||reject==='old'&&request.headers.Authorization!=='Bearer renewed'){
        if(rotated)current={user:{id:owner},access_token:'renewed'};
        return {ok:false,status:401}
      }
      return reply(true)
    }
    if(request.method==='GET')return reply(stored&&url.includes('/ritm_diary?')?[stored]:[]);
    stored=JSON.parse(request.body);phone.writes.push(stored.data);return reply([stored])
  }
  vm.runInNewContext(['program.js','merge.js','sync.js','app.js','cloud.js'].map(read).join('\n')+'\nRitmCloud.start();',{
    URL,AbortController,structuredClone,fetch:server,queueMicrotask,initial:null,illustrations:{},
    setTimeout:f=>{timers.add(f);return f},clearTimeout:f=>timers.delete(f),setInterval(){},
    navigator:{onLine:true},location:new URL(site+query),ritmConfig:{url:project,key:'fake'},RitmAuth:{AuthClient},
    localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
    document:{querySelector:el,querySelectorAll:()=>[],addEventListener(){},documentElement:{classList:{toggle(){}}}},
    window:{history:{replaceState(){}},addEventListener:(k,fn)=>events[k]=fn}
  });
  await flush();return phone
}
test('a temporary session lookup failure retries without a login and uploads the pending weight',async()=>{
  const phone=await returningDevice({firstError:{name:'AuthRetryableFetchError',status:0}});
  assert.equal(phone.state(),'network');assert.equal(phone.checks,0);
  await phone.tick();
  assert.equal(phone.state(),'synced');assert.deepEqual(phone.writes,[data(77)])
});
test('a genuinely missing session requires login without contacting the diary',async()=>{
  for(const options of [{missing:true},{firstError:{code:'refresh_token_not_found'}},{firstError:{name:'AuthSessionMissingError'}}]){
    const phone=await returningDevice(options);
    await phone.tick();
    assert.equal(phone.state(),'login');assert.equal(phone.checks,0)
  }
});
test('a stale or rejected sign-in link does not replace a working session',async()=>{
  for(const [query,linkAgeMin,exchanges] of [
    ['?code=already-used',undefined,0],['?code=old',75,0],
    ['#error=access_denied&error_code=otp_expired',3,0],['?code=rejected',2,1]
  ]){
    const phone=await returningDevice({query,linkAgeMin});
    assert.equal(phone.exchanges,exchanges);assert.equal(phone.state(),'synced')
  }
});
test('an expired sign-in link cannot restore a session that is actually gone',async()=>{
  const phone=await returningDevice({query:'?code=old',linkAgeMin:75,missing:true});
  assert.equal(phone.exchanges,0);assert.equal(phone.state(),'login');assert.equal(phone.checks,0)
});
test('restoring a frozen page rechecks the server without a duplicate write',async()=>{
  const phone=await returningDevice(),before=phone.checks;
  await phone.restore();
  assert.ok(phone.checks>before);assert.equal(phone.state(),'synced');assert.equal(phone.writes.length,1)
});
test('a 401 refreshes once, then retries with the new token only for the same owner',async()=>{
  const phone=await returningDevice({reject:'old'});
  assert.equal(phone.refreshes,1);assert.equal(phone.state(),'synced');assert.deepEqual(phone.writes,[data(77)]);
  const other=await returningDevice({reject:'old',owner:'someone-else'});
  assert.equal(other.state(),'denied');assert.equal(other.checks,1);assert.equal(other.writes.length,0)
});
test('a second 401 stops the refresh loop',async()=>{
  const phone=await returningDevice({reject:'always'});
  await phone.tick();
  assert.equal(phone.state(),'login');assert.equal(phone.refreshes,1);assert.equal(phone.checks,2);assert.equal(phone.writes.length,0)
});
test('a session already renewed by another tab is reused without a second refresh',async()=>{
  const phone=await returningDevice({reject:'old',rotated:true});
  assert.equal(phone.refreshes,0);assert.equal(phone.state(),'synced');assert.deepEqual(phone.writes,[data(77)])
});
