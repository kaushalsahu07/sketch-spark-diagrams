import {apiFetch} from "../../../cloud/api.ts";
import { difference, merge, rebaseChange, type Change, type Drawing } from "../../../shared/collaboration/live";
import type { Editor } from "../../editor/lib/editor";
import type { Board, Library, RoomDraft } from "../../../storage/library";
import type { BoardStore } from "../../editor/lib/history";

export type Links={edit:string;review:string;invites:{token:string;role:"editor"|"reviewer";label:string}[]};
export type RoomState=Partial<Links> & {
  name:string; revision:number; data:string; online:number; editors?:number;
  role:"owner"|"editor"|"reviewer";
  comments:{author:string;text:string;time:number}[];
};
export type Activity={x:number|null;y:number|null;selected:string[];preview:unknown[];
  view?:[number,number,number];typing?:boolean;glideMs?:number};
export type Cursor=Activity & {client:string;author:string;receivedAt?:number};
type Event = {type:"ready";state:RoomState} | {type:"presence";left?:string;online:number;editors?:number}
  | {type:"links";links:Links} | {type:"comments";comments:RoomState["comments"]} | {type:"change";change:Change;revision:number}
  | {type:"cursor"} & Cursor | {type:"ping"|"ended"};

function post(body:object,signal:AbortSignal){
  return apiFetch("/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal});
}
export const roomMessage=(error:unknown)=>error instanceof Error?error.message:"Could not reach the room.";

export async function request<T>(body:object):Promise<T>{
  const res=await post(body,AbortSignal.timeout(12000));
  if(!res.ok) throw Error(res.status===404?"This room has ended or the link is invalid.":res.status===413?"Shared boards must be under 1 MB.":
    res.status===507?"Room capacity reached. Contact the server administrator.":res.status===429?"Request limit reached. Try again later.":"Room unavailable. Check the server and try again.");
  return res.json();
}

// A recovered draft may only be published against its exact original revision.
export async function retryRoomDraft(library:Library,draft:RoomDraft,token:string){
  const change=difference(JSON.parse(draft.before),JSON.parse(draft.data));
  const res=await post({action:"change",id:draft.room,token,revision:draft.revision,change},AbortSignal.timeout(12000));
  if(!res.ok) throw Error(res.status===409?"Room changed. Recover a local copy to review your edits.":"Could not sync. Your recovery copy is still available.");
  await library.removeRoomDraft(draft.client,draft.data);
}

export class Session {
  readonly client=crypto.randomUUID();
  author="Guest "+this.client.slice(0,4);
  hidePointers=false;
  following="";
  get editors(){return this.state?.editors??this.state?.online??0;}
  setFollowing(client:string){this.following=client;this.update();}
  togglePointers(){this.hidePointers=!this.hidePointers;this.update();}
  readonly cursors=new Map<string,Cursor>();
  private activityListeners=new Set<()=>void>();
  subscribeActivity(listener:()=>void){
    this.activityListeners.add(listener);
    return ()=>{this.activityListeners.delete(listener);};
  }
  state?:RoomState;
  board:Board;
  store:BoardStore;
  error="";
  private latest:Drawing;
  // What the editor already knows, including its own acknowledged writes.
  private applied:Drawing;
  private confirmed:Drawing;
  private acknowledged=0;
  // May lag acknowledgements while other editors' changes await reconciliation.
  private visibleRevision=0;
  ended=false;
  private retryAt=0;
  private delay=1000;
  recoveryError="";
  get hasRemoteChanges(){
    return this.ended || !!this.error || this.dirty && !!this.applied &&
      JSON.stringify(this.applied)!==JSON.stringify(this.latest);
  }
  private dirty=false;
  private reconnected=false;
  private sendingCursor=false;
  private nextCursor?:Activity;
  private writing=Promise.resolve();
  private failed?:Change;
  constructor(readonly id:string,readonly token:string,private update:()=>void,private library?:Library){}
  private body(action:string){
    return {action,id:this.id,token:this.token,client:this.client};
  }
  private save=(data:string,before:string)=>{
    const change=difference(JSON.parse(before),JSON.parse(data));
    const draft=this.library?.saveRoomDraft({client:this.client,name:this.board.name,data,modified:Date.now(),room:this.id,revision:this.visibleRevision,before})
      .catch(()=>{this.recoveryError="Local recovery unavailable. Export JSON before leaving.";this.update();});
    const send=async()=>{
      const patch=this.failed ? difference(this.applied,merge(merge(this.applied,this.failed),change)) : change;
      this.failed=patch;
      await draft;
      let current=this.confirmed, revision=this.acknowledged;
      try{
        if(this.ended) throw Error("Access ended. Save a local copy.");
        for(let attempt=0;attempt<4;attempt++){
          const outgoing=rebaseChange(this.applied,current,patch);
          if(outgoing.put.length || outgoing.remove.length || outgoing.order){
            const response=await post({...this.body("change"),revision,change:outgoing},AbortSignal.timeout(12000));
            if(response.status===409){
              const fresh=await response.json();
              current=JSON.parse(fresh.data);
              revision=fresh.revision;
              continue;
            }
            if(!response.ok) throw Error(response.status===413?"Board too large. Save a local copy.":"Could not sync. Retrying automatically.");
            revision=(await response.json()).revision;
            current=merge(current,outgoing);
          }
          this.acknowledged=revision;
          this.confirmed=current;
          this.applied=merge(this.applied,patch);
          if(JSON.stringify(current)===JSON.stringify(this.applied)) this.visibleRevision=revision;
          this.failed=undefined;
          this.dirty=true;
          this.delay=1000;
          this.retryAt=0;
          await this.library?.removeRoomDraft(this.client,data).catch(()=>{});
          return;
        }
        throw Error("Room is busy. Retrying automatically.");
      }catch(error){
        const conflict=error instanceof Error && error.message.startsWith("Another editor");
        this.retryAt=conflict ? Infinity : Date.now()+this.delay;
        this.delay=Math.min(30000,this.delay*2);
        throw error;
      }
    };
    return this.writing=this.writing.then(send,send);
  };
  reconcile(ed:Editor){
    if(this.ended) return;
    if(this.reconnected || this.retryAt && Date.now()>=this.retryAt){
      this.reconnected=false;
      this.retryAt=0;
      ed.history.retry();
    }
    if(ed.history.status!=="Live" || !this.dirty || this.state.revision<this.acknowledged || ed.busy || ed.editing || ed.connectingFrom) return;
    const change=difference(this.applied,this.latest);
    if(change.put.length || change.remove.length || change.order){
      const selected=ed.history.remote(change);
      if(!selected) return;
      ed.select(ed.items.filter(o=>selected.has(o.nodeId)&&o.visible&&!o.locked));
    }
    this.applied=this.confirmed=this.latest;
    this.visibleRevision=this.acknowledged=this.state.revision;
    this.dirty=false;
  }
  // Refresh only an already queued free move, without scheduling a request.
  refreshQueuedPointer(x:number,y:number){
    if(this.nextCursor?.glideMs){
      this.nextCursor.x=x;
      this.nextCursor.y=y;
    }
  }
  cursor(activity:Activity){
    if(this.error || this.ended || this.editors<2 || this.state.role==="reviewer") return;
    if(this.sendingCursor){this.nextCursor=activity;return;}
    this.sendingCursor=true;
    void apiFetch("/api/rooms/cursor",{
      method:"POST",headers:{"Content-Type":"application/json"},priority:"low",
      body:JSON.stringify({...this.body("cursor"),...activity,author:this.author.trim()||"Guest"}),
      signal:AbortSignal.timeout(2500)
    }).catch(()=>{}).finally(()=>{
      this.sendingCursor=false;
      const next=this.nextCursor;
      this.nextCursor=undefined;
      if(next) this.cursor(next);
    });
  }
  private receive(event:Event){
    switch(event.type){
      case "ready":{
        this.reconnected=!!this.board;
        this.latest=JSON.parse(event.state.data);
        // A live editor reads the scene directly. Serialize only when the
        // reviewer preview or a consumer explicitly asks for the drawing.
        let cached=event.state.data;
        let source=this.latest;
        const current=()=>this.latest;
        this.state={...event.state,get data(){
          const drawing=current();
          if(source!==drawing){source=drawing;cached=JSON.stringify(drawing);}
          return cached;
        }};
        this.error="";
        this.cursors.clear();
        if(!this.board){
          this.applied=this.confirmed=this.latest;
          this.visibleRevision=this.acknowledged=this.state.revision;
          this.board={id:this.id,name:this.state.name,data:this.state.data,starred:false,trashed:false,modified:Date.now(),revision:this.state.revision};
          this.store={initial:this.state.data,live:true,save:this.save};
        }
        this.dirty=true;
        break;
      }
      case "change":
        this.latest=merge(this.latest,event.change);
        this.state.revision=event.revision;
        this.dirty=true;
        if(this.state.role!=="reviewer") return;
        break;
      case "presence":
        this.state.online=event.online;
        this.state.editors=event.editors;
        if(this.editors<2) this.nextCursor=undefined;
        if(event.left===this.following) this.following="";
        if(event.left) this.cursors.delete(event.left);
        break;
      case "cursor":
        if(this.state.role==="reviewer") return;
        if(!event.view && event.x===null && !event.selected.length && !event.preview.length){
          this.cursors.delete(event.client);
          if(this.following===event.client) this.setFollowing("");
        }
        else this.cursors.set(event.client,{...event,receivedAt:performance.now()});
        for(const listener of this.activityListeners) listener();
        return;
      case "links": Object.assign(this.state,event.links);break;
      case "comments": this.state.comments=event.comments;break;
      default:return;
    }
    this.update();
  }
  watch(){
    let stopped=false;
    let retry:number,timeout:number,controller:AbortController;
    const resume=()=>{this.reconnected=true;};
    window.addEventListener("online",resume);
    const connect=async()=>{
      controller=new AbortController();
      const heartbeat=()=>{
        clearTimeout(timeout);
        timeout=window.setTimeout(()=>controller.abort(),30000);
      };
      heartbeat();
      let ended=false;
      try{
        const response=await post(this.body("watch"),controller.signal);
        ended=response.status===404;
        if(!response.ok) throw Error();
        const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer="";
        while(!stopped){
          const {value,done}=await reader.read();
          if(done || stopped) break;
          heartbeat();
          const lines=(buffer+value).split("\n");
          buffer=lines.pop();
          for(const line of lines){
            const event:Event=JSON.parse(line);
            if(event.type==="ended"){ended=true;return;}
            this.receive(event);
          }
        }
      }catch{ /* Reopen the stream with a fresh snapshot. */ }
      finally{
        clearTimeout(timeout);
        controller.abort();
        if(!stopped){
          this.cursors.clear();
          this.following="";
          this.nextCursor=undefined;
          this.ended=ended;
          this.error=ended?"Room ended or link invalid":"Reconnecting…";
          this.update();
          if(!ended) retry=window.setTimeout(connect,2000);
        }
      }
    };
    void connect();
    return ()=>{window.removeEventListener("online",resume);stopped=true;this.nextCursor=undefined;clearTimeout(retry);controller.abort();};
  }
}
