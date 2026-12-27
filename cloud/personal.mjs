import {checkSize,readProject} from "../src/shared/validation/project.ts";

const uuid=value=>typeof value==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);

// The verified subject is the only source of ownership, including for imports.
export async function personal(db,user,body,cors){
  const reply=(status,value={})=>Response.json(value,{status,headers:cors});
  const {action,id,base,after=""}=body;
  const query=(sql,...args)=>db.prepare(sql).bind(user,...args);
  if(action==="list"){
    if(after!==""&&!uuid(after))return reply(400);
    const {results}=await query("SELECT id,tag FROM personal_boards WHERE owner=? AND id>? ORDER BY id LIMIT 250",after).all();
    return reply(200,results);
  }
  if(!uuid(id))return reply(400);
  if(action==="read"){
    const {results}=await query(`SELECT b.tag,b.name,b.modified,b.starred,b.trashed,p.content
      FROM personal_boards b JOIN personal_parts p USING(owner,id)
      WHERE b.owner=? AND b.id=? ORDER BY p.part`,id).all();
    if(!results.length)return reply(404,{missing:true});
    const {tag,name,modified,starred,trashed}=results[0];
    return reply(200,{tag,board:{id,name,modified,starred:!!starred,trashed:!!trashed,
      data:results.map(row=>row.content).join("")}});
  }
  if(action==="delete"&&uuid(base)){
    const result=await query("DELETE FROM personal_boards WHERE owner=? AND id=? AND tag=?",id,base).run();
    return reply(result.meta.changes?200:409);
  }
  const {name,data,modified,starred,trashed}=body;
  if(action!=="save" || !(base===null||uuid(base)) || typeof name!=="string" || !name.trim() || name.length>64 ||
    !Number.isSafeInteger(modified) || modified<0 || modified>8640000000000000 ||
    typeof starred!=="boolean" || typeof trashed!=="boolean" || typeof data!=="string")return reply(400);
  try{checkSize(data);readProject(JSON.parse(data));}catch{return reply(400);}
  const tag=crypto.randomUUID();
  // Only a successful compare-and-swap creates this server-generated tag.
  // Keep the header and all chunks in a single atomic D1 batch.
  const batch=[base===null
    ? query("INSERT INTO personal_boards VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO NOTHING",
      id,tag,name,modified,+starred,+trashed)
    : query("UPDATE personal_boards SET tag=?3,name=?4,modified=?5,starred=?6,trashed=?7 WHERE owner=?1 AND id=?2 AND tag=?8",
      id,tag,name,modified,+starred,+trashed,base)];
  const guard="EXISTS(SELECT 1 FROM personal_boards WHERE owner=?1 AND id=?2 AND tag=?3)";
  batch.push(query("DELETE FROM personal_parts WHERE owner=?1 AND id=?2 AND "+guard,id,tag));
  // Keep each row below D1's row limit, including multi-byte labels.
  for(let start=0;start<data.length;){
    let end=Math.min(start+400000,data.length);
    if(end<data.length && /[\uD800-\uDBFF]/.test(data[end-1]))end--;
    batch.push(query("INSERT INTO personal_parts SELECT ?1,?2,?4,?5 WHERE "+guard,id,tag,batch.length-2,data.slice(start,end)));
    start=end;
  }
  const [result]=await db.batch(batch);
  return result.meta.changes?reply(200,{tag}):reply(409);
}
