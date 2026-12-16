'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={gym:'M4 7v10M8 5v14M16 5v14M20 7v10M8 12h8M2 12h2M20 12h2',book:'M5 4h13a2 2 0 012 2v14H5a2 2 0 01-2-2V6a2 2 0 012-2zM7 4v16M11 9h5M11 13h4',plan:'M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM8 3v4M16 3v4M3 10h18M8 15l2 2 5-4',chart:'M4 4v16h16M8 15l4-5 3 2 5-7',clock:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 7v5l3 2',moon:'M20 15A9 9 0 019 3a9 9 0 1011 12z',sun:'M17 12a5 5 0 11-10 0 5 5 0 0110 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1',down:'M5 9l7 7 7-7',check:'M5 12l5 5L20 6',heart:'M20 5c-2-2-5-2-8 1C9 3 6 3 4 5c-3 3-2 7 1 10l7 6 7-6c3-3 4-7 1-10z',pulse:'M2 12h5l3-8 4 16 3-8h5',pic:'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h1',x:'M6 6l12 12M6 18L18 6',lock:'M6 10h12a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2v-7a2 2 0 012-2M8 10V7a4 4 0 018 0v3M12 14v3',rest:'M20 14a8 8 0 11-16 0 8 8 0 0116 0M9 2h6M12 6V2M18 8l2-2M12 14l3-3',plus:'M4 12h16M12 4v16'};
const icon=k=>`<svg aria-hidden="true" class="ico" viewBox="0 0 24 24"><path d="${icons[k]}"/></svg>`;
const chev=`<span class="chev">${icon('down')}</span>`;
const dateKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const today=()=>dateKey(new Date()), asDate=x=>new Date(x+'T12:00:00'), shift=(n,d=today())=>{const x=asDate(d);x.setDate(x.getDate()+n);return dateKey(x)};
const fmt=(x,year=false)=>asDate(x).toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(year?{year:'numeric'}:{})});
const validDate=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&dateKey(asDate(x))===x;
const num=x=>String(x??'').trim()===''?NaN:Number(String(x).replace(',','.')), present=x=>Number.isFinite(num(x)), show=x=>x===''?'—':String(x??'—').replace('.',',');
const ordered=a=>a.slice().sort((x,y)=>y.date.localeCompare(x.date));
const blank=()=>({format:'ritm-1',sessions:[],archive:initial?.sessions||[],weights:initial?.weights||[],walks:[],drafts:{},day:0,phase:0,cleared:true,dark:false,edit:null});
const storageKey='ritm.gym.v1';
let db=blank(),writeOK=true,lastRaw=null;
function issue(msg){$('#alert').hidden=false;$('#alert').textContent=msg}
try{lastRaw=localStorage.getItem(storageKey);if(lastRaw){const old=JSON.parse(lastRaw);if(old.format!=='ritm-1')throw Error();db=old}}
catch{writeOK=false;issue('Браузер не открыл хранилище. Изменения останутся в этой вкладке. Скачай копию из журнала.')}
let afterLocalSave=()=>{};
window.addEventListener('storage',e=>{
 if(e.key!==storageKey||e.newValue===lastRaw||!writeOK)return;
 // A login link may open a second tab. Never write a stale copy back.
 const awaitingLogin=$('#modal').open&&$('#awaitingLogin');
 if(e.newValue&&lastRaw&&!pendingImport&&!db.edit&&!document.activeElement?.matches('input,textarea,select')&&(!$('#modal').open||awaitingLogin)){
  try{
   const current=localStorage.getItem(storageKey);
   if(current===lastRaw)return;
   const next=JSON.parse(current);
   if(next.format==='ritm-1'&&(JSON.stringify(db)===lastRaw||!Object.values(db.drafts).some(changed))){
    if(awaitingLogin&&next.cloud?.enabled)closeModal();
    db=next;lastRaw=current;render();window.dispatchEvent(new Event('ritm-reloaded'));return
   }
  }catch{}
 }
 writeOK=false;issue('Другая вкладка обновила дневник. Перед продолжением обнови страницу. Несохранённые данные можно скачать из журнала.')
});
function save(pushChanges=true){
 if(!writeOK)return false;
 try{if(localStorage.getItem(storageKey)!==lastRaw){writeOK=false;issue('Другая вкладка изменила дневник. Сохрани копию текущей вкладки и обнови страницу.');return false}
 const raw=JSON.stringify(db);localStorage.setItem(storageKey,raw);lastRaw=raw;if(pushChanges)queueMicrotask(afterLocalSave);return true}
 catch{writeOK=false;issue('Не удалось записать данные в браузер. До закрытия вкладки скачай копию в журнале.');return false}
}
let paintCloud=()=>{};
let page=0,metric='pull',timerEnd=0,notifyId=0;
function notify(msg){const el=$('#toast');el.textContent=msg;el.hidden=false;clearTimeout(notifyId);notifyId=setTimeout(()=>el.hidden=true,3200)}
const btn=(text,action,cl='secondary',more='')=>`<button class="${cl}" data-act="${action}" ${more}>${text}</button>`;
const opt=(values,sel)=>values.map((v,i)=>`<option value="${i}" ${+sel===i?'selected':''}>${esc(v)}</option>`).join('');
const img=(key,alt,cl='thumb')=>`<img class="${cl}" src="data:image/webp;base64,${illustrations[key]}" alt="${esc(alt)}">`;
const title=(key,label)=>`<div class="title">${icon(key)}<h2>${label}</h2></div>`;
const labelDay=d=>'День '+days[d][0];
const tabs=sel=>days.map(([day,weekday],i)=>`<button data-day="${i}" class="${sel===i?'active':''}" aria-pressed="${sel===i}">День ${day}<span>${weekday}</span></button>`).join('');
function coachTarget(id){return db.cloud?.enabled?db.cloud.plan?.targets?.[id]:null}
function coachNote(){
 const plan=db.cloud?.enabled&&db.cloud.plan;
 if(!plan?.message)return '';
 return `<section class="card pad coachNote"><h3>Подсказка к тренировкам</h3><div class="space logtext">${esc(plan.message)}</div></section>`
}
const newDraft=day=>({date:today(),day,phase:db.phase,quick:false,sets:{},checks:{},before:null,after:null,morning:null,stop:false,cardio:'',pulse:'',distance:'',resistance:'',note:''});
function draft(){if(db.edit)return db.edit;return db.drafts[db.day]??=newDraft(db.day)}
const ids=d=>days[d.day][3].slice(0,d.quick?4:6);
const rounds=(d,j)=>d.quick?2:j<d.phase*2?3:2;
const rows=(d,id)=>d.sets[id]||[];
const done=(d,id)=>rows(d,id).filter(v=>v?.done);
const count=d=>ids(d).reduce((a,id)=>a+done(d,id).length,0);
const goal=d=>ids(d).reduce((a,_,j)=>a+rounds(d,j),0);
const side=id=>['сторона','кор','блины'].includes(exercises[id][8]);
const shortUnit=id=>({гантель:'за гантель',блины:'блины',кор:'без веса'}[exercises[id][8]]||'кг');
const reps=id=>exercises[id][2]+(side(id)?' / стор.':'');
const descRow=(x,id)=>`${exercises[id][8]==='кор'?'':show(x.w)+' × '}${show(x.r)}${present(x.rir)?' ('+show(x.rir)+')':''}`;
const result=(s,id)=>done(s,id).map(x=>descRow(x,id)).join(' · ');
const history=id=>ordered(db.sessions).filter(s=>done(s,id).length>0);
function previous(id,d){
 const s=history(id).find(s=>s.id!==d.id&&s.date<=d.date);
 if(s)return [fmt(s.date)+' · '+result(s,id),done(s,id).at(-1)];
 const a=ordered(db.archive).find(s=>s.date<=d.date&&s.items.some(x=>x.id===id));
 if(a)return [fmt(a.date,true)+' · '+a.items.find(x=>x.id===id).result,null];
 return ['',null]
}
const emergency='Если появилось новое или усилившееся давление в груди, особенно с одышкой, холодным потом или отдачей в руку или челюсть, прекрати нагрузку и звони 112. Не садись за руль. При внезапной слабости руки, нарушении речи или дыхания также звони 112.';
const caution='Повторяющиеся симптомы в груди или онемение рук обсуди с врачом до возвращения в зал.';
const stopText='При новой отдаче в руку, онемении, нарушении равновесия или резкой боли прекрати занятие и срочно обратись за медицинской помощью.';
const changeText='Если шея стала хуже, прекрати провоцирующее движение. Не повышай вес. При ухудшении на 2 балла и более отложи следующий тяжёлый день, вернись к меньшей нагрузке только после восстановления. Если ухудшение сохраняется, обратись к врачу.';
function advice(d){
 if(d.stop)return `<div class="stop space">${emergency} ${stopText}</div>`;
 const a=[d.before,d.after,d.morning].filter(present).map(num);
 if(a.some(x=>x>=7))return '<div class="stop space">Сильная боль. Поставь силовую работу на паузу и обратись за очной оценкой.</div>';
 if(present(d.before)&&a.some(x=>x>num(d.before)))return `<div class="warn space">${changeText}</div>`;
 if(present(d.before)&&num(d.before)>=5)return '<div class="warn space">Заметный дискомфорт. До очной оценки не увеличивай нагрузку. При усилении боли остановись.</div>';
 return ''
}
function score(label,key,value){
 return `<div class="smallspace"><span class="boxlabel">${label}</span><div class="score" role="group" aria-label="${label}">${Array.from({length:11},(_,i)=>`<button data-score="${key}" data-n="${i}" aria-pressed="${value===i}" class="${value===i?'active':''}">${i}</button>`).join('')}</div></div>`
}
function panel(d){
 return `<section class="card pad setup">${title('heart','Самочувствие')}${score('Шея до разминки · 0–10','before',d.before)}
 <div class="between mini smallspace"><span>Нет боли</span><span>Очень сильная</span></div>
 <label class="check space"><input type="checkbox" data-field="stop" ${d.stop?'checked':''}>Новое или усилившееся давление в груди, онемение или слабость</label>
 <div id="advice">${advice(d)}</div><p class="sub smallspace">${caution}</p><details class="options smallspace"><summary>Когда остановиться ${chev}</summary><p>${emergency}</p><p>${stopText}</p></details></section>`
}
function routine(k,name,time,list,active=false,d=null){
 const completed=list.filter((_,i)=>d?.checks[k+i]).length;
 return `<details class="card routine" id="${k}" ${active?'open':''}><summary><span class="symbol">${icon(k==='prep'?'pulse':'heart')}</span><div class="detail"><h3>${name}</h3><div class="sub">${time} · ${active?`<span id="${k}Count">${completed} из ${list.length}</span>`:list.length+' движений'}</div></div>${chev}</summary><div class="rlist">${list.map(([n,v,t,pic],i)=>`<div class="move"><label>${active?`<input type="checkbox" data-move="${k}${i}" ${d.checks[k+i]?'checked':''}>`:''}<span><b>${n}</b> · ${v}<span class="sub block">${t}</span></span></label>${pic?btn(img(pic,n,'tiny'),'showMove','plain',`data-key="${k}" data-i="${i}"`):''}</div>`).join('')}</div></details>`
}
function hero(d,paused=false){
 const v=count(d),g=goal(d),sec=days[d.day],pl=phases[d.phase];
 const waves=Array.from({length:27},(_,j)=>`<path d="M0 ${310-j*4} C300 ${350-j*7} 295 ${-65+j*7} 530 ${55+j*4} S775 ${265-j*8} 850 ${-25+j*9}"/>`).join('');
 return `<section class="hero"><svg class="waves" viewBox="0 0 800 240" preserveAspectRatio="none" fill="none" stroke="#adf1bf" stroke-opacity=".16" stroke-width="1" aria-hidden="true">${waves}</svg>
 <div><div class="eyebrow">${paused?'Предпросмотр плана':pl[0]} · ${labelDay(d.day)}</div><h1>${sec[2]}</h1>
 <div class="facts"><span>${icon('clock')}${d.quick?'30–40':['45–55','50–65','60–75'][d.phase]} мин</span><span>${icon('gym')}${d.quick?'4 упражнения':'6 упражнений'}</span></div>
 <div class="tabs">${db.edit&&!paused?btn('Вернуться в журнал','cancelEdit','tinted') :tabs(d.day)}</div></div>
 <div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" stroke="#ffffff26" stroke-width="7" fill="none" pathLength="120" stroke-dasharray="${120/g-1.6} 1.6"/><circle id="ringLine" cx="60" cy="60" r="52" pathLength="120" stroke="#cff781" stroke-width="7" stroke-dasharray="${v/g*120} 120" fill="none"/></svg><div>${paused?`<b>${g}</b>`:`<b id="counter">${v}</b><i> / ${g}</i>`}<small>подходов</small></div></div></section>`
}
function exerciseCard(d,id,j,active){
 const [name,pic,range,w,start,tag,how,cue,unit]=exercises[id], n=rounds(d,j);
 const [prev,last]=previous(id,d),marked=done(d,id).length;
 const target=coachTarget(id);
 return `<details class="card exercise" data-ex="${id}" ${active?'open':''}>
 <summary>${img(pic,name)}<div class="flex"><h3>${name}</h3><div class="sub">${tag}</div><div class="tags"><span class="pill">${n} × ${target?.reps?esc(target.reps)+(side(id)?" / стор.":""):reps(id)}</span><span class="pill grey">${target?.kg!=null?show(target.kg)+" кг":start}</span></div></div>${active?`<span class="exnum" id="ex-${id}">${marked}/${n}</span>`:''}${chev}</summary>
 <div class="exbody">${target?.note?`<div class="note smallspace">${esc(target.note)}</div>`:''}${prev?`<div class="historyline"><strong>Ранее</strong> · ${esc(prev)}</div>`:''}
 ${active?`<div class="set head"><span>№</span><span>${unit==='гантель'?'кг / шт.':unit==='блины'?'кг доп.':'кг'}</span><span>Повторы</span><span>Запас</span><span>Готово</span></div>
 ${Array.from({length:n},(_,i)=>{
 const s=rows(d,id)[i]||{},weight=target?.kg??last?.w??w;
 return `<div class="set ${s.done?'done':''}" data-row="${id}:${i}"><span class="index">${i+1}</span>${['w','r','rir'].map((key,z)=>`<input type="text" inputmode="${z===0?'decimal':'numeric'}" autocomplete="off" maxlength="6" aria-label="${name}, подход ${i+1}, ${['кг','повторы','запас'][z]}" data-cell="${id}:${i}:${key}" placeholder="${[unit==='кор'?'—':show(weight),target?.reps||range,d.phase===0?'3–4':'2–3'][z]}" value="${esc(s[key]??'')}" ${unit==='кор'&&!z?'disabled':''}>`).join('')}${btn(icon('check'),'done','',`data-id="${id}" data-i="${i}" aria-label="Отметить подход ${i+1}, ${name}" aria-pressed="${!!s.done}"`)}</div>`
 }).join('')}
 <div class="between">${btn(icon('pic')+'Техника','tech','link',`data-id="${id}"`)}${btn(icon('rest')+'90 с','rest','link','data-time="90"')}${btn('Повторить вес','repeat','link',`data-id="${id}" ${unit==='кор'?'hidden':''}`)}</div>
 <p class="mini">${side(id)?'Повторы на каждую сторону. ':''}${unit==='гантель'?'Килограммы одной гантели. ':unit==='блины'?'Пустой гриф = 0 кг. ':''}Запас — сколько ещё чистых повторов осталось.</p>`:
 `<p>${how}</p><p class="sub">${cue}</p>${btn(icon('pic')+'Увеличить схему','tech','link',`data-id="${id}"`)}`}</div></details>`
}
function exerciseList(d,active){
 return ids(d).map((id,i)=>(i%2===0?`<div class="pairHead"><b>Пара ${1+i/2}</b><span>${rounds(d,i)} круга · отдых 90–120 с</span></div>`:'')+exerciseCard(d,id,i,active)).join('')
}
function planRules(){
 return `<section class="card pad stack"><h2>Как прибавлять</h2><p>Чередуй два упражнения пары. После обоих отдыхай 90–120 секунд, при необходимости дольше. Если зал занят, закончи подходы по очереди с тем же отдыхом.</p><p>Запас — это число чистых повторов, которые ты мог бы ещё сделать. Выдыхай на усилии, избегай задержки дыхания и работы до отказа.</p><p>Для односторонних движений вноси повторы за одну сторону после выполнения обеих. Сначала добавляй по одному повтору. Когда дважды подряд достиг верхней границы во всех подходах с нужным запасом, техника не изменилась и шея не хуже наутро, попробуй минимальный шаг тренажёра. Вернись к нижней границе повторов.</p><p>За раз меняй только одно — вес, число подходов или повторы. Если не получился минимум, снизь вес на один шаг. Числа на разных тренажёрах несопоставимы.</p><div class="warn">${changeText}</div><p>${stopText}</p></section>`
}
function phasesCard(){
 return `<section class="card pad"><h2>План на 6 недель</h2><p class="sub">Пн · Ср · Пт. Между занятиями хотя бы день отдыха. Пропустил день — продолжи с него без удвоения нагрузки.</p><div class="space">${phases.map(([name,when,detail],i)=>`<div class="info"><span class="sym">${i+1}</span><div><b>${name}</b><div class="sub">${when}</div><p class="smallspace">${detail}</p></div></div>`).join('')}</div>
 <p class="note space">Этап меняй вручную в разделе «Зал». Если восстановление затянулось, повтори текущую неделю. В короткой версии оставь разминку, две пары по два круга и заминку.</p></section>`
}
const routines={prep,ending,am:[ending[3],prep[1],prep[2],prep[3]],pm:[ending[1],ending[2],ending[3]]};
function plan(){
 const d=newDraft(db.day);
 return hero(d,true)+coachNote()+`<div class="grid"><div class="stack">${routine('prep','Разминка','8–10 мин',prep)}${exerciseList(d,false)}${routine('ending','Заминка','5 мин',ending)}</div><div class="stack">${phasesCard()}${planRules()}<div class="card pad"><h2>Кардио и ходьба</h2><p class="space">После разрешения врача наращивай объём постепенно. При умеренной нагрузке можно разговаривать, но петь трудно. Долгосрочный ориентир — 150 минут в неделю, включая быструю ходьбу.</p><p>Сравнивай дистанцию на одном эллипсе при одинаковом времени, сопротивлении и похожем пульсе. Фиксированной цели по пульсу нет.</p></div>
 <h2>Дома · по желанию</h2>${routine('am','Утро','5 мин',routines.am)}${routine('pm','Вечер','4 мин',routines.pm)}</div></div>`
}
function metricInput(d,key,label,ph='',mode='decimal'){
 return `<label>${label}<input type="text" data-field="${key}" inputmode="${mode}" maxlength="7" placeholder="${esc(ph)}" value="${esc(d[key])}"></label>`
}
function morningReminder(){
 const last=ordered(db.sessions).find(s=>s.date===shift(-1)&&s.morning==null);
 return last?`<section class="card pad reminder"><h3>Как шея после вчерашнего зала?</h3>${score('Утром · '+labelDay(last.day),'am-'+last.id,last.morning)}</section>`:''
}
function training(){
 if(!db.cleared)return `<div class="page stack"><section class="card pad stack"><div class="eyebrow">Пауза в тренировках</div><h1>Возвращайся после восстановления</h1><div class="stop"><b>${emergency}</b></div><p>${caution}</p><p class="muted">План рассчитан на период после очной оценки и разрешения врача. История и замеры доступны во время паузы.</p><div class="inline wrap"><button data-go="2" class="primary">${icon('book')}Открыть журнал</button><button data-go="1" class="secondary">Посмотреть план</button></div></section>
 ${morningReminder()}<section class="card pad"><div class="between"><div><h3>Возвращение в зал</h3><div class="sub">После консультации и при отсутствии симптомов в груди</div></div>${btn('Условия','review','secondary')}</div></section></div>`;
 const d=draft();

 const recent=ordered(db.sessions).find(s=>s.id!==d.id&&s.date<=d.date&&count(s)>0);
 return hero(d)+coachNote()+`<div class="grid"><div class="stack">
 ${routine('prep','Разминка','8–10 мин',prep,true,d)}
 <div class="between heading"><h2>Силовая часть</h2>${btn(icon('rest')+'Таймер','timer','tinted')}</div>
 <div class="muted">Чередуй упражнения в паре. Отдых после круга. Веса на карточках — пробные. Оставляй в запасе ${d.phase===0?'3–4':'2–3'} повтора.</div>
 ${exerciseList(d,true)}
 <div class="card pad">${title('pulse','Эллипс')}<p class="sub">${d.quick?'Короткий день — можно пропустить.':d.phase===0?'10 минут легко.':(d.phase===1?'15':'20')+' минут в разговорном темпе.'} В конце 2 минуты совсем легко.</p>
 <div class="fields space">${metricInput(d,'cardio','Минуты','','numeric')}${metricInput(d,'distance','Дистанция, км')}${metricInput(d,'pulse','Средний пульс','','numeric')}${metricInput(d,'resistance','Сопротивление')}</div></div>
 ${routine('ending','Заминка','5 мин',ending,true,d)}
 <section class="card pad stack finishbox"><h2>Итог занятия</h2>${score('Шея во время · максимум','after',d.after)}
 <label>Заметка<textarea data-field="note" maxlength="2000" placeholder="Что получилось, где пришлось снизить вес">${esc(d.note)}</textarea></label>
 <div id="adviceBottom">${advice(d)}</div>
 <p class="muted">В журнал попадут только отмеченные подходы. Утром добавь оценку шеи в журнале.</p>
 ${btn(icon('check')+(d.id?'Сохранить изменения':'Завершить тренировку'),'finish','primary full finish')}
 <div class="fixedstatus">${icon('lock')}${writeOK?'Черновик сохраняется в этом браузере':'Работа без автосохранения'}</div></section>
 </div><aside class="stack side">${morningReminder()}${panel(d)}
 <section class="card pad settings">${title('plan','Параметры занятия')}
 <div class="fields space"><label>Дата<input type="date" data-field="date" max="${today()}" value="${esc(d.date)}"></label><label>Объём<select data-field="quick">${opt(['Полный','Короткий'],d.quick)}</select></label></div>
 <label class="block space">Этап<select data-field="phase">${opt(phases.map(p=>p[0]),d.phase)}</select></label>
 <div class="sub smallspace">${phases[d.phase][1]} · ${d.phase===0?'по 2 круга':d.phase===1?'3, 2 и 2 круга':'3, 3 и 2 круга'}${d.quick?' · сокращено до 2 пар по 2':''}</div>
 ${recent&&recent.date>=shift(-1,d.date)&&!db.edit?'<div class="warn space">Последнее занятие было '+fmt(recent.date)+' · оставь день отдыха между силовыми.</div>':''}
 ${d.date!==today()&&!d.id?'<div class="warn space">Открыт черновик за '+fmt(d.date)+'. Проверь дату до записи.</div>':''}
 <button class="link smallspace" data-go="1">Правила прогрессии</button></section>
 <div class="card pad timeropts">${title('rest','Отдых между кругами')}<div class="inline space">${[60,90,120].map(v=>btn(v+' с','rest','secondary',`data-time="${v}"`)).join('')}</div></div>
 <div class="card pad asideNotes"><h3>Перед повышением веса</h3><p class="sub">Два занятия на верхней границе повторов, нужный запас и обычное самочувствие наутро. Увеличивай только один параметр за раз.</p>${btn('Поставить занятия на паузу','pause','link smallspace')}</div>
 </aside></div>`
}
function lineScores(s){
 return 'Шея · до '+show(s.before)+' / во время '+show(s.after)+' / утром '+show(s.morning)
}
function logEntry(s,arch){
 return `<details class="card history"><summary class="between"><div class="flex"><h3>${fmt(s.date,true)} · ${labelDay(s.day)}</h3><div class="sub">${arch?'Архив Excel':count(s)+' из '+goal(s)+' подходов'+(present(s.cardio)?' · '+show(s.cardio)+' мин кардио':'')+(s.date<today()&&s.morning==null?' · нет утренней оценки':'')}</div></div>${chev}</summary>
 <div><p>${lineScores(s)}</p>${advice(s)}
 ${!arch&&s.date<today()?score('Шея на следующее утро','am-'+s.id,s.morning):''}
 ${arch?s.items.map(x=>`<div class="info"><b>${esc(x.name)}</b><div class="sub">${esc(x.result)}</div></div>`).join(''):
 `<div class="sep muted">Кг × повторы (запас) · для парных гантелей вес одной, для грифа только блины.</div>${ids(s).filter(id=>done(s,id).length).map(id=>`<div class="info"><b>${exercises[id][0]}</b><div class="sub">${esc(result(s,id))}${side(id)?' · на сторону':''}</div></div>`).join('')}
 ${present(s.cardio)?`<p class="space">Эллипс · ${show(s.cardio)} мин · ${show(s.distance)} км · пульс ${show(s.pulse)} · уровень ${show(s.resistance)}</p>`:''}`}
 ${s.note?`<div class="note space logtext">${esc(s.note)}</div>`:''}
 ${!arch&&db.cleared?btn('Изменить запись','edit','secondary space',`data-id="${s.id}"`):''}</div></details>`
}
function journal(){
 const sessions=ordered(db.sessions), archive=ordered(db.archive);
 return `<div class="page stack"><div class="between"><button class="link" data-go="3"><span aria-hidden="true">←</span>Прогресс</button>${btn('Копия данных','backup','tinted')}</div>
 <h1>Журнал</h1>
 <div id="cloudJournal" hidden></div>
 ${morningReminder()}
 ${sessions.map(s=>logEntry(s,false)).join('')||'<section class="card pad"><h3>Новый цикл</h3><p class="sub">Здесь будут завершённые занятия. Внесённые в зале подходы до завершения остаются в черновике своего дня.</p></section>'}
 ${archive.length?`<h2 class="heading">Из прежнего дневника</h2>${archive.map(s=>logEntry(s,true)).join('')}`:''}
 <section class="card pad stack">${title('lock','Хранение данных')}<p>Черновики сохраняются на этом устройстве. Для переноса записей вручную скачай копию в JSON.</p>
 <p class="muted">Очистка данных сайта, приватный режим или смена адреса могут привести к потере записей. JSON содержит личные сведения в открытом виде. Храни его в закрытой папке.</p>
 <div class="inline wrap">${btn('Скачать JSON','export','primary')+btn('Загрузить JSON','import','secondary')}</div></section></div>`
}
function trend(points,unit){
 if(points.length<2)return '<p class="sub">График появится после двух дат.</p>';
 const series=points.slice(0,30).reverse(),vals=series.map(x=>num(x.value)),lo=Math.min(...vals),hi=Math.max(...vals),span=hi-lo||1;
 const start=+asDate(series[0].date),duration=+asDate(series.at(-1).date)-start||1;
 const xy=series.map((p,i)=>[23+(+asDate(p.date)-start)*450/duration,hi===lo?64:104-(vals[i]-lo)*78/span]);
 return `<svg class="chart" viewBox="0 0 500 134" role="img" aria-label="${esc('Динамика, '+unit+' '+vals.join(', '))}"><path d="M22 24h454 M22 65h454 M22 106h454" stroke="var(--line)" stroke-dasharray="4 5"/><path d="M${xy.join(' L')} L473 113 H23 Z" fill="var(--tint)" opacity=".8"/><polyline points="${xy.join(' ')}" fill="none" stroke="var(--green)" stroke-width="2.8" stroke-linejoin="round"/>${xy.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="4" fill="var(--card)" stroke="var(--green)" stroke-width="2.4"><title>${fmt(series[i].date)} · ${show(vals[i])} ${unit}</title></circle>`).join('')}</svg>
 <div class="between muted"><span>${fmt(series[0].date)} · ${show(vals[0])} ${unit}</span><span>${fmt(series.at(-1).date)} · ${show(vals.at(-1))} ${unit}</span></div>`
}
function average(a){return a.length?show(+(a.reduce((s,x)=>s+num(x.value),0)/a.length).toFixed(1)):'—'}
function progress(){
 const weights=ordered(db.weights),sessions=ordered(db.sessions),walks=ordered(db.walks);
 const lastWeek=a=>a.filter(x=>x.date>=shift(-6)&&x.date<=today()),cur=lastWeek(weights),prior=weights.filter(x=>x.date>=shift(-13)&&x.date<shift(-6));
 const recent=lastWeek(sessions),minutes=recent.reduce((s,x)=>s+(num(x.cardio)||0),0)+lastWeek(walks).reduce((s,x)=>s+num(x.value),0);
 const sets=history(metric),body=exercises[metric][8]==='кор',unit=body?'повт.':'кг';
 const points=sets.map(s=>({date:s.date,value:Math.max(...done(s,metric).map(x=>num(body?x.r:x.w)))}));
 const neck=ordered([...sessions,...db.archive]).filter(s=>present(s.before)).map(s=>({date:s.date,value:s.before}));
 const measurement=(list,kind,unit)=>list.length?`<details class="options space"><summary>Все записи · ${list.length} ${chev}</summary><div class="plot">${list.map(w=>`<div class="between"><span>${fmt(w.date,true)}</span>${btn(show(w.value)+' '+unit,'measure','link',`data-kind="${kind}" data-date="${w.date}"`)}</div>`).join('')}</div></details>`:'';
 return `<div class="page stack"><div class="between"><h1>Прогресс</h1><button class="link" data-go="2">${icon('book')}Журнал</button></div>
 <div class="muted">Последние 7 дней</div><div class="stats">${[[recent.filter(s=>count(s)>0).length+' / 3','Занятия'],[recent.reduce((s,x)=>s+count(x),0),'Подходы'],[minutes+' мин','Кардио и ходьба']].map(([n,t])=>`<div class="card"><small>${t}</small><div class="stat">${n}</div></div>`).join('')}</div>
 <section class="card pad"><div class="between"><h2>Вес тела</h2>${btn(icon('plus')+'Записать','measure','tinted','data-kind="weights"')}</div>
 <div class="stat space">${average(cur)} кг</div><div class="sub">Среднее за 7 дней · замеров ${cur.length} · предыдущие 7 дней ${average(prior)} кг (${prior.length})</div>
 ${trend(weights,'кг')}<p class="sub space">Взвешивайся утром после туалета, до завтрака. Сравнивай средние при нескольких замерах за каждую неделю.</p>${measurement(weights,'weights','кг')}</section>
 <section class="card pad"><h2>Рабочие веса и повторы</h2>
 <select aria-label="Упражнение" id="metric" class="space">${Object.entries(exercises).map(([id,e])=>`<option value="${id}" ${metric===id?'selected':''}>${e[0]}</option>`).join('')}</select>
 <p class="sub">${body?'Максимум повторов в подходе':'Самый тяжёлый отмеченный подход за день'} · ${shortUnit(metric)}. В скобках — запас.</p>
 ${trend(points,unit)}<div class="plot">${sets.slice(0,8).map(s=>`<div class="between"><span>${fmt(s.date)}</span><b class="right">${esc(result(s,metric))}</b></div>`).join('')}</div>
 ${db.archive.some(s=>s.items.some(x=>x.id===metric))?`<div class="historyline space">Excel · ${esc(ordered(db.archive).find(s=>s.items.some(x=>x.id===metric)).items.find(x=>x.id===metric).result)}</div>`:''}</section>
 <section class="card pad"><h2>Шея до разминки</h2>${trend(neck,'из 10')}<div class="plot">${sessions.filter(s=>[s.before,s.after,s.morning].some(present)).slice(0,5).map(s=>`<div><b>${fmt(s.date)}</b> · ${lineScores(s)}</div>`).join('')}</div></section>
 <section class="card pad"><div class="between"><h2>Быстрая ходьба</h2>${btn(icon('plus')+'Минуты','measure','tinted','data-kind="walks"')}</div><p class="sub">Сумма за день вне зала. В общую длительность кардио входят и лёгкие минуты на эллипсе.</p>${measurement(walks,'walks','мин')}
 <div class="sep"><h3>Эллипс</h3><div class="plot">${sessions.filter(s=>present(s.cardio)).slice(0,8).map(s=>`<div>${fmt(s.date)} · ${show(s.cardio)} мин · ${show(s.distance)} км · пульс ${show(s.pulse)} · уровень ${show(s.resistance)}</div>`).join('')||'<p class="sub">Результаты появятся после записи кардио.</p>'}</div></div></section></div>`
}
function render(top=false){
 const collapsed=top?[]:$$('details:is(.exercise,.routine):not([open])').map(e=>e.id||e.dataset.ex);
 const open=top?[]:$$('details[open]').map(e=>e.id||e.dataset.ex).filter(Boolean);
 document.documentElement.classList.toggle('dark',db.dark);
 $('#theme').innerHTML=icon(db.dark?'sun':'moon');
 $('#calendar').textContent=asDate(today()).toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'long'});
 const activeTab=page===2?3:page;
 $('#nav').innerHTML=[[0,'gym','Зал'],[1,'plan','План'],[3,'chart','Прогресс'],[4,'pulse','Здоровье']]
  .map(([i,k,t])=>`<button data-go="${i}" class="${i===activeTab?'active':''}" ${i===activeTab?'aria-current="page"':''}>${icon(k)}${t}</button>`).join('');
 $('#root').innerHTML=[training,plan,journal,progress,()=>Health.view()][page]();
 if(page===4)Health.mount();
 if(page===2)paintCloud();
 if(top)window.scrollTo(0,0);
 else $$('details').forEach(e=>{if(collapsed.includes(e.id||e.dataset.ex))e.open=false;else if(open.includes(e.id||e.dataset.ex))e.open=true});
}
function modal(name,body){
 const m=$('#modal');
 m.innerHTML=`<div class="between"><h2 id="modalHeading">${name}</h2>${btn(icon('x'),'close','icon','aria-label="Закрыть"')}</div><div class="space stack">${body}</div>`;
 if(!m.open)m.showModal()
}
const closeModal=()=>$('#modal').close();
function go(n){page=n;render(true)}
function updateCounts(){
 const d=draft(),v=count(d);
 if(!$('#counter'))return;
 $('#counter').textContent=v;$('#ringLine').setAttribute('stroke-dasharray',v/goal(d)*120+' 120');
 ids(d).forEach((id,j)=>{$('#ex-'+id).textContent=done(d,id).length+'/'+rounds(d,j)})
}
function tick(){
 if(!timerEnd)return;
 const left=Math.max(0,Math.ceil((timerEnd-Date.now())/1000));
 $('#left').textContent=left?Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'Готово';
 if(!left){timerEnd=0;$('#timerLabel').textContent='Отдых окончен'}
}
function startTimer(t){
 timerEnd=Date.now()+1000*t;
 $('#timer').innerHTML=`<div class="inline"><span id="timerLabel">Отдых</span><b id="left"></b>${btn('+15 с','extend')+btn(icon('x'),'cancelTimer','plain','aria-label="Закрыть таймер"')}</div>`;
 $('#timer').hidden=false;tick()
}
function cancelTimer(){timerEnd=0;$('#timer').hidden=true}
setInterval(tick,500);

function setAt(id,i){
 const d=draft();d.sets[id]??=[];return d.sets[id][i]??={w:'',r:'',rir:'',done:false}
}
function validNumber(x,min,max,whole=false){const n=num(x);return /^\d{1,5}([.,]\d{1,3})?$/.test(String(x))&&n>=min&&n<=max&&(!whole||Number.isInteger(n))}
function validRow(s,id){
 return (exercises[id][8]==='кор'||validNumber(s.w,0,999))&&validNumber(s.r,1,300,true)&&(s.rir===''||validNumber(s.rir,0,10,true))
}
function commitSet(id,i,b){
 const s=setAt(id,i),el=b.closest('.set');
 if(!s.done){
 if(draft().stop||[draft().before,draft().after].some(x=>present(x)&&num(x)>=7)){notify('Остановись. Сохрани уже выполненную часть.');return}
 if(!validRow(s,id)){notify(exercises[id][8]==='кор'?'Введи повторы на каждую сторону. Запас от 0 до 10 можно оставить пустым.':'Введи фактические кг и повторы. Без отягощения — 0 кг. Запас от 0 до 10 можно оставить пустым.');return}
 if(num(s.rir)<2)notify('Малый запас. Уменьши нагрузку в следующем подходе.')
 }
 s.done=!s.done;el.classList.toggle('done',s.done);b.setAttribute('aria-pressed',String(s.done));save();updateCounts()
}
function changed(d){return Object.values(d.sets).some(a=>a.some(x=>x&&(x.done||x.w||x.r||x.rir)))||Object.values(d.checks).some(Boolean)||d.before!=null||d.after!=null||d.stop||d.note||d.cardio||d.distance||d.pulse||d.resistance}
function changeShape(d,key,v){
 const target={...d,[key]:v};
 const omitted=Object.entries(d.sets).some(([id,a])=>a.some((x,i)=>x&&(x.done||x.w||x.r||x.rir)&&(!ids(target).includes(id)||i>=rounds(target,ids(target).indexOf(id)))));
 if(omitted){notify('В дополнительных подходах есть записи. Сохрани неполную тренировку в текущем режиме.');return}
 d[key]=v;if(!d.id&&key==='phase'){db.phase=v;updateDay()}
}
document.addEventListener('input',e=>{
 const el=e.target,{cell,field}=el.dataset;
 if(cell){
 const [id,i,k]=cell.split(':'),s=setAt(id,+i);s[k]=el.value;
 if(s.done){s.done=false;const row=el.closest('.set');row.classList.remove('done');row.querySelector('button').setAttribute('aria-pressed','false');updateCounts()}
 save()
 }else if(field&&el.tagName!=='SELECT'&&el.type!=='checkbox'&&el.type!=='date'){draft()[field]=el.value;save()}
});
document.addEventListener('change',e=>{
 const el=e.target,{field,move}=el.dataset;
 if(move){const d=draft();d.checks[move]=el.checked;save();const k=move.replace(/\d+$/,'');$('#'+k+'Count').textContent=routines[k].filter((_,i)=>d.checks[k+i]).length+' из '+routines[k].length}
 if(el.id==='metric'){metric=el.value;render();return}
 if(!field)return;
 const d=draft();
 if(field==='stop'){d.stop=el.checked;if(d.stop)cancelTimer();save();updateAdvice();return}
 if(field==='date'){if(validDate(el.value)&&el.value<=today())d.date=el.value;else notify('Выбери сегодняшнюю или прошедшую дату.')}
 else if(['phase','quick'].includes(field))changeShape(d,field,field==='phase'?+el.value:el.value==='1');
 else return;
 save();render()
});
function updateAdvice(){for(const k of ['#advice','#adviceBottom'])if($(k))$(k).innerHTML=advice(draft())}
function setScore(b){
 const {score,n}=b.dataset, k=+n;
 if(score.startsWith('am-')){
 const s=db.sessions.find(x=>x.id===score.slice(3));if(!s)return;
 s.morning=k;if(db.edit?.id===s.id)db.edit.morning=k;const recorded=save();
 const inLog=b.closest('details');render();if(inLog)$$('.history').find(el=>el.querySelector('[data-score="am-'+s.id+'"]'))?.setAttribute('open','');
 if(advice(s))modal('Утром после тренировки',advice(s)+btn('Понятно','close','primary'));
 else notify(recorded?'Утренняя оценка сохранена':'Скачай копию до закрытия страницы');return
 }
 const d=draft();d[score]=d[score]===k?null:k;save();
 $$('[data-score="'+score+'"]').forEach(el=>{el.classList.toggle('active',+el.dataset.n===d[score]);el.setAttribute('aria-pressed',String(+el.dataset.n===d[score]))});updateAdvice()
}
function finish(){
 const d=draft(),v=count(d);
 if(!validDate(d.date)||d.date>today())return notify('Проверь дату занятия.');
 if(!v&&!present(d.cardio)&&!d.stop&&!d.note)return notify('Заполни и отметь подход галочкой или запиши итог.');
 if(['cardio','pulse','distance','resistance'].some((k,i)=>d[k]!==''&&!validNumber(d[k],i===1?20:0,[720,250,300,999][i],i<2)))return notify('Проверь числовые поля эллипса.');
 if([d.pulse,d.distance,d.resistance].some(present)&&!(num(d.cardio)>0))return notify('Добавь длительность кардио.');
 if(db.sessions.some(s=>s.id!==d.id&&s.day===d.day&&s.date===d.date))return notify('Этот день уже записан. Открой запись в журнале или исправь дату.');
 const partial=ids(d).some(id=>rows(d,id).some(s=>s&&!s.done&&(s.w||s.r||s.rir)));
 modal(d.id?'Сохранить правки?':'Завершить занятие?',`<p>${fmt(d.date)} · ${labelDay(d.day)} · ${v} из ${goal(d)} подходов.</p>${partial?'<p class="warn">Есть заполненные строки без галочки. Они останутся в записи для редактирования, но не попадут в статистику.</p>':''}${advice(d)}${btn('Сохранить в журнал','commit','primary')+btn('Вернуться','close','secondary')}`)
}
function commit(){
 const d=draft(),old=!!d.id,s=JSON.parse(JSON.stringify(d));
 s.id??=globalThis.crypto?.randomUUID?.()||String(Date.now());
 db.sessions=db.sessions.filter(a=>a.id!==s.id);db.sessions.unshift(s);
 if(!old){delete db.drafts[d.day];if(count(s)>0)db.day=(d.day+1)%3}
 db.edit=null;cancelTimer();closeModal();
 if(s.stop)db.cleared=false;
 const ok=save();go(2);notify(ok?'Запись сохранена':'Скачай резервную копию до закрытия страницы')
}
function measure(kind,date){
 const existing=db[kind].find(x=>x.date===date);
 modal(kind==='weights'?'Утренний вес':'Ходьба за день',`<label>Дата<input type="date" id="measureDate" value="${date||today()}" max="${today()}"></label><label>${kind==='weights'?'Вес, кг':'Всего минут'}<input type="text" id="amount" inputmode="${kind==='weights'?'decimal':'numeric'}" maxlength="6" value="${esc(existing?.value)}"></label><p class="muted">Одна запись за дату. Для исправления выбери нужный день.</p><div id="validation" role="alert"></div>${btn('Сохранить','saveMeasure','primary',`data-kind="${kind}"`)}`)
}
function saveMeasure(kind,overwrite=false){
 const date=$('#measureDate').value,x=$('#amount').value,value=num(x),correct=kind==='weights'?validNumber(x,20,400):validNumber(x,0,1440,true);
 if(!correct||!validDate(date)||date>today()){$('#validation').textContent='Проверь дату и число.';return}
 const exists=db[kind].find(w=>w.date===date);
 if(exists&&!overwrite){$('#validation').innerHTML=`<p class="warn">За этот день уже есть запись ${show(exists.value)}. Заменить её на ${show(value)}?</p>${btn('Да, заменить','overwrite','secondary space',`data-kind="${kind}" data-date="${date}" data-val="${value}"`)}`;return}
 db[kind]=db[kind].filter(w=>w.date!==date);db[kind].push({date,value});const ok=save();closeModal();render();notify(ok?'Записано':'Скачай копию до закрытия страницы')
}
function download(){
 const {cloud,...portable}=db;
 const blob=new Blob([JSON.stringify(portable,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='one-more-'+today()+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)
}
const str=x=>typeof x==='string'&&x.length<=4000;
const allowedDay=x=>[0,1,2].includes(x);
const validScore=x=>x===null||(Number.isInteger(x)&&x>=0&&x<=10);
function common(s){return validDate(s.date)&&allowedDay(s.day)&&str(s.note)&&[s.before,s.after,s.morning].every(validScore)}
function validateSession(s,draftMode=false){
 if(!common(s)||!allowedDay(s.phase)||typeof s.quick!=='boolean'||typeof s.stop!=='boolean'||![s.cardio,s.pulse,s.resistance,s.distance].every(v=>str(v)&&(!v||/^\d{0,5}([.,]\d{0,3})?$/.test(v))))throw Error();
 if((!draftMode||s.id!==undefined)&&!(typeof s.id==='string'&&/^[a-zA-Z0-9-]{1,60}$/.test(s.id)))throw Error();
 if(!s.sets||Array.isArray(s.sets)||typeof s.sets!=='object'||!s.checks||typeof s.checks!=='object'||Object.keys(s.checks).some(k=>! /^(prep|ending)\d$/.test(k)))throw Error();
 for(const [id,a] of Object.entries(s.sets)){
 if(!days[s.day][3].includes(id)||!Array.isArray(a)||a.length>3||a.some(x=>x!==null&&(![x.w,x.r,x.rir].every(str)||typeof x.done!=='boolean'||(x.done&&!validRow(x,id)))))throw Error()
 }
 return s
}
function validateBackup(data){
 const archiveOnly=data.format==='ritm-archive-1';
 if(!archiveOnly&&data.format!=='ritm-1')throw Error();
 const archive=archiveOnly?data.sessions:data.archive;
 if(!Array.isArray(archive)||!archive.every(s=>common(s)&&Array.isArray(s.items)&&s.items.every(x=>str(x.name)&&str(x.result)&&str(x.id))))throw Error();
 if(!Array.isArray(data.weights)||!data.weights.every(w=>validDate(w.date)&&validNumber(w.value,20,400)))throw Error();
 if(archiveOnly)return {archive,weights:data.weights};
 if(!allowedDay(data.day)||!allowedDay(data.phase)||!Array.isArray(data.sessions)||!Array.isArray(data.walks)||!data.walks.every(w=>validDate(w.date)&&validNumber(w.value,0,1440,true)))throw Error();
 data.sessions.forEach(x=>validateSession(x));
 if(!data.drafts||typeof data.drafts!=='object'||Array.isArray(data.drafts))throw Error();
 for(const [key,d] of Object.entries(data.drafts)){if(!['0','1','2'].includes(key)||+key!==d.day||d.id!==undefined)throw Error();validateSession(d,true)}
 return {sessions:data.sessions,archive,weights:data.weights,walks:data.walks}
}
let pendingImport=null;
function mergeRecords(original,incoming,match){
 const r=original.slice();for(const x of incoming)if(!r.some(s=>match(s,x)))r.push(x);return r
}
function prepareImport(input){
 const data=validateBackup(input),merged={...db};let sum=0;
 for(const k of Object.keys(data)){
 merged[k]=mergeRecords(db[k],data[k],(s,x)=>k==='sessions'||k==='archive'?(s.date===x.date&&s.day===x.day)||(s.id&&s.id===x.id):s.date===x.date);
 sum+=merged[k].length-db[k].length
 }
 if(input.format==='ritm-1'){
  merged.drafts={...db.drafts};
  for(const [key,d] of Object.entries(input.drafts)){
   if(changed(d)&&(!merged.drafts[key]||!changed(merged.drafts[key]))){merged.drafts[key]=d;sum++}
  }
  if(!db.sessions.length&&!Object.values(db.drafts).some(changed)){merged.phase=input.phase;merged.day=input.day}
 }
 return {merged,sum}
}
$('#importer').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;e.target.value='';
 try{
 if(file.size>15e6)throw Error();
 const input=JSON.parse(await file.text(),(k,v)=>{if(['__proto__','constructor','prototype'].includes(k))throw Error();return v});
 const {sum}=prepareImport(input);
 pendingImport=input;
 modal('Перенос записей',`<p>Новых записей, замеров и черновиков — ${sum}. Совпадения по дню и дате будут пропущены. Черновики добавятся только на свободные дни.</p>${btn('Добавить записи','merge','primary')+btn('Отмена','close','secondary')}`)
 }catch{pendingImport=null;modal('Файл не распознан','<p>Выбери JSON из ONE MORE или файл history.json из прежнего дневника. Текущие записи сохранены.</p>'+btn('Закрыть','close','secondary'))}
});
$('#modal').addEventListener('close',()=>{pendingImport=null});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 const {act,go:target,day,score:sc,id,i,time,key,kind,date}=b.dataset;
 if(target!==undefined)return go(+target);
 if(day!==undefined){db.day=+day;updateDay();save();render(true);return}
 if(sc)return setScore(b);
 switch(act){
 case 'theme':db.dark=!db.dark;save();render();break;
 case 'close':closeModal();break;
 case 'review':modal('Возвращение в зал',`<p>При повторяющемся давлении в груди сначала обсуди симптомы с врачом. При новом или усилившемся давлении, одышке, холодном поте или внезапной слабости звони 112.</p><p>Начинай с первого этапа, если нет тревожных симптомов и врач не ограничил нагрузку.</p>${btn('Открыть дневник тренировок','resume','primary')+btn('Оставить на паузе','close','secondary')}`);break;
 case 'resume':db.cleared=true;save();closeModal();go(0);break;
 case 'pause':db.cleared=false;cancelTimer();save();go(0);break;
 case 'done':commitSet(id,+i,b);break;
 case 'tech':{const [name,pic,,,start,tag,how,cue]=exercises[id];modal(name,`<div>${img(pic,name,'')}<strong>${tag} · ${start}</strong></div><p>${how}</p><p class="note">${cue}</p>`);break}
 case 'showMove':{const [n,v,t,p]=routines[key][i];modal(n,img(p,n,'')+`<p>${v}. ${t}</p>`);break}
 case 'repeat':{
 const d=draft(),a=rows(d,id),w=a.find(x=>x&&validNumber(x.w,0,999))?.w??coachTarget(id)?.kg??previous(id,d)[1]?.w??exercises[id][3];
 $$('[data-cell^="'+id+':"][data-cell$=":w"]').forEach(el=>{if(!el.value){const row=setAt(id,+el.dataset.cell.split(':')[1]);row.w=String(w);el.value=String(w)}});save();notify('Заполнены только пустые поля кг. Проверь вес.');break}
 case 'timer':modal('Отдых между кругами',`<div class="inline timeropts">${[60,90,120].map(v=>btn(v+' с','rest','tinted',`data-time="${v}"`)).join('')}</div>`);break;
 case 'rest':closeModal();startTimer(+time);break;
 case 'extend':startTimer(Math.max(0,Math.ceil((timerEnd-Date.now())/1000))+15);break;
 case 'cancelTimer':cancelTimer();break;
 case 'finish':finish();break;
 case 'commit':commit();break;
 case 'edit':if(db.edit&&db.edit.id!==id){notify('Сначала закончи предыдущую правку во вкладке «Зал».');return}db.edit??=JSON.parse(JSON.stringify(db.sessions.find(s=>s.id===id)));save();go(0);break;
 case 'cancelEdit':modal('Выйти из правки?',btn('Отменить правки и выйти','discard','primary')+btn('Остаться','close','secondary'));break;
 case 'discard':db.edit=null;save();closeModal();go(2);break;
 case 'measure':measure(kind,date);break;
 case 'saveMeasure':saveMeasure(kind);break;
 case 'overwrite':saveMeasure(kind,$('#measureDate').value===date&&num($('#amount').value)===+b.dataset.val);break;
 case 'backup':modal('Копия данных','<p>Файл JSON содержит личные записи. Храни его в закрытой папке. Импорт добавляет завершённые тренировки, архив и замеры без замены существующих.</p>'+btn('Скачать JSON','export','primary')+btn('Загрузить JSON','import','secondary'));break;
 case 'export':download();closeModal();break;
 case 'import':closeModal();$('#importer').click();break;
 case 'merge':if(pendingImport){db=prepareImport(pendingImport).merged;pendingImport=null;const ok=save();closeModal();go(2);notify(ok?'Записи добавлены':'Скачай копию до закрытия страницы')}break
 }
});
function updateDay(){
 for(const [key,d] of Object.entries(db.drafts)){if(!changed(d)&&(d.date!==today()||d.phase!==db.phase))delete db.drafts[key]}
}
updateDay();render();save();
let seenDay=today();
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)return;
 if(seenDay!==today()){seenDay=today();updateDay();render()}tick()
});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
