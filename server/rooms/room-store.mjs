import {DatabaseSync} from "node:sqlite";
import {diagramQuota} from "../ai/diagram-quota.mjs";
import {mkdirSync} from "node:fs";
import {homedir} from "node:os";
import {join,resolve} from "node:path";

export function roomStore(directory){
  // Keep invitation credentials outside the web root and the Vite workspace.
  const folder=resolve(directory || join(homedir(),".sketchspark"));
  if(directory!==":memory:") mkdirSync(folder,{recursive:true,mode:0o700});
  const db=new DatabaseSync(directory===":memory:" ? directory : join(folder,"rooms.sqlite"));
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, edit TEXT NOT NULL, review TEXT NOT NULL,
      name TEXT NOT NULL, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      comments TEXT NOT NULL DEFAULT '[]'
    ) STRICT;
    CREATE TABLE IF NOT EXISTS daily_usage (
      day INTEGER, resource TEXT, principal TEXT, used INTEGER NOT NULL,
      PRIMARY KEY(day,resource,principal)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS invitations (
      room TEXT REFERENCES rooms(id) ON DELETE CASCADE, token TEXT PRIMARY KEY,
      label TEXT NOT NULL, role TEXT NOT NULL
    ) STRICT;
  `);
  const insert=db.prepare("INSERT INTO rooms(id,owner,edit,review,name,data) VALUES(?,?,?,?,?,?)");
  const get=db.prepare("SELECT * FROM rooms WHERE id=? AND ? IN (owner,edit,review)");
  const preview=db.prepare(`SELECT data,revision FROM rooms WHERE id=? AND
    (? IN (owner,edit,review) OR EXISTS(SELECT 1 FROM invitations WHERE room=rooms.id AND token=?))`);
  const save=db.prepare("UPDATE rooms SET data=?,revision=revision+1 WHERE id=? AND revision=?");
  const comment=db.prepare("UPDATE rooms SET comments=? WHERE id=? AND comments=?");
  const remove=db.prepare("DELETE FROM rooms WHERE id=?");
  const increment=db.prepare(`INSERT INTO daily_usage VALUES(?,?,?,1)
    ON CONFLICT(day,resource,principal) DO UPDATE SET used=used+1 WHERE used<?`);
  const count=db.prepare("SELECT COUNT(*) AS n FROM rooms");
  const invites=db.prepare("SELECT token,label,role FROM invitations WHERE room=?");
  const invitation=db.prepare("SELECT role FROM invitations WHERE room=? AND token=?");
  const byId=db.prepare("SELECT * FROM rooms WHERE id=?");
  return {
    diagrams:diagramQuota((sql,...args)=>db.prepare(sql).get(...args)),
    reserve(resource,principal,day,personal,total){
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM daily_usage WHERE day<?").run(day);
        const allowed=increment.run(day,resource,"*",total).changes &&
          increment.run(day,resource,principal,personal).changes;
        db.exec(allowed?"COMMIT":"ROLLBACK");
        return !!allowed;
      }catch(error){db.exec("ROLLBACK");throw error;}
    },
    full:max=>count.get().n>=max,
    invites:id=>invites.all(id),
    invite:(id,token,label,role)=>db.prepare("INSERT INTO invitations VALUES(?,?,?,?)").run(id,token,label,role),
    revoke:(id,token)=>db.prepare("DELETE FROM invitations WHERE room=? AND token=?").run(id,token).changes,
    rotate(id,role,token){
      const column=role==="editor"?"edit":"review";
      db.prepare("UPDATE rooms SET "+column+"=? WHERE id=?").run(token,id);
    },
    create:({id,owner,edit,review},name,data)=>insert.run(id,owner,edit,review,name,data),
    preview(id,token){
      if(typeof id==="string" && typeof token==="string") return preview.get(id,token,token);
    },
    read(id,token){
      if(typeof id!=="string" || typeof token!=="string") return;
      const role=invitation.get(id,token)?.role;
      const row=role ? byId.get(id) : get.get(id,token);
      return row && {...row,role:role??(token===row.owner?"owner":token===row.edit?"editor":"reviewer"),comments:JSON.parse(row.comments)};
    },
    save:(room,data)=>save.run(data,room.id,room.revision).changes===1,
    comment:(room,comments)=>comment.run(JSON.stringify(comments),room.id,JSON.stringify(room.comments)).changes===1,
    remove:id=>remove.run(id),
    close:()=>db.close()
  };
}
