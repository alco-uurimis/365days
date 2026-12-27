(() => {
"use strict";
// This screen is only UI. Access is enforced by RLS on public.garden_content.
const $=id=>document.getElementById(id), cloud=window.gardenCloud;
let started=false,checking=false;
function show(message,{login=false,retry=false,logout=false}={}){
 $("gateStatus").textContent=message;
 $("gateLogin").hidden=!login;$("gateRetry").hidden=!retry;$("gateLogout").hidden=!logout;
}
async function check(){
 if(started||checking)return;checking=true;
 show("Проверяем доступ…");
 try{
  const {data:{session},error}=await cloud.auth.getSession();if(error)throw error;
  if(!session){show("Войди, чтобы открыть сад.",{login:true});return}
  const {data,error:failed}=await cloud.from("garden_content").select("content").eq("id",1).maybeSingle();
  if(failed)throw failed;
  if(!data){show("У этого аккаунта нет доступа.",{logout:true});return}
  started=true;$("gate").remove();
  document.title="365 дней с тобой";
  document.body.insertAdjacentHTML("afterbegin",data.content.markup);
  window.startGarden(data.content);
 }catch(error){
  console.warn(error?.message||error);
  if(!started)show("Не удалось проверить доступ. Проверь интернет и попробуй снова.",{retry:true,logout:true});
 }finally{checking=false}
}
if(!cloud){show("Не удалось загрузить вход. Обнови страницу.");return}
$("gateLogin").addEventListener("click",async()=>{
 show("Открываем вход через Google…");
 try{
  if(!(await window.gardenAuthReady())){show("Вход через Google ещё не включён в Supabase.",{login:true});return}
  const {error}=await cloud.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname,queryParams:{prompt:"select_account"}}});
  if(error)throw error;
 }catch(error){console.warn(error?.message);show("Не удалось открыть вход. Попробуй снова.",{login:true})}
});
$("gateRetry").addEventListener("click",check);
$("gateLogout").addEventListener("click",async()=>{await cloud.auth.signOut({scope:"local"});location.reload()});
// Logging out removes the letters from the page, not just from view.
cloud.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"&&started)location.reload()});
check();
})();
