(async()=>{
const wait=ms=>new Promise(r=>setTimeout(r,ms));while(!cur)await wait(100);
const put=(k,v)=>tx('kv','readwrite',s=>s.put(v,k)),get=k=>tx('kv','readonly',s=>s.get(k));
const bar=document.querySelectorAll('nav')[1],btn=(t,f)=>{const b=document.createElement('button');b.textContent=t;b.onclick=f;bar.append(b);return b};
btn('App PIN',async()=>{const p=prompt('New PIN (leave empty to remove)');if(p===null)return;await put('pin',p?await hash(p):'');toast(p?'PIN set':'PIN removed')});
const{url,key}=window.DIARY_CONFIG;if(!url||!key)return toast('Sync is off: add your keys to config.js');
const sb=supabase.createClient(url,key),gate=document.createElement('div');
gate.style.cssText='position:fixed;inset:0;z-index:25;background:var(--bg);display:flex;align-items:center;justify-content:center';
gate.innerHTML='<form style="display:grid;gap:10px;width:min(300px,85vw)"><h1>My Diary</h1><input id="em" type="email" placeholder="Email" autocomplete="username" required style="padding:10px"><input id="pw" type="password" placeholder="Password (8+ characters)" minlength="8" autocomplete="current-password" style="padding:10px"><button>Sign in</button><button type="button" id="up">Create account</button><button type="button" id="fg">Forgot password</button></form>';
let uid=null,busy,again,timer,entering,signingOut,recovering=location.hash.includes('type=recovery');
const say=r=>{if(r.error)toast(r.error.message);return!r.error},cred=()=>({email:$('#em').value,password:$('#pw').value}),check=r=>{if(r.error)throw r.error;return r.data};
const showGate=()=>{if(!gate.isConnected)document.body.append(gate);$('#cover').classList.add('open')};
const inBtn=btn('Sign in',showGate);inBtn.hidden=true;
const syncBtn=async()=>{inBtn.hidden=!!uid||recovering||!await get('owner')};
async function hasUnsynced(){if(Object.keys(timers).length)return true;if((await raw()).some(e=>e.dirty))return true;const at=await get('settingsAt');return!!(at&&at!==await get('settingsSent'))}
async function enter(id,runSync=true){if(!id||recovering)return false;if(uid===id)return true;if(entering)return entering;
entering=(async()=>{try{const owner=await get('owner');
if(owner&&owner!==id){if(await hasUnsynced()){await sb.auth.signOut({scope:'local'}).catch(()=>{});uid=null;showGate();await syncBtn();toast('Previous account has unsynced changes. Sign in with that account first or back up.');return false}
Object.values(timers).forEach(clearTimeout);timers={};cache={};for(const s of['entries','kv'])await tx(s,'readwrite',o=>o.clear());location.reload();return false}
if(!owner){for(const e of await raw())await tx('entries','readwrite',s=>s.put({...e,updated:e.updated||Date.now(),dirty:1}));await put('owner',id)}
uid=id;gate.remove();await syncBtn();if(runSync)sync();return true}finally{entering=null}})();
return entering}
async function path(date,p){return`${uid}/${date}/${await hash(p)}.jpg`}
const toData=b=>new Promise(r=>{const f=new FileReader;f.onload=()=>r(f.result);f.readAsDataURL(b)});
async function pull(){
for(let from=0;;from+=500){const rows=check(await sb.from('entries').select('*').order('date').range(from,from+499));
for(const r of rows){const local=await tx('entries','readonly',s=>s.get(r.date));if(timers[r.date]||local&&local.updated>=r.updated)continue;
const photos=[];for(const p of r.data.photos||[])photos.push(await toData(check(await sb.storage.from('photos').download(p))));
const e={...r.data,photos,updated:r.updated,dirty:0};
const saved=await new Promise((ok,no)=>{const t=db.transaction('entries','readwrite'),st=t.objectStore('entries'),req=st.get(r.date);let wrote=false;
req.onsuccess=()=>{const curLocal=req.result;if(!timers[r.date]&&(!curLocal||curLocal.updated<r.updated)){st.put(e);wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(saved&&cache[r.date]&&!timers[r.date]){for(const k of Object.keys(cache[r.date]))delete cache[r.date][k];Object.assign(cache[r.date],e)}}
if(rows.length<500)break}
const s=check(await sb.from('settings').select('*').maybeSingle());
if(s){const applied=await new Promise((ok,no)=>{const t=db.transaction('kv','readwrite'),st=t.objectStore('kv'),req=st.get('settingsAt');let wrote=false;
req.onsuccess=()=>{if(s.updated>(req.result||0)){st.put(s.data.habits,'habits');st.put(s.data.challenge,'challenge');st.put(s.data.theme,'theme');st.put(s.updated,'settingsAt');st.put(s.updated,'settingsSent');wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(applied){habits=s.data.habits;ch=s.data.challenge;theme=s.data.theme;cover()}}}
async function push(){
for(const e of(await raw()).filter(e=>e.dirty)){const paths=[];for(const p of e.photos||[]){const n=await path(e.date,p);check(await sb.storage.from('photos').upload(n,await(await fetch(p)).blob(),{upsert:true,contentType:'image/jpeg'}));paths.push(n)}
check(await sb.from('entries').upsert({user_id:uid,date:e.date,updated:e.updated,data:{...e,photos:paths,dirty:0}}));
const cleaned=await new Promise((ok,no)=>{const t=db.transaction('entries','readwrite'),st=t.objectStore('entries'),req=st.get(e.date);let wrote=false;
req.onsuccess=()=>{const now=req.result;if(now&&now.updated===e.updated){st.put({...now,dirty:0});wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(cleaned){if(cache[e.date]&&cache[e.date].updated===e.updated)cache[e.date].dirty=0;
try{const files=check(await sb.storage.from('photos').list(`${uid}/${e.date}`)).map(f=>`${uid}/${e.date}/${f.name}`).filter(f=>!paths.includes(f));if(files.length)await sb.storage.from('photos').remove(files)}catch{}}}
const snap=await new Promise((ok,no)=>{const t=db.transaction('kv','readonly'),st=t.objectStore('kv'),r={};let n=0;
for(const k of['settingsAt','settingsSent','habits','challenge','theme']){const q=st.get(k);q.onsuccess=()=>{r[k]=q.result;if(++n===5)ok(r)}}
t.onerror=t.onabort=()=>no(t.error)});
if(snap.settingsAt&&snap.settingsAt!==snap.settingsSent){check(await sb.from('settings').upsert({user_id:uid,updated:snap.settingsAt,data:{habits:snap.habits??habits,challenge:snap.challenge??null,theme:snap.theme??theme}}));await put('settingsSent',snap.settingsAt)}}
async function sync(manual){if(!navigator.onLine)return false;if(busy){again=1;return false}busy=1;let ok=true,err=null;
try{if(!uid){let session=null;
try{const res=await sb.auth.getSession();if(res.error&&!res.data?.session)throw res.error;session=res.data?.session}catch(e){err=e}
if(session){if(!await enter(session.user.id,false)){busy=0;return false}}
else{await syncBtn();if(await get('owner'))toast(err?'Sync failed: '+err.message:'Sign in to sync your saved changes');busy=0;return false}}
if(manual)await Promise.all(Object.keys(timers).map(k=>write(cache[k])));
try{await pull()}catch(e){ok=false;err=e}
try{await push()}catch(e){ok=false;err=err||e}
if(!document.activeElement?.matches('textarea,input'))render();
toast(ok?'Synced':'Sync failed: '+err.message)}catch(e){ok=false;toast('Sync failed: '+e.message)}busy=0;if(again){again=0;queueSync()}return ok}
window.queueSync=()=>{clearTimeout(timer);timer=setTimeout(()=>sync(),2500)};
addEventListener('online',()=>sync());document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
btn('Sync now',()=>sync(true));
btn('Sign out',async()=>{await Promise.all(Object.keys(timers).map(k=>write(cache[k])));if(busy||!await sync(true))return toast('Go online and let sync finish before signing out');signingOut=true;if(!say(await sb.auth.signOut())){signingOut=false;return}Object.values(timers).forEach(clearTimeout);timers={};cache={};for(const s of['entries','kv'])await tx(s,'readwrite',o=>o.clear());location.reload()});
document.body.append(gate);
const form=gate.firstChild;
form.onsubmit=async ev=>{ev.preventDefault();if(recovering){if(say(await sb.auth.updateUser({password:$('#pw').value}))){recovering=false;location.hash='';location.reload()}return}
const r=await sb.auth.signInWithPassword(cred());if(say(r))await enter(r.data.user.id)};
$('#up').onclick=async()=>{if(!form.reportValidity())return;const r=await sb.auth.signUp({...cred(),options:{emailRedirectTo:location.href.split('#')[0]}});if(say(r))toast('Check your email, then sign in')};
$('#fg').onclick=async()=>{if(say(await sb.auth.resetPasswordForEmail($('#em').value,{redirectTo:location.href.split('#')[0]})))toast('Reset link sent')};
const reset=()=>{recovering=true;showGate();$('#em').required=false;$('#pw').placeholder='Type a new password';form.querySelector('button').textContent='Save new password';syncBtn()};
sb.auth.onAuthStateChange((ev,session)=>{if(ev==='PASSWORD_RECOVERY')reset();else if(ev==='SIGNED_OUT'&&!signingOut){uid=null;syncBtn()}else if((ev==='SIGNED_IN'||ev==='TOKEN_REFRESHED'||ev==='INITIAL_SESSION')&&session&&!recovering&&!uid)setTimeout(()=>enter(session.user.id),0)});
let session=null;try{const{data}=await sb.auth.getSession();session=data?.session||null}catch{}
const owner=await get('owner');
if(recovering)reset();else if(session)await enter(session.user.id);else if(!navigator.onLine&&owner){uid=null;gate.remove();await syncBtn()}
})();
