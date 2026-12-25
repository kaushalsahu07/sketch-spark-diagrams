import {DatabaseSync} from "node:sqlite";
import {mkdirSync} from "node:fs";
import {homedir} from "node:os";
import {join,resolve} from "node:path";

export function roomStore(directory){
  // Keep invitation credentials outside the web root and the Vite workspace.
  const folder=resolve(directory || join(homedir(),".sketchspark"));
  if(directory!==":memory:") mkdirSync(folder,{recursive:true,mode:0o700});
  const db=new DatabaseSync(directory===":memory:" ? directory : join(folder,"rooms.sqlite"));
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, edit TEXT NOT NULL, review TEXT NOT NULL,
      name TEXT NOT NULL, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      comments TEXT NOT NULL DEFAULT '[]'
    ) STRICT;
  `);
  const insert=db.prepare("INSERT INTO rooms(id,owner,edit,review,name,data) VALUES(?,?,?,?,?,?)");
  const get=db.prepare("SELECT * FROM rooms WHERE id=? AND ? IN (owner,edit,review)");
  const save=db.prepare("UPDATE rooms SET data=?,revision=revision+1 WHERE id=? AND revision=?");
  const comment=db.prepare("UPDATE rooms SET comments=? WHERE id=? AND comments=?");
  const remove=db.prepare("DELETE FROM rooms WHERE id=?");
  return {
    create:({id,owner,edit,review},name,data)=>insert.run(id,owner,edit,review,name,data),
    read(id,token){
      if(typeof id!=="string" || typeof token!=="string") return;
      const row=get.get(id,token);
      return row && {...row,comments:JSON.parse(row.comments)};
    },
    save:(room,data)=>save.run(data,room.id,room.revision).changes===1,
    comment:(room,comments)=>comment.run(JSON.stringify(comments),room.id,JSON.stringify(room.comments)).changes===1,
    remove:id=>remove.run(id),
    close:()=>db.close()
  };
}
