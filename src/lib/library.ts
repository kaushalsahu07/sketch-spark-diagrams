import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { readProject } from "./project.ts";

export const empty = '{"objects":[]}';
export type Board = {
  id: string; name: string; data: string; modified: number;
  starred: boolean; trashed: boolean; revision: number;
};
export type SharedBoard = {
  id:string; token:string; name:string; role:"owner"|"editor"|"reviewer"; opened:number;
};
type RoomKey = `room:${string}`;
const access = {reviewer:0,editor:1,owner:2};

export type Version = Pick<Board, "id" | "modified" | "data" | "revision">;
interface LibraryDB extends DBSchema {
  boards: { key: string; value: Board };
  versions: { key: [string, number]; value: Version; indexes: { byBoard: string } };
  metadata: { key: "migrated" | RoomKey; value: boolean | SharedBoard };
}

function record(name: string, data: string): Board {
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
  async sharedBoards() {
    const rows=await this.db.getAll("metadata",IDBKeyRange.bound("room:","room;",false,true));
    return rows.filter((row):row is SharedBoard=>typeof row==="object");
  }
  async rememberRoom(room:Omit<SharedBoard,"opened">) {
    const key:RoomKey=`room:${room.id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const existing=await tx.store.get(key);
    const best=typeof existing==="object" && access[existing.role]>access[room.role] ? existing : room;
    await tx.store.put({...best,opened:Date.now()},key);
    await tx.done;
  }
  async forgetRoom(id:string,token:string) {
    const key:RoomKey=`room:${id}`;
    const tx=this.db.transaction("metadata","readwrite");
    const current=await tx.store.get(key);
    if(typeof current==="object" && current.token===token) await tx.store.delete(key);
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

// Serialize rapid edits so the revision used by each write is the previous committed revision.
export function boardSession(library: Library, board: Board) {
  let current = board;
  let queue = Promise.resolve();
  const draft = "sketchspark.pending."+board.id;
  return {
    initial:board.data,
    save(data: string) {
      try { sessionStorage.setItem(draft,data); } catch { /* IndexedDB still works. */ }
      const write = queue.then(async () => {
        current = await library.save(current,data);
        try { if (sessionStorage.getItem(draft) === data) sessionStorage.removeItem(draft); } catch { /* optional */ }
      });
      queue = write.catch(() => {});
      return write;
    },
  };
}

export async function recoverDraft(library: Library, board: Board) {
  const key = "sketchspark.pending."+board.id;
  let data: string;
  try { data=sessionStorage.getItem(key); } catch { return; }
  if (!data) return;
  if (data !== board.data) await library.create(board.name+" (recovered)",data);
  sessionStorage.removeItem(key);
}
