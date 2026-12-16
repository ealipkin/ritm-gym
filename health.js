// Daily aggregates only. The signed-in reader is the sole source of this view.
const Health=(()=>{
  const groups=['Активность','Сердце','Сон','Тело','Дыхание','Тренировки'];
  const symbols=['steps','heart','moon','scale','air','gym'];
  const paths={
    steps:'M8 4C5 4 4 9 5 12l5-1C11 8 10 4 8 4ZM6 15l4-1v1a2 2 0 0 1-4 0M16 8c3 0 4 5 3 8l-5-1c-1-3 0-7 2-7ZM18 19l-4-1v1a2 2 0 0 0 4 0',
    scale:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM7 8q5-4 10 0M12 12l2-4',
    air:'M2 9h10a3 3 0 1 0-3-3M4 13h15a3 3 0 1 1-3 3M2 17h6a2 2 0 1 1-2 2',
    refresh:'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 15 3M4 13a8 8 0 0 0 15 3'
  };
  const pict=k=>paths[k]?`<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`:icon(k);
  // Group, name, unit, decimal places. Activity and durations use daily bars.
  const metrics={
    steps:[0,'Шаги','шагов'],distance:[0,'Ходьба и бег','км',2],active:[0,'Активная энергия','ккал'],
    basal:[0,'Энергия покоя','ккал'],exercise:[0,'Упражнения','мин'],stand:[0,'Время стоя','мин'],floors:[0,'Подъём по лестнице','этаж.'],
    pulse:[1,'Средний пульс','уд/мин'],resting:[1,'Пульс в покое','уд/мин'],hrv:[1,'Вариабельность пульса','мс',1],
    walking:[1,'Пульс при ходьбе','уд/мин'],pulseMin:[1,'Минимальный пульс','уд/мин'],pulseMax:[1,'Максимальный пульс','уд/мин'],
    recovery:[1,'Восстановление пульса','уд/мин'],
    sleep:[2,'Всего сна','мин'],core:[2,'Базовый сон','мин'],deep:[2,'Глубокий сон','мин'],rem:[2,'Быстрый сон','мин'],awake:[2,'Бодрствование','мин'],
    weight:[3,'Вес','кг',2],fat:[3,'Доля жира','%',1],lean:[3,'Безжировая масса','кг',2],bmi:[3,'Индекс массы тела','кг/м²',1],
    oxygen:[4,'Кислород в крови','%',1],breathing:[4,'Частота дыхания','вд/мин',1],vo2:[4,'VO₂ max','мл/кг/мин',1],
    workout:[5,'Время тренировок','мин'],workoutCount:[5,'Тренировки','шт.',1]
  };
  const periods={7:'7 дней',30:'30 дней',90:'90 дней',365:'Год',all:'Всё'};
  const tz='Europe/Berlin';
  const isoNow=()=>new Date().toLocaleDateString('sv-SE',{timeZone:tz});
  const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:tz,day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const stamp=t=>t&&Number.isFinite(Date.parse(t))?clock.format(new Date(t)):'';
  const ym=new Intl.DateTimeFormat('ru-RU',{month:'short',year:'numeric'});
  const yearMonth=d=>ym.format(asDate(d)).replace(' г.','');
  const monthNo=d=>12*Number(d.slice(0,4))+Number(d.slice(5,7))-1;
  const sumMonthly=()=>metrics[key][0]===5;
  const number=(x,n=0)=>x.toLocaleString('ru-RU',{maximumFractionDigits:n});
  const has=Number.isFinite;
  const keys=Object.keys(metrics);
  let sample=null,lastRead=0,version=0,busy=false,error='',key='steps',span=7,group=-1,day='',chart;
  function value(k,n){
    const [g,,unit,decimals]=metrics[k];
    if(!has(n))return '—';
    const min=Math.round(n);
    if((g===2||k==='workout')&&min>=60)return `${Math.floor(min/60)} <small>ч</small> ${min%60} <small>мин</small>`;
    const label=k==='steps'?([11,12,13,14].includes(min%100)?unit:min%10===1?'шаг':[2,3,4].includes(min%10)?'шага':unit):unit;
    return `${number(n,decimals)} <small>${label}</small>`;
  }
  const last=k=>sample.days.findLast(d=>has(d[k]));
  const start=n=>shift(1-n,sample.today);
  const fittingSpan=d=>[7,30,90,365].find(n=>d>=start(n))||'all';
  function choose(k){
    key=k;day='';
    const recent=last(k);
    if(recent&&span!=='all'&&recent.date<start(span))span=fittingSpan(recent.date);
  }
  // For long histories keep calendar gaps. Store the actual days for drill-down.
  function series(k,n){
    const monthly=n==='all';
    let from=monthly?'':start(n),points=sample.days.filter(d=>d.date>=from&&has(d[k]));
    if(!points.length)return null;
    if(monthly){
      const months=new Map();
      for(const d of points){
        const date=d.date.slice(0,7)+'-01';
        if(!months.has(date))months.set(date,{date,[k]:0,days:[]});
        const m=months.get(date);
        m[k]+=d[k];
        m.days.push({date:d.date,val:d[k]});
      }
      points=[...months.values()];
      if(metrics[k][0]!==5)for(const m of points)m[k]/=m.days.length;
      from=points[0].date;
      n=monthNo(sample.today)-monthNo(from)+1;
    }
    // On the full timeline compare monthly averages as a line. Session totals stay bars.
    const bars=monthly?metrics[k][0]===5:[0,2,5].includes(metrics[k][0]);
    const values=points.map(d=>d[k]),min=Math.min(...values),max=Math.max(...values);
    const avg=values.reduce((a,b)=>a+b)/values.length;
    const step=10**-(metrics[k][3]||0);
    const margin=Math.max(step,(max-min)*.15);
    const lo=bars?0:Math.max(0,Math.floor((min-margin)/step)*step);
    const hi=Math.max(lo+2*step,Math.ceil((max+margin)/step)*step);
    const xy=points.map(d=>{
      const i=monthly?monthNo(d.date)-monthNo(from):(Date.parse(d.date)-Date.parse(from))/86400000;
      return {i,date:d.date,val:d[k],days:d.days,x:100*(i+.5)/n,y:100*(hi-d[k])/(hi-lo)};
    });
    return {xy,bars,n,min,max,avg,hi,lo,from};
  }
  function graph(s,mini=false){
    const {xy,bars,n}=s,width=70/n;
    const f=x=>+x.toFixed(3);
    const line=xy.map(({x,y,i},j)=>`${xy[j-1]?.i===i-1?'L':'M'}${f(x)} ${f(y)}`).join('');
    const marks=bars?xy.map(({x,y})=>`<rect x="${f(x-width/2)}" y="${f(Math.min(y,99))}" width="${f(width)}" height="${f(Math.max(100-y,1))}" rx="${f(Math.min(width/2,1.3))}"/>`).join(''):
      `<path d="${line}" fill="none" stroke="currentColor" stroke-width="${mini?2:2.7}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`+
      xy.map(({x,y,i},j)=>n<=7||xy[j-1]?.i!==i-1&&xy[j+1]?.i!==i+1?
        `<path d="M${f(x)} ${f(y)}h.001" stroke="currentColor" stroke-width="${mini?3:6}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`:'').join('');
    return `<svg aria-hidden="true" class="h-svg" viewBox="0 0 100 100" preserveAspectRatio="none" fill="currentColor">${marks}</svg>`;
  }
  function axis(v){
    if(metrics[key][0]===2||key==='workout')return `${Math.floor(Math.round(v)/60)}:${String(Math.round(v)%60).padStart(2,'0')}`;
    return number(v,metrics[key][3]);
  }
  function caption(p){
    if(!p.days)return fmt(p.date,true);
    return yearMonth(p.date)+' · '+(sumMonthly()?'Сумма за месяц':'В среднем за день');
  }
  function reading(p){
    return `<div class="h-number">${value(key,p.val)}</div><div class="h-date">${caption(p)}</div>`;
  }
  function rows(points){
    return [...points].reverse().map(p=>`<div class="between"><span>${fmt(p.date,true)}</span><b>${value(key,p.val)}</b></div>`).join('');
  }
  function monthSelector(){
    return `<select id="hMonth" aria-label="Месяц для просмотра по дням">${[...chart.xy].reverse().map((p,j)=>`<option value="${chart.xy.length-j-1}" ${p.date===day?'selected':''}>${yearMonth(p.date)}</option>`).join('')}</select>`;
  }
  function allLabels(s){
    if(s.n===1)return [yearMonth(s.from)];
    const startDate=asDate(s.from);
    const labels=s.n<5?[0,s.n-1]:[0,Math.floor(s.n/2),s.n-1];
    return labels.map(i=>{
      const d=new Date(startDate.getFullYear(),startDate.getMonth()+i,1);
      return s.n>30?String(d.getFullYear()):ym.format(d).replace(' г.','');
    });
  }
  function plot(){
    const s=chart=series(key,span);
    if(!s){
      const older=last(key);
      return `<div class="h-missing">${older?`За этот период замеров нет<button class="tinted" data-hspan="${fittingSpan(older.date)}">Показать ${fmt(older.date)}</button>`:'Пока нет замеров'}</div>`;
    }
    const {xy,hi,lo,min,max,avg,from}=s;
    const index=xy.findIndex(p=>p.date===day);
    const pos=index<0?xy.length-1:index;
    const p=xy[pos];
    day=p.date;
    const labels=span==='all'?allLabels(s):span===7?Array.from({length:7},(_,i)=>asDate(shift(i,from)).toLocaleDateString('ru-RU',{weekday:'short'})):
      [from,shift(Math.floor(span/2),from),sample.today].map(x=>fmt(x));
    return `<div id="hReading">${reading(p)}</div>
      <div class="h-axes">
        <div class="h-plot" id="hPlot" tabindex="0" role="slider" aria-label="${metrics[key][1]} по ${p.days?'месяцам':'дням'}" aria-valuemin="1" aria-valuemax="${xy.length}" aria-valuenow="${pos+1}" aria-valuetext="${caption(p)}, ${number(p.val,2)} ${metrics[key][2]}">
          ${graph(s)}<span id="hMark" style="left:${p.x}%;--mark:${p.y}%"></span>
          <div class="h-labels ${span===7?'week':''}">${labels.map(d=>`<span>${d}</span>`).join('')}</div>
        </div><div class="h-scale">${[hi,(hi+lo)/2,lo].map(v=>`<span>${axis(v)}</span>`).join('')}</div>
      </div>
      ${p.days?`<div class="h-coverage">По месяцам · ${xy.length} из ${s.n} с данными</div>`:''}
      <div class="h-stats">${[['Среднее',avg],['Минимум',min],['Максимум',max]].map(([l,v])=>`<div>${l}<b>${value(key,v)}</b></div>`).join('')}</div>`;
  }
  function panel(){
    const [g,name]=metrics[key];
    const html=plot();
    const info=['Итоги по дням','Средние значения за день','Ночь считается с полудня предыдущего дня до полудня указанной даты','Последний замер за день','Средние значения за день','Итоги по дням тренировок'][g];
    const note=key==='steps'?'Если суточного итога нет, показан наибольший итог одного устройства':key==='pulseMin'||key==='pulseMax'?'Крайние значения за день':info;
    return `<section class="card h-main" aria-label="График показателя">
      <div class="h-hero">
        <div class="h-choose">${pict(symbols[g])}${name}${icon('down')}
          <select id="hKey" aria-label="Выбрать показатель">${groups.map((label,i)=>
            `<optgroup label="${label}">${keys.filter(k=>metrics[k][0]===i).map(k=>`<option value="${k}" ${k===key?'selected':''}>${metrics[k][1]}${last(k)?'':' · нет данных'}</option>`).join('')}</optgroup>`).join('')}</select>
        </div>
        <div class="h-period">${Object.entries(periods).map(([v,t])=>`<button data-hspan="${v}" aria-pressed="${String(span)===v}">${t}</button>`).join('')}</div>
        ${html}
      </div>
      ${chart?`<details id="hTable"><summary>Значения по дням <span id="hCount">${span==='all'?yearMonth(day):chart.xy.length+' из '+span}</span>${icon('down')}</summary>
        <div class="h-rows">${span==='all'?monthSelector():''}<p class="mini">${note}. Дни без записей исключены из расчёта. Время по Берлину.</p><div id="hDays">${rows(span==='all'?chart.xy.find(p=>p.date===day).days:chart.xy)}</div></div></details>`:''}
      </section>`;
  }
  function workouts(year='',pageNo=0){
    if(!sample.workouts.length)return '';
    const types={walking:'Ходьба',walk:'Ходьба',running:'Бег',run:'Бег',cycling:'Велосипед',elliptical:'Эллипс',
      functionalstrengthtraining:'Функциональная тренировка',traditionalstrengthtraining:'Силовая тренировка',strengthtraining:'Силовая тренировка',
      hiking:'Поход',yoga:'Йога',swimming:'Плавание',rowing:'Гребля',coretraining:'Мышцы кора',other:'Другая тренировка',
      soccer:'Футбол',mindandbody:'Практики для тела и ума',cardiodance:'Танцевальное кардио',surfingsports:'Сёрфинг',
      socialdance:'Танцы',paddlesports:'Гребля с веслом',badminton:'Бадминтон',pilates:'Пилатес',
      highintensityintervaltraining:'Интервальная тренировка',mixedcardio:'Кардио',cooldown:'Заминка',flexibility:'Растяжка'};
    function row(w){
      const id=String(w.name).toLowerCase().replace(/^(hkworkoutactivitytype|outdoor|indoor)/,'');
      const name=Object.hasOwn(types,id)?types[id]:esc(w.name||'Тренировка');
      const hr=has(w.pulseMin)&&has(w.pulseMax)?`${number(w.pulseMin)}–${number(w.pulseMax)} <small>уд/мин</small>`:'';
      const details=[has(w.distance)&&value('distance',w.distance),has(w.active)&&value('active',w.active),
        has(w.pulse)&&'Средний пульс '+value('pulse',w.pulse),hr].filter(Boolean);
      return `<article><div class="between"><b>${name}</b><b>${value('workout',w.minutes)}</b></div>
        <p class="mini">${stamp(w.start)}</p>${details.length?`<div class="h-extra">${details.map(t=>`<span>${t}</span>`).join(' ')}</div>`:''}</article>`;
    }
    const years=[...new Set(sample.workouts.map(w=>w.start.slice(0,4)))];
    const items=year?sample.workouts.filter(w=>w.start.startsWith(year+'-')):sample.workouts;
    const size=10,pages=Math.ceil(items.length/size);
    const pos=Math.max(0,Math.min(pages-1,pageNo));
    const pager=pages>1?`<div class="between h-pages">
      <button class="tinted" data-hpage="${pos-1}" ${!pos?'disabled':''} aria-label="Предыдущие тренировки">←</button>
      <span class="mini">${pos+1} из ${pages}</span>
      <button class="tinted" data-hpage="${pos+1}" ${pos===pages-1?'disabled':''} aria-label="Следующие тренировки">→</button></div>`:'';
    return `<section class="card pad h-work"><h3>Тренировки Apple Health</h3>
      <select id="hYear" aria-label="Год тренировок"><option value="">За всё время</option>${years.map(y=>`<option ${y===year?'selected':''}>${y}</option>`).join('')}</select>
      <p class="mini">Тренировок · ${number(items.length)}</p>
      ${items.slice(pos*size,(pos+1)*size).map(row).join('')}${pager}</section>`;
  }
  function cards(){
    const items=keys.filter(k=>group<0||metrics[k][0]===group);
    const tiles=items.map(k=>{
      const [g,name]=metrics[k],d=last(k);
      const s=d&&series(k,30);
      return `<button class="card h-tile hg${g}" data-hkey="${k}" aria-pressed="${key===k}">
        <span class="h-title">${pict(symbols[g])}${name}</span>
        ${d?`<b>${value(k,d[k])}</b><span class="mini">${fmt(d.date,d.date.slice(0,4)!==sample.today.slice(0,4))}</span>${s?graph(s,true):''}`:'<span class="mini">Нет замеров</span>'}</button>`;
    });

    return `<div class="h-filters" aria-label="Группы показателей">${['Все',...groups].map((t,i)=>`<button data-hgroup="${i-1}" aria-pressed="${group===i-1}">${t}</button>`).join('')}</div>
      ${group===5?workouts():''}<div class="h-tiles">${tiles.join('')}</div>${group===-1?workouts():''}`;
  }
  const view=()=>'<div id="healthView" class="stack"></div>';
  const root=()=>$('#healthView');
  function paint(){
    const target=root();
    if(!target)return;
    const sync=stamp(sample?.lastSync).replace(' '+isoNow().slice(0,4)+' г.','');
    const header=`<div class="between h-header"><div><h1>Здоровье</h1><p class="sub">Apple Health${sync?' · Обновлено '+sync:''}</p></div>
      ${!['signin','unavailable'].includes(error)?`<button class="icon" data-hrefresh aria-label="Обновить показатели" ${busy?'disabled':''}>${pict('refresh')}</button>`:''}</div>`;
    const trouble=error==='offline'?'Нет сети. Проверь подключение к интернету.':'Не удалось обновить показатели. Попробуй ещё раз.';
    let body;
    if(sample?.days.length){
      body=`${error?`<p role="status" class="sub">${trouble} Показаны предыдущие данные.</p>`:''}
        <div class="h-layout"><div id="hDetail">${panel()}</div><div class="stack h-list"><div class="between"><h2>Показатели</h2><span class="mini">Графики за 30 дней</span></div><div id="hCards">${cards()}</div></div></div>`;
    }else{
      const message=busy?'Загружаю показатели…':error==='signin'?'Войди в ONE MORE, чтобы увидеть свои показатели Apple Health.':
        error==='unavailable'?'Показатели доступны в онлайн-версии ONE MORE.':error?trouble:'Пока нет данных Apple Health. Они появятся после синхронизации HealthPipe.';
      body=`<section class="card pad h-message" role="status">${icon(error==='signin'?'lock':'pulse')}<p>${message}</p>
        ${error==='signin'?'<button class="primary" data-cloud="panel">Войти</button>':error==='unavailable'?'<a href="https://ealipkin.github.io/ritm-gym/">Открыть ONE MORE</a>':''}</section>`;
    }
    target.innerHTML=header+body;
  }
  function clear(){
    version++;sample=chart=null;lastRead=0;busy=false;day='';key='steps';span=7;group=-1;error='signin';paint();
  }
  async function load(force=false){
    if(!root()||busy||(!force&&sample&&Date.now()-lastRead<120000&&sample.today===isoNow()))return;
    const request=++version;
    busy=true;error='';paint();
    try{
      const res=await RitmCloud.requestHealth();
      if(version!==request)return;
      if(!Array.isArray(res?.days)||!Array.isArray(res.workouts))throw Error();
      const today=isoNow(),first=!sample;
      const days=res.days.filter(d=>validDate(d?.date)&&d.date<=today&&keys.some(k=>has(d[k])))
        .sort((a,b)=>a.date.localeCompare(b.date));
      const workouts=res.workouts.filter(w=>typeof w?.start==='string'&&/^\d{4}-/.test(w.start)&&has(Date.parse(w.start))&&has(w.minutes));
      sample={days,today,lastSync:res.lastSync,workouts};
      lastRead=Date.now();
      if(days.length&&(first||!last(key))){
        const recent=days.filter(d=>d.date>=start(7));
        const useful=['steps','sleep','pulse','resting'].find(k=>recent.filter(d=>has(d[k])).length>=3);
        choose(useful||keys.find(k=>last(k)?.date>=start(7))||keys.find(k=>last(k)));
      }
    }catch(e){
      if(version!==request)return;
      if(e.code==='signin'||e.code==='unavailable'){sample=chart=null;error=e.code}
      else error=e.code==='offline'?'offline':'server';
    }finally{
      if(version===request){busy=false;paint()}
    }
  }
  function select(k){
    if(!Object.hasOwn(metrics,k))return;
    choose(k);
    $('#hDetail').innerHTML=panel();
    for(const b of $$('[data-hkey]'))b.setAttribute('aria-pressed',String(b.dataset.hkey===k));
    const box=$('#hDetail');
    if(box.getBoundingClientRect().top<0||box.getBoundingClientRect().top>window.innerHeight/2)box.scrollIntoView({block:'start'});
    $('#hKey').focus({preventScroll:true});
  }
  function mark(el,i){
    const p=chart.xy[i];
    day=p.date;
    const marker=$('#hMark');
    marker.style.left=p.x+'%';marker.style.setProperty('--mark',p.y+'%');
    $('#hReading').innerHTML=reading(p);
    el.setAttribute('aria-valuenow',String(i+1));
    el.setAttribute('aria-valuetext',`${caption(p)}, ${number(p.val,2)} ${metrics[key][2]}`);
    if(p.days){
      $('#hCount').textContent=yearMonth(p.date);
      $('#hMonth').value=String(i);
      $('#hDays').innerHTML=rows(p.days);
    }
  }
  function point(e){
    const el=e.target.closest('#hPlot');
    if(!el||!chart)return;
    if(e.type==='pointerdown')el.setPointerCapture(e.pointerId);
    if(e.type==='pointermove'&&!el.hasPointerCapture(e.pointerId))return;
    const rect=el.getBoundingClientRect(),x=100*(e.clientX-rect.left)/rect.width;
    const i=chart.xy.reduce((idx,p,j)=>Math.abs(p.x-x)<Math.abs(chart.xy[idx].x-x)?j:idx,0);
    if(+el.getAttribute('aria-valuenow')!==i+1)mark(el,i);
  }
  function mount(){
    const el=root();
    el.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {hkey,hspan,hgroup,hrefresh,hpage}=b.dataset;
      if(hrefresh!==undefined)return load(true);
      if(hkey)select(hkey);
      if(hspan){
        span=hspan==='all'?'all':Number(hspan);day='';$('#hDetail').innerHTML=panel();
        $('#hDetail [aria-pressed=true]').focus({preventScroll:true});
      }
      if(hgroup!==undefined){
        group=Number(hgroup);
        $('#hCards').innerHTML=cards();
        $('.h-filters [aria-pressed=true]').focus({preventScroll:true});
      }
      if(hpage!==undefined){
        $('.h-work').outerHTML=workouts($('#hYear').value,Number(hpage));
        $('.h-work').scrollIntoView({block:'start'});
      }
    };
    el.onchange=e=>{
      if(e.target.id==='hKey')select(e.target.value);
      if(e.target.id==='hMonth')mark($('#hPlot'),Number(e.target.value));
      if(e.target.id==='hYear')$('.h-work').outerHTML=workouts(e.target.value);
    };
    el.onpointerdown=el.onpointermove=point;
    el.onkeydown=e=>{
      if(e.target.id!=='hPlot'||!chart)return;
      const i=+e.target.getAttribute('aria-valuenow')-1,end=chart.xy.length-1;
      const next={Home:0,End:end,ArrowRight:i+1,ArrowLeft:i-1,ArrowUp:i+1,ArrowDown:i-1}[e.key];
      if(has(next)){e.preventDefault();mark(e.target,Math.min(end,Math.max(next,0)))}
    };
    paint();return load();
  }
  const resume=()=>load(true);
  window.addEventListener('online',resume);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
  return {view,mount,clear,resume};
})();
