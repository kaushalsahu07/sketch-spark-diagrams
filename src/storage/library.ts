import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { checkSize, readProject } from "../shared/validation/project.ts";

export const empty = '{"objects":[]}';
export type Board = {
  id: string; name: string; data: string; modified: number;
  starred: boolean; trashed: boolean; revision: number;
};
export type SharedBoard = {
  id:string; token:string; name:string; role:"owner"|"editor"|"reviewer"; opened:number;
};
export type RoomDraft = { client:string; name:string; data:string; modified:number; room:string; revision:number; before:string };
type DraftKey = `draft:${string}`;
type RoomKey = `room:${string}`;
const access = {reviewer:0,editor:1,owner:2};

export type Version = Pick<Board, "id" | "modified" | "data" | "revision">;
interface LibraryDB extends DBSchema {
  boards: { key: string; value: Board };
  versions: { key: [string, number]; value: Version; indexes: { byBoard: string } };
  metadata: { key: "migrated" | "private" | RoomKey | DraftKey; value: boolean | SharedBoard | RoomDraft };
}

function record(name: string, data: string): Board {
  checkSize(data);
  readProject(JSON.parse(data));
  return { id:crypto.randomUUID(), name:name.trim().slice(0,64) || "Untitled board",
    data, modified:Date.now(), starred:false, trashed:false, revision:0 };
}

export async function openLibrary(name = "sketchspark-projects") {
  const db = await openDB<LibraryDB>(name, 1, {
    upgrade(db) {
      db.createObjectStore("boards",{keyPath:"id"});
      db.createObjectStore("versions",{keyPath:["id","revision"]}).createIndex("byBoard","id");
      db.createObjectStore("metadata");
    },
  });
  return new Library(db);
}

export class Library {
  db: IDBPDatabase<LibraryDB>;
  constructor(db: IDBPDatabase<LibraryDB>) { this.db=db; }

  async migrate(storage: Pick<Storage,"getItem">) {
    if (await this.db.get("metadata","migrated")) return;
    const raw = storage.getItem("canvasData");
    const prior = raw && record(storage.getItem("boardName") || "My first board",raw);
    const tx = this.db.transaction(["metadata","boards"],"readwrite");
    if (!await tx.objectStore("metadata").get("migrated")) {
      if (prior) await tx.objectStore("boards").add(prior);
      await tx.objectStore("metadata").put(true,"migrated");
    }
    await tx.done;
  }

  // Use a separate key range so room credentials never enter local drawings or exports.
  async privateMode() { return (await this.db.get("metadata","private"))===true; }
  async setPrivateMode(enabled:boolean) {
    await this.db.put("metadata",enabled,"private");
  }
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
    return rows.filter((row):row is SharedBoard=>typeof row==="object");
  }
  async rememberRoom(room:Omit<SharedBoard,"opened">) {
    const key:RoomKey=`room:${room.id}`;
    const tx=this.db.transaction("metadata","readwrite");
    if(await tx.store.get("private")) return;
    const existing=await tx.store.get(key);
    const best=typeof existing==="object" && "role" in existing && access[existing.role]>access[room.role] ? existing : room;
    await tx.store.put({...best,opened:Date.now()},key);
    await tx.done;
  }
  async forgetRoom(id:string,token:string) {
    const key:RoomKey=`room:${id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const current=await tx.store.get(key);
    if(typeof current==="object" && "token" in current && current.token===token) await tx.store.delete(key);
    await tx.done;
  }

  list() { return this.db.getAll("boards"); }
  get(id: string) { return this.db.get("boards",id); }
  async create(name: string, data = empty) {
    const board = record(name,data);
    await this.db.add("boards",board);
    return board;
  }
  async update(id: string, patch: Partial<Pick<Board,"name"|"starred"|"trashed">>) {
    const tx = this.db.transaction("boards","readwrite");
    const current = await tx.store.get(id);
    if (!current) throw Error("Board unavailable");
    const board = {...current,...patch};
    if (patch.name !== undefined) {
      board.name = patch.name.trim().slice(0,64) || "Untitled board";
      board.modified = Date.now();
    }
    await tx.store.put(board);
    await tx.done;
    return board;
  }
  async versions(id: string) {
    const rows = await this.db.getAllFromIndex("versions","byBoard",id);
    return rows.reverse();
  }
  async save(base: Board, data: string) {
    checkSize(data);
    readProject(JSON.parse(data));
    const tx = this.db.transaction(["boards","versions"],"readwrite");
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
    await tx.done;
    return next;
  }
}
