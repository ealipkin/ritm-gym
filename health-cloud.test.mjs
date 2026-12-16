import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=['program.js','merge.js','sync.js','app.js','cloud.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n');
const site='https://ealipkin.github.io/ritm-gym/',project='https://example.invalid';
const payload={days:[{date:'2025-01-02',steps:1234}]};
const reply=body=>({ok:true,json:async()=>structuredClone(body)});
const flush=()=>new Promise(resolve=>setImmediate(resolve));

async function device(href=site){
  const diary={sessions:[],archive:[],weights:[],walks:[]};
  const db={...diary,format:'ritm-1',day:0,phase:0,drafts:{},cloud:{enabled:true,project,owner:'owner',plan:null}};
  const cache=new Map([['ritm.gym.v1',JSON.stringify(db)]]),elements={},events={};
  const el=k=>elements[k]??={dataset:{},setAttribute(){},addEventListener(){},close(){}};
  const p={session:{user:{id:'owner'},access_token:'first'},navigator:{onLine:true},cache,
    calls:[],response:()=>reply(payload),clears:0,resumes:0,refreshes:0,
    click:cloud=>events.click({target:{closest:()=>({dataset:{cloud}})}})};
  class AuthClient {
    async initialize(){return {}}
    onAuthStateChange(fn){p.event=fn}
    async getSession(){return {data:{session:p.session}}}
    async refreshSession(){p.refreshes++;p.session={user:{id:'owner'},access_token:'new'};return this.getSession()}
    async signOut(){p.session=null;p.event('SIGNED_OUT')}
  }
  async function fetch(url,options){
    if(url.endsWith('/rpc/ritm_can_sync'))return reply(true);
    if(url.includes('/ritm_diary?'))return reply([{data:diary,revision:1}]);
    if(url.includes('/ritm_plan?'))return reply([]);
    p.calls.push({url,...options});
    return p.response()
  }
  p.read=vm.runInNewContext(source+'\nRitmCloud.start();RitmCloud.requestHealth',{
    URL,AbortController,structuredClone,fetch,queueMicrotask,initial:null,illustrations:{},
    setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout,setInterval(){},navigator:p.navigator,location:new URL(href),
    ritmConfig:{url:project,key:'fake'},RitmAuth:{AuthClient},
    Health:{clear(){p.clears++},resume(){p.resumes++}},
    localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
    document:{querySelector:el,querySelectorAll:()=>[],addEventListener:(k,fn)=>events[k]=fn,documentElement:{classList:{toggle(){}}}},
    window:{addEventListener(){}}
  });
  await flush();
  return p
}

test('health is requested only on demand with the owner token and never persisted',async()=>{
  const p=await device(),before=new Map(p.cache);
  assert.equal(p.resumes,1);assert.equal(p.calls.length,0);
  assert.deepEqual(await p.read(),payload);
  assert.equal(p.calls.length,1);
  const [req]=p.calls;
  assert.equal(req.url,project+'/rest/v1/rpc/one_more_health');
  assert.equal(req.method,'POST');assert.equal(req.body,'{}');
  assert.equal(req.headers.Authorization,'Bearer first');
  assert.equal(req.cache,'no-store');assert.equal(req.redirect,'error');
  assert.ok(req.signal instanceof AbortSignal);
  assert.deepEqual(p.cache,before);
  p.click('refresh');await flush();
  assert.equal(p.resumes,1);assert.equal(p.clears,0);assert.equal(p.calls.length,1)
});

test('an expired token is refreshed once and only for the same owner',async()=>{
  const p=await device();
  p.response=()=>p.calls.length===1?{status:401}:reply(payload);
  assert.deepEqual(await p.read(),payload);
  assert.equal(p.refreshes,1);assert.equal(p.calls[1].headers.Authorization,'Bearer new');
  p.response=()=>({status:401});
  await assert.rejects(p.read(),{code:'signin'});
  assert.equal(p.refreshes,2);assert.equal(p.calls.length,4);assert.equal(p.clears,1);
  p.click('refresh');await flush();
  assert.equal(p.resumes,2);
  p.session={user:{id:'other'},access_token:'other'};
  await assert.rejects(p.read(),{code:'signin'});
  assert.equal(p.calls.length,4);assert.equal(p.clears,2)
});

test('a late response cannot restore health after sign-out, account change or disconnect',async()=>{
  for(const stop of [p=>p.event('SIGNED_OUT'),p=>p.event('SIGNED_IN',{user:{id:'other'}}),p=>p.click('disconnect')]){
    const p=await device();
    p.response=()=>{stop(p);return reply(payload)};
    await assert.rejects(p.read(),{code:'signin'});
    assert.equal(p.clears,1)
  }
});

test('offline file, offline device and server errors are distinct from loss of access',async()=>{
  const local=await device('file:///offline.html');
  await assert.rejects(local.read(),{code:'unavailable'});
  const p=await device();
  p.navigator.onLine=false;
  await assert.rejects(p.read(),{code:'offline'});assert.equal(p.calls.length,0);
  p.navigator.onLine=true;
  p.response=()=>({status:500});
  await assert.rejects(p.read(),{code:'server'});assert.equal(p.clears,0);
  p.response=()=>({status:403});
  await assert.rejects(p.read(),{code:'signin'});assert.equal(p.clears,1)
});
