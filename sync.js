// No account tokens, app settings or form drafts are part of the diary payload.
const RitmSync=(()=>{
  class SyncError extends Error {
    constructor(code) { super(code); this.code=code }
  }
  function transport({url,key},fetcher=fetch){
    async function request(session,path,method='GET',payload){
      const abort=new AbortController();
      const timeout=setTimeout(()=>abort.abort(),18000);
      try{
        const res=await fetcher(url+'/rest/v1/'+path,{
          method,signal:abort.signal,cache:'no-store',redirect:'error',credentials:'omit',
          headers:{apikey:key,Authorization:'Bearer '+session.access_token,
            Accept:'application/json','Content-Type':'application/json',Prefer:'return=representation'},
          ...(payload?{body:JSON.stringify(payload)}:{})
        });
        if(!res.ok){
          if(res.status===401)throw new SyncError('login');
          if(res.status===403)throw new SyncError('denied');
          if(res.status===409)throw new SyncError('retry');
          if(res.status===404)throw new SyncError('setup');
          if(res.status>=400&&res.status<500&&res.status!==429)throw new SyncError('invalid');
          throw new SyncError('network')
        }
        return await res.json()
      }finally{clearTimeout(timeout)}
    }
    const uid=session=>encodeURIComponent(session.user.id);
    async function read(session,name){
      const records=await request(session,name+'?select=revision,data,updated_at&user_id=eq.'+uid(session));
      if(!Array.isArray(records)||records.length>1)throw new SyncError('invalid');
      if(!records.length)return null;
      const row=records[0];
      if(!Number.isSafeInteger(row.revision)||row.revision<1||!row.data)throw new SyncError('invalid');
      return row
    }
    return {
      readHealth:session=>request(session,'rpc/one_more_health','POST',{}),
      async get(session){
        if(await request(session,'rpc/ritm_can_sync','POST',{})!==true)throw new SyncError('denied');
        const [diary,plan]=await Promise.all([read(session,'ritm_diary'),read(session,'ritm_plan')]);
        return {diary,plan}
      },
      async write(session,revision,data){
        const body={data,revision:revision+1};
        if(!revision)body.user_id=session.user.id;
        const path=revision?'ritm_diary?user_id=eq.'+uid(session)+'&revision=eq.'+revision:'ritm_diary';
        const rows=await request(session,path,revision?'PATCH':'POST',body);
        if(!Array.isArray(rows)||rows.length!==1||rows[0].revision!==body.revision)throw new SyncError('retry');
        if(!RitmMerge.equal(data,rows[0].data))throw new SyncError('invalid');
        return rows[0]
      }
    }
  }

  // Read before writing even on a new device. A revision mismatch restarts this
  // cycle. Choices apply only to the exact versions shown to the user.
  async function exchange({remote,session,getLocal,base,validate,guard,resolve}){
    for(let n=0;n<4;n++){
      const {diary,plan}=await remote.get(session);
      guard();
      const local=RitmMerge.snapshot(getLocal());
      let data,merged;
      try{
        const existing=diary?.data??RitmMerge.snapshot(null);
        validate(existing);validate(local);
        const choices=resolve?.revision===(diary?.revision??0)&&RitmMerge.equal(resolve.local,local)?resolve.choices:{};
        merged=RitmMerge.merge(base,local,existing,choices);
        data=merged.data;
        validate(data);
      }catch{throw new SyncError('invalid')}
      if(merged.conflicts.length)return {conflicts:merged.conflicts,local,revision:diary?.revision??0};
      guard();
      let saved=diary;
      if(!diary||!RitmMerge.equal(data,diary.data)){
        try{saved=await remote.write(session,diary?.revision??0,data)}
        catch(e){if(e.code==='retry')continue;throw e}
      }
      guard();
      // An edit may have arrived while the request was in flight. Never
      // replace newer local data with a response to an earlier request.
      if(!RitmMerge.equal(local,RitmMerge.snapshot(getLocal()))){
        base=local;resolve=null;continue
      }
      return {data,revision:saved.revision,plan}
    }
    throw new SyncError('retry')
  }
  return {exchange,transport,SyncError}
})();
