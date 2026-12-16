const RitmCloud=(()=>{
  const liveSite='https://ealipkin.github.io/ritm-gym/';
  const activeSite=!!ritmConfig&&new URL('./',location.href).href===liveSite;
  const labels={local:'На устройстве',login:'Нужен вход',waiting:'Ожидает отправки',loading:'Синхронизация',synced:'Сохранено',offline:'Без сети',network:'Повторю позже',denied:'Нет доступа',invalid:'Нужна проверка',setup:'Проверь подключение',conflict:'Две версии',edit:'Идёт правка',storage:'Ошибка записи'};
  const help={
    local:'Данные пока только в этом браузере.',
    login:'Войди, чтобы синхронизировать дневник.',
    waiting:'Изменения записаны на устройстве. Идёт подготовка к отправке.',
    loading:'Сверяю записи этого устройства с Supabase.',
    offline:'Данные на устройстве. Синхронизация продолжится при подключении к сети с открытой страницей.',
    network:'Сервер не ответил. Локальные записи сохранены. Повторю автоматически.',
    denied:'Этот аккаунт не подтверждён как владелец дневника. Данные не отправлены.',
    invalid:'Не удалось проверить формат записей. Скачай копию из журнала. Локальные записи сохранены.',
    setup:'Не удалось найти таблицы дневника. Проверь настройку Supabase.',
    conflict:'На двух устройствах есть разные версии одной записи. Выбери нужную.',
    edit:'Сохрани или отмени правку занятия. После этого синхронизация продолжится.',
    storage:'Сохранение на устройстве недоступно. Скачай копию через «Журнал».'
  };
  let auth,api,state='local',running=false,timer,attempt=0,generation=0,rerun=false;
  let healthOwner,healthVersion=0;
  let collision=null,refreshWhenIdle=false,signature='',formEmail='';
  const pendingKey='ritm.sync.request';
  const synced=()=>db.cloud?.enabled&&db.cloud.project===ritmConfig?.url;
  const digest=()=>JSON.stringify([db.sessions,db.weights,db.walks,db.archive]);
  const cloudIcon=`<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M7.5 18H6a4.5 4.5 0 0 1-.7-8.94 7 7 0 0 1 13.42-.6A4.9 4.9 0 0 1 18 18h-1.5"/><path d="M12 12v9m-3-6 3-3 3 3"/></svg>`;
  const button=(a,t,c='secondary')=>`<button data-cloud="${a}" class="${c}">${t}</button>`;
  function paint(){
    if(!activeSite)return;
    const when=db.cloud?.last&&new Date(db.cloud.last).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    const caption=state==='synced'?'Синхронизировано · '+when:help[state];
    const top=$('#cloudTop');
    top.hidden=false;top.dataset.state=state;
    top.innerHTML=cloudIcon+`<span>${labels[state]}</span>`;
    top.title=caption;top.setAttribute('aria-label','Дневник · '+caption);
    const panel=$('#cloudJournal');
    if(panel){
      panel.hidden=false;panel.className='card pad';
      panel.innerHTML=`<div class="between"><div><h3>${state==='synced'?'Дневник в облаке':labels[state]}</h3><div class="sub">${caption}</div></div>${button('panel',synced()?'Открыть':'Подключить','tinted')}</div>`
    }
    const s=$('#syncCaption');if(s)s.textContent=caption;
  }
  function status(s){
    state=s;paint();
    if(['local','login','denied'].includes(s)||(healthOwner&&healthOwner!==db.cloud?.owner)){
      healthVersion++;healthOwner=null;
      if(typeof Health!=='undefined')Health.clear?.()
    }
    if(s==='synced'&&healthOwner!==db.cloud.owner){
      healthOwner=db.cloud.owner;
      if(typeof Health!=='undefined')Health.resume?.()
    }
  }
  function schedule(ms=500){
    clearTimeout(timer);
    if(!synced()||!writeOK)return;
    timer=setTimeout(()=>run(),ms)
  }
  function accessError(e){
    if(e?.name==='AuthSessionMissingError'||['login','session_expired','session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(e?.code))return 'login';
    if(['denied','user_banned'].includes(e?.code))return 'denied'
  }
  function fail(e){
    const type=accessError(e)||(['invalid','setup','storage'].includes(e?.code)?e.code:navigator.onLine?'network':'offline');
    status(type);
    if(type==='network')schedule(Math.min(180000,4000*2**Math.min(6,attempt++)))
  }
  function validateData(rows){
    if(!rows||!['sessions','archive','weights','walks'].every(k=>Array.isArray(rows[k])))throw new Error();
    validateBackup({format:'ritm-1',day:0,phase:0,drafts:{},...RitmMerge.snapshot(rows)})
  }
  function planData(row){
    if(!row)return null;
    const p=row.data,targets={};
    if(!p||Array.isArray(p)||typeof p!=='object'||(p.message!=null&&!str(p.message)))throw new RitmSync.SyncError('invalid');
    for(const [id,t] of Object.entries(p.targets||{})){
      if(!Object.hasOwn(exercises,id)||!t||typeof t!=='object')continue;
      if(t.kg!=null&&(!Number.isFinite(t.kg)||!validNumber(t.kg,0,999)))continue;
      if(t.reps!=null&&(typeof t.reps!=='string'||!/^\d{1,3}([–-]\d{1,3})?$/.test(t.reps)))continue;
      if(t.note!=null&&!str(t.note))continue;
      targets[id]={kg:t.kg??null,reps:t.reps||'',note:t.note||''}
    }
    return {revision:row.revision,message:p.message??'',targets}
  }
  function maybeRender(){
    if(document.activeElement?.matches('input,textarea,select')||$('#modal').open||db.edit){
      refreshWhenIdle=true;return
    }
    refreshWhenIdle=false;
    render()
  }
  function guard(g){
    if(g!==generation||!synced())throw new RitmSync.SyncError('cancel');
    if(!writeOK||localStorage.getItem(storageKey)!==lastRaw)throw new RitmSync.SyncError('storage');
    if(db.edit)throw new RitmSync.SyncError('edit')
  }
  async function sessionFor(check,owner,refresh=false){
    check();
    const {data,error}=refresh?await auth.refreshSession():await auth.getSession();
    check();
    // A transient refresh failure also returns a null session. Let fail() retry it.
    if(error)throw error;
    const session=data?.session;
    if(!session?.access_token||!session.user?.id)throw new RitmSync.SyncError('login');
    if(owner&&owner!==session.user.id)throw new RitmSync.SyncError('denied');
    return session
  }
  async function withRetry(session,check,action){
    try{return await action(session)}
    catch(e){
      if(e?.code!=='login')throw e;
      // Another tab or the SDK may already have rotated the token. Retry once.
      let next=await sessionFor(check,session.user.id);
      if(next.access_token===session.access_token)next=await sessionFor(check,session.user.id,true);
      return action(next)
    }
  }
  async function requestHealth(){
    if(!activeSite||!auth||!api)throw new RitmSync.SyncError('unavailable');
    const version=healthVersion,owner=db.cloud?.owner;
    if(!synced()||!owner)throw new RitmSync.SyncError('signin');
    if(!navigator.onLine)throw new RitmSync.SyncError('offline');
    // Diary edits don't invalidate a read. Sign-out, even mid-request, does.
    const check=()=>{
      if(version!==healthVersion||!synced()||db.cloud.owner!==owner)throw new RitmSync.SyncError('login')
    };
    try{
      const session=await sessionFor(check,owner);
      const result=await withRetry(session,check,api.readHealth);
      check();
      return result
    }catch(e){
      if(version!==healthVersion)throw new RitmSync.SyncError('signin');
      const access=accessError(e);
      if(access){status(access);throw new RitmSync.SyncError('signin')}
      throw new RitmSync.SyncError(!navigator.onLine?'offline':e?.code==='setup'?'unavailable':'server')
    }
  }
  async function run(resolve){
    if(!synced())return;
    if(running){rerun=true;return}
    if(collision&&!resolve){status('conflict');return}
    if(!navigator.onLine){status('offline');return}
    clearTimeout(timer);running=true;rerun=false;
    const g=generation;
    try{
      status('loading');
      const check=()=>guard(g);
      const session=await sessionFor(check,db.cloud.owner);
      const result=await withRetry(session,check,current=>RitmSync.exchange({
        remote:api,session:current,getLocal:()=>db,base:db.cloud.base,validate:validateData,guard:check,resolve
      }));
      guard(g);
      if(result.conflicts){
        collision={...result,choices:{}};status('conflict');return
      }
      const plan=planData(result.plan);
      const differs=!RitmMerge.equal(result.data,RitmMerge.snapshot(db))||!RitmMerge.equal(plan,db.cloud.plan);
      const first=!db.sessions.length&&!Object.values(db.drafts).some(changed);
      Object.assign(db,result.data);
      if(first&&db.sessions.length){
        const recent=ordered(db.sessions).find(s=>count(s)>0);
        if(recent){db.day=(recent.day+1)%3;db.phase=recent.phase;updateDay()}
        if(ordered(db.sessions)[0].stop)db.cleared=false
      }
      Object.assign(db.cloud,{base:structuredClone(result.data),owner:session.user.id,revision:result.revision,plan,last:Date.now()});
      if(!save(false))throw new RitmSync.SyncError('storage');
      signature=digest();attempt=0;collision=null;
      status('synced');
      if(differs)maybeRender()
    }catch(e){
      if(g===generation&&e?.code!=='cancel'){
        if(e?.code==='edit')status('edit');else fail(e)
      }
    }finally{
      running=false;
      if(rerun&&synced())schedule(200)
    }
  }
  function onSave(){
    if(!synced()||!writeOK)return;
    const s=digest();
    if(s===signature&&state!=='edit')return;
    signature=s;collision=null;
    if(db.edit){status('edit');return}
    status(navigator.onLine?'waiting':'offline');schedule(300)
  }
  const loginText='Синхронизация включает завершённые тренировки, заметки, оценки самочувствия, архив, вес и ходьбу. Черновики остаются в браузере.';
  const emailField=`<label>Личная почта<input id="syncEmail" type="email" placeholder="name@example.com" autocomplete="email" autocapitalize="off" required></label>`;
  function openPanel(){
    if(!activeSite)return;
    const last=db.cloud?.last?new Date(db.cloud.last).toLocaleString('ru-RU'):'пока нет';
    let body=`<div class="note" id="syncCaption"></div>`;
    if(!synced()||['login','denied'].includes(state)){
      if(synced()&&state==='login')body+=button('refresh','Проверить вход ещё раз','tinted');
      body+=`<p>${loginText}</p>`;
      if(ritmConfig.login==='github')body+=button('github','Войти через GitHub','primary');
      else body+=emailField+button('email',ritmConfig.login==='otp'?'Получить код':'Получить ссылку для входа','primary');
      body+='<div id="authHint" class="muted" role="status">Вход только для владельца дневника.</div>'
    }else{
      body+=`<p class="muted">Последняя синхронизация · ${esc(last)}</p><p>${loginText}</p>`;
      body+=collision?button('compare','Сравнить версии','primary'):button('refresh','Синхронизировать сейчас','primary');
    }
    if(synced())body+=button('pause','Отключить на этом устройстве');
    modal('Синхронизация',body);paint()
  }
  function enable(){
    if(!writeOK)return status('storage');
    if(db.cloud?.project&&db.cloud.project!==ritmConfig.url)return status('denied');
    db.cloud={...db.cloud,project:ritmConfig.url,enabled:true};
    if(!save(false))return status('storage');
    localStorage.removeItem(pendingKey);
    signature=digest();run()
  }
  async function connect(type,el){
    const hint=$('#authHint');
    if(!navigator.onLine){if(hint)hint.textContent='Для входа нужен интернет.';return}
    if(!writeOK){if(hint)hint.textContent='Включи сохранение данных в браузере.';return}
    el.disabled=true;
    try{
      if(type==='email'){
        const email=$('#syncEmail');
        if(!email.reportValidity())return;
        formEmail=email.value.trim()
      }
      if(type!=='verify')localStorage.setItem(pendingKey,String(Date.now()));
      if(type==='github'){
        const {error}=await auth.signInWithOAuth({provider:'github',options:{redirectTo:liveSite}});
        if(error)throw error;
        return
      }
      if(type==='email'){
        const {error}=await auth.signInWithOtp({email:formEmail,options:{emailRedirectTo:liveSite}});
        if(error)throw error;
        if(ritmConfig.login==='otp'){
          modal('Код из письма',`<label>Код для входа<input id="syncCode" autocomplete="one-time-code" inputmode="numeric" maxlength="10"></label>${button('verify','Подтвердить вход','primary')}<div id="authHint" class="muted" role="status"></div>`)
        }else modal('Проверь личную почту','<p id="awaitingLogin">Открой ссылку из письма Supabase в том же браузере, где начал вход. После подтверждения дневник синхронизируется.</p>'+button('done','Понятно','primary'));
        return
      }
      const token=$('#syncCode').value.trim();
      if(!/^\d{6,10}$/.test(token)){hint.textContent='Введи код из письма.';return}
      const {data,error}=await auth.verifyOtp({email:formEmail,token,type:'email'});
      if(error||!data?.session)throw error||Error();
      closeModal();enable()
    }catch(e){
      if(hint)hint.textContent=e?.status===429?'Слишком много попыток. Попробуй позже.':type==='verify'?'Код неверный или устарел.':'Не удалось начать вход. Проверь почту и подключение.'
    }finally{el.disabled=false}
  }
  async function disconnect(){
    generation++;clearTimeout(timer);collision=null;
    if(db.cloud)db.cloud.enabled=false;
    localStorage.removeItem(pendingKey);save(false);status('local');
    closeModal();render();
    try{await auth.signOut({scope:'local'})}catch{}
    notify('Синхронизация выключена. Записи остались на устройстве.')
  }
  function comparison(row,kind){
    if(kind==='weights'||kind==='walks')return fmt(row.date,true)+' · '+show(row.value)+(kind==='weights'?' кг':' мин');
    const details=kind==='archive'?row.items.map(i=>i.name+' · '+i.result):ids(row).filter(id=>done(row,id).length).map(id=>exercises[id][0]+' · '+result(row,id));
    return [fmt(row.date,true)+' · '+labelDay(row.day),lineScores(row),...details,row.cardio&&'Эллипс · '+row.cardio+' мин · '+show(row.distance)+' км',row.note].filter(Boolean).join('\n')
  }
  function compare(){
    const c=collision?.conflicts.find(x=>!collision.choices[x.key]);
    if(!c){
      const choice=collision;collision=null;closeModal();run(choice);return
    }
    modal('Выбери запись',`<p>Изменения совпадающих полей различаются. Независимые правки сохранятся вместе.</p>${['local','remote'].map(side=>`<div class="historyline logtext">${esc(comparison(c[side],c.kind))}</div>${button(side,side==='local'?'Оставить с устройства':'Оставить из облака','tinted')}`).join('')}`)
  }
  function start(){
    if(!activeSite)return;
    const authKey='ritm.auth.'+new URL(ritmConfig.url).hostname;
    // Do not retain a GitHub access token returned by the OAuth provider.
    const storage={
      getItem:k=>localStorage.getItem(k),
      removeItem:k=>localStorage.removeItem(k),
      setItem(k,v){
        if(k===authKey){
          const session=JSON.parse(v);
          delete session.provider_token;delete session.provider_refresh_token;
          v=JSON.stringify(session)
        }
        localStorage.setItem(k,v)
      }
    };
    paintCloud=paint;paint();
    if(!writeOK){status('storage');return}
    const pending=Number(localStorage.getItem(pendingKey));
    const requested=pending>0&&Date.now()-pending<3600000;
    const params=new URL(location.href).searchParams;
    const code=params.get('code');
    const callback=code||params.has('error')||location.hash.startsWith('#error=');
    auth=new RitmAuth.AuthClient({url:ritmConfig.url+'/auth/v1',headers:{apikey:ritmConfig.key},
      flowType:'pkce',detectSessionInUrl:false,autoRefreshToken:true,persistSession:true,
      storageKey:authKey,storage});
    api=RitmSync.transport(ritmConfig);signature=digest();afterLocalSave=onSave;
    auth.onAuthStateChange?.((event,session)=>{
      if(!synced())return;
      if(event==='SIGNED_OUT')status('login');
      else if(session?.user?.id&&db.cloud.owner&&session.user.id!==db.cloud.owner)status('denied')
    });
    document.addEventListener('click',e=>{
      const b=e.target.closest('button[data-cloud]');if(!b)return;
      const a=b.dataset.cloud;
      if(a==='panel')openPanel();
      if(a==='github'||a==='email'||a==='verify')connect(a,b);
      if(a==='done')closeModal();
      if(a==='refresh'){closeModal();run()}
      if(a==='pause')modal('Отключить синхронизацию?',`<p>Данные останутся в Supabase и на этом устройстве. Новые записи будут сохраняться только локально.</p>${button('disconnect','Отключить','primary')}${button('done','Отмена')}`);
      if(a==='disconnect')disconnect();
      if(a==='compare')compare();
      if(a==='local'||a==='remote'){
        const c=collision?.conflicts.find(x=>!collision.choices[x.key]);
        if(c)collision.choices[c.key]=a;
        compare()
      }
    });
    function resume(){
      if(refreshWhenIdle)maybeRender();
      if(synced()&&!collision)schedule(100)
    }
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume()});
    window.addEventListener('pageshow',e=>{if(e.persisted)resume()});
    document.addEventListener('focusout',()=>{if(refreshWhenIdle)setTimeout(maybeRender,200)});
    $('#modal').addEventListener('close',()=>{if(refreshWhenIdle)maybeRender()});
    window.addEventListener('online',resume);
    window.addEventListener('offline',()=>{if(synced())status('offline')});
    window.addEventListener('ritm-reloaded',()=>{
      generation++;collision=null;signature=digest();
      if(!synced())status('local');
      else if(db.cloud.last&&db.cloud.owner&&db.cloud.base&&RitmMerge.equal(db.cloud.base,RitmMerge.snapshot(db)))status('synced');
      else{status('waiting');schedule(900)}
    });
    auth.initialize().then(async init=>{
      if(callback){
        try{
          if(!code||!requested||init.error)throw Error();
          const {data,error}=await auth.exchangeCodeForSession(code);
          if(error||!data?.session)throw Error();
          enable()
        }catch{
          localStorage.removeItem(pendingKey);
          if(synced())run();
          else{status('login');notify('Запроси новую ссылку и открой её в том же браузере.')}
        }finally{historyReplace()}
      }else if(synced())run()
    }).catch(e=>{if(synced())fail(e);else status('login')});
  }
  function historyReplace(){window.history.replaceState(null,'',liveSite)}
  return {start,requestHealth}
})();
