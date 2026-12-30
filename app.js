import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, addDoc, getDocs, query, orderBy, where, serverTimestamp, limit } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { initUnread, markPanelRead } from "./unread.js";
import { initBulletin, renderBulletin, setBulletinAdminMode } from "./bulletin.js";

// Firebase Console > Project settings > Your apps から取得した値を設定してください。
const firebaseConfig = {
  apiKey: "AIzaSyBXLBMwDSyPg2sajrmJdjEde3aRZrIHj4U",
  authDomain: "jpcc-portal.firebaseapp.com",
  projectId: "jpcc-portal",
  storageBucket: "jpcc-portal.firebasestorage.app",
  messagingSenderId: "361201187575",
  appId: "1:361201187575:web:db6a24c923bf52569e31f2"
};

const $ = (id) => document.getElementById(id);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let currentProfile = null;
let allMembers = [];
let pendingMembers = [];
let provisioning = false;
let editingProfileUid = null;
let adminMode = false;
let attendancePresets = [];
let attendancePresetsLoadedForUid = null;
let attendancePresetsPromise = null;
let attendanceMembersCache = null;
let attendanceMembersPromise = null;
const attendanceRecordsCache = new Map();
const attendanceRecordsPromises = new Map();

const usernameEmail = (name) => `${name.toLowerCase()}@${firebaseConfig.projectId}.firebaseapp.com`;
const cleanUsername = (value) => value.trim().toLowerCase();
const show = (id) => $(id).classList.remove("hidden");
const hide = (id) => $(id).classList.add("hidden");
function toast(message) { $("toast").textContent = message; show("toast"); setTimeout(() => hide("toast"), 3000); }
function authMessage(message, success=false) { $("auth-message").textContent = message; $("auth-message").classList.toggle("success",success); show("auth-message"); }
function scheduleTypeLabel(value){return value==="練習"?"参加":(value||"予定");}
function dateText(value) { if (!value) return "日付未設定"; const d = new Date(value + (value.length===10 ? "T00:00:00" : "")); return new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"short",day:"numeric"}).format(d); }
function safe(text) { return String(text ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function isLeaderProfile(profile){return profile?.isLeader===true||(profile&&profile.isLeader===undefined&&!!profile.leaderTeam);}
function setPanel(name) { if(name==="reports"&&currentProfile?.role!=="admin"&&!isLeaderProfile(currentProfile))return; document.querySelectorAll(".tabs .tab").forEach(b=>b.classList.toggle("active",b.dataset.panel===name)); document.querySelectorAll(".panel").forEach(p=>p.classList.add("hidden")); show("panel-"+name); if(["attendance","results","schedule"].includes(name))markPanelRead(name); if(name==="admin") loadAdmin(); if(name==="home") loadDashboard(); if(name==="attendance") loadAttendance(); if(name==="results") loadResults(); if(name==="schedule") loadSchedule(); if(name==="bulletin") renderBulletin(); if(name==="reports") loadActivityForm(); if(name==="account"){renderMyProfile();loadSettings();closeUserMenu();} }
function setAdminMode(enabled){
  adminMode=currentProfile?.role==="admin"&&!!enabled;
  document.body.classList.toggle("admin-mode",adminMode);
  const button=$("admin-mode-toggle");
  if(button){button.classList.toggle("active",adminMode);button.setAttribute("aria-pressed",String(adminMode));button.textContent=adminMode?"管理モード ON":"管理モード OFF";}
  setBulletinAdminMode(adminMode);
  const active=document.querySelector(".tab.active")?.dataset.panel;
  if(active==="attendance")loadAttendance();
  if(active==="results")loadResults();
  if(active==="schedule")loadSchedule();
  if(active==="admin")loadAdmin();
}

$("switch-auth").addEventListener("click",()=>{const signup=$("signup-form").classList.contains("hidden"); $("login-form").classList.toggle("hidden",signup); $("signup-form").classList.toggle("hidden",!signup); $("auth-title").textContent=signup?"仮登録":"ログイン"; $("auth-desc").textContent=signup?"本名・ユーザー名・パスワードを設定して仮登録してください。":"登録済みのユーザー名でログインしてください。"; $("switch-text").textContent=signup?"すでにアカウントをお持ちですか？":"アカウントを持っていませんか？"; $("switch-auth").textContent=signup?"ログインはこちら":"仮登録はこちら"; hide("auth-message");});
$("signup-form").addEventListener("submit",async e=>{e.preventDefault();const username=cleanUsername($("signup-username").value);const realName=$("signup-realname").value.trim();const password=$("signup-password").value;if(!realName||realName.length>50)return authMessage("本名を1〜50文字で入力してください。");if(password!==$("signup-confirm").value)return authMessage("パスワードが一致しません。");if(!/^[a-z0-9_]{3,24}$/.test(username))return authMessage("ユーザー名は半角英数字と_で3〜24文字にしてください。");try{provisioning=true;const cred=await createUserWithEmailAndPassword(auth,usernameEmail(username),password);await setDoc(doc(db,"usernames",username),{uid:cred.user.uid,createdAt:serverTimestamp()});await setDoc(doc(db,"users",cred.user.uid),{username,realName,role:"member",status:"pending",grade:$("signup-grade").value,clubPosition:$("signup-position").value,mainTeam:$("signup-main-team").value,otherTeams:$("signup-other-teams").value.trim(),createdAt:serverTimestamp()});$("signup-form").reset();provisioning=false;await loadSession(cred.user);}catch(err){provisioning=false;console.error(err);authMessage(errorText(err));}});
$("login-form").addEventListener("submit",async e=>{e.preventDefault();const username=cleanUsername($("login-username").value);try{await signInWithEmailAndPassword(auth,usernameEmail(username),$("login-password").value);}catch(err){console.error(err);authMessage("ログインできませんでした。ユーザー名とパスワードを確認してください。");}});
$("pending-logout").addEventListener("click",()=>signOut(auth));
function closeUserMenu(){const menu=$("user-menu"),trigger=$("user-menu-trigger");if(menu)hide("user-menu");if(trigger)trigger.setAttribute("aria-expanded","false");}
$("user-menu-trigger").addEventListener("click",()=>{const menu=$("user-menu"),trigger=$("user-menu-trigger"),opening=menu.classList.contains("hidden");menu.classList.toggle("hidden",!opening);trigger.setAttribute("aria-expanded",String(opening));});
document.querySelectorAll("[data-user-action]").forEach(button=>button.addEventListener("click",()=>{const action=button.dataset.userAction;closeUserMenu();if(action==="logout")signOut(auth);else setPanel(action==="profile"||action==="settings"?"account":action);}));
document.addEventListener("click",event=>{if(!$("top-user").contains(event.target))closeUserMenu();});
document.addEventListener("keydown",event=>{if(event.key==="Escape")closeUserMenu();});
$("admin-mode-toggle").addEventListener("click",()=>setAdminMode(!adminMode));
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>setPanel(b.dataset.panel)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>setPanel(b.dataset.go)));

async function loadSession(user){hide("auth-view");hide("pending-view");hide("portal-view");hide("top-user");if(!user){show("auth-view");return;}try{const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists()){await signOut(auth);authMessage("アカウント情報が見つかりません。管理者に連絡してください。");show("auth-view");return;}currentProfile={uid:user.uid,...snap.data()};adminMode=false;document.body.classList.remove("admin-mode");if(currentProfile.status!=="approved"){show("pending-view");return;}show("portal-view");show("top-user");$("top-user-name").textContent=currentProfile.realName||"メンバー";$("top-user-role").textContent=currentProfile.role==="admin"?"ADMINISTRATOR":"CLUB MEMBER";$("user-avatar").textContent=(currentProfile.realName||"M").trim().charAt(0);$("welcome-name").textContent=currentProfile.realName;$("today-label").textContent=new Intl.DateTimeFormat("ja-JP",{dateStyle:"long"}).format(new Date());document.querySelectorAll(".admin-only").forEach(el=>el.classList.toggle("hidden",currentProfile.role!=="admin"));document.querySelectorAll(".leader-only").forEach(el=>el.classList.toggle("hidden",currentProfile.role!=="admin"&&!isLeaderProfile(currentProfile)));document.querySelectorAll(".admin-form").forEach(el=>el.classList.toggle("hidden",currentProfile.role!=="admin"));$("admin-mode-toggle").classList.toggle("hidden",currentProfile.role!=="admin");setAdminMode(false);initUnread(db,currentProfile);initBulletin(db,currentProfile);if(currentProfile.role==="admin")refreshPendingIndicators();setPanel("attendance");}catch(err){console.error(err);toast("データを読み込めません。Firestoreルールを確認してください。");}}
onAuthStateChanged(auth,user=>{if(provisioning)return;loadSession(user);});
function errorText(err){if(err.code==="auth/email-already-in-use")return "このユーザー名はすでに使われています。";if(err.code==="auth/weak-password")return "パスワードは8文字以上を推奨します。";if(err.code==="auth/invalid-email")return "ユーザー名を確認してください。";if(err.code==="permission-denied")return "データベースの権限設定を確認してください。";return "処理に失敗しました。入力内容とFirebase設定を確認してください。";}

async function getRows(name,sortField="createdAt",max=100){const snap=await getDocs(query(collection(db,name),orderBy(sortField,"desc"),limit(max)));return snap.docs.map(d=>({id:d.id,...d.data()}));}
function renderRows(target,rows,empty,formatter){$(target).innerHTML=rows.length?rows.map(formatter).join(""):`<div class="empty-state">${empty}</div>`;}
async function loadDashboard(){
  const today=new Date().toISOString().slice(0,10);
  try{
    const [events,results]=await Promise.all([
      getDocs(query(collection(db,"schedules"),where("date",">=",today),orderBy("date"),limit(4))),
      getRows("results","date",4)
    ]);
    $("stat-members").textContent=currentProfile.role==="admin"?"…":"管理者のみ";
    if(currentProfile.role==="admin"){
      const members=await getDocs(query(collection(db,"users"),where("status","==","approved")));
      $("stat-members").textContent=members.size;
    }
    $("stat-events").textContent=events.size;
    const resultCount=await getDocs(collection(db,"results"));
    $("stat-results").textContent=resultCount.size;
    const ev=events.docs.map(d=>({id:d.id,...d.data()}));
    renderRows("home-events",ev,"予定はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.title)}</strong><small>${safe(scheduleTypeLabel(r.type))} · ${dateText(r.date)}</small></div></div>`);
    renderRows("home-results",results,"大会実績はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.eventName)}</strong><small>${safe(r.memberName||"")} · ${dateText(r.date)}</small></div><span class="tag">${safe(r.rank)}</span></div>`);
  }catch(e){
    console.error(e);
    $("home-events").textContent="予定を読み込めません。権限設定を確認してください。";
    $("home-results").textContent="大会実績を読み込めません。権限設定を確認してください。";
  }
}
let attendanceGradeFilter = null;
function localDateValue(date=new Date()){
  const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,"0"),d=String(date.getDate()).padStart(2,"0");
  return `${y}-${m}-${d}`;
}
$("attendance-date").value=localDateValue();
$("attendance-date").addEventListener("change",loadAttendance);
// 日付をまたいでページを開き直したとき、ページ全体の再読み込みなしで今日の出欠に切り替える。
function syncAttendanceDateOnReturn(){
  const today=localDateValue();
  const dateInput=$("attendance-date");
  if(!dateInput||dateInput.value===today)return;
  dateInput.value=today;
  $("today-label").textContent=new Intl.DateTimeFormat("ja-JP",{dateStyle:"long"}).format(new Date());
  if(currentProfile?.status==="approved"&&document.querySelector('.tab.active')?.dataset.panel==="attendance"){
    loadAttendance();
  }
}
window.addEventListener("focus",syncAttendanceDateOnReturn);
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible")syncAttendanceDateOnReturn();
});
$("attendance-grade-tabs").addEventListener("click",e=>{
  const button=e.target.closest("[data-attendance-grade]");
  if(!button)return;
  attendanceGradeFilter=button.dataset.attendanceGrade;
  loadAttendance();
});
// 名簿は承認時・プロフィール変更時だけ同期する。出欠画面を開くたびの一括書き込みは行わない。
async function syncMemberDirectory(uid,profile){
  await setDoc(doc(db,"memberDirectory",uid),{
    realName:profile.realName||"氏名未登録",
    grade:profile.grade||"未設定",
    updatedAt:serverTimestamp()
  });
  if(attendanceMembersCache){
    const entry={uid,realName:profile.realName||"氏名未登録",grade:profile.grade||"未設定"};
    const index=attendanceMembersCache.findIndex(member=>member.uid===uid);
    if(index>=0)attendanceMembersCache[index]=entry;
    else attendanceMembersCache.push(entry);
  }
}
function attendanceStatusTag(status){
  const cls=status==="出席"?"attendance-present":status==="欠席"?"attendance-absent":"attendance-pending";
  return `<span class="attendance-status ${cls}">${safe(status||"未入力")}</span>`;
}
function renderAttendanceMember(member,record){
  const own=member.uid===currentProfile.uid;
  const editable=own||(currentProfile.role==="admin"&&adminMode);
  const status=record?.status||"未入力";
  const start=record?.startTime||"09:00";
  const end=record?.endTime||"12:00";
  const timeText=status==="出席"&&record?.startTime&&record?.endTime?`${safe(record.startTime)}〜${safe(record.endTime)}`:"時間指定なし";
  return `<article class="attendance-member ${own?"attendance-own":""}" data-attendance-row="${safe(member.uid)}">
    <div class="attendance-member-info">
      <div class="attendance-member-name">${safe(member.realName)} ${own?'<span class="attendance-you">あなた</span>':""}</div>
      <div class="attendance-member-grade">${safe(member.grade||"学年未設定")}</div>
    </div>
    <div class="attendance-member-controls">
      ${editable?`<label class="attendance-control-label">出欠<select data-attendance-status>${["未入力","出席","欠席"].map(v=>`<option value="${v}" ${status===v?"selected":""}>${v}</option>`).join("")}</select></label>
      ${own?'<label class="attendance-preset-select-wrap">保存した時間<select class="attendance-preset-select" data-attendance-preset><option value="">直接入力</option>'+attendancePresets.map(p=>'<option value="'+safe(p.id)+'">'+safe(p.name)+'（'+safe(p.startTime)+'〜'+safe(p.endTime)+'）</option>').join("")+'</select></label>':''}
      <div class="attendance-times ${status==="出席"?"":"hidden"}">
        <label>開始<input type="time" data-start-time value="${safe(start)}"></label>
        <label>終了<input type="time" data-end-time value="${safe(end)}"></label>
      </div>
      <button class="btn btn-primary attendance-save" type="button" data-attendance-save="${safe(member.uid)}">保存</button>`
      :`<div class="attendance-readonly">${attendanceStatusTag(status)}<span>${timeText}</span></div>`}
    </div>
  </article>`;
}
async function saveAttendance(uid){
  if(uid!==currentProfile.uid&&!(currentProfile.role==="admin"&&adminMode)){toast("管理モードをONにしてください。");return false;}
  const row=document.querySelector(`[data-attendance-row="${CSS.escape(uid)}"]`);
  if(!row)return false;
  const status=row.querySelector("[data-attendance-status]").value;
  const startTime=row.querySelector("[data-start-time]").value;
  const endTime=row.querySelector("[data-end-time]").value;
  if(status==="出席"&&(!startTime||!endTime||startTime>=endTime)){
    toast("出席の場合は、終了時刻が開始時刻より後になるよう指定してください。");
    return false;
  }
  const member=attendanceMembers.find(m=>m.uid===uid);
  if(!member)return false;
  const date=$("attendance-date").value;
  const previous=attendanceRecords.get(uid);
  const ref=doc(db,"attendance",previous?.id||`${date}_${uid}`);
  try{
    const values={
      uid,memberName:member.realName,date,status,
      startTime:status==="出席"?startTime:"",
      endTime:status==="出席"?endTime:"",
      updatedAt:serverTimestamp()
    };
    if(previous)await updateDoc(ref,values);
    else await setDoc(ref,{...values,createdAt:serverTimestamp()});
    const updatedRecord={id:ref.id,...values};
    attendanceRecords.set(uid,updatedRecord);
    attendanceRecordsCache.set(date,attendanceRecords);
    toast("出欠を保存しました。");
    await loadAttendance();
    return true;
  }catch(err){
    console.error(err);
    toast(err.code==="permission-denied"?"保存できません。Firestoreルールが更新されているか確認してください。":errorText(err));
    return false;
  }
}
let attendanceMembers=[];
let attendanceRecords=new Map();
function renderAttendancePresetList(){
  const target=$("attendance-preset-list");
  if(!attendancePresets.length){target.innerHTML='<span class="attendance-hint">まだ登録されていません。上のフォームからよく使う時間を登録できます。</span>';return;}
  target.innerHTML=attendancePresets.map(p=>'<div class="attendance-preset-item"><span><strong>'+safe(p.name)+'</strong>　'+safe(p.startTime)+'〜'+safe(p.endTime)+'</span><button type="button" data-preset-edit="'+safe(p.id)+'">編集</button><button type="button" data-preset-delete="'+safe(p.id)+'">削除</button></div>').join("");
  target.querySelectorAll("[data-preset-edit]").forEach(button=>button.addEventListener("click",async()=>{
    const p=attendancePresets.find(x=>x.id===button.dataset.presetEdit);if(!p)return;
    const name=prompt("パターン名",p.name);if(name===null)return;
    const startTime=prompt("開始時刻（HH:MM）",p.startTime);if(startTime===null)return;
    const endTime=prompt("終了時刻（HH:MM）",p.endTime);if(endTime===null)return;
    if(!name.trim()||name.trim().length>20||!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)||startTime>=endTime)return toast("パターン名と時間を確認してください。");
    try{await updateDoc(doc(db,"users",currentProfile.uid,"attendancePresets",p.id),{name:name.trim(),startTime,endTime,updatedAt:serverTimestamp()});attendancePresetsLoadedForUid=null;await loadAttendancePresets();toast("時間パターンを更新しました。");}
    catch(error){console.error(error);toast(errorText(error));}
  }));
  target.querySelectorAll("[data-preset-delete]").forEach(button=>button.addEventListener("click",async()=>{
    const p=attendancePresets.find(x=>x.id===button.dataset.presetDelete);if(!p||!confirm('「'+p.name+'」を削除しますか？'))return;
    try{await deleteDoc(doc(db,"users",currentProfile.uid,"attendancePresets",p.id));attendancePresetsLoadedForUid=null;await loadAttendancePresets();toast("時間パターンを削除しました。");}
    catch(error){console.error(error);toast(errorText(error));}
  }));
}
async function loadAttendancePresets(){
  const uid=currentProfile.uid;
  if(attendancePresetsLoadedForUid===uid){renderAttendancePresetList();return;}
  if(attendancePresetsPromise)return attendancePresetsPromise;
  attendancePresetsPromise=(async()=>{
    const snap=await getDocs(collection(db,"users",uid,"attendancePresets"));
    if(currentProfile?.uid!==uid)return;
    attendancePresets=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(a.name).localeCompare(String(b.name),"ja"));
    attendancePresetsLoadedForUid=uid;
    renderAttendancePresetList();
  })();
  try{await attendancePresetsPromise;}
  finally{attendancePresetsPromise=null;}
}
function closeAttendanceQuickPrompt(){hide("attendance-quick-view");}
function dismissAttendanceQuickPrompt(){
  if(!currentProfile)return;
  sessionStorage.setItem("attendance-quick-dismissed-"+currentProfile.uid+"-"+localDateValue(),"1");
  closeAttendanceQuickPrompt();
}
function populateAttendanceQuickPrompt(date){
  const select=$("attendance-quick-preset");
  select.innerHTML='<option value="">直接入力する</option>'+attendancePresets.map(p=>'<option value="'+safe(p.id)+'">'+safe(p.name)+'（'+safe(p.startTime)+'〜'+safe(p.endTime)+'）</option>').join("");
  if(attendancePresets.length){
    select.value=attendancePresets[0].id;
    $("attendance-quick-start").value=attendancePresets[0].startTime;
    $("attendance-quick-end").value=attendancePresets[0].endTime;
  }else{
    select.value="";
    $("attendance-quick-start").value="09:00";
    $("attendance-quick-end").value="12:00";
  }
  $("attendance-quick-date").textContent=dateText(date);
}
function maybeShowAttendanceQuickPrompt(date){
  if(date!==localDateValue()||!currentProfile)return;
  const ownRecord=attendanceRecords.get(currentProfile.uid);
  if(ownRecord?.status==="出席"||ownRecord?.status==="欠席")return;
  const key="attendance-quick-dismissed-"+currentProfile.uid+"-"+date;
  if(sessionStorage.getItem(key)==="1")return;
  populateAttendanceQuickPrompt(date);
  show("attendance-quick-view");
}
$("attendance-quick-preset").addEventListener("change",()=>{
  const p=attendancePresets.find(x=>x.id===$("attendance-quick-preset").value);
  if(!p)return;
  $("attendance-quick-start").value=p.startTime;
  $("attendance-quick-end").value=p.endTime;
});
$("attendance-quick-later").addEventListener("click",dismissAttendanceQuickPrompt);
$("attendance-quick-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const start=$("attendance-quick-start").value,end=$("attendance-quick-end").value;
  if(!start||!end||start>=end)return toast("終了時刻は開始時刻より後にしてください。");
  const row=document.querySelector('[data-attendance-row="'+CSS.escape(currentProfile.uid)+'"]');
  if(!row)return toast("自分の出欠欄を読み込めませんでした。出欠画面を再読み込みしてください。");
  row.querySelector("[data-attendance-status]").value="出席";
  row.querySelector("[data-start-time]").value=start;
  row.querySelector("[data-end-time]").value=end;
  const saved=await saveAttendance(currentProfile.uid);
  if(saved){sessionStorage.setItem("attendance-quick-dismissed-"+currentProfile.uid+"-"+localDateValue(),"1");closeAttendanceQuickPrompt();}
});
$("attendance-preset-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const name=$("attendance-preset-name").value.trim(),startTime=$("attendance-preset-start").value,endTime=$("attendance-preset-end").value;
  if(!name||name.length>20||!startTime||!endTime||startTime>=endTime)return toast("パターン名と時間を確認してください。");
  if(attendancePresets.length>=30)return toast("時間パターンは最大30件まで登録できます。");
  try{
    await addDoc(collection(db,"users",currentProfile.uid,"attendancePresets"),{name,startTime,endTime,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    $("attendance-preset-form").reset();$("attendance-preset-start").value="09:00";$("attendance-preset-end").value="12:00";
    attendancePresetsLoadedForUid=null;await loadAttendancePresets();toast("時間パターンを登録しました。");
  }catch(error){console.error(error);toast(errorText(error));}
});
async function loadAttendance(){
  const target=$("attendance-list");
  const date=$("attendance-date").value||localDateValue();
  const cacheReady=attendanceMembersCache!==null&&attendanceRecordsCache.has(date)&&attendancePresetsLoadedForUid===currentProfile.uid;
  if(!cacheReady)target.innerHTML='<div class="empty-state">出欠を読み込んでいます...</div>';
  try{
    if(!$("attendance-date").value)$("attendance-date").value=date;
    if(attendanceGradeFilter===null)attendanceGradeFilter=currentProfile.grade||"all";
    const membersTask=attendanceMembersCache
      ?Promise.resolve(attendanceMembersCache)
      :(attendanceMembersPromise||(attendanceMembersPromise=getDocs(collection(db,"memberDirectory")).then(snap=>{
        attendanceMembersCache=snap.docs.map(d=>({uid:d.id,...d.data()}));
        return attendanceMembersCache;
      }).finally(()=>{attendanceMembersPromise=null;})));
    const recordsTask=attendanceRecordsCache.has(date)
      ?Promise.resolve(attendanceRecordsCache.get(date))
      :(attendanceRecordsPromises.get(date)||(attendanceRecordsPromises.set(date,getDocs(query(collection(db,"attendance"),where("date","==",date))).then(snap=>{
        const records=new Map(snap.docs.map(d=>[d.data().uid,{id:d.id,...d.data()}]));
        attendanceRecordsCache.set(date,records);
        attendanceRecordsPromises.delete(date);
        return records;
      }).catch(error=>{attendanceRecordsPromises.delete(date);throw error;})),attendanceRecordsPromises.get(date)));
    await Promise.all([loadAttendancePresets(),membersTask,recordsTask]);
    attendanceMembers=attendanceMembersCache;
    attendanceRecords=attendanceRecordsCache.get(date);
    const records=attendanceRecords;
    attendanceMembers.sort((a,b)=>{
      if(a.uid===currentProfile.uid)return -1;
      if(b.uid===currentProfile.uid)return 1;
      const order={"1年生":1,"2年生":2,"3年生":3,"未設定":4};
      return (order[a.grade]||9)-(order[b.grade]||9)||String(a.realName).localeCompare(String(b.realName),"ja");
    });
    const gradeTabs=[["all","全学年"],["1年生","1年生"],["2年生","2年生"],["3年生","3年生"]];
    $("attendance-grade-tabs").innerHTML=gradeTabs.map(([value,label])=>`<button type="button" class="attendance-grade-tab ${attendanceGradeFilter===value?"active":""}" data-attendance-grade="${value}">${label}</button>`).join("");
    const filtered=attendanceGradeFilter==="all"
      ?attendanceMembers
      :attendanceMembers.filter(m=>m.grade===attendanceGradeFilter);
    const visible=[...filtered].sort((a,b)=>a.uid===currentProfile.uid?-1:b.uid===currentProfile.uid?1:0);
    const counts={present:0,absent:0,pending:0};
    visible.forEach(m=>{
      const st=records.get(m.uid)?.status||"未入力";
      if(st==="出席")counts.present++;else if(st==="欠席")counts.absent++;else counts.pending++;
    });
    $("attendance-summary").innerHTML=`<div class="attendance-count"><strong>${counts.present}</strong><span>出席</span></div><div class="attendance-count"><strong>${counts.absent}</strong><span>欠席</span></div><div class="attendance-count"><strong>${counts.pending}</strong><span>未入力</span></div>`;
    target.innerHTML=visible.map(m=>renderAttendanceMember(m,records.get(m.uid))).join("")||'<div class="empty-state">この学年の部員はまだ登録されていません。</div>';
    target.querySelectorAll("[data-attendance-status]").forEach(select=>select.addEventListener("change",()=>{
      const row=select.closest("[data-attendance-row]");
      row.querySelector(".attendance-times").classList.toggle("hidden",select.value!=="出席");
    }));
    target.querySelectorAll("[data-attendance-preset]").forEach(select=>select.addEventListener("change",()=>{
      const p=attendancePresets.find(x=>x.id===select.value);if(!p)return;
      const row=select.closest("[data-attendance-row]");
      row.querySelector("[data-start-time]").value=p.startTime;
      row.querySelector("[data-end-time]").value=p.endTime;
      row.querySelector("[data-attendance-status]").value="出席";
      row.querySelector(".attendance-times").classList.remove("hidden");
    }));
    target.querySelectorAll("[data-attendance-save]").forEach(button=>button.addEventListener("click",()=>saveAttendance(button.dataset.attendanceSave)));
    maybeShowAttendanceQuickPrompt(date);
  }catch(e){
    console.error(e);
    target.innerHTML='<div class="attendance-error">出欠を読み込めませんでした。Firestoreルールが最新か、管理者で一度ログインして名簿を同期したか確認してください。</div>';
  }
}
$("result-form").addEventListener("submit",async e=>{e.preventDefault();try{await addDoc(collection(db,"results"),{eventName:$("result-event").value.trim(),date:$("result-date").value,rank:$("result-rank").value.trim(),memberName:currentProfile.realName,uid:currentProfile.uid,createdAt:serverTimestamp()});$("result-form").reset();toast("大会実績を追加しました");loadResults();}catch(err){console.error(err);toast(errorText(err));}});
async function editResult(id){
  const ref=doc(db,"results",id),snap=await getDoc(ref);if(!snap.exists())return toast("大会実績が見つかりません。");
  const data=snap.data();if(data.uid!==currentProfile.uid&&!(currentProfile.role==="admin"&&adminMode))return toast("管理モードをONにしてください。");
  const eventName=prompt("大会名",data.eventName);if(eventName===null)return;
  const date=prompt("開催日（YYYY-MM-DD）",data.date);if(date===null)return;
  const rank=prompt("結果",data.rank);if(rank===null)return;
  if(!eventName.trim()||eventName.trim().length>80||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!rank.trim()||rank.trim().length>60)return toast("入力内容を確認してください。");
  try{await updateDoc(ref,{eventName:eventName.trim(),date,rank:rank.trim()});toast("大会実績を更新しました。");await loadResults();}
  catch(err){console.error(err);toast(errorText(err));}
}
async function deleteResult(id){
  const ref=doc(db,"results",id),snap=await getDoc(ref);if(!snap.exists())return toast("大会実績が見つかりません。");
  const data=snap.data();if(data.uid!==currentProfile.uid&&!(currentProfile.role==="admin"&&adminMode))return toast("管理モードをONにしてください。");
  if(!confirm("この大会実績を削除しますか？"))return;
  try{await deleteDoc(ref);toast("大会実績を削除しました。");await loadResults();}
  catch(err){console.error(err);toast(errorText(err));}
}
function actionMenu(kind,id){return `<details class="action-menu"><summary aria-label="項目の操作">…</summary><div class="action-menu-items"><button type="button" data-${kind}-edit="${safe(id)}">編集</button><button type="button" class="danger" data-${kind}-delete="${safe(id)}">削除</button></div></details>`;}
async function loadResults(){
  try{
    const rows=await getRows("results","date");
    renderRows("results-list",rows,"大会実績はまだありません。",r=>{
      const editable=r.uid===currentProfile.uid||(currentProfile.role==="admin"&&adminMode);
      return `<div class="list-row"><div class="list-main"><strong>${safe(r.eventName)}</strong><small>${safe(r.memberName||"")} · ${dateText(r.date)}</small></div><div class="list-meta">${safe(r.rank)}<br>${dateText(r.date)}</div>${editable?`${actionMenu("result",r.id)}`:""}</div>`;
    });
    $("results-list").querySelectorAll("[data-result-edit]").forEach(b=>b.addEventListener("click",()=>editResult(b.dataset.resultEdit)));
    $("results-list").querySelectorAll("[data-result-delete]").forEach(b=>b.addEventListener("click",()=>deleteResult(b.dataset.resultDelete)));
  }catch(e){console.error(e);toast("大会実績を読み込めませんでした。");}
}
let scheduleRows=[];
let scheduleMonth=new Date();
scheduleMonth.setDate(1);
let scheduleSelectedDate=localDateValue();
function monthKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;}
function renderScheduleCalendar(){
  const year=scheduleMonth.getFullYear(),month=scheduleMonth.getMonth();
  $("schedule-month-label").textContent=new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"long"}).format(scheduleMonth);
  const firstDay=new Date(year,month,1).getDay();
  const daysInMonth=new Date(year,month+1,0).getDate();
  const today=localDateValue();
  const byDate=new Map();
  scheduleRows.forEach(row=>{if(!byDate.has(row.date))byDate.set(row.date,[]);byDate.get(row.date).push(row);});
  const cells=[];
  for(let i=0;i<firstDay;i++)cells.push('<div class="calendar-day is-empty" aria-hidden="true"></div>');
  for(let day=1;day<=daysInMonth;day++){
    const date=`${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
    const events=byDate.get(date)||[];
    cells.push(`<button type="button" class="calendar-day ${date===today?"is-today":""} ${date===scheduleSelectedDate?"is-selected":""}" data-calendar-date="${date}" aria-label="${date}、予定${events.length}件"><span class="calendar-day-number">${day}</span>${events.length?`<span class="calendar-event-count">${events.length}件</span>`:""}</button>`);
  }
  $("schedule-calendar").innerHTML=cells.join("");
  $("schedule-calendar").querySelectorAll("[data-calendar-date]").forEach(button=>button.addEventListener("click",()=>{
    scheduleSelectedDate=button.dataset.calendarDate;
    renderScheduleCalendar();
    renderSelectedSchedule();
  }));
  renderSelectedSchedule();
}
function renderSelectedSchedule(){
  $("schedule-selected-label").textContent=dateText(scheduleSelectedDate);
  const rows=scheduleRows.filter(row=>row.date===scheduleSelectedDate);
  renderRows("schedule-selected-events",rows,"この日の予定はありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.title)}</strong><small>${safe(r.note||"詳細なし")}</small></div><div class="list-meta"><span class="tag">${safe(r.type||"予定")}</span></div></div>`);
}
$("schedule-prev-month").addEventListener("click",()=>{scheduleMonth=new Date(scheduleMonth.getFullYear(),scheduleMonth.getMonth()-1,1);loadSchedule();});
$("schedule-next-month").addEventListener("click",()=>{scheduleMonth=new Date(scheduleMonth.getFullYear(),scheduleMonth.getMonth()+1,1);loadSchedule();});
$("schedule-today").addEventListener("click",()=>{scheduleMonth=new Date();scheduleMonth.setDate(1);scheduleSelectedDate=localDateValue();loadSchedule();});
$("schedule-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const title=$("schedule-title").value.trim(),date=$("schedule-date").value,note=$("schedule-note").value.trim();
  if(!title||!date)return toast("予定名と日付を入力してください。");
  try{
    await addDoc(collection(db,"schedules"),{title,date,type:$("schedule-type").value,note,createdBy:currentProfile.uid,createdAt:serverTimestamp()});
    $("schedule-form").reset();
    scheduleSelectedDate=date;
    scheduleMonth=new Date(Number(date.slice(0,4)),Number(date.slice(5,7))-1,1);
    toast("予定を追加しました。");
    await loadSchedule();
  }catch(err){console.error(err);toast(errorText(err));}
});
async function loadSchedule(){
  try{
    const rows=await getRows("schedules","date",300);
    scheduleRows=rows.sort((a,b)=>a.date.localeCompare(b.date));
    renderScheduleCalendar();
    renderRows("schedule-list",scheduleRows,"予定はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.title)}</strong><small>${safe(r.note||"詳細なし")}</small></div><div class="list-meta"><span class="tag">${safe(r.type||"予定")}</span><br>${dateText(r.date)}</div></div>`);
  }catch(e){console.error(e);$("schedule-calendar").innerHTML='<div class="empty-state">カレンダーを読み込めませんでした。</div>';toast("予定を読み込めませんでした。");}
}

async function refreshPendingIndicators(){if(currentProfile?.role!=="admin")return;try{const snap=await getDocs(query(collection(db,"users"),where("status","==","pending")));const count=snap.size;const badge=$("admin-pending-badge");if(badge){badge.textContent=count;badge.classList.toggle("hidden",count===0);}const dashboardAlert=$("pending-dashboard-alert");if(dashboardAlert){dashboardAlert.classList.toggle("hidden",count===0);$("pending-dashboard-count").textContent=count;}const adminAlert=$("pending-admin-alert");if(adminAlert){adminAlert.classList.toggle("hidden",count===0);$("pending-admin-alert-count").textContent=count;}}catch(error){console.error("仮登録件数の取得に失敗しました",error);}}
async function loadAdmin(){if(currentProfile.role!=="admin")return;try{const [pending,users]=await Promise.all([getDocs(query(collection(db,"users"),where("status","==","pending"))),getDocs(collection(db,"users"))]);pendingMembers=pending.docs.map(d=>({uid:d.id,...d.data()}));const p=pendingMembers;allMembers=users.docs.map(d=>({uid:d.id,...d.data()})).filter(member=>member.status==="approved");$("pending-count").textContent=p.length;await refreshPendingIndicators();renderRows("pending-list",p,"承認待ちの申請はありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.realName||"本名未入力")} <span class="tag">@${safe(r.username)}</span></strong><div class="member-tags"><span class="tag">${safe(r.grade||"学年未設定")}</span><span class="tag">${safe(r.clubPosition||"役職未設定")}</span><span class="tag">${safe(r.mainTeam||"班未設定")}</span></div><small>掛け持ち：${safe(r.otherTeams||"なし")} · 仮登録</small></div><button class="muted-button admin-mode-control" data-approve="${safe(r.uid)}">確認・承認</button></div>`);renderRows("members-list",allMembers,"登録メンバーはまだいません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.realName||"未承認")} <span class="tag">${safe(r.role==="admin"?"システム管理者":"メンバー")}</span></strong><div class="member-tags"><span class="tag">${safe(r.grade||"学年未設定")}</span><span class="tag">${safe(r.clubPosition||"役職未設定")}</span><span class="tag">${safe(r.mainTeam||"班未設定")}</span>${isLeaderProfile(r)?`<span class="tag leader-role-tag">班長</span>`:""}</div><small>@${safe(r.username)} · ${safe(r.status)} · 掛け持ち：${safe(r.otherTeams||"なし")}</small></div><div class="member-actions">${r.uid!==currentProfile.uid? `<details class="action-menu admin-mode-control"><summary aria-label="部員の操作">…</summary><div class="action-menu-items"><button type="button" data-profile-edit="${safe(r.uid)}">タグ編集</button><button type="button" data-role="${safe(r.uid)}" data-next="${r.role==="admin"?"member":"admin"}">${r.role==="admin"?"管理者権限を解除":"管理者にする"}</button></div></details>`:"<span class='list-meta'>あなた</span>"}</div></div>`);document.querySelectorAll("[data-approve]").forEach(b=>b.addEventListener("click",()=>approveMember(b.dataset.approve)));document.querySelectorAll("[data-role]").forEach(b=>b.addEventListener("click",()=>changeRole(b.dataset.role,b.dataset.next)));document.querySelectorAll("[data-profile-edit]").forEach(b=>b.addEventListener("click",()=>openProfileEditor(b.dataset.profileEdit)));}catch(e){console.error(e);toast("管理データを取得できません。");}}
async function approveMember(uid){const m=pendingMembers.find(x=>x.uid===uid);if(!m)return toast("申請情報が見つかりません。管理画面を再読み込みしてください。");let realName=(m.realName||"").trim();if(!realName){realName=prompt("旧形式の申請です。本名を入力してください。")?.trim()||"";if(!realName)return;}if(!confirm(`${realName}（@${m.username}）を承認しますか？`))return;try{await updateDoc(doc(db,"users",uid),{realName,status:"approved"});await syncMemberDirectory(uid,{...m,realName});toast(realName+" さんを承認しました");loadAdmin();}catch(e){console.error(e);toast(errorText(e));}}
async function changeRole(uid,role){if(!confirm(role==="admin"?"この部員に管理者権限を付与しますか？":"この管理者を部員権限に戻しますか？"))return;try{await updateDoc(doc(db,"users",uid),{role});toast("権限を更新しました");loadAdmin();}catch(e){console.error(e);toast(errorText(e));}}

function openProfileEditor(uid){const m=allMembers.find(x=>x.uid===uid)||(currentProfile?.uid===uid?currentProfile:null);if(!m)return;editingProfileUid=uid;$("edit-grade").value=m.grade||"未設定";$("edit-position").value=m.clubPosition||"部員";$("edit-main-team").value=m.mainTeam||"未設定";$("edit-other-teams").value=m.otherTeams||"";$("edit-is-leader").checked=m.isLeader===true||(m.isLeader===undefined&&!!m.leaderTeam);$("edit-is-leader-field").classList.toggle("hidden",currentProfile?.role!=="admin");show("profile-edit-view");}
$("profile-edit-close").addEventListener("click",()=>{hide("profile-edit-view");editingProfileUid=null;});
$("profile-edit-view").addEventListener("click",e=>{if(e.target.id==="profile-edit-view"){hide("profile-edit-view");editingProfileUid=null;}});
$("profile-edit-form").addEventListener("submit",async e=>{e.preventDefault();if(!editingProfileUid||!(currentProfile?.role==="admin"||currentProfile?.uid===editingProfileUid))return;const values={grade:$("edit-grade").value,clubPosition:$("edit-position").value,mainTeam:$("edit-main-team").value,otherTeams:$("edit-other-teams").value.trim()};if(currentProfile.role==="admin")values.isLeader=$("edit-is-leader").checked;try{await updateDoc(doc(db,"users",editingProfileUid),values);const m=allMembers.find(x=>x.uid===editingProfileUid);if(m)Object.assign(m,values);if(editingProfileUid===currentProfile.uid)Object.assign(currentProfile,values);const directoryProfile=editingProfileUid===currentProfile.uid?currentProfile:{...(m||{}),...values};await syncMemberDirectory(editingProfileUid,directoryProfile);hide("profile-edit-view");editingProfileUid=null;toast("プロフィールを更新しました");renderMyProfile();if(currentProfile.role==="admin")loadAdmin();}catch(e){console.error(e);toast(errorText(e));}});
// Personal profile and device-local preferences
async function loadActivityForm(){const frame=$("activity-form-frame");if(!frame)return;frame.src="https://docs.google.com/forms/d/1_fkB2vGFbLaOuFqBZKS9yTSi2JKAU2_B_p9-Jvxf6LM/viewform?embedded=true";$("activity-form-link").href="https://docs.google.com/forms/d/1_fkB2vGFbLaOuFqBZKS9yTSi2JKAU2_B_p9-Jvxf6LM/viewform";$("activity-leader-label").textContent=currentProfile?.role==="admin"?"管理者として全班長向けフォームを表示中":`${currentProfile?.mainTeam||"班未設定"}の班長向けフォーム`;}
function renderMyProfile(){
  if(!currentProfile)return;
  $("profile-monogram").textContent=(currentProfile.realName||currentProfile.username||"M").slice(0,1).toUpperCase();
  $("profile-realname").textContent=currentProfile.realName||"氏名未登録";
  $("profile-username").textContent="@"+(currentProfile.username||"");
  $("profile-role").textContent=currentProfile.role==="admin"?"ADMINISTRATOR":"CLUB MEMBER";
  $("profile-grade").textContent=currentProfile.grade||"未設定";
  $("profile-position").textContent=currentProfile.clubPosition||"未設定";
  $("profile-team").textContent=currentProfile.mainTeam||"未設定";
  $("profile-other").textContent=currentProfile.otherTeams||"なし";
}
$("my-profile-edit").addEventListener("click",()=>{if(currentProfile)openProfileEditor(currentProfile.uid);});
function applySettings(theme,compact){
  document.body.dataset.theme=theme;
  document.body.classList.toggle("compact-view",compact);
  $("theme-setting").value=theme;
  $("compact-setting").checked=compact;
}
function loadSettings(){
  const theme=localStorage.getItem("jpcc-theme")||"light";
  const compact=localStorage.getItem("jpcc-compact")==="true";
  applySettings(theme,compact);
}
$("theme-setting").addEventListener("change",e=>{localStorage.setItem("jpcc-theme",e.target.value);applySettings(e.target.value,$("compact-setting").checked);});
$("compact-setting").addEventListener("change",e=>{localStorage.setItem("jpcc-compact",String(e.target.checked));applySettings($("theme-setting").value,e.target.checked);});

$("account-password-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const message=$("account-password-message");
  const currentPassword=$("account-current-password").value;
  const newPassword=$("account-new-password").value;
  const confirmPassword=$("account-confirm-password").value;
  const submit=$("account-password-form").querySelector('button[type="submit"]');
  message.classList.add("hidden");
  message.classList.remove("success");
  if(newPassword.length<8){message.textContent="新しいパスワードは8文字以上にしてください。";message.classList.remove("hidden");return;}
  if(newPassword!==confirmPassword){message.textContent="新しいパスワードが一致しません。";message.classList.remove("hidden");return;}
  if(newPassword===currentPassword){message.textContent="現在とは異なるパスワードを設定してください。";message.classList.remove("hidden");return;}
  const user=auth.currentUser;
  if(!user?.email){message.textContent="ログイン状態を確認できません。再ログインしてください。";message.classList.remove("hidden");return;}
  submit.disabled=true;
  submit.textContent="変更しています...";
  try{
    const credential=EmailAuthProvider.credential(user.email,currentPassword);
    await reauthenticateWithCredential(user,credential);
    await updatePassword(user,newPassword);
    $("account-password-form").reset();
    message.textContent="パスワードを変更しました。次回から新しいパスワードでログインしてください。";
    message.classList.remove("hidden");
    message.classList.add("success");
  }catch(error){
    console.error(error);
    message.classList.remove("success");
    if(error.code==="auth/wrong-password"||error.code==="auth/invalid-credential")message.textContent="現在のパスワードが正しくありません。";
    else if(error.code==="auth/weak-password")message.textContent="新しいパスワードを8文字以上で設定してください。";
    else if(error.code==="auth/requires-recent-login")message.textContent="安全のため、いったんログアウトして再ログインしてからお試しください。";
    else if(error.code==="auth/too-many-requests")message.textContent="試行回数が多すぎます。しばらく待ってからお試しください。";
    else message.textContent="パスワードを変更できませんでした。通信状態を確認して、もう一度お試しください。";
    message.classList.remove("hidden");
  }finally{
    submit.disabled=false;
    submit.textContent="パスワードを変更";
  }
});

(function initDeviceSettings(){
  const theme=localStorage.getItem("jpcc-theme")||"light";
  const compact=localStorage.getItem("jpcc-compact")==="true";
  document.body.dataset.theme=theme;
  document.body.classList.toggle("compact-view",compact);
})();


// PWA: register the app shell service worker.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Service worker registration failed:", error));
  });
}
