import {accountId,apiFetch} from "../cloud/api";
import type {Library,SharedBoard} from "./library";

async function request(library:Library,body:object){
  const user=accountId();
  if(!user || library.db.name!=="sketchspark-projects-"+user)throw Error("Account changed");
  const response=await apiFetch("/api/shared",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!response.ok || accountId()!==user)throw Error("Shared board sync unavailable");
  return response.json();
}

// Older builds remembered only one credential per room in account-scoped IndexedDB.
export async function importShortcuts(library:Library){
  const old=(await library.sharedBoards()).filter(room=>!room.synced);
  for(let start=0;start<old.length;start+=25){
    const batch=old.slice(start,start+25);
    await request(library,{action:"import",rooms:batch.map(({id,token,opened})=>({id,token,opened}))});
    await library.replaceShortcuts(batch,batch);
  }
}

export async function loadShared(library:Library){
  if(!library.sync)return library.sharedBoards();
  await importShortcuts(library);
  const before=await library.sharedBoards();
  const rooms:SharedBoard[]=[];
  let after="";
  for(;;){
    const page:SharedBoard[]=await request(library,{action:"list",after});
    rooms.push(...page);
    if(page.length<200)break;
    after=page[page.length-1].id;
  }
  await library.replaceShortcuts(before,rooms);
  return rooms;
}

export async function removeShortcut(library:Library,{id,token}:SharedBoard){
  if(library.sync)await request(library,{action:"forget",id,token});
  await library.forgetRoom(id,token);
}
