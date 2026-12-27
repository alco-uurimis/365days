window.startGarden = content => {
"use strict";
const year=2027, months=content.months, $=id=>document.getElementById(id);
const storageKey="365-days-with-you-v1";
const canOpen=date=>date<=todayKey();
const {birthday,myBirthday}=content;
const isBirthday=date=>date===birthday||date===myBirthday;
const special=new Set(Object.keys(content.specialTitles));
const key=(m,d)=>year+"-"+String(m+1).padStart(2,"0")+"-"+String(d).padStart(2,"0");
const todayKey=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Tallinn",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const pretty=(date)=>new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
const dateIndex=k=>Math.round((Date.parse(k+"T00:00:00Z")-Date.UTC(year,0,1))/86400000);
const first="2027-01-01",last="2027-12-31", currentDay=()=>todayKey()<first?first:todayKey()>last?last:todayKey();
const text=(k)=>months[Number(k.slice(5,7))-1].messages[Number(k.slice(8))-1];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const emptyState=()=>({read:[],favorites:[],pendingRead:[],pendingFavorites:{}});
const validDate=d=>typeof d==="string"&&/^2027-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d&&d>=first&&d<=last&&canOpen(d);
function readState(storage){
 const result=emptyState();
 try{
  const v=JSON.parse(localStorage.getItem(storage)||"{}");
  if(Array.isArray(v.read))result.read=[...new Set(v.read.filter(validDate))];
  if(Array.isArray(v.favorites))result.favorites=[...new Set(v.favorites.filter(d=>result.read.includes(d)))];
  if(Array.isArray(v.pendingRead))result.pendingRead=[...new Set(v.pendingRead.filter(d=>result.read.includes(d)))];
  if(v.pendingFavorites&&typeof v.pendingFavorites==="object")for(const [d,f] of Object.entries(v.pendingFavorites))if(result.read.includes(d)&&typeof f==="boolean")result.pendingFavorites[d]=f;
 }catch{}
 return result;
}
const cloud=window.gardenCloud||null;
let account=null,activeStorage=storageKey,state=readState(storageKey),syncing=false,syncAgain=false,authReady=!cloud,authBusy=false,authEpoch=0;
function save(){try{localStorage.setItem(activeStorage,JSON.stringify(state));return true}catch{setAuthStatus("Не удалось сохранить на устройстве. Проверь свободное место и настройки браузера.");return false}}
function setAuthStatus(message,retry=false){$("authStatus").textContent=message;$("retrySync").hidden=!retry}
function accountUI(){
 $("loginButton").hidden=!!account;
 $("logoutButton").hidden=!account;
 $("loginButton").disabled=!authReady||!cloud||authBusy;
 $("logoutButton").disabled=authBusy;
 const guest=readState(storageKey);
 $("importGuest").hidden=!account||!guest.read.some(d=>!state.read.includes(d)||guest.favorites.includes(d)&&!state.favorites.includes(d));
}
function recordRead(date){
 if(!validDate(date)||state.read.includes(date))return false;
 state.read.push(date);if(account)state.pendingRead.push(date);
 save();if(account)requestSync();return true;
}
function toggleFavorite(date){
 if(!state.read.includes(date))return false;
 const fav=!state.favorites.includes(date);
 state.favorites=fav?[...state.favorites,date]:state.favorites.filter(d=>d!==date);
 if(account)state.pendingFavorites[date]=fav;
 save();if(account)requestSync();return fav;
}
function requestSync(){
 if(!account||!cloud)return;
 if(syncing){syncAgain=true;return}
 void syncProgress();
}
async function syncProgress(){
 if(!account||!cloud||syncing)return;
 const uid=account,epoch=authEpoch,local=state;
 syncing=true;syncAgain=false;
 const current=()=>account===uid&&authEpoch===epoch&&state===local;
 if(!current()){syncing=false;return}
 setAuthStatus("Синхронизация сада…");
 try{
  const loaded=await cloud.from("garden_progress").select("flower_date,is_favorite").eq("user_id",uid).order("flower_date");
  if(loaded.error)throw loaded.error;if(!current())return;
  const remote=new Map((loaded.data||[]).filter(r=>validDate(r.flower_date)).map(r=>[r.flower_date,!!r.is_favorite]));
  const union=[...new Set([...state.read,...remote.keys()])].filter(validDate);
  const added=union.filter(d=>!remote.has(d));
  state.read=union;
  if(added.length){
   // Any previously saved local flowers must survive a disconnected session.
   const rows=added.map(d=>({user_id:uid,flower_date:d}));
   state.pendingRead=[...new Set([...state.pendingRead,...added])];save();
   const inserted=await cloud.from("garden_progress").upsert(rows,{onConflict:"user_id,flower_date",ignoreDuplicates:true});
   if(inserted.error)throw inserted.error;if(!current())return;
   for(const d of added)remote.set(d,false);
  }
  state.pendingRead=state.pendingRead.filter(d=>!remote.has(d));
  for(const [d,f] of Object.entries({...state.pendingFavorites})){
   if(!current())return;
   if(!remote.has(d))continue;
   const update=await cloud.from("garden_progress").update({is_favorite:f}).eq("user_id",uid).eq("flower_date",d);
   if(update.error)throw update.error;if(!current())return;
   remote.set(d,f);if(state.pendingFavorites[d]===f)delete state.pendingFavorites[d];
  }
  // Server values win for confirmed favorites; queued changes always win locally.
  state.favorites=state.read.filter(d=>Object.hasOwn(state.pendingFavorites,d)?state.pendingFavorites[d]:remote.has(d)?remote.get(d):state.favorites.includes(d));
  save();accountUI();render();
  if($("favoritesDialog").open)renderFav();
  if($("noteDialog").open&&selected&&canOpen(selected)){
   const btn=$("noteBody").querySelector("[data-fav]");if(btn){const fav=state.favorites.includes(selected);btn.setAttribute("aria-pressed",String(fav));btn.textContent=fav?"♥ В избранном":"♡ В избранное"}
  }
  setAuthStatus(state.pendingRead.length||Object.keys(state.pendingFavorites).length?"Изменения сохранены на устройстве, ожидают синхронизации":"Прогресс сохранён в аккаунте");
 }catch(error){if(current()){save();setAuthStatus("Облако недоступно. Цветы сохранены на устройстве.",true);console.warn("Ошибка синхронизации:",error?.message||error)}}
 finally{syncing=false;if(syncAgain&&account){syncAgain=false;requestSync()}}
}
function switchAccount(session){
 const uid=session?.user?.id||null;
 authReady=true;authBusy=false;
 if(uid!==account){
  pendingBloom=null;pendingFinal=false;selected=null;gardenNewBloom=null;
  for(const id of ["noteDialog","wishDialog","favoritesDialog"])if($(id).open)$(id).close();
  save();authEpoch++;account=uid;activeStorage=uid?storageKey+":account:"+uid:storageKey;state=readState(activeStorage);
  accountUI();render();if(uid)requestSync();
 }
 accountUI();
 if(!uid)setAuthStatus(cloud?"Гостевой режим · прогресс на этом устройстве":"Облако недоступно · прогресс на устройстве");
}
function startCloud(){
 $("loginButton").addEventListener("click",async()=>{
  if(!cloud||authBusy)return;authBusy=true;accountUI();setAuthStatus("Открываем вход через Google…");
  try{
   if(window.gardenAuthReady&&!(await window.gardenAuthReady())){
    authBusy=false;accountUI();setAuthStatus("Вход через Google пока не настроен. Цветы сохраняются на устройстве.");return;
   }
   const redirectTo=location.origin+location.pathname;const {error}=await cloud.auth.signInWithOAuth({provider:"google",options:{redirectTo}});if(error)throw error}
  catch(error){authBusy=false;accountUI();setAuthStatus("Не удалось открыть вход через Google. Попробуй снова.");console.warn(error?.message)}
 });
 $("logoutButton").addEventListener("click",async()=>{
  if(!cloud||authBusy)return;authBusy=true;accountUI();save();
  try{const {error}=await cloud.auth.signOut({scope:"local"});if(error)throw error;switchAccount(null)}
  catch(error){authBusy=false;accountUI();setAuthStatus("Не удалось выйти. Попробуй снова.");console.warn(error?.message)}
 });
 $("retrySync").addEventListener("click",requestSync);
 $("importGuest").addEventListener("click",()=>{
  if(!account)return;const guest=readState(storageKey);
  for(const d of guest.read)if(!state.read.includes(d)){state.read.push(d);state.pendingRead.push(d)}
  for(const d of guest.favorites)if(!state.favorites.includes(d)){state.favorites.push(d);state.pendingFavorites[d]=true}
  save();accountUI();render();requestSync();
 });
 if(!cloud){accountUI();setAuthStatus("Облако недоступно · прогресс на устройстве");return}
 cloud.auth.onAuthStateChange((event,session)=>{setTimeout(()=>switchAccount(session),0)});
 cloud.auth.getSession().then(({data,error})=>{if(error)throw error;switchAccount(data.session)}).catch(()=>{authReady=true;accountUI();setAuthStatus("Не удалось восстановить вход. Можно продолжить без аккаунта.")});
 window.addEventListener("online",requestSync);window.addEventListener("focus",requestSync);
 setInterval(requestSync,60000);
}
let selected=null,gardenMonth=Number(currentDay().slice(5,7))-1,gardenNewBloom=null,pendingBloom=null;
const specialTitles=content.specialTitles;
const milestoneLetters=content.milestoneLetters;
const seasonNames=["Зима","Весна","Лето","Осень"];
const seasonIds=["winter","spring","summer","autumn"];
function applySeason(){
 const m=Number(todayKey().slice(5,7)),i=m<=2||m===12?0:m<=5?1:m<=8?2:3;
 const hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Tallinn",hour:"2-digit",hourCycle:"h23"}).format(new Date()));
 const time=hour<6||hour>=21?"night":hour<10?"morning":hour>=18?"evening":"day";
 document.body.dataset.season=seasonIds[i];document.body.dataset.time=time;
 $("seasonLabel").textContent=seasonNames[i]+" · "+months[Number(currentDay().slice(5,7))-1].name;
 const decor=$("seasonDecor"),k=i+":"+time;
 if(decor.dataset.key!==k){decor.dataset.key=k;const glyph=time==="night"?"✦":i===0?"❄":i===1?"✿":i===2?"✧":"🍂";decor.innerHTML=Array.from({length:14},(_,j)=>'<i style="--left:'+((j*43)%98)+'%;--top:'+((j*29)%96)+'%;--delay:-'+j*.9+'s;--duration:'+(12+j%7)+'s">'+glyph+'</i>').join("")}
}
const allDates=months.flatMap((m,i)=>m.messages.map((_,j)=>key(i,j+1)));
function render(){
 applySeason();const today=todayKey(),d=currentDay(),seen=state.read.includes(d),missed=allDates.filter(k=>k<today&&canOpen(k)&&!state.read.includes(k));
 $("nextDate").textContent=today<first?"Первый цветок — "+pretty(first):"Твой сад ждёт тебя";
 $("dailyTitle").textContent=today<first?"Сад проснётся 1 января":today>last?"Твой цветущий год":seen?"Сегодняшний цветок в букете":"Твоё послание ждёт тебя";
 $("dailyStatus").textContent=today<first?"Каждый день 2027 года — один новый цветок.":seen&&today<last?"Следующий цветок — "+pretty(allDates[dateIndex(d)+1])+".":pretty(d);
 $("gardenToday").textContent=today<first?"Первый цветок":seen?"Прочитать снова":"Раскрыть цветок";
 $("missedBtn").hidden=!missed.length;$("missedBtn").textContent="Пропущенные цветы · "+missed.length;$("missedBtn").dataset.date=missed[0]||"";
 gardenRender();
}
function openNote(date){
 if(!allDates.includes(date))return;
 if(pendingBloom&&pendingBloom!==date)commitBloom();
 selected=date;const locked=!canOpen(date),fav=state.favorites.includes(date),newly=!locked&&!state.read.includes(date);
 if(newly){pendingBloom=date;gardenMonth=Number(date.slice(5,7))-1;gardenNewBloom=date;recordRead(date);render();if(state.read.length===365)pendingFinal=true;}
 const inner=locked?'<div class="note-content"><span class="lock-emblem">✧</span><p class="eyebrow">ЦВЕТОК ЕЩЁ НЕ РАСКРЫЛСЯ</p><h2>'+esc(pretty(date))+'</h2><p class="lock-copy">Послание станет доступно в этот день.</p></div>':'<div class="note-content'+(special.has(date)?' special-note':'')+'"><p class="eyebrow">'+esc(specialTitles[date]||months[Number(date.slice(5,7))-1].theme||"Твоё послание")+'</p><h2>'+esc(pretty(date).replace(/ 2027 г\.$/,""))+'</h2><div class="note-flower'+(newly?' opening-flower':'')+'">'+flowerImage(date)+'</div><p class="flower-name">'+esc(flowerSpec(date).name)+'</p><p class="note-text">'+esc(text(date))+'</p>'+(date===last?"":'<p class="signature">'+esc(content.signature)+'</p>')+'<div class="note-actions"><button data-fav aria-pressed="'+fav+'">'+(fav?"♥ В избранном":"♡ В избранное")+'</button><button class="primary" data-close-note>'+(newly?'Добавить в букет':'Закрыть')+'</button></div></div>';
 $("noteBody").innerHTML=inner;
 if($("favoritesDialog").open)$("favoritesDialog").close();
 if(!$("noteDialog").open)$("noteDialog").showModal();
}
function commitBloom(){
 const d=pendingBloom;if(!d||!canOpen(d))return;pendingBloom=null;
 if(!state.read.includes(d))recordRead(d);
}
function renderFav(){const arr=state.favorites.filter(canOpen).sort();$("favoritesList").innerHTML=arr.length?'<div class="favorites-list">'+arr.map(k=>'<button class="fav-item" data-fav-date="'+k+'"><strong>'+k.slice(8)+'.'+k.slice(5,7)+'</strong><span>'+esc(text(k))+'</span></button>').join("")+'</div>':'<p class="empty">Сохраняй любимые записки сердечком, чтобы возвращаться к ним в любое время.</p>'}
const dailyDate=()=>currentDay();
$("todayBtn").addEventListener("click",()=>goTo("garden"));
$("closeNote").addEventListener("click",()=>$("noteDialog").close());
$("closeFav").addEventListener("click",()=>$("favoritesDialog").close());
$("favoritesBtn").addEventListener("click",()=>{renderFav();$("favoritesDialog").showModal()});
$("noteBody").addEventListener("click",e=>{
 if(e.target.closest("[data-close-note]"))$("noteDialog").close();
 const btn=e.target.closest("[data-fav]");if(btn&&selected&&canOpen(selected)){
 const fav=toggleFavorite(selected);btn.setAttribute("aria-pressed",String(fav));btn.textContent=fav?"♥ В избранном":"♡ В избранное";
 }
});
$("favoritesList").addEventListener("click",e=>{const t=e.target.closest("[data-fav-date]");if(t)openNote(t.dataset.favDate)});
[$("noteDialog"),$("favoritesDialog")].forEach(d=>d.addEventListener("click",e=>{if(e.target===d)d.close()}));

const flowerNames=["Роза","Пион","Лилия","Тюльпан","Ирис","Георгин","Ранункулюс","Гортензия","Орхидея","Ромашка","Подсолнух","Мак","Гвоздика","Космея","Анемон","Сакура"];
function flowerSpec(date){
 const n=dateIndex(date),type=(content.flowerTypes[date]??(n*7)%16),variant=Math.floor(n/16),hue=(variant-11)*3+(date===birthday?11:0),rotation=(n*17)%29-14;
 return {type,name:flowerNames[type],hue,rotation,src:"assets/flowers/"+String(type+1).padStart(2,"0")+".webp",saturation:0.91+(n%7)*.035};
}
function flowerImage(date){
 const f=flowerSpec(date);
 return '<img class="botanical-flower" src="'+f.src+'" alt="" draggable="false" style="--hue:'+f.hue+'deg;--rot:'+f.rotation+'deg;--sat:'+f.saturation+'" decoding="async">';
}
let bouquetRenderKey="",pendingFinal=false,celebrationTimer=0;
function stopCelebration(){
 clearTimeout(celebrationTimer);$("livingArt").classList.remove("celebrating");$("completionMessage").classList.remove("reveal-final");$("celebrationPetals").innerHTML="";
}
function celebrate(){
 stopCelebration();
 if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const art=$("livingArt");
 const colors=["#e9b5cf","#c7b9ee","#fff5d5","#97c8ae","#f2c5ad"];
 $("celebrationPetals").innerHTML=Array.from({length:36},(_,i)=>{
 const a=(i*2.399963),r=28+(i%11)*4.8;
 const dx=Math.cos(a)*r,dy=Math.sin(a)*r*.9-8;
 return '<i style="--dx:'+dx+'vw;--dy:'+dy+'vw;--petal:'+colors[i%colors.length]+';--spin:'+((i%2?-1:1)*(120+i*19))+'deg;--delay:'+(.65+(i%10)*.065)+'s;--petal-size:'+(7+i%5*2)+'px"></i>';
 }).join("");
 void art.offsetWidth;
 art.classList.add("celebrating");$("completionMessage").classList.add("reveal-final");
 celebrationTimer=setTimeout(stopCelebration,4000);
}
function setBouquetView(n){
 const full=n===365;
 $("livingArt").classList.toggle("wrapped",n>=8);$("livingArt").classList.toggle("small-bouquet",n<8);
 const portion=Math.sqrt(n/365);
 $("livingArt").style.setProperty("--wrap-width",(44+28*portion)+"%");
 $("livingArt").style.setProperty("--wrap-height",(50+9*portion)+"%");
 $("livingArt").classList.toggle("completed",full);
 $("completionMessage").hidden=!full;
 $("replayFinal").hidden=!full;
 $("ribbonBow").hidden=n===0||n>=8;
}
$("replayFinal").addEventListener("click",()=>{$("livingArt").scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});requestAnimationFrame(()=>requestAnimationFrame(celebrate))});
$("noteDialog").addEventListener("close",()=>{
 const d=pendingBloom,source=$("noteBody").querySelector(".note-flower img");const rect=source?.getBoundingClientRect();
 commitBloom();
 if(d){
 goTo("garden");
 requestAnimationFrame(()=>{const target=$("headLayer").querySelector('[data-flower-date="'+d+'"]');if(!target){pendingFinal=false;return;}
 if(matchMedia("(prefers-reduced-motion: reduce)").matches){target.scrollIntoView({block:"center"});pendingFinal=false;return}
 target.scrollIntoView({block:"center",behavior:"auto"});
 const t=target.getBoundingClientRect(),f=document.createElement("img");f.src=flowerSpec(d).src;f.className="flying-flower";document.body.append(f);
 const fromX=rect&&rect.width?rect.left+rect.width/2:innerWidth/2,fromY=rect&&rect.height?rect.top+rect.height/2:innerHeight*.28;
 f.style.cssText+=";left:"+fromX+"px;top:"+fromY+"px";
 target.style.visibility="hidden";
 const finish=()=>{f.remove();target.style.visibility="";if(pendingFinal){pendingFinal=false;celebrate()}};
 if(f.animate){const a=f.animate([{transform:"translate(-50%,-50%) scale(1)",opacity:1},{transform:"translate(calc(-50% + "+(t.left+t.width/2-fromX)+"px),calc(-50% + "+(t.top+t.height/2-fromY)+"px)) scale("+Math.max(.15,t.width/90)+")",opacity:1}],{duration:850,easing:"cubic-bezier(.25,.65,.3,1)",fill:"forwards"});a.onfinish=finish;a.oncancel=finish;}else finish();
 });
 }else if(pendingFinal){pendingFinal=false;celebrate()}
});
function renderLivingBouquet(read){
 const dates=state.read.filter(d=>read.has(d)).sort(),n=dates.length,key=dates.join("|");
 $("bouquetEmpty").hidden=n>0;
 $("gardenSceneText").textContent=n===365?"Все 365 дней — твой большой букет готов!":n===0?"Твой первый цветок ещё ждёт тебя.":n===1?"Появился первый цветок.":"Букет становится полнее с каждым письмом.";
 setBouquetView(n);
 if(key===bouquetRenderKey)return;bouquetRenderKey=key;
 const extent=.43+.57*Math.sqrt(n/365);
 const focalSlots=[
 [43,15,12],[56,18,14],[28,22,12],[39,28,16],[65,29,15],[77,39,12],
 [46,41,17],[24,41,13],[60,47,15],[33,51,14],[73,50,12],[47,55,14],
 [18,31,9],[83,31,9],[69,17,10],[34,11,9],[53,30,12],[17,46,9],
 [86,44,8],[30,34,11],[65,39,12],[54,57,11],[38,58,10],[77,24,9],
 [19,22,8],[56,10,9],[45,22,11],[25,52,10],[69,55,10],[81,49,9]
 ];
 // Put a selection of larger focal blooms on top of a foundation of smaller flowers.
 const focalCount=n>=40?Math.min(focalSlots.length,Math.floor(n/10)):0;
 const focalTypes=[1,7,0,6,4,8,1,5,7,2,6,0,9,10,15,4,3,13,12,5,14,1,7,8,15,6,2,0,9,4];
 const focalDates=[],remaining=new Set(dates);
 for(let i=0;i<focalCount;i++){
 const type=focalTypes[i];
 const candidates=Array.from(remaining).filter(date=>flowerSpec(date).type===type);
 const selected=candidates.find(isBirthday)||candidates.sort((a,b)=>Math.abs(flowerSpec(a).hue)-Math.abs(flowerSpec(b).hue)||((dateIndex(a)*19)%31)-((dateIndex(b)*19)%31))[0]||remaining.values().next().value;
 if(selected){focalDates.push(selected);remaining.delete(selected)}
 }
 const focalMap=new Map(focalDates.map((date,i)=>[date,focalSlots[i]]));
 const filler=dates.filter(date=>!focalMap.has(date));
 const spots=filler.map((date,i)=>{
 const f=flowerSpec(date),a=i*2.399963229728653+0.6,fraction=filler.length<=1?0:Math.sqrt((i+.35)/filler.length);
 const r=1+.09*Math.sin(a*3+1.1)+.045*Math.cos(a*5),jitter=((dateIndex(date)*41)%19-9)*.13;
 const x=50+33*extent*fraction*Math.cos(a)*r+jitter;
 const y=34+24*extent*fraction*Math.sin(a)*r+0.8*Math.sin(a*2)+jitter*.4;
 const base=n<15?Math.min(24,30/Math.pow(Math.max(1,n),.24)):Math.max(4.0,12.9/Math.pow(n/15,.30));
 const size=base*(.65+((dateIndex(date)*47)%85)/100);
 return {date,x,y,s:size,accent:false};
 });
 focalDates.forEach(date=>{
 const [x,y,size]=focalMap.get(date);
 spots.push({date,x:50+(x-50)*extent,y:34+(y-34)*extent,s:size*(.76+.24*extent),accent:true});
 });
 // Real sprigs provide a loose botanical outline and a frame around the bouquet.
 const foliage=[
 [24,19,-68,25,1],[76,18,12,23,1],[48,15,-34,20,2],[13,33,-106,20,2],
 [84,35,23,20,1],[21,47,-105,24,3],[79,52,40,22,3],[36,57,-115,20,1],
 [62,56,35,19,3],[57,17,-28,17,3],[18,26,-100,16,3],[82,26,10,20,2],
 [45,13,-48,17,1],[15,43,-125,16,1],[85,46,63,15,1],[29,55,-86,17,2]
 ];
 const count=n?Math.min(foliage.length,Math.max(2,Math.ceil(n/12)+2)):0;
 $("leafLayer").innerHTML=foliage.slice(0,count).map(([x,y,a,w,kind])=>{
 const xx=50+(x-50)*extent,yy=34+(y-34)*extent,sz=w*(.6+.4*extent);
 return '<img class="bouquet-sprig" src="assets/arrangement/part-'+kind+'.webp" alt="" draggable="false" style="--x:'+xx+'%;--y:'+yy+'%;--angle:'+a+'deg;--leafSize:'+sz+'%">';
 }).join("");
 // Visible stem fan for a small bouquet; paper hides the stems when the bouquet becomes larger.
 $("stemLayer").innerHTML=spots.slice(0,Math.min(spots.length,48)).map(v=>{
 const dx=(v.x-50)*.88,dy=76-v.y;
 return '<span class="bouquet-stem" style="--length:'+Math.hypot(dx,dy)+'%;--angle:'+Math.atan2(dx,dy)*180/Math.PI+'deg"></span>';
 }).join("");
 $("headLayer").innerHTML=spots.sort((a,b)=>Number(a.accent)-Number(b.accent)||a.y-b.y).map((v,i)=>{
 const f=flowerSpec(v.date),isNew=v.date===gardenNewBloom,featured=n===365&&(v.accent||i%6===0);
 return '<button class="bouquet-head'+(v.accent?' accent-bloom':'')+(isBirthday(v.date)?' birthday-head':'')+(isNew?' new-head':'')+(featured?' featured-bloom':'')+'" data-flower-date="'+v.date+'"'+(n>40?' tabindex="-1"':'')+' aria-label="'+esc(pretty(v.date)+", "+f.name)+'" title="'+esc(pretty(v.date)+", "+f.name)+'" style="--x:'+v.x+'%;--y:'+v.y+'%;--size:'+v.s+'%;--bloom-delay:'+(.15+(i%17)*.055)+'s">'+flowerImage(v.date)+'</button>';
 }).join("");
}
function gardenRender(){
 const today=todayKey(),read=new Set(state.read.filter(canOpen)),count=months[gardenMonth].messages.length;
 $("gardenTotal").textContent=read.size;$("growthFill").style.width=(read.size/365*100)+"%";$("gardenMonthSelect").value=String(gardenMonth);
 $("gardenPrev").disabled=gardenMonth===0;$("gardenNext").disabled=gardenMonth===11;
 const opened=months[gardenMonth].messages.filter((_,i)=>read.has(key(gardenMonth,i+1))).length;
 $("bedStatus").textContent=opened+" / "+count+" цветов";

 $("gardenBed").innerHTML=months[gardenMonth].messages.map((_,i)=>{
   const date=key(gardenMonth,i+1),seen=read.has(date),available=canOpen(date),extra=special.has(date),f=flowerSpec(date);
   const name=pretty(date)+", "+f.name+", "+(seen?"в букете":available?"можно открыть":"ждёт своего дня")+(date===birthday?content.birthdayLabel:date===myBirthday?content.myBirthdayLabel:extra?", особая дата":"");
   return '<button class="garden-plant '+(seen?"bloom":available?"sprouting":"seeded")+(extra?" special":"")+(isBirthday(date)?" birthday-flower":"")+(seen&&date===gardenNewBloom?" new-bloom":"")+'" data-garden-date="'+date+'" aria-label="'+esc(name)+'" title="'+esc(f.name)+'">'+flowerImage(date)+'<span class="date">'+(i+1)+'</span>'+(isBirthday(date)?'<span class="flower-mark" aria-hidden="true">✦</span>':seen?'<span class="flower-check" aria-hidden="true">✓</span>':extra?'<span class="flower-mark" aria-hidden="true">✧</span>':'')+'</button>';
 }).join("");
 renderLivingBouquet(read);renderExtras(read);
 if(!$("gardenYear").hidden){
 $("gardenYear").innerHTML=months.map((m,i)=>{
   const n=m.messages.filter((_,j)=>read.has(key(i,j+1))).length;
   return '<button class="overview-bed" data-garden-month="'+i+'" aria-label="'+esc(m.name+": "+n+" цветов из "+m.messages.length)+'"><strong>'+esc(m.name)+'</strong><small>'+n+' / '+m.messages.length+'</small><span class="mini-flowers" aria-hidden="true">'+m.messages.map((_,j)=>'<i class="'+(read.has(key(i,j+1))?"on":"")+(isBirthday(key(i,j+1))?" bday-dot":"")+'"></i>').join("")+'</span></button>';
 }).join("");
 }
}
function scrollGarden(){goTo("garden");}
$("gardenMonthSelect").innerHTML=months.map((m,i)=>'<option value="'+i+'">'+esc(m.name)+'</option>').join("");
$("gardenMonthSelect").addEventListener("change",e=>{gardenMonth=Number(e.target.value);gardenNewBloom=null;gardenRender()});
$("gardenPrev").addEventListener("click",()=>{if(gardenMonth>0){gardenMonth--;gardenNewBloom=null;gardenRender()}});
$("gardenNext").addEventListener("click",()=>{if(gardenMonth<11){gardenMonth++;gardenNewBloom=null;gardenRender()}});
$("gardenBed").addEventListener("click",e=>{const t=e.target.closest("[data-garden-date]");if(t)openNote(t.dataset.gardenDate)});
$("headLayer").addEventListener("click",e=>{const t=e.target.closest("[data-flower-date]");if(t)openNote(t.dataset.flowerDate)});
$("gardenToday").addEventListener("click",()=>openNote(dailyDate()));$("missedBtn").addEventListener("click",()=>openNote($("missedBtn").dataset.date));
$("showGardenYear").addEventListener("click",()=>{const el=$("gardenYear");el.hidden=!el.hidden;$("showGardenYear").setAttribute("aria-expanded",String(!el.hidden));$("showGardenYear").textContent=el.hidden?"Все месяцы":"Свернуть";gardenRender()});
$("gardenYear").addEventListener("click",e=>{const t=e.target.closest("[data-garden-month]");if(t){gardenMonth=Number(t.dataset.gardenMonth);gardenNewBloom=null;gardenRender();$("gardenBed").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"center"})}});
const meanings=["Нежность и любовь","Тёплое признание","Искренность","Радость встречи","Вдохновение","Индивидуальность","Очарование","Благодарность","Особенная красота","Простое счастье","Солнечное тепло","Мечты","Забота","Лёгкость","Ожидание","Новые начала"];
function showWish(title,msg){$("wishBody").innerHTML='<div class="note-content"><h2>'+esc(title)+'</h2><p class="note-text">'+esc(msg)+'</p><p class="signature">'+esc(content.signature)+'</p></div>';$("wishDialog").showModal()}
function renderExtras(read){
 const n=read.size,types=new Set([...read].map(d=>flowerSpec(d).type));
 $("collectionTotal").textContent=types.size+" / "+flowerNames.length;
 $("collection").innerHTML=flowerNames.map((name,i)=>'<div class="specimen '+(types.has(i)?"":"undiscovered")+'"><img loading="lazy" src="assets/flowers/'+String(i+1).padStart(2,"0")+'.webp" alt=""><strong>'+esc(name)+'</strong><small>'+esc(types.has(i)?meanings[i]:"Ещё не раскрыт")+'</small></div>').join("");
 $("specialDays").innerHTML=Object.entries(specialTitles).map(([d,title])=>'<button data-special="'+d+'"><span>'+esc(pretty(d).replace(/ 2027 г\.$/,""))+'</span><strong>'+esc(title)+'</strong><small>'+(read.has(d)?"В букете":canOpen(d)?"Открыть":"✧")+'</small></button>').join("");
 $("milestones").innerHTML='<h4>Сюрпризы сада</h4><div class="milestone-list">'+Object.keys(milestoneLetters).map(k=>'<button data-milestone="'+k+'" '+(n<Number(k)?"disabled":"")+' aria-label="'+k+' цветов — '+(n<Number(k)?"ещё закрыто":"открыть сюрприз")+'">'+(n>=Number(k)?"✿ ":"✧ ")+k+'</button>').join("")+'</div>';
 if(n>=30&&!$("milestones").querySelector(".reward-flower")){$("milestones").insertAdjacentHTML("beforeend",'<button class="reward-flower" data-milestone="30"><img src="assets/flowers/16.webp" alt="">Ветка сакуры — особенный подарок</button>')}
 if(n<100)$("livingArt").querySelector(".garden-butterfly")?.remove();
 if(n>=100&&!$("livingArt").querySelector(".garden-butterfly")){const b=document.createElement("button");b.className="garden-butterfly";b.textContent="🦋";b.setAttribute("aria-label","Послание бабочки");b.onclick=()=>showWish(...content.butterfly);$("livingArt").append(b)}
}
$("specialDays").addEventListener("click",e=>{const b=e.target.closest("[data-special]");if(b)openNote(b.dataset.special)});
$("milestones").addEventListener("click",e=>{const b=e.target.closest("[data-milestone]");if(b&&!b.disabled)showWish(...milestoneLetters[b.dataset.milestone])});
$("closeWish").addEventListener("click",()=>$("wishDialog").close());
$("wishDialog").addEventListener("click",e=>{if(e.target===$("wishDialog"))$("wishDialog").close()});
setInterval(()=>{if(!$("noteDialog").open)render()},60000);

const routes=["home","garden"];
function showRoute(){
 const raw=location.hash.slice(1),route=["calendar","bouquet","new-year"].includes(raw)?"garden":routes.includes(raw)?raw:"home";
 routes.forEach(id=>$(id).hidden=id!==route);
 document.querySelectorAll("[data-route]").forEach(a=>{if(a.dataset.route===route)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
 window.scrollTo({top:0,behavior:"instant"});
}
function goTo(route){if(location.hash==="#"+route){showRoute()}else location.hash=route}
window.addEventListener("hashchange",showRoute);
showRoute();

let previous=todayKey();setInterval(()=>{const current=todayKey();if(current!==previous){previous=current;render()}},15000);
render();

startCloud();
};
