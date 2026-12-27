import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { checkSize, readProject } from "../shared/validation/project.ts";
export type SyncPoint={id:string;tag:string;stamp:string};
interface BoardSync {
  isCurrent():boolean;
  schedule(id?:string):Promise<void>;
  stop():void;
  subscribe(listener:()=>void):()=>void;
  snapshot():string;
}

export const empty = '{"objects":[]}';
export type Board = {
  id: string; name: string; data: string; modified: number;
  starred: boolean; trashed: boolean; revision: number;
};
export type BoardInfo=Omit<Board,"data">;
function summary({id,name,modified,starred,trashed,revision}:Board):BoardInfo{
  return {id,name,modified,starred,trashed,revision};
}
export type SharedBoard = {
  id:string; token:string; name:string; role:"owner"|"editor"|"reviewer"; opened:number;
  synced?:boolean;
};
export type RoomDraft = { client:string; name:string; data:string; modified:number; room:string; revision:number; before:string };
export type CustomTemplate={id:string;name:string;data:string;created:number};
type TemplateKey=`template:${string}`;
type DraftKey = `draft:${string}`;
type RoomKey = `room:${string}`;
const access = {reviewer:0,editor:1,owner:2};

export type Version = Pick<Board, "id" | "modified" | "data" | "revision">;
interface LibraryDB extends DBSchema {
  boards: { key: string; value: Board };
  summaries: {key:string;value:BoardInfo};
  thumbnails: {key:string;value:{revision:number;image:Blob}};
  versions: { key: [string, number]; value: Version; indexes: { byBoard: string } };
  metadata: { key: "migrated" | RoomKey | DraftKey | TemplateKey | `cloud:${string}` | `guest:${string}`; value: boolean | SharedBoard | RoomDraft | CustomTemplate | SyncPoint };
}

function record(name: string, data: string): Board {
  checkSize(data);
  readProject(JSON.parse(data));
  return { id:crypto.randomUUID(), name:name.trim().slice(0,64) || "Untitled board",
    data, modified:Date.now(), starred:false, trashed:false, revision:0 };
}

export async function openLibrary(name = "sketchspark-projects") {
  const db = await openDB<LibraryDB>(name, 2, {
    async upgrade(db,oldVersion,_next,tx) {
      if(oldVersion<1){
        db.createObjectStore("boards",{keyPath:"id"});
        db.createObjectStore("versions",{keyPath:["id","revision"]}).createIndex("byBoard","id");
        db.createObjectStore("metadata");
      }
      const summaries=db.createObjectStore("summaries",{keyPath:"id"});
      db.createObjectStore("thumbnails");
      // Existing libraries backfill once inside the version-change transaction.
      if(oldVersion===1){
        let cursor=await tx.objectStore("boards").openCursor();
        while(cursor){
          await summaries.put(summary(cursor.value));
          cursor=await cursor.continue();
        }
      }
    },
  });
  db.onversionchange=()=>db.close();
  return new Library(db);
}

export class Library {
  sync?:BoardSync;
  db: IDBPDatabase<LibraryDB>;
  constructor(db: IDBPDatabase<LibraryDB>) { this.db=db; }

  async migrate(storage: Pick<Storage,"getItem">) {
    if (await this.db.get("metadata","migrated")) return;
    const raw = storage.getItem("canvasData");
    const prior = raw && record(storage.getItem("boardName") || "My first board",raw);
    const tx = this.db.transaction(["metadata","boards","summaries"],"readwrite");
    if (!await tx.objectStore("metadata").get("migrated")) {
      if(prior){
        await tx.objectStore("boards").add(prior);
        await tx.objectStore("summaries").put(summary(prior));
      }
      await tx.objectStore("metadata").put(true,"migrated");
    }
    await tx.done;
  }

  // Use a separate key range so room credentials never enter local drawings or exports.
  async templates(){
    const rows=await this.db.getAll("metadata",IDBKeyRange.bound("template:","template;",false,true));
    return rows.filter((row):row is CustomTemplate=>typeof row==="object" && "created" in row)
      .sort((a,b)=>b.created-a.created);
  }
  async saveTemplate(name:string,data:string){
    checkSize(data);
    const project=readProject(JSON.parse(data));
    if(!name.trim() || !project.objects.length) throw Error("Choose a name and at least one object.");
    const template={id:crypto.randomUUID(),created:Date.now(),name:name.trim().slice(0,64),data};
    await this.db.add("metadata",template,`template:${template.id}`);
    return template;
  }
  async renameTemplate(id:string,name:string){
    const key:TemplateKey=`template:${id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const template=await tx.store.get(key);
    if(!name.trim() || typeof template!=="object" || !("created" in template)) throw Error("Template unavailable.");
    await tx.store.put({...template,name:name.trim().slice(0,64)},key);
    await tx.done;
  }
  deleteTemplate(id:string){return this.db.delete("metadata",`template:${id}`);}

  async roomDrafts(){
    const records=await this.db.getAll("metadata",IDBKeyRange.bound("draft:","draft;",false,true));
    return records.filter((v):v is RoomDraft=>typeof v==="object" && "client" in v);
  }
  async saveRoomDraft(draft:RoomDraft){
    const tx=this.db.transaction("metadata","readwrite");
    const key:DraftKey=`draft:${draft.client}`;
    const previous=await tx.store.get(key);
    // A failed batch may span multiple local edits. Keep the original precondition.
    if(typeof previous==="object" && "before" in previous){
      draft.before=previous.before;
      draft.revision=previous.revision;
    }
    await tx.store.put(draft,key);
    await tx.done;
  }
  async removeRoomDraft(client:string,data:string){
    const tx=this.db.transaction("metadata","readwrite");
    const key:DraftKey=`draft:${client}`;
    const draft=await tx.store.get(key);
    if(typeof draft==="object" && "data" in draft && draft.data===data) await tx.store.delete(key);
    await tx.done;
  }
  async sharedBoards() {
    const rows=await this.db.getAll("metadata",IDBKeyRange.bound("room:","room;",false,true));
    return rows.filter((row):row is SharedBoard=>typeof row==="object" && "role" in row);
  }
  async replaceShortcuts(before:SharedBoard[],after:SharedBoard[]){
    const prior=new Map(before.map(row=>[row.id,row]));
    const next=new Map(after.map(row=>[row.id,row]));
    const tx=this.db.transaction("metadata","readwrite");
    for(const id of new Set([...prior.keys(),...next.keys()])){
      const key:RoomKey=`room:${id}`;
      const current=await tx.store.get(key) as SharedBoard|undefined;
      const previous=prior.get(id);
      // An invitation may have been opened or removed in another tab during the fetch.
      if(current?.token!==previous?.token || current?.opened!==previous?.opened)continue;
      const row=next.get(id);
      if(!row)await tx.store.delete(key);
      else if(!current?.synced || current.token!==row.token || current.opened!==row.opened ||
        current.role!==row.role || current.name!==row.name)await tx.store.put({...row,synced:true},key);
    }
    await tx.done;
  }
  async rememberRoom(room:Omit<SharedBoard,"opened">) {
    const key:RoomKey=`room:${room.id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const existing=await tx.store.get(key);
    const best=typeof existing==="object" && "role" in existing && access[existing.role]>access[room.role] ? existing : room;
    await tx.store.put({...best,opened:Date.now(),...(this.sync && best===room?{synced:true}:{})},key);
    await tx.done;
  }
  async forgetRoom(id:string,token:string) {
    const key:RoomKey=`room:${id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const current=await tx.store.get(key);
    if(typeof current==="object" && "token" in current && current.token===token) await tx.store.delete(key);
    await tx.done;
  }

  summaries(){return this.db.getAll("summaries");}
  async thumbnail(id:string,revision:number){
    const cached=await this.db.get("thumbnails",id);
    return cached?.revision===revision?cached.image:undefined;
  }
  async cacheThumbnail(id:string,revision:number,image:Blob){
    const tx=this.db.transaction(["summaries","thumbnails"],"readwrite");
    if((await tx.objectStore("summaries").get(id))?.revision===revision)
      await tx.objectStore("thumbnails").put({revision,image},id);
    await tx.done;
  }
  list() { return this.db.getAll("boards"); }
  get(id: string) { return this.db.get("boards",id); }
  async create(name: string, data = empty) {
    const board = record(name,data);
    const tx=this.db.transaction(["boards","summaries"],"readwrite");
    await tx.objectStore("boards").add(board);
    await tx.objectStore("summaries").put(summary(board));
    await tx.done;
    this.sync?.schedule(board.id);
    return board;
  }
  async update(id: string, patch: Partial<Pick<Board,"name"|"starred"|"trashed">>) {
    const tx = this.db.transaction(["boards","summaries"],"readwrite");
    const current = await tx.objectStore("boards").get(id);
    if (!current) throw Error("Board unavailable");
    const board = {...current,...patch};
    if (patch.name !== undefined) {
      board.name = patch.name.trim().slice(0,64) || "Untitled board";
      board.modified = Date.now();
    }
    await tx.objectStore("boards").put(board);
    await tx.objectStore("summaries").put(summary(board));
    await tx.done;
    this.sync?.schedule(board.id);
    return board;
  }
  async deleteTrashedBoard(id:string){
    const tx=this.db.transaction(["boards","summaries","thumbnails","versions"],"readwrite");
    const boards=tx.objectStore("boards");
    const board=await boards.get(id);
    if(!board?.trashed) throw Error("This board is no longer in Trash.");
    const versions=tx.objectStore("versions");
    const keys=await versions.index("byBoard").getAllKeys(id);
    for(const key of keys) await versions.delete(key);
    await tx.objectStore("thumbnails").delete(id);
    await tx.objectStore("summaries").delete(id);
    await boards.delete(id);
    await tx.done;
    this.sync?.schedule(id);
    try { sessionStorage.removeItem("sketchspark.pending."+id); } catch { /* Storage may be disabled. */ }
  }
  async versions(id: string) {
    const rows = await this.db.getAllFromIndex("versions","byBoard",id);
    return rows.reverse();
  }
  async save(base: BoardInfo, data: string) {
    checkSize(data);
    readProject(JSON.parse(data));
    const tx = this.db.transaction(["boards","versions","summaries","thumbnails"],"readwrite");
    const boards = tx.objectStore("boards"), versions = tx.objectStore("versions");
    const current = await boards.get(base.id);
    if (!current || current.trashed || current.revision !== base.revision) {
      if (current?.data === data && !current.trashed) return current;
      throw Error("This board changed in another tab. Export JSON before reopening it.");
    }
    if (current.data === data) return current;
    const {id, modified, revision} = current;
    await versions.put({id,modified,revision,data:current.data});
    const keys = await versions.index("byBoard").getAllKeys(id);
    for (const key of keys.slice(0,-15)) await versions.delete(key);
    const next = {...current,data,revision:revision+1,modified:Date.now()};
    await boards.put(next);
    await tx.objectStore("summaries").put(summary(next));
    await tx.objectStore("thumbnails").delete(id);
    await tx.done;
    this.sync?.schedule(id);
    return next;
  }
}
