import { collection, doc, addDoc, setDoc, getDoc, getDocs, query, orderBy, where, onSnapshot, serverTimestamp, Timestamp, limit, updateDoc, deleteDoc, arrayUnion } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let dbRef=null, profileRef=null, channels=[], posts=[], activeChannel=null, stopChannels=null, stopPosts=null;
const $=id=>document.getElementById(id);
const safe=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const showToast=message=>{const el=$("toast");el.textContent=message;el.classList.remove("hidden");setTimeout(()=>el.classList.add("hidden"),2800);};
const readRef=id=>doc(dbRef,"readStates",profileRef.uid,"items","channel_"+id);
async function getCursor(id){
  const snap=await getDoc(readRef(id));
  if(!snap.exists()){const now=Timestamp.now();await setDoc(readRef(id),{lastViewedAt:now});return now;}
  return snap.data().lastViewedAt||Timestamp.fromMillis(0);
}
function channelUnread(channel){
  const state=channel.lastViewedAt||Timestamp.fromMillis(0);
  return posts.reduce((total,p)=>{if(p.channelId!==channel.id)return total;const newPost=p.authorUid!==profileRef.uid&&p.createdAt?.toMillis?.()>state.toMillis()?1:0;const newComments=(p.comments||[]).filter(c=>c.authorUid!==profileRef.uid&&c.createdAt?.toMillis?.()>state.toMillis()).length;return total+newPost+newComments;},0);
}
function renderChannelList(){
  const total=channels.reduce((n,c)=>n+channelUnread(c),0);
  const tab=document.querySelector('.tab[data-panel="bulletin"]');
  if(tab){let b=tab.querySelector(".unread-badge");if(!b){b=document.createElement("span");b.className="unread-badge";tab.appendChild(b);}b.textContent=total>99?"99+":String(total);b.classList.toggle("hidden",total===0);}
  $("bulletin-channels").innerHTML=channels.map(c=>{const n=channelUnread(c);return `<button class="channel-item ${activeChannel===c.id?"active":""}" data-channel="${safe(c.id)}"><span><strong>${safe(c.name)}</strong><small>${safe(c.description||"")}</small></span>${n?'<b class="channel-unread">'+n+'</b>':""}</button>`;}).join("")||'<p class="empty-state">チャネルはまだありません。管理者が作成できます。</p>';
  $("bulletin-channels").querySelectorAll("[data-channel]").forEach(b=>b.addEventListener("click",()=>openChannel(b.dataset.channel)));
  if(profileRef.role==="admin"){
    $("bulletin-channels").querySelectorAll("[data-channel]").forEach(button=>{
      const channel=channels.find(c=>c.id===button.dataset.channel);if(!channel)return;
      const edit=document.createElement("button");edit.type="button";edit.className="channel-manage";edit.textContent="編集";
      edit.addEventListener("click",async()=>{
        const name=prompt("チャネル名",channel.name);if(!name?.trim())return;
        const description=prompt("説明",channel.description||"")||"";
        if(name.trim().length>30||description.length>100)return showToast("文字数が上限を超えています。");
        try{await updateDoc(doc(dbRef,"channels",channel.id),{name:name.trim(),description:description.trim()});showToast("チャネルを更新しました。");}
        catch(err){console.error(err);showToast("更新できませんでした。");}
      });
      const remove=document.createElement("button");remove.type="button";remove.className="channel-manage channel-remove";remove.textContent="削除";
      remove.addEventListener("click",async()=>{
        if(!confirm("このチャネルを削除しますか？投稿もチャネル一覧から見えなくなります。"))return;
        try{await deleteDoc(doc(dbRef,"channels",channel.id));if(activeChannel===channel.id)activeChannel=null;showToast("チャネルを削除しました。");}
        catch(err){console.error(err);showToast("削除できませんでした。");}
      });
      button.after(edit,remove);
    });
  }
}
function renderPosts(){
  const rows=posts.filter(p=>p.channelId===activeChannel).sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0));
  $("bulletin-posts").innerHTML=rows.map(p=>{
    const comments=(p.comments||[]).map(c=>'<div class="bulletin-comment"><strong>'+safe(c.authorName)+'</strong><span>'+safe(c.body)+'</span></div>').join("");
    const time=p.createdAt?.toDate?new Intl.DateTimeFormat("ja-JP",{dateStyle:"medium",timeStyle:"short"}).format(p.createdAt.toDate()):"投稿直後";
    return '<article class="bulletin-post"><header><strong>'+safe(p.authorName)+'</strong><time>'+time+'</time></header><p>'+safe(p.body).replace(/\\n/g,"<br>")+'</p><div class="bulletin-comments">'+comments+'</div><form class="bulletin-reply" data-comment-form="'+safe(p.id)+'"><input name="comment" maxlength="500" required placeholder="コメントを追加..."><button type="submit">返信</button></form></article>';
  }).join("")||'<div class="empty-state">このチャネルにはまだ投稿がありません。</div>';
  $("bulletin-posts").querySelectorAll("[data-comment-form]").forEach(form=>form.addEventListener("submit",async e=>{
    e.preventDefault();const input=form.querySelector("input");const body=input.value.trim();if(!body||body.length>500)return;
    try{await updateDoc(doc(dbRef,"posts",form.dataset.commentForm),{comments:arrayUnion({body,authorUid:profileRef.uid,authorName:profileRef.realName,createdAt:Timestamp.now()})});input.value="";showToast("コメントしました。");}
    catch(err){console.error(err);showToast("コメントできませんでした。");}
  }));
}
async function openChannel(id){
  activeChannel=id;
  const cursor=Timestamp.now();
  await setDoc(readRef(id),{lastViewedAt:cursor});
  const channel=channels.find(c=>c.id===id);if(channel)channel.lastViewedAt=cursor;
  renderChannelList();renderPosts();
}
export function renderBulletin(){renderChannelList();renderPosts();}
export async function initBulletin(db,profile){
  dbRef=db;profileRef=profile;
  const initial=await getDocs(collection(dbRef,"channels"));
  if(initial.empty&&profile.role==="admin"){const defaults=[["全体連絡","部活全体への連絡"],["プログラミング","プログラミング班"],["イラスト","イラスト班"],["雑談","自由な交流"],["質問・相談","困ったことや相談"]];await Promise.all(defaults.map(([name,description],order)=>addDoc(collection(dbRef,"channels"),{name,description,order,createdAt:serverTimestamp(),createdBy:profile.uid})));}
  $("bulletin-add-channel").classList.toggle("hidden",profile.role!=="admin");
  if(stopChannels)stopChannels();if(stopPosts)stopPosts();
  stopChannels=onSnapshot(query(collection(dbRef,"channels"),orderBy("order")),async snap=>{
    const next=[];
    for(const d of snap.docs){const c={id:d.id,...d.data()};try{const r=await getDoc(readRef(c.id));if(r.exists())c.lastViewedAt=r.data().lastViewedAt||Timestamp.fromMillis(0);else{c.lastViewedAt=Timestamp.now();await setDoc(readRef(c.id),{lastViewedAt:c.lastViewedAt});}}catch{c.lastViewedAt=Timestamp.fromMillis(0);}next.push(c);}
    channels=next;renderChannelList();
    if(!activeChannel||!channels.some(c=>c.id===activeChannel)){activeChannel=channels[0]?.id||null;}
    renderPosts();
  },err=>{console.error(err);$("bulletin-posts").textContent="掲示板を読み込めません。Firestoreルールを確認してください。";});
  stopPosts=onSnapshot(query(collection(dbRef,"posts"),orderBy("createdAt","desc"),limit(300)),snap=>{
    posts=snap.docs.map(d=>({id:d.id,...d.data()}));renderChannelList();renderPosts();
  },err=>console.error(err));
  $("bulletin-channels").onclick=()=>{};
  $("bulletin-add-channel").onclick=async()=>{
    if(profileRef.role!=="admin")return;
    const name=prompt("チャネル名を入力してください（30文字以内）");if(!name?.trim())return;
    const description=prompt("チャネルの説明（任意）")||"";
    if(name.trim().length>30||description.length>100)return showToast("文字数が上限を超えています。");
    try{await addDoc(collection(dbRef,"channels"),{name:name.trim(),description:description.trim(),order:channels.length,createdAt:serverTimestamp(),createdBy:profileRef.uid});showToast("チャネルを作成しました。");}
    catch(e){console.error(e);showToast("チャネルを作成できませんでした。");}
  };
  $("bulletin-post-form").onsubmit=async e=>{
    e.preventDefault();if(!activeChannel)return showToast("先にチャネルを選択してください。");
    const body=$("bulletin-post-body").value.trim();if(!body||body.length>2000)return showToast("投稿は1〜2000文字で入力してください。");
    try{await addDoc(collection(dbRef,"posts"),{channelId:activeChannel,body,authorUid:profileRef.uid,authorName:profileRef.realName,createdAt:serverTimestamp(),comments:[]});$("bulletin-post-body").value="";showToast("投稿しました。");}
    catch(err){console.error(err);showToast("投稿できませんでした。Firestoreルールを確認してください。");}
  };
}
