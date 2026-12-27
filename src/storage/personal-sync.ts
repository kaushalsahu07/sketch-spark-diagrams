import {accountId,apiFetch} from "../cloud/api.ts";
import type {Library,Board,BoardInfo,SyncPoint} from "./library.ts";
import {checkSize,readProject} from "../shared/validation/project.ts";

type Remote={board:Omit<Board,"revision">;tag:string};
type Entry={id:string;tag:string};
type RequestBoard=(input:Record<string,unknown>)=>Promise<Response>;
const stamp=(b?:BoardInfo)=>b && JSON.stringify([b.revision,b.modified,b.name,b.starred,b.trashed]);
const key=(id:string)=>`cloud:${id}` as const;

export class PersonalSync {
  private queue=Promise.resolve();
  private pending=0;
  private errors=new Set<string>();
  private listeners=new Set<()=>void>();
  private stopped=false;
  private status="Saved locally";
  constructor(private library:Library,private user:string,private warn:(message:string)=>void,
    private request:RequestBoard=async input=>{
      if(accountId()!==user)throw Error("Account changed");
      return apiFetch("/api/boards",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
    }){}

  snapshot=()=>this.status;
  isCurrent(){return !this.stopped && !this.pending && !this.errors.size;}
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return ()=>{this.listeners.delete(listener);};
  };
  stop(){this.stopped=true;this.listeners.clear();}
  private notify(){
    this.status=this.pending?"Syncing…":this.errors.size?"Saved locally · sync pending":"Saved to cloud";
    for(const listener of this.listeners)listener();
  }
  schedule(id?:string){
    if(this.stopped)return this.queue;
    this.pending++;
    this.notify();
    const run=async()=>{
      if(this.stopped)return;
      if(id)await this.one(id);
      else await this.all();
      this.errors.delete(id??"*");
    };
    this.queue=this.queue.then(async ()=>{
      if(globalThis.navigator?.locks)await navigator.locks.request("sketchspark-sync-"+this.user,run);
      else await run();
    }).catch(()=>{
      if(!this.errors.size&&!this.stopped)this.warn("Cloud sync paused. Local changes will retry when you reconnect or refresh.");
      this.errors.add(id??"*");
    }).finally(()=>{this.pending--;this.notify();});
    return this.queue;
  }

  private async all(){
    const remote=new Map<string,string>();
    let after="";
    while(!this.stopped){
      const res=await this.request({action:"list",after});
      if(!res.ok)throw Error("List failed");
      const page:Entry[]=await res.json();
      for(const row of page)remote.set(row.id,row.tag);
      if(page.length<250)break;
      after=page[page.length-1].id;
    }
    const local=await this.library.summaries();
    const points=await this.library.db.getAll("metadata",IDBKeyRange.bound("cloud:","cloud;",false,true)) as SyncPoint[];
    const synced=new Map(points.map(point=>[point.id,point]));
    const ids=new Set([...local.map(b=>b.id),...remote.keys(),...synced.keys()]);
    // Skip unchanged drawings without loading their JSON or thumbnails.
    for(const board of local){
      const point=synced.get(board.id);
      if(point && point.tag===remote.get(board.id) && point.stamp===stamp(board))ids.delete(board.id);
    }
    for(const id of ids){
      if(this.stopped)return;
      try{await this.one(id,true);this.errors.delete(id);}
      catch{this.errors.add(id);}
    }
  }

  private async one(id:string,pull=false){
    const db=this.library.db;
    const point=await db.get("metadata",key(id)) as SyncPoint|undefined;
    const board=await this.library.get(id);
    const dirty=stamp(board)!==point?.stamp;
    if(dirty){
      const res=await this.request(board?{...board,action:"save",base:point?.tag??null}
        :{action:"delete",id,base:point.tag});
      if(res.ok){
        if(board)await db.put("metadata",{id,tag:(await res.json()).tag,stamp:stamp(board)},key(id));
        else await db.delete("metadata",key(id));
        return;
      }
      if(res.status!==409)throw Error("Write failed");
    }else if(!pull)return;

    const res=await this.request({action:"read",id});
    if(!res.ok && (res.status!==404 || (await res.json()).missing!==true))throw Error("Read failed");
    const remote:Remote|undefined=res.ok?await res.json():undefined;
    if(remote){
      checkSize(remote.board.data);
      readProject(JSON.parse(remote.board.data));
      if(remote.board.id!==id)throw Error("Unexpected board");
    }
    // Never overwrite an edit made while the request was in flight.
    const tx=db.transaction(["boards","summaries","metadata","versions","thumbnails"],"readwrite");
    const boards=tx.objectStore("boards"),summaries=tx.objectStore("summaries");
    const current=await boards.get(id);
    if(stamp(current)!==stamp(board)){
      await tx.done;
      this.schedule(id);
      return;
    }
    const put=async (item:Board)=>{
      const {data,...summary}=item;
      await boards.put(item);
      await summaries.put(summary);
    };
    const different=board && (!remote || board.data!==remote.board.data || board.name!==remote.board.name ||
      board.starred!==remote.board.starred || board.trashed!==remote.board.trashed);
    let recovered:string|undefined;
    if(dirty && different){
      recovered=crypto.randomUUID();
      await put({...board,id:recovered,trashed:false,name:board.name.slice(0,50)+" (recovered)"});
    }
    const versions=tx.objectStore("versions");
    if(remote){
      const changed=board&&board.data!==remote.board.data;
      if(changed){
        await versions.put({id,data:board.data,revision:board.revision,modified:board.modified});
        const keys=await versions.index("byBoard").getAllKeys(id);
        for(const old of keys.slice(0,-15))await versions.delete(old);
      }
      const next={...remote.board,revision:(board?.revision??0)+(changed?1:0)};
      await put(next);
      await tx.objectStore("metadata").put({id,tag:remote.tag,stamp:stamp(next)},key(id));
    }else{
      await boards.delete(id);
      await summaries.delete(id);
      for(const old of await versions.index("byBoard").getAllKeys(id))await versions.delete(old);
      await tx.objectStore("metadata").delete(key(id));
    }
    await tx.objectStore("thumbnails").delete(id);
    await tx.done;
    if(recovered){
      this.schedule(recovered);
      this.warn("Another device changed this board. Your edits were saved as a recovered board. Reopen it to continue.");
    }else if(dirty && !board && remote)this.warn("Another device changed this board. Deletion was cancelled.");
  }
}
