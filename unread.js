import { collection, doc, getDoc, setDoc, onSnapshot, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

let dbRef=null, profileRef=null, listeners=[];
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
export async function markPanelRead(panel){
  if(!dbRef||!profileRef||!panelFields[panel])return;
  const now=Timestamp.now();
  await setDoc(doc(dbRef,"readStates",profileRef.uid,"items",panel),{lastViewedAt:now});
  badgeFor(panel,0);
  window.dispatchEvent(new CustomEvent("jpcc-panel-read",{detail:panel}));
}
export function initUnread(db,profile){
  listeners.forEach(stop=>stop());listeners=[];
  dbRef=db;profileRef=profile;
  for(const [panel,field] of Object.entries(panelFields)){
    (async()=>{
      try{
        let cursor=await readCursor(panel);
        const ref=collection(dbRef,panel==="schedule"?"schedules":panel);
        const stop=onSnapshot(ref,snap=>{
          const count=snap.docs.filter(d=>{
            const data=d.data(),stamp=data[field];
            if(!stamp||typeof stamp.toMillis!=="function"||stamp.toMillis()<=cursor.toMillis())return false;
            if(panel==="attendance"&&data.uid===profileRef.uid)return false;
            if(panel==="results"&&data.uid===profileRef.uid)return false;
            if(panel==="schedule"&&data.createdBy===profileRef.uid)return false;
            return true;
          }).length;
          badgeFor(panel,count);
        },err=>console.warn("Unread listener:",panel,err));
        listeners.push(stop);
        window.addEventListener("jpcc-panel-read",async e=>{
          if(e.detail!==panel)return;
          cursor=Timestamp.now();
          await setDoc(doc(dbRef,"readStates",profileRef.uid,"items",panel),{lastViewedAt:cursor});
          badgeFor(panel,0);
        });
      }catch(err){console.warn("Unread init:",panel,err);}
    })();
  }
}
