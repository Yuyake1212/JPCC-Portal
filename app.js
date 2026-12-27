import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, collection, addDoc, getDocs, query, orderBy, where, serverTimestamp, limit } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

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
let provisioning = false;
let editingProfileUid = null;

const usernameEmail = (name) => `${name.toLowerCase()}@${firebaseConfig.projectId}.firebaseapp.com`;
const cleanUsername = (value) => value.trim().toLowerCase();
const show = (id) => $(id).classList.remove("hidden");
const hide = (id) => $(id).classList.add("hidden");
function toast(message) { $("toast").textContent = message; show("toast"); setTimeout(() => hide("toast"), 3000); }
function authMessage(message, success=false) { $("auth-message").textContent = message; $("auth-message").classList.toggle("success",success); show("auth-message"); }
function dateText(value) { if (!value) return "日付未設定"; const d = new Date(value + (value.length===10 ? "T00:00:00" : "")); return new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"short",day:"numeric"}).format(d); }
function safe(text) { return String(text ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function setPanel(name) { document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.panel===name)); document.querySelectorAll(".panel").forEach(p=>p.classList.add("hidden")); show("panel-"+name); if(name==="admin") loadAdmin(); if(name==="home") loadDashboard(); if(name==="attendance") loadAttendance(); if(name==="results") loadResults(); if(name==="schedule") loadSchedule(); if(name==="profile") renderMyProfile(); if(name==="settings") loadSettings(); }

$("switch-auth").addEventListener("click",()=>{const signup=$("signup-form").classList.contains("hidden"); $("login-form").classList.toggle("hidden",signup); $("signup-form").classList.toggle("hidden",!signup); $("auth-title").textContent=signup?"仮登録":"ログイン"; $("auth-desc").textContent=signup?"本名・ユーザー名・パスワードを設定して仮登録してください。":"登録済みのユーザー名でログインしてください。"; $("switch-text").textContent=signup?"すでにアカウントをお持ちですか？":"アカウントを持っていませんか？"; $("switch-auth").textContent=signup?"ログインはこちら":"仮登録はこちら"; hide("auth-message");});
$("signup-form").addEventListener("submit",async e=>{e.preventDefault();const username=cleanUsername($("signup-username").value);const realName=$("signup-realname").value.trim();const password=$("signup-password").value;if(!realName||realName.length>50)return authMessage("本名を1〜50文字で入力してください。");if(password!==$("signup-confirm").value)return authMessage("パスワードが一致しません。");if(!/^[a-z0-9_]{3,24}$/.test(username))return authMessage("ユーザー名は半角英数字と_で3〜24文字にしてください。");try{provisioning=true;const cred=await createUserWithEmailAndPassword(auth,usernameEmail(username),password);await setDoc(doc(db,"usernames",username),{uid:cred.user.uid,createdAt:serverTimestamp()});await setDoc(doc(db,"users",cred.user.uid),{username,realName,role:"member",status:"pending",grade:$("signup-grade").value,clubPosition:$("signup-position").value,mainTeam:$("signup-main-team").value,otherTeams:$("signup-other-teams").value.trim(),createdAt:serverTimestamp()});$("signup-form").reset();provisioning=false;await loadSession(cred.user);}catch(err){provisioning=false;console.error(err);authMessage(errorText(err));}});
$("login-form").addEventListener("submit",async e=>{e.preventDefault();const username=cleanUsername($("login-username").value);try{await signInWithEmailAndPassword(auth,usernameEmail(username),$("login-password").value);}catch(err){console.error(err);authMessage("ログインできませんでした。ユーザー名とパスワードを確認してください。");}});
$("pending-logout").addEventListener("click",()=>signOut(auth));$("logout-btn").addEventListener("click",()=>signOut(auth));
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>setPanel(b.dataset.panel)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>setPanel(b.dataset.go)));

async function loadSession(user){hide("auth-view");hide("pending-view");hide("portal-view");hide("top-user");if(!user){show("auth-view");return;}try{const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists()){await signOut(auth);authMessage("アカウント情報が見つかりません。管理者に連絡してください。");show("auth-view");return;}currentProfile={uid:user.uid,...snap.data()};if(currentProfile.status!=="approved"){show("pending-view");return;}show("portal-view");show("top-user");$("top-user").textContent=currentProfile.realName+" / "+(currentProfile.role==="admin"?"ADMIN":"MEMBER");$("welcome-name").textContent=currentProfile.realName;$("today-label").textContent=new Intl.DateTimeFormat("ja-JP",{dateStyle:"long"}).format(new Date());document.querySelectorAll(".admin-only").forEach(el=>el.classList.toggle("hidden",currentProfile.role!=="admin"));document.querySelectorAll(".admin-form").forEach(el=>el.classList.toggle("hidden",currentProfile.role!=="admin"));setPanel("home");}catch(err){console.error(err);toast("データを読み込めません。Firestoreルールを確認してください。");}}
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
    renderRows("home-events",ev,"予定はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.title)}</strong><small>${safe(r.type||"予定")} · ${dateText(r.date)}</small></div></div>`);
    renderRows("home-results",results,"大会実績はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.eventName)}</strong><small>${safe(r.memberName||"")} · ${dateText(r.date)}</small></div><span class="tag">${safe(r.rank)}</span></div>`);
  }catch(e){
    console.error(e);
    $("home-events").textContent="予定を読み込めません。権限設定を確認してください。";
    $("home-results").textContent="大会実績を読み込めません。権限設定を確認してください。";
  }
}
$("attendance-form").addEventListener("submit",async e=>{e.preventDefault();try{await addDoc(collection(db,"attendance"),{uid:currentProfile.uid,memberName:currentProfile.realName,date:$("attendance-date").value,status:$("attendance-status").value,note:$("attendance-note").value.trim(),createdAt:serverTimestamp()});$("attendance-note").value="";toast("出欠を記録しました");loadAttendance();}catch(err){console.error(err);toast(errorText(err));}});
async function loadAttendance(){try{const snap=await getDocs(query(collection(db,"attendance"),where("uid","==",currentProfile.uid),orderBy("date","desc"),limit(50)));const rows=snap.docs.map(d=>d.data());renderRows("attendance-list",rows,"出欠記録はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${dateText(r.date)}</strong><small>${safe(r.note||"メモなし")}</small></div><span class="tag">${safe(r.status)}</span></div>`);}catch(e){console.error(e);$("attendance-list").textContent="出欠を読み込めません。";}}
$("result-form").addEventListener("submit",async e=>{e.preventDefault();try{await addDoc(collection(db,"results"),{eventName:$("result-event").value.trim(),date:$("result-date").value,rank:$("result-rank").value.trim(),memberName:currentProfile.realName,uid:currentProfile.uid,createdAt:serverTimestamp()});$("result-form").reset();toast("大会実績を追加しました");loadResults();}catch(err){console.error(err);toast(errorText(err));}});
async function loadResults(){try{const rows=await getRows("results","date");renderRows("results-list",rows,"大会実績はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.eventName)}</strong><small>${safe(r.memberName||"")} · ${dateText(r.date)}</small></div><div class="list-meta">${safe(r.rank)}<br>${dateText(r.date)}</div></div>`);}catch(e){console.error(e);}}
$("schedule-form").addEventListener("submit",async e=>{e.preventDefault();if(currentProfile.role!=="admin")return;try{await addDoc(collection(db,"schedules"),{title:$("schedule-title").value.trim(),date:$("schedule-date").value,type:$("schedule-type").value,note:$("schedule-note").value.trim(),createdBy:currentProfile.uid,createdAt:serverTimestamp()});$("schedule-form").reset();toast("予定を追加しました");loadSchedule();}catch(err){console.error(err);toast(errorText(err));}});
async function loadSchedule(){try{const rows=await getRows("schedules","date");renderRows("schedule-list",rows,"予定はまだありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.title)}</strong><small>${safe(r.note||"詳細なし")}</small></div><div class="list-meta"><span class="tag">${safe(r.type)}</span><br>${dateText(r.date)}</div></div>`);}catch(e){console.error(e);}}

async function loadAdmin(){if(currentProfile.role!=="admin")return;try{const [pending,users]=await Promise.all([getDocs(query(collection(db,"users"),where("status","==","pending"))),getDocs(collection(db,"users"))]);const p=pending.docs.map(d=>({uid:d.id,...d.data()}));allMembers=users.docs.map(d=>({uid:d.id,...d.data()}));$("pending-count").textContent=p.length;renderRows("pending-list",p,"承認待ちの申請はありません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.realName||"本名未入力")} <span class="tag">@${safe(r.username)}</span></strong><div class="member-tags"><span class="tag">${safe(r.grade||"学年未設定")}</span><span class="tag">${safe(r.clubPosition||"役職未設定")}</span><span class="tag">${safe(r.mainTeam||"班未設定")}</span></div><small>掛け持ち：${safe(r.otherTeams||"なし")} · 仮登録</small></div><button class="muted-button" data-approve="${safe(r.uid)}">確認・承認</button></div>`);renderRows("members-list",allMembers,"登録メンバーはまだいません。",r=>`<div class="list-row"><div class="list-main"><strong>${safe(r.realName||"未承認")} <span class="tag">${safe(r.role==="admin"?"システム管理者":"メンバー")}</span></strong><div class="member-tags"><span class="tag">${safe(r.grade||"学年未設定")}</span><span class="tag">${safe(r.clubPosition||"役職未設定")}</span><span class="tag">${safe(r.mainTeam||"班未設定")}</span></div><small>@${safe(r.username)} · ${safe(r.status)} · 掛け持ち：${safe(r.otherTeams||"なし")}</small></div><div class="member-actions"><button class="muted-button" data-profile-edit="${safe(r.uid)}">タグ編集</button>${r.uid!==currentProfile.uid? `<button class="muted-button" data-role="${safe(r.uid)}" data-next="${r.role==="admin"?"member":"admin"}">${r.role==="admin"?"管理者権限を解除":"管理者にする"}</button>`:"<span class='list-meta'>あなた</span>"}</div></div>`);document.querySelectorAll("[data-approve]").forEach(b=>b.addEventListener("click",()=>approveMember(b.dataset.approve)));document.querySelectorAll("[data-role]").forEach(b=>b.addEventListener("click",()=>changeRole(b.dataset.role,b.dataset.next)));document.querySelectorAll("[data-profile-edit]").forEach(b=>b.addEventListener("click",()=>openProfileEditor(b.dataset.profileEdit)));}catch(e){console.error(e);toast("管理データを取得できません。");}}
async function approveMember(uid){const m=allMembers.find(x=>x.uid===uid);if(!m)return toast("申請情報が見つかりません。管理画面を再読み込みしてください。");let realName=(m.realName||"").trim();if(!realName){realName=prompt("旧形式の申請です。本名を入力してください。")?.trim()||"";if(!realName)return;}if(!confirm(`${realName}（@${m.username}）を承認しますか？`))return;try{await updateDoc(doc(db,"users",uid),{realName,status:"approved"});toast(realName+" さんを承認しました");loadAdmin();}catch(e){console.error(e);toast(errorText(e));}}
async function changeRole(uid,role){if(!confirm(role==="admin"?"この部員に管理者権限を付与しますか？":"この管理者を部員権限に戻しますか？"))return;try{await updateDoc(doc(db,"users",uid),{role});toast("権限を更新しました");loadAdmin();}catch(e){console.error(e);toast(errorText(e));}}

function openProfileEditor(uid){const m=allMembers.find(x=>x.uid===uid)||(currentProfile?.uid===uid?currentProfile:null);if(!m)return;editingProfileUid=uid;$("edit-grade").value=m.grade||"未設定";$("edit-position").value=m.clubPosition||"部員";$("edit-main-team").value=m.mainTeam||"未設定";$("edit-other-teams").value=m.otherTeams||"";show("profile-edit-view");}
$("profile-edit-close").addEventListener("click",()=>{hide("profile-edit-view");editingProfileUid=null;});
$("profile-edit-view").addEventListener("click",e=>{if(e.target.id==="profile-edit-view"){hide("profile-edit-view");editingProfileUid=null;}});
$("profile-edit-form").addEventListener("submit",async e=>{e.preventDefault();if(!editingProfileUid||!(currentProfile?.role==="admin"||currentProfile?.uid===editingProfileUid))return;const values={grade:$("edit-grade").value,clubPosition:$("edit-position").value,mainTeam:$("edit-main-team").value,otherTeams:$("edit-other-teams").value.trim()};try{await updateDoc(doc(db,"users",editingProfileUid),values);const m=allMembers.find(x=>x.uid===editingProfileUid);if(m)Object.assign(m,values);if(editingProfileUid===currentProfile.uid)Object.assign(currentProfile,values);hide("profile-edit-view");editingProfileUid=null;toast("プロフィールを更新しました");renderMyProfile();if(currentProfile.role==="admin")loadAdmin();}catch(e){console.error(e);toast(errorText(e));}});
$("member-form").addEventListener("submit",async e=>{e.preventDefault();if(currentProfile.role!=="admin")return;const username=cleanUsername($("member-username").value),uid=$("member-uid").value.trim(),realName=$("member-name").value.trim(),role=$("member-role").value;if(!/^[a-z0-9_]{3,24}$/.test(username))return toast("ユーザー名を確認してください");try{const existing=await getDoc(doc(db,"users",uid));if(existing.exists())throw new Error("このUIDは登録済みです");await setDoc(doc(db,"usernames",username),{uid,createdAt:serverTimestamp()});await setDoc(doc(db,"users",uid),{username,realName,role,status:"approved",grade:"未設定",clubPosition:"部員",mainTeam:"未設定",otherTeams:"",createdAt:serverTimestamp()});$("member-form").reset();toast("部員を登録しました");loadAdmin();}catch(err){console.error(err);toast(err.code==="permission-denied"?"登録権限がありません。Firestoreルールを確認してください。":err.message||"登録に失敗しました");}});


// Personal profile and device-local preferences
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
(function initDeviceSettings(){
  const theme=localStorage.getItem("jpcc-theme")||"light";
  const compact=localStorage.getItem("jpcc-compact")==="true";
  document.body.dataset.theme=theme;
  document.body.classList.toggle("compact-view",compact);
})();
