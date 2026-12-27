import {createHash} from "node:crypto";

const valid=s=>typeof s==="string" && /^[\w-]{32}$/.test(s);

// The empty token records a deliberate removal. Older browser caches must not
// undo that choice. Opening a valid link again restores the shortcut.
export function joinRoom(db,account,id,token){
  return db.batch([
    db.prepare("DELETE FROM room_shortcuts WHERE account=? AND room=? AND token=''").bind(account,id),
    db.prepare(`INSERT INTO room_shortcuts VALUES(?,?,?,?)
      ON CONFLICT(account,room,token) DO UPDATE SET opened=excluded.opened`).bind(account,id,token,Date.now())
  ]);
}

export async function shared(db,user,body,cors){
  // Match the verified principal used by the room handler.
  const account=createHash("sha256").update(user).digest("hex");
  const reply=(status,value={})=>Response.json(value,{status,headers:cors});
  if(body.action==="import"){
    const rows=body.rooms;
    if(!Array.isArray(rows)||!rows.length||rows.length>25 ||
      !rows.every(r=>valid(r?.id)&&valid(r.token)&&Number.isSafeInteger(r.opened)&&r.opened>=0))return reply(400);
    const insert=db.prepare(`INSERT INTO room_shortcuts(account,room,token,opened)
      SELECT ?1,id,?3,?4 FROM rooms WHERE id=?2
      AND (?3 IN (owner,edit,review) OR EXISTS(SELECT 1 FROM invitations WHERE room=?2 AND token=?3))
      AND NOT EXISTS(SELECT 1 FROM room_shortcuts WHERE account=?1 AND room=?2 AND token='')
      ON CONFLICT(account,room,token) DO UPDATE SET opened=max(opened,excluded.opened)`);
    await db.batch(rows.map(r=>insert.bind(account,r.id,r.token,Math.min(Date.now(),r.opened))));
    return reply(200);
  }
  if(body.action==="forget" && valid(body.id) && valid(body.token)){
    const result=await db.batch([
      db.prepare(`INSERT OR IGNORE INTO room_shortcuts SELECT account,room,'',0 FROM room_shortcuts
        WHERE account=? AND room=? AND token=?`).bind(account,body.id,body.token),
      db.prepare(`DELETE FROM room_shortcuts WHERE account=?1 AND room=?2 AND token!=''
        AND EXISTS(SELECT 1 FROM room_shortcuts WHERE account=?1 AND room=?2 AND token='')`).bind(account,body.id)
    ]);
    return reply(result[0].meta.changes?200:409);
  }
  const {after=""}=body;
  if(body.action!=="list" || (after!==""&&!valid(after)))return reply(400);
  // Re-evaluate every link at read time. Keep a valid lower role available
  // if an editor invitation is revoked or a shared link is replaced.
  const {results}=await db.prepare(`WITH access AS (
    SELECT s.room AS id,r.name,s.token,s.opened,
      CASE WHEN s.token=r.owner THEN 'owner' WHEN s.token=r.edit THEN 'editor'
        WHEN s.token=r.review THEN 'reviewer' ELSE i.role END AS role
    FROM room_shortcuts s JOIN rooms r ON r.id=s.room
    LEFT JOIN invitations i ON i.room=s.room AND i.token=s.token
    WHERE s.account=? AND s.room>? AND s.token!=''
  ), ranked AS (
    SELECT *,max(opened) OVER (PARTITION BY id) AS latest,
      row_number() OVER (PARTITION BY id ORDER BY
        CASE role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END DESC,opened DESC,token) AS priority
    FROM access WHERE role IS NOT NULL
  ) SELECT id,name,role,token,latest AS opened FROM ranked WHERE priority=1 ORDER BY id LIMIT 200`)
    .bind(account,after).all();
  return reply(200,results);
}
