import {
  collection, doc, addDoc, setDoc, getDocs, getDoc, query, orderBy,
  where, serverTimestamp, Timestamp, limit, updateDoc, deleteDoc,
  arrayUnion, arrayRemove, startAfter
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let dbRef=null, profileRef=null, channels=[], activeChannel=null, adminMode=false;
let channelsLoaded=false, loadingChannels=false;
const channelCache=new Map();
const $=id=>document.getElementById(id);
const PAGE_SIZE=20;
const safe=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const showToast=message=>{const el=$("toast");el.textContent=message;el.classList.remove("hidden");setTimeout(()=>el.classList.add("hidden"),2800);};
const readCollection=()=>collection(dbRef,"readStates",profileRef.uid,"items");
const readRef=id=>doc(dbRef,"readStates",profileRef.uid,"items","channel_"+id);
const postsRef=()=>collection(dbRef,"posts");

function getChannelState(id){
  if(!channelCache.has(id))channelCache.set(id,{posts:[],lastDoc:null,hasMore:true,loaded:false,loading:false});
  return channelCache.get(id);
}
function channelUnread(channel){
  const cursor=channel.lastViewedAt||Timestamp.fromMillis(0);
  const state=getChannelState(channel.id);
  if(typeof state.unreadCount==="number")return state.unreadCount;
  return state.posts.reduce((total,p)=>{
    const unreadPost=p.authorUid!==profileRef.uid&&p.createdAt?.toMillis?.()>cursor.toMillis()?1:0;
    const unreadComments=(p.comments||[]).filter(c=>c.authorUid!==profileRef.uid&&c.createdAt?.toMillis?.()>cursor.toMillis()).length;
    return total+unreadPost+unreadComments;
  },0);
}
function renderChannelList(){
  const total=channels.reduce((n,c)=>n+channelUnread(c),0);
  const tab=document.querySelector('.tab[data-panel="bulletin"]');
  if(tab){
    let badge=tab.querySelector(".unread-badge");
    if(!badge){badge=document.createElement("span");badge.className="unread-badge";tab.appendChild(badge);}
    badge.textContent=total>99?"99+":String(total);
    badge.classList.toggle("hidden",total===0);
  }
  const canManage=profileRef.role==="admin"&&adminMode;
  $("bulletin-channels").innerHTML=channels.map(c=>{
    const count=channelUnread(c);
    const menu=canManage?'<details class="action-menu channel-action-menu"><summary aria-label="チャネルの操作">…</summary><div class="action-menu-items"><button type="button" data-channel-edit="'+safe(c.id)+'">編集</button><button type="button" class="danger" data-channel-delete="'+safe(c.id)+'">削除</button></div></details>':"";
    return '<div class="channel-entry"><button class="channel-item '+(activeChannel===c.id?"active":"")+'" data-channel="'+safe(c.id)+'"><span><strong>'+safe(c.name)+'</strong><small>'+safe(c.description||"")+'</small></span>'+(count?'<b class="channel-unread">'+count+'</b>':"")+'</button>'+menu+'</div>';
  }).join("")||'<p class="empty-state">チャネルはまだありません。管理者が作成できます。</p>';
  $("bulletin-channels").querySelectorAll("[data-channel]").forEach(button=>button.addEventListener("click",()=>openChannel(button.dataset.channel)));
  $("bulletin-channels").querySelectorAll("[data-channel-edit]").forEach(button=>button.addEventListener("click",async()=>{
    if(!canManage)return;
    const channel=channels.find(c=>c.id===button.dataset.channelEdit);if(!channel)return;
    const name=prompt("チャネル名",channel.name);if(!name?.trim())return;
    const description=prompt("説明",channel.description||"")||"";
    if(name.trim().length>30||description.length>100)return showToast("文字数が上限を超えています。");
    try{await updateDoc(doc(dbRef,"channels",channel.id),{name:name.trim(),description:description.trim()});channel.name=name.trim();channel.description=description.trim();renderChannelList();showToast("チャネルを更新しました。");}
    catch(err){console.error(err);showToast("更新できませんでした。");}
  }));
  $("bulletin-channels").querySelectorAll("[data-channel-delete]").forEach(button=>button.addEventListener("click",async()=>{
    if(!canManage)return;
    const channel=channels.find(c=>c.id===button.dataset.channelDelete);if(!channel)return;
    if(!confirm("このチャネルを削除しますか？投稿もチャネル一覧から見えなくなります。"))return;
    try{await deleteDoc(doc(dbRef,"channels",channel.id));channels=channels.filter(c=>c.id!==channel.id);channelCache.delete(channel.id);if(activeChannel===channel.id)activeChannel=channels[0]?.id||null;renderChannelList();if(activeChannel)await openChannel(activeChannel);else $("bulletin-posts").innerHTML='<div class="empty-state">チャネルを選択してください。</div>';showToast("チャネルを削除しました。");}
    catch(err){console.error(err);showToast("削除できませんでした。");}
  }));
}
function renderPosts(){
  const state=activeChannel?getChannelState(activeChannel):null;
  if(!state){$("bulletin-posts").innerHTML='<div class="empty-state">チャネルを選択してください。</div>';return;}
  const rows=state.posts;
  const cards=rows.map(p=>{
    const comments=(p.comments||[]).map(c=>'<div class="bulletin-comment"><strong>'+safe(c.authorName)+'</strong><span>'+safe(c.body)+'</span></div>').join("");
    const time=p.createdAt?.toDate?new Intl.DateTimeFormat("ja-JP",{dateStyle:"medium",timeStyle:"short"}).format(p.createdAt.toDate()):"投稿直後";
    const editable=p.authorUid===profileRef.uid||(profileRef.role==="admin"&&adminMode);
    const actions=editable?'<details class="action-menu post-action-menu"><summary aria-label="投稿の操作">…</summary><div class="action-menu-items"><button type="button" data-post-edit="'+safe(p.id)+'">編集</button><button type="button" class="danger" data-post-delete="'+safe(p.id)+'">削除</button></div></details>':"";
    const okBy=Array.isArray(p.okBy)?p.okBy:[];
    const okButton='<button type="button" class="post-ok '+(okBy.includes(profileRef.uid)?"is-active":"")+'" data-post-ok="'+safe(p.id)+'" aria-pressed="'+(okBy.includes(profileRef.uid)?"true":"false")+'"><span aria-hidden="true">✓</span> OK <b>'+okBy.length+'</b></button>';
    return '<article class="bulletin-post"><header><div><strong>'+safe(p.authorName)+'</strong><time>'+time+'</time></div>'+actions+'</header><p>'+safe(p.body).replace(/\\n/g,"<br>")+'</p><div class="post-footer">'+okButton+'</div><div class="bulletin-comments">'+comments+'</div><form class="bulletin-reply" data-comment-form="'+safe(p.id)+'"><input name="comment" maxlength="500" required placeholder="コメントを追加..."><button type="submit">返信</button></form></article>';
  }).join("");
  $("bulletin-posts").innerHTML=
    '<div class="bulletin-toolbar"><button type="button" id="bulletin-refresh" class="muted-button">更新</button><span class="eyebrow">最新 '+rows.length+' 件を表示</span></div>'+
    (cards||'<div class="empty-state">このチャネルにはまだ投稿がありません。</div>')+
    (state.hasMore?'<div class="bulletin-more-wrap"><button type="button" id="bulletin-more" class="muted-button">もっと見る（＋20件）</button></div>':'');
  $("bulletin-refresh").addEventListener("click",async()=>{await loadPosts(activeChannel,true);await refreshUnreadFromServer();renderChannelList();});
  const more=$("bulletin-more");if(more)more.addEventListener("click",()=>loadMorePosts(activeChannel));
  $("bulletin-posts").querySelectorAll("[data-post-ok]").forEach(button=>button.addEventListener("click",async()=>{
    const postId=button.dataset.postOk,item=state.posts.find(p=>p.id===postId);if(!item)return;
    const current=Array.isArray(item.okBy)?item.okBy:[];
    const already=current.includes(profileRef.uid);
    try{
      await updateDoc(doc(dbRef,"posts",postId),{okBy:already?arrayRemove(profileRef.uid):arrayUnion(profileRef.uid)});
      item.okBy=already?current.filter(uid=>uid!==profileRef.uid):[...current,profileRef.uid];
      renderPosts();
    }catch(err){console.error(err);showToast("OKスタンプを更新できませんでした。");}
  }));
  $("bulletin-posts").querySelectorAll("[data-post-edit]").forEach(button=>button.addEventListener("click",async()=>{
    const postId=button.dataset.postEdit,item=state.posts.find(p=>p.id===postId);if(!item)return;
    if(item.authorUid!==profileRef.uid&&!(profileRef.role==="admin"&&adminMode))return showToast("管理モードをONにしてください。");
    const body=prompt("投稿内容を編集",item.body);if(body===null)return;
    if(!body.trim()||body.trim().length>2000)return showToast("投稿は1〜2000文字で入力してください。");
    try{await updateDoc(doc(dbRef,"posts",postId),{body:body.trim()});item.body=body.trim();renderPosts();showToast("投稿を更新しました。");}
    catch(err){console.error(err);showToast("投稿を更新できませんでした。");}
  }));
  $("bulletin-posts").querySelectorAll("[data-post-delete]").forEach(button=>button.addEventListener("click",async()=>{
    const postId=button.dataset.postDelete,item=state.posts.find(p=>p.id===postId);if(!item)return;
    if(item.authorUid!==profileRef.uid&&!(profileRef.role==="admin"&&adminMode))return showToast("管理モードをONにしてください。");
    if(!confirm("この投稿を削除しますか？コメントも含めて削除されます。"))return;
    try{await deleteDoc(doc(dbRef,"posts",postId));state.posts=state.posts.filter(p=>p.id!==postId);renderPosts();renderChannelList();showToast("投稿を削除しました。");}
    catch(err){console.error(err);showToast("投稿を削除できませんでした。");}
  }));
  $("bulletin-posts").querySelectorAll("[data-comment-form]").forEach(form=>form.addEventListener("submit",async e=>{
    e.preventDefault();const input=form.querySelector("input");const body=input.value.trim();if(!body||body.length>500)return;
    const postId=form.dataset.commentForm;
    const comment={body,authorUid:profileRef.uid,authorName:profileRef.realName,createdAt:Timestamp.now()};
    try{
      await updateDoc(doc(dbRef,"posts",postId),{comments:arrayUnion(comment),lastCommentAt:serverTimestamp()});
      const item=state.posts.find(p=>p.id===postId);if(item)item.comments=[...(item.comments||[]),comment];
      input.value="";renderPosts();renderChannelList();showToast("コメントしました。");
    }catch(err){console.error(err);showToast("コメントできませんでした。");}
  }));
}
async function loadChannels(){
  if(channelsLoaded||loadingChannels)return;
  loadingChannels=true;
  try{
    let snap=await getDocs(query(collection(dbRef,"channels"),orderBy("order")));
    if(snap.empty&&profileRef.role==="admin"){
      const defaults=[["全体連絡","部活全体への連絡"],["プログラミング","プログラミング班"],["イラスト","イラスト班"],["雑談","自由な交流"],["質問・相談","困ったことや相談"]];
      await Promise.all(defaults.map(([name,description],order)=>addDoc(collection(dbRef,"channels"),{name,description,order,createdAt:serverTimestamp(),createdBy:profileRef.uid})));
      snap=await getDocs(query(collection(dbRef,"channels"),orderBy("order")));
    }
    channels=snap.docs.map(d=>({id:d.id,...d.data(),lastViewedAt:Timestamp.now()}));
    // 既読情報はチャンネルごとに getDoc せず、1回の collection query でまとめて取得する。
    const readSnap=await getDocs(readCollection());
    const readMap=new Map(readSnap.docs.map(d=>[d.id,d.data().lastViewedAt]));
    channels=channels.map(c=>({...c,lastViewedAt:readMap.get("channel_"+c.id)||c.lastViewedAt}));
    channelsLoaded=true;
    await refreshUnreadFromServer();
    renderChannelList();
    if(!activeChannel&&channels.length)activeChannel=channels[0].id;
  }catch(err){
    console.error(err);
    $("bulletin-posts").innerHTML='<div class="empty-state">掲示板を読み込めません。Firestoreルールを確認してください。</div>';
  }finally{loadingChannels=false;}
}
async function refreshUnreadFromServer(){
  if(!channels.length)return;
  const oldest=Math.min(...channels.map(c=>(c.lastViewedAt||Timestamp.fromMillis(0)).toMillis()));
  if(!Number.isFinite(oldest))return;
  // 常時監視はせず、各セッションの初回表示時に未読候補だけを一度取得する。
  const [newPosts,commentUpdates]=await Promise.all([
    getDocs(query(postsRef(),where("createdAt",">",Timestamp.fromMillis(oldest)))),
    getDocs(query(postsRef(),where("lastCommentAt",">",Timestamp.fromMillis(oldest))))
  ]);
  const changed=new Map();
  [...newPosts.docs,...commentUpdates.docs].forEach(d=>changed.set(d.id,d));
  for(const channel of channels){
    const cursor=channel.lastViewedAt.toMillis();
    const state=getChannelState(channel.id);
    state.unreadCount=[...changed.values()].reduce((sum,d)=>{
      const p=d.data();
      if(p.channelId!==channel.id)return sum;
      return sum+(p.authorUid!==profileRef.uid&&p.createdAt?.toMillis?.()>cursor?1:0)+
        (p.comments||[]).filter(c=>c.authorUid!==profileRef.uid&&c.createdAt?.toMillis?.()>cursor).length;
    },0);
  }
}
async function loadPosts(channelId,reset=false){
  const state=getChannelState(channelId);
  if(state.loading)return;
  if(state.loaded&&!reset){renderPosts();return;}
  state.loading=true;
  $("bulletin-posts").innerHTML='<div class="empty-state">投稿を読み込んでいます...</div>';
  try{
    const q=query(postsRef(),where("channelId","==",channelId),orderBy("createdAt","desc"),limit(PAGE_SIZE));
    const snap=await getDocs(q);
    state.posts=snap.docs.map(d=>({id:d.id,...d.data()}));
    state.lastDoc=snap.docs.at(-1)||null;
    state.hasMore=snap.size===PAGE_SIZE;
    state.loaded=true;
    renderPosts();renderChannelList();
  }catch(err){
    console.error(err);
    $("bulletin-posts").innerHTML='<div class="empty-state">投稿を読み込めませんでした。Firestoreのインデックス設定を確認してください。</div>';
  }finally{state.loading=false;}
}
async function loadMorePosts(channelId){
  const state=getChannelState(channelId);
  if(state.loading||!state.hasMore||!state.lastDoc)return;
  state.loading=true;
  const button=$("bulletin-more");if(button){button.disabled=true;button.textContent="読み込み中...";}
  try{
    const q=query(postsRef(),where("channelId","==",channelId),orderBy("createdAt","desc"),startAfter(state.lastDoc),limit(PAGE_SIZE));
    const snap=await getDocs(q);
    state.posts.push(...snap.docs.map(d=>({id:d.id,...d.data()})));
    state.lastDoc=snap.docs.at(-1)||state.lastDoc;
    state.hasMore=snap.size===PAGE_SIZE;
    renderPosts();renderChannelList();
  }catch(err){console.error(err);showToast("続きの投稿を読み込めませんでした。");}
  finally{state.loading=false;}
}
async function openChannel(id){
  activeChannel=id;
  const channel=channels.find(c=>c.id===id);
  if(channel){
    const now=Timestamp.now();
    channel.lastViewedAt=now;
    getChannelState(id).unreadCount=0;
    try{await setDoc(readRef(id),{lastViewedAt:now});}
    catch(err){console.error(err);showToast("既読状態を保存できませんでした。");}
  }
  renderChannelList();
  await loadPosts(id);
}
export function setBulletinAdminMode(enabled){adminMode=profileRef?.role==="admin"&&!!enabled;$("bulletin-add-channel")?.classList.toggle("hidden",profileRef?.role!=="admin"||!adminMode);if(channelsLoaded){renderChannelList();renderPosts();}}
export function renderBulletin(){
  if(!dbRef||!profileRef)return;
  if(!channelsLoaded){loadChannels().then(()=>{if(activeChannel)openChannel(activeChannel);});return;}
  renderChannelList();
  if(activeChannel)loadPosts(activeChannel);
}
export async function initBulletin(db,profile){
  dbRef=db;profileRef=profile;adminMode=false;
  channels=[];activeChannel=null;channelsLoaded=false;loadingChannels=false;channelCache.clear();
  $("bulletin-add-channel").classList.toggle("hidden",profile.role!=="admin"||!adminMode);
  $("bulletin-channels").innerHTML='<div class="empty-state">掲示板を開くと読み込みます。</div>';
  $("bulletin-posts").innerHTML='<div class="empty-state">掲示板を開くと投稿を読み込みます。</div>';
  $("bulletin-add-channel").onclick=async()=>{
    if(profileRef.role!=="admin")return;
    const name=prompt("チャネル名を入力してください（30文字以内）");if(!name?.trim())return;
    const description=prompt("チャネルの説明（任意）")||"";
    if(name.trim().length>30||description.length>100)return showToast("文字数が上限を超えています。");
    try{
      const ref=await addDoc(collection(dbRef,"channels"),{name:name.trim(),description:description.trim(),order:channels.length,createdAt:serverTimestamp(),createdBy:profileRef.uid});
      channels.push({id:ref.id,name:name.trim(),description:description.trim(),order:channels.length,lastViewedAt:Timestamp.now()});
      renderChannelList();showToast("チャネルを作成しました。");
    }catch(e){console.error(e);showToast("チャネルを作成できませんでした。");}
  };
  $("bulletin-post-form").onsubmit=async e=>{
    e.preventDefault();if(!activeChannel)return showToast("先にチャネルを選択してください。");
    const body=$("bulletin-post-body").value.trim();if(!body||body.length>2000)return showToast("投稿は1〜2000文字で入力してください。");
    try{
      const now=Timestamp.now();
      const ref=await addDoc(postsRef(),{channelId:activeChannel,body,authorUid:profileRef.uid,authorName:profileRef.realName,createdAt:serverTimestamp(),comments:[]});
      const state=getChannelState(activeChannel);
      state.posts.unshift({id:ref.id,channelId:activeChannel,body,authorUid:profileRef.uid,authorName:profileRef.realName,createdAt:now,comments:[]});
      $("bulletin-post-body").value="";renderPosts();renderChannelList();showToast("投稿しました。");
    }catch(err){console.error(err);showToast("投稿できませんでした。Firestoreルールを確認してください。");}
  };
}
