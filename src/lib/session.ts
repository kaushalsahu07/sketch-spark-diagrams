import { difference, merge, type Change, type Drawing } from "./live";
import type { Editor } from "./editor";
import type { Board } from "./library";
import type { BoardStore } from "./history";

export type RoomState={
  name:string; revision:number; data:string; online:number;
  role:"owner"|"editor"|"reviewer"; edit?:string; review?:string;
  comments:{author:string;text:string;time:number}[];
};
type Activity={x:number|null;y:number|null;selected:string[];preview:unknown[]};
type Cursor=Activity & {client:string;author:string};
type Event = {type:"ready";state:RoomState} | {type:"presence";left?:string;online:number}
  | {type:"comments";comments:RoomState["comments"]} | {type:"change";change:Change;revision:number}
  | {type:"cursor"} & Cursor | {type:"ping"|"ended"};

function post(body:object,signal:AbortSignal){
  return fetch("/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal});
}
export async function request<T>(body:object):Promise<T>{
  const res=await post(body,AbortSignal.timeout(12000));
  if(!res.ok) throw Error(res.status===404?"This room has ended or the link is invalid.":res.status===413?"Shared boards must be under 1 MB.":
    res.status===429?"Too many requests. Try again shortly.":"Room unavailable. Check the server and try again.");
  return res.json();
}

export class Session {
  readonly client=crypto.randomUUID();
  author="Guest "+this.client.slice(0,4);
  readonly cursors=new Map<string,Cursor>();
  state?:RoomState;
  board:Board;
  store:BoardStore;
  error="";
  private latest:Drawing;
  // What the editor already knows, including its own acknowledged writes.
  private applied:Drawing;
  private acknowledged=0;
  private dirty=false;
  private reconnected=false;
  private sendingCursor=false;
  private nextCursor?:Activity;
  private writing=Promise.resolve();
  private failed?:Change;
  constructor(readonly id:string,readonly token:string,private update:()=>void){}
  private body(action:string){
    return {action,id:this.id,token:this.token,client:this.client};
  }
  private save=(data:string,before:string)=>{
    const change=difference(JSON.parse(before),JSON.parse(data));
    const send=async()=>{
      // Include unsent work on the next edit after a failed request.
      const patch=this.failed ? difference(this.applied,merge(merge(this.applied,this.failed),change)) : change;
      this.failed=patch;
      const {revision}=await request<{revision:number}>({...this.body("change"),change:patch});
      this.acknowledged=revision;
      this.applied=merge(this.applied,patch);
      this.failed=undefined;
      this.dirty=true;
    };
    return this.writing=this.writing.then(send,send);
  };
  reconcile(ed:Editor){
    if(this.reconnected){this.reconnected=false;ed.history.retry();}
    if(ed.history.status!=="Live" || !this.dirty || this.state.revision<this.acknowledged || ed.busy || ed.editing || ed.connectingFrom) return;
    const change=difference(this.applied,this.latest);
    if(change.put.length || change.remove.length || change.order){
      const selected=ed.history.remote(change);
      if(!selected) return;
      ed.select(ed.items.filter(o=>selected.has(o.nodeId)&&!o.locked));
    }
    this.applied=this.latest;
    this.dirty=false;
  }
  cursor(activity:Activity){
    if(this.error) return;
    if(this.sendingCursor){this.nextCursor=activity;return;}
    this.sendingCursor=true;
    void request({...this.body("cursor"),...activity,author:this.author.trim()||"Guest"}).catch(()=>{}).finally(()=>{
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
        this.state=event.state;
        this.latest=JSON.parse(event.state.data);
        this.error="";
        this.cursors.clear();
        if(!this.board){
          this.applied=this.latest;
          this.board={id:this.id,name:this.state.name,data:this.state.data,starred:false,trashed:false,modified:Date.now(),revision:this.state.revision};
          this.store={initial:this.state.data,live:true,save:this.save};
        }
        this.dirty=true;
        break;
      }
      case "change":
        this.latest=merge(this.latest,event.change);
        this.state.data=JSON.stringify(this.latest);
        this.state.revision=event.revision;
        this.dirty=true;
        break;
      case "presence":
        this.state.online=event.online;
        if(event.left) this.cursors.delete(event.left);
        break;
      case "cursor":
        if(event.x===null && !event.selected.length && !event.preview.length) this.cursors.delete(event.client);
        else this.cursors.set(event.client,event);
        break;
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
          this.error=ended?"Room ended or link invalid":"Reconnecting…";
          this.update();
          if(!ended) retry=window.setTimeout(connect,2000);
        }
      }
    };
    void connect();
    return ()=>{window.removeEventListener("online",resume);stopped=true;clearTimeout(retry);controller.abort();};
  }
}
