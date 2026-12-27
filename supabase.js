(() => {
"use strict";
// Public frontend key; the database must enforce RLS.
const url="https://vklhzasjiqubmbfogomp.supabase.co", key="sb_publishable_wD4C_8JoTlndUT8s8W2EPg_nLPSdLyS";
try {
 if (!window.supabase?.createClient) throw new Error("Библиотека Supabase недоступна");
 window.gardenAuthReady = async () => {
  const response=await fetch(url+"/auth/v1/settings",{headers:{apikey:key},cache:"no-store",signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error("Auth settings unavailable");
  const settings=await response.json();
  return settings?.external?.google===true;
 };
 window.gardenCloud = window.supabase.createClient(url,key,{
  auth:{flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
 });
} catch(error) {
 window.gardenCloud=null;
 console.warn("Облачное сохранение недоступно:",error.message);
}
})();
