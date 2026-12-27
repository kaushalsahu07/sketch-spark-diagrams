import {joinRoom} from "./shared.mjs";
// D1 is authoritative. Only one Durable Object handles writes to a given room.
export function cloudStore(db) {
  const query=(sql,...args)=>db.prepare(sql).bind(...args);
  const changed=async statement=>(await statement.run()).meta.changes===1;
  const authorized=`FROM rooms WHERE id=?1 AND
    (?2 IN (owner,edit,review) OR EXISTS(SELECT 1 FROM invitations WHERE room=?1 AND token=?2))`;
  const store={
    async reserve(resource,user,day,personal,total){
      // Check both budgets in the same write. Failed attempts cannot spend half a reservation.
      const [,result]=await db.batch([
        query("DELETE FROM daily_usage WHERE day<?",day),
        query(`INSERT INTO daily_usage(day,resource,principal,used)
          SELECT ?1,?2,?3,1 WHERE
          (SELECT coalesce(sum(used),0) FROM daily_usage WHERE day=?1 AND resource=?2) < ?4
          ON CONFLICT(day,resource,principal) DO UPDATE SET used=used+1 WHERE used < ?5`,
          day,resource,user,total,personal)
      ]);
      return result.meta.changes===1;
    },
    full:async max=>(await db.prepare("SELECT count(*) AS n FROM rooms").first()).n>=max,
    invites:async id=>(await query("SELECT token,label,role FROM invitations WHERE room=?",id).all()).results,
    invite:(id,token,label,role)=>query("INSERT INTO invitations VALUES(?,?,?,?)",id,token,label,role).run(),
    revoke:(id,token)=>changed(query("DELETE FROM invitations WHERE room=? AND token=?",id,token)),
    rotate:(id,role,token)=>query("UPDATE rooms SET "+(role==="editor"?"edit":"review")+"=? WHERE id=?",token,id).run(),
    create:({id,owner,edit,review},name,data,user)=>db.batch([
      query("INSERT INTO rooms(id,owner,edit,review,name,data) VALUES(?,?,?,?,?,?)",id,owner,edit,review,name,data),
      query("INSERT INTO room_shortcuts VALUES(?,?,?,?)",user,id,owner,Date.now())
    ]),
    join:(user,id,token)=>joinRoom(db,user,id,token),
    preview:(id,token)=>query("SELECT data,revision "+authorized,id,token).first(),
    async read(id,token){
      const row=await query(`SELECT *,CASE WHEN owner=?2 THEN 'owner' WHEN edit=?2 THEN 'editor'
        WHEN review=?2 THEN 'reviewer' ELSE (SELECT role FROM invitations WHERE room=?1 AND token=?2)
        END AS role `+authorized,id,token).first();
      return row && {...row,comments:JSON.parse(row.comments)};
    },
    save:(room,data)=>changed(query("UPDATE rooms SET data=?,revision=revision+1 WHERE id=? AND revision=?",data,room.id,room.revision)),
    comment:(room,comments)=>changed(query("UPDATE rooms SET comments=? WHERE id=? AND comments=?",
      JSON.stringify(comments),room.id,JSON.stringify(room.comments))),
    remove:id=>query("DELETE FROM rooms WHERE id=?",id).run(),
    close(){}
  };
  return Object.fromEntries(Object.entries(store).map(([name,operation])=>[name,async (...args)=>{
    try {return await operation(...args);}
    catch {throw Object.assign(new Error("Room storage unavailable"),{storage:true});}
  }]));
}
