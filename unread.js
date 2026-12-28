import { collection, doc, getDoc, setDoc, onSnapshot, Timestamp, query, where } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let dbRef=null, profileRef=null, panelListeners={}, panelCursors={}, cursorPromises={};
const panelFields={attendance:"updatedAt",results:"createdAt",schedule:"createdAt"};
const badgeFor=(panel,count)=>{
  const tab=document.querySelector(`.tab[data-panel="${panel}"]`);
  if(!tab)return;
  let badge=tab.querySelector(".unread-badge");
  if(!badge){badge=document.createElement("span");badge.className="unread-badge";tab.appendChild(badge);}
  badge.textContent=count>99?"99+":String(count);
  badge.classList.toggle("hidden",count<=0);
};
async function readCursor(key){
  const ref=doc(dbRef,"readStates",profileRef.uid,"items",key);
  const snap=await getDoc(ref);
  if(!snap.exists()){
    const now=Timestamp.now();
    await setDoc(ref,{lastViewedAt:now});
    return now;
  }
  return snap.data().lastViewedAt||Timestamp.fromMillis(0);
}
function startPanelListener(panel,field){
  const cursor=panelCursors[panel];
  const source=panel==="schedule"?"schedules":panel;
  // 既読時刻より新しい文書だけを監視し、過去の全件読み込みを避ける。
  const target=query(collection(dbRef,source),where(field,">",cursor));
  const stop=onSnapshot(target,snap=>{
    const count=snap.docs.filter(d=>{
      const data=d.data();
      if(panel==="attendance"&&data.uid===profileRef.uid)return false;
      if(panel==="results"&&data.uid===profileRef.uid)return false;
      if(panel==="schedule"&&data.createdBy===profileRef.uid)return false;
      return true;
    }).length;
    badgeFor(panel,count);
  },err=>console.warn("Unread listener:",panel,err));
  panelListeners[panel]=stop;
}
export async function markPanelRead(panel){
  if(!dbRef||!profileRef||!panelFields[panel])return;
  if(cursorPromises[panel])await cursorPromises[panel];
  const now=Timestamp.now();
  await setDoc(doc(dbRef,"readStates",profileRef.uid,"items",panel),{lastViewedAt:now});
  panelCursors[panel]=now;
  badgeFor(panel,0);
  // 再購読の開始時刻を通知する。二重のFirestore書き込みは行わない。
  window.dispatchEvent(new CustomEvent("jpcc-panel-read",{detail:{panel,cursor:now}}));
}
export function initUnread(db,profile){
  Object.values(panelListeners).forEach(stop=>stop());panelListeners={};
  dbRef=db;profileRef=profile;panelCursors={};cursorPromises={};
  for(const [panel,field] of Object.entries(panelFields)){
    cursorPromises[panel]=readCursor(panel);
    cursorPromises[panel].then(cursor=>{
      if(dbRef!==db||profileRef!==profile)return;
      panelCursors[panel]=cursor;
      startPanelListener(panel,field);
    }).catch(err=>console.warn("Unread init:",panel,err));
  }
  // 同じ画面での再初期化でもイベントハンドラーを重複登録しない。
  if(!initUnread.readHandler){
    initUnread.readHandler=event=>{
      const {panel,cursor}=event.detail||{};
      const field=panelFields[panel];
      if(!field||!dbRef||!profileRef||!cursor)return;
      panelCursors[panel]=cursor;
      panelListeners[panel]?.();
      startPanelListener(panel,field);
    };
    window.addEventListener("jpcc-panel-read",initUnread.readHandler);
  }
}
