import type {BoardInfo,Library} from "./library.ts";
import {checkSize,readProject} from "../shared/validation/project.ts";

const receipt=(id:string)=>`guest:${id}` as const;

export async function availableBoards(guest:Library,account:Library){
  const imported=new Set(await account.db.getAllKeys("metadata",IDBKeyRange.bound("guest:","guest;",false,true)));
  return (await guest.summaries()).filter(b=>!b.trashed&&!imported.has(receipt(b.id)));
}

// Commit the receipt with the account copy. A second tab or a retry after a
// lost response sees both or neither. PersonalSync retries any pending writes.
async function copyBoard(guest:Library,account:Library,selected:BoardInfo){
  const source=await guest.get(selected.id);
  if(!source || source.trashed || source.revision!==selected.revision ||
    source.name!==selected.name || source.starred!==selected.starred)return "changed";
  checkSize(source.data);
  readProject(JSON.parse(source.data));
  const tx=account.db.transaction(["metadata","boards","summaries"],"readwrite");
  // A failed request also rejects tx.done even if its own await throws first.
  void tx.done.catch(()=>{});
  const metadata=tx.objectStore("metadata"),boards=tx.objectStore("boards"),summaries=tx.objectStore("summaries");
  const key=receipt(source.id);
  if(await metadata.get(key)){
    await tx.done;
    return "skipped";
  }
  const existing=await summaries.getAll();
  const names=new Set(existing.map(b=>b.name));
  let name=source.name;
  let duplicate=false;
  for(let i=1;names.has(name);i++){
    for(const item of existing){
      if(item.name===name && !item.trashed && (await boards.get(item.id))?.data===source.data){
        duplicate=true;
        break;
      }
    }
    if(duplicate)break;
    const suffix=i===1?" (offline)":` (offline ${i})`;
    name=source.name.slice(0,64-suffix.length)+suffix;
  }
  if(!duplicate){
    // Separate IDs also isolate session recovery drafts between workspaces.
    const info={id:crypto.randomUUID(),name,revision:0,modified:source.modified,starred:source.starred,trashed:false};
    await boards.add({...info,data:source.data});
    await summaries.add(info);
  }
  await metadata.add(true,key);
  await tx.done;
  return duplicate?"skipped":"copied";
}

export async function importBoards(guest:Library,account:Library,selected:BoardInfo[]){
  const sync=account.sync;
  if(!sync)throw Error("Account required");
  await sync.schedule();
  if(!sync.isCurrent())throw Error("Sync pending");
  const result={copied:0,skipped:0,changed:0,failed:0};
  for(const item of selected){
    if(!sync.isCurrent()){result.failed++;continue;}
    try{result[await copyBoard(guest,account,item)]++;}
    catch{result.failed++;}
  }
  if(result.copied)await sync.schedule();
  return result;
}
