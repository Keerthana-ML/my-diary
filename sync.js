(async()=>{
const wait=ms=>new Promise(r=>setTimeout(r,ms));while(!cur)await wait(100);
const put=(k,v)=>tx('kv','readwrite',s=>s.put(v,k)),get=k=>tx('kv','readonly',s=>s.get(k));
const bar=document.querySelectorAll('nav')[1],btn=(t,f)=>{const b=document.createElement('button');b.textContent=t;b.onclick=f;bar.append(b);return b};
btn('App PIN',async()=>{await window.diaryPin.setup(await window.diaryPin.hasPin()?'change':'setup')});
const{url,key}=window.DIARY_CONFIG;if(!url||!key)return toast('Sync is off: add your keys to config.js');
const sb=supabase.createClient(url,key),gate=document.createElement('div');
gate.id='authGate';
gate.style.cssText='position:fixed;inset:0;z-index:25;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:16px';
gate.innerHTML='<form style="display:grid;gap:10px;width:min(320px,90vw);background:#fffcf4;padding:22px;border-radius:18px;border:1.5px solid var(--s);box-shadow:0 10px 28px #4a3a5a2e"><h1>My Diary</h1><input id="em" type="email" placeholder="Email" autocomplete="username" required style="padding:10px;border:1px solid var(--s);border-radius:12px"><input id="pw" type="password" placeholder="Password (8+ characters)" minlength="8" autocomplete="current-password" required style="padding:10px;border:1px solid var(--s);border-radius:12px"><input id="pw2" type="password" placeholder="Confirm password" minlength="8" autocomplete="new-password" hidden style="padding:10px;border:1px solid var(--s);border-radius:12px"><button id="goAuth" type="submit" style="background:var(--a);color:#fff">Sign in</button><button type="button" id="up">Create account</button><button type="button" id="fg">Forgot password</button></form>';
let uid=null,busy,again,timer,entering,signingOut,signUpMode=false,recovering=location.hash.includes('type=recovery');
const say=r=>{if(r.error)toast(r.error.message);return!r.error},cred=()=>({email:$('#em').value.trim(),password:$('#pw').value}),check=r=>{if(r.error)throw r.error;return r.data};
const showGate=()=>{window.diaryPin?.lock();if(!gate.isConnected)document.body.append(gate)};
const inBtn=btn('Sign in',showGate);inBtn.hidden=true;
const syncBtn=async()=>{inBtn.hidden=!!uid||recovering||!await get('owner')};
async function hasUnsynced(){if(Object.keys(timers).length)return true;if((await raw()).some(e=>e.dirty))return true;const at=await get('settingsAt');if(at&&at!==await get('settingsSent'))return true;const p=await get('pin');return!!(p&&p.v===1&&p.updated!==await get('pinSent'))}
async function pullPin(){
const p=check(await sb.from('user_pins').select('*').maybeSingle());
if(!p)return;
await new Promise((ok,no)=>{const t=db.transaction('kv','readwrite'),st=t.objectStore('kv'),q=st.get('pin');
q.onsuccess=()=>{const curPin=q.result,curAt=curPin&&typeof curPin==='object'?(curPin.updated||0):0;
if(p.updated>curAt){st.put({v:1,salt:p.pin_salt,hash:p.pin_hash,iter:p.iterations||100000,updated:p.updated},'pin');st.put(p.updated,'pinSent')}};
t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error)})}
async function enter(id,runSync=true){if(!id||recovering)return false;if(uid===id)return true;if(entering)return entering;
entering=(async()=>{try{window.diaryPin?.lock();const owner=await get('owner');
if(owner&&owner!==id){if(await hasUnsynced()){await sb.auth.signOut({scope:'local'}).catch(()=>{});uid=null;showGate();await syncBtn();toast('Previous account has unsynced changes. Sign in with that account first or back up.');return false}
Object.values(timers).forEach(clearTimeout);timers={};cache={};for(const s of['entries','kv'])await tx(s,'readwrite',o=>o.clear());location.reload();return false}
if(!owner){for(const e of await raw())await tx('entries','readwrite',s=>s.put({...e,updated:e.updated||Date.now(),dirty:1}));await put('owner',id)}
uid=id;gate.remove();await syncBtn();
if(runSync){if(!await get('pin')&&navigator.onLine)try{await pullPin()}catch{}sync();if(!window.diaryPin?.isUnlocked())window.diaryPin?.promptUnlock()}
return true}finally{entering=null}})();
return entering}
async function path(date,p){return`${uid}/${date}/${await hash(p)}.jpg`}
const toData=b=>new Promise(r=>{const f=new FileReader;f.onload=()=>r(f.result);f.readAsDataURL(b)});
async function pull(){
let pullErr=null;
for(let from=0;;from+=500){const rows=check(await sb.from('entries').select('*').order('date').range(from,from+499));
for(const r of rows){const local=await tx('entries','readonly',s=>s.get(r.date));if(timers[r.date]||local&&local.updated>=r.updated)continue;
const photos=[];let photoFailed=false;
if(!r.data.deleted){for(const p of r.data.photos||[]){try{photos.push(await toData(check(await sb.storage.from('photos').download(p))))}catch(e){photoFailed=true;pullErr=pullErr||e}}}
if(photoFailed)continue;
const e={...r.data,photos,deleted:!!r.data.deleted,updated:r.updated,dirty:0};
const saved=await new Promise((ok,no)=>{const t=db.transaction('entries','readwrite'),st=t.objectStore('entries'),req=st.get(r.date);let wrote=false;
req.onsuccess=()=>{const curLocal=req.result;if(!timers[r.date]&&(!curLocal||curLocal.updated<r.updated)){st.put(e);wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(saved&&cache[r.date]&&!timers[r.date]){for(const k of Object.keys(cache[r.date]))delete cache[r.date][k];Object.assign(cache[r.date],e)}}
if(rows.length<500)break}
const s=check(await sb.from('settings').select('*').maybeSingle());
if(s){const applied=await new Promise((ok,no)=>{const t=db.transaction('kv','readwrite'),st=t.objectStore('kv'),req=st.get('settingsAt');let wrote=false;
req.onsuccess=()=>{if(s.updated>(req.result||0)){st.put(s.data.habits,'habits');st.put(s.data.challenge,'challenge');st.put(s.data.theme,'theme');st.put(s.updated,'settingsAt');st.put(s.updated,'settingsSent');wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(applied){habits=s.data.habits;ch=s.data.challenge;theme=s.data.theme;cover()}}
await pullPin();
if(pullErr)throw pullErr}
async function push(){
for(const e of(await raw()).filter(e=>e.dirty)){const paths=[];if(!e.deleted){for(const p of e.photos||[]){const n=await path(e.date,p);check(await sb.storage.from('photos').upload(n,await(await fetch(p)).blob(),{upsert:true,contentType:'image/jpeg'}));paths.push(n)}}
check(await sb.from('entries').upsert({user_id:uid,date:e.date,updated:e.updated,data:{...e,photos:paths,dirty:0,deleted:!!e.deleted}}));
const cleaned=await new Promise((ok,no)=>{const t=db.transaction('entries','readwrite'),st=t.objectStore('entries'),req=st.get(e.date);let wrote=false;
req.onsuccess=()=>{const now=req.result;if(now&&now.updated===e.updated){st.put({...now,dirty:0});wrote=true}};
t.oncomplete=()=>ok(wrote);t.onerror=t.onabort=()=>no(t.error)});
if(cleaned){if(cache[e.date]&&cache[e.date].updated===e.updated)cache[e.date].dirty=0;
try{const files=check(await sb.storage.from('photos').list(`${uid}/${e.date}`)).map(f=>`${uid}/${e.date}/${f.name}`).filter(f=>!paths.includes(f));if(files.length)await sb.storage.from('photos').remove(files)}catch{}}}
const snap=await new Promise((ok,no)=>{const t=db.transaction('kv','readonly'),st=t.objectStore('kv'),r={};let n=0;
for(const k of['settingsAt','settingsSent','habits','challenge','theme','pin','pinSent']){const q=st.get(k);q.onsuccess=()=>{r[k]=q.result;if(++n===7)ok(r)}}
t.onerror=t.onabort=()=>no(t.error)});
if(snap.settingsAt&&snap.settingsAt!==snap.settingsSent){check(await sb.from('settings').upsert({user_id:uid,updated:snap.settingsAt,data:{habits:snap.habits??habits,challenge:snap.challenge??null,theme:snap.theme??theme}}));await put('settingsSent',snap.settingsAt)}
if(snap.pin&&snap.pin.v===1&&snap.pin.updated!==snap.pinSent){check(await sb.from('user_pins').upsert({user_id:uid,pin_hash:snap.pin.hash,pin_salt:snap.pin.salt,iterations:snap.pin.iter||100000,updated:snap.pin.updated}));await put('pinSent',snap.pin.updated)}}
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
btn('Sign out',async()=>{await Promise.all(Object.keys(timers).map(k=>write(cache[k])));if(busy||!await sync(true))return toast('Go online and let sync finish before signing out');signingOut=true;if(!say(await sb.auth.signOut())){signingOut=false;return}window.diaryPin?.lock();Object.values(timers).forEach(clearTimeout);timers={};cache={};for(const s of['entries','kv'])await tx(s,'readwrite',o=>o.clear());location.reload()});
window.recoverPin=async()=>{
if(!navigator.onLine){toast('Go online to verify your account and reset your PIN');return window.diaryPin.promptUnlock()}
const d=$('#pinDlg');let email='';try{const{data}=await sb.auth.getSession();email=data?.session?.user?.email||''}catch{}
d.innerHTML=`<form id="recForm" style="display:grid;gap:10px"><h2>Reset diary PIN</h2><p style="margin:0;font-size:14px">Verify your account password to set a new diary PIN.</p><input id="recEm" type="email" value="${esc(email)}" placeholder="Account email" autocomplete="username" required><input id="recPw" type="password" placeholder="Account password" autocomplete="current-password" required><div id="recErr" style="color:#b00020;font-size:13px;min-height:18px"></div><div class="row"><button type="submit">Verify</button><button type="button" id="recBack">Back</button></div></form>`;
if(!d.open)d.showModal();
$('#recBack').onclick=()=>{d.close();window.diaryPin.promptUnlock()};
$('#recForm').onsubmit=async ev=>{
  ev.preventDefault();
  const r=await sb.auth.signInWithPassword({email:$('#recEm').value.trim(),password:$('#recPw').value});
  if(r.error){$('#recErr').textContent=r.error.message;return}
  const expected=uid||await get('owner');
  if(expected&&r.data.user.id!==expected){$('#recErr').textContent='Account does not match this diary';return}
  await put('pinLock',{fails:0,until:0});
  d.close();await window.diaryPin.setup('reset');
}};
document.body.append(gate);
const form=gate.firstChild;
const setAuthMode=up=>{signUpMode=up;$('#pw2').hidden=!up;$('#pw2').required=up;if(!up)$('#pw2').value='';$('#pw').autocomplete=up?'new-password':'current-password';$('#goAuth').textContent=up?'Create account':'Sign in';$('#up').textContent=up?'Back to sign in':'Create account'};
form.onsubmit=async ev=>{ev.preventDefault();if(recovering){if(say(await sb.auth.updateUser({password:$('#pw').value}))){recovering=false;location.hash='';location.reload()}return}
if(signUpMode){if($('#pw').value!==$('#pw2').value)return toast('Passwords do not match');const r=await sb.auth.signUp({...cred(),options:{emailRedirectTo:location.href.split('#')[0]}});if(say(r)){if(r.data?.session)await enter(r.data.user.id);else{toast('Check your email to confirm, then sign in');setAuthMode(false)}}return}
const r=await sb.auth.signInWithPassword(cred());if(say(r))await enter(r.data.user.id)};
$('#up').onclick=()=>setAuthMode(!signUpMode);
$('#fg').onclick=async()=>{if(!$('#em').value.trim())return toast('Enter your email first');if(say(await sb.auth.resetPasswordForEmail($('#em').value.trim(),{redirectTo:location.href.split('#')[0]})))toast('Reset link sent')};
const reset=()=>{recovering=true;setAuthMode(false);showGate();$('#em').required=false;$('#pw').placeholder='Type a new password';$('#goAuth').textContent='Save new password';syncBtn()};
sb.auth.onAuthStateChange((ev,session)=>{if(ev==='PASSWORD_RECOVERY')reset();else if(ev==='SIGNED_OUT'&&!signingOut){uid=null;window.diaryPin?.lock();syncBtn()}else if((ev==='SIGNED_IN'||ev==='TOKEN_REFRESHED'||ev==='INITIAL_SESSION')&&session&&!recovering&&!uid)setTimeout(()=>enter(session.user.id),0)});
let session=null;try{const{data}=await sb.auth.getSession();session=data?.session||null}catch{}
const owner=await get('owner');
if(recovering)reset();else if(session)await enter(session.user.id);else if(!navigator.onLine&&owner){uid=null;gate.remove();await syncBtn();window.diaryPin?.promptUnlock()}
})();