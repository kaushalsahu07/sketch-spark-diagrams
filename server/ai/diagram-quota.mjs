const windowMs=5*60*60*1000;
const maxDiagrams=10;

// Both Node and the single AI Durable Object have synchronous SQLite storage.
// Reserve before awaiting Gemini so simultaneous tabs cannot take the last slot.
export function diagramQuota(sql){
  let initialized=false;
  return (user,now)=>{
    if(!initialized){
      sql(`CREATE TABLE IF NOT EXISTS diagram_usage (
        principal TEXT PRIMARY KEY, resets INTEGER NOT NULL, used INTEGER NOT NULL
      ) STRICT`);
      initialized=true;
    }
    sql("DELETE FROM diagram_usage WHERE resets<=?",now);
    const row=sql(`INSERT INTO diagram_usage VALUES(?,?,1)
      ON CONFLICT(principal) DO UPDATE SET used=used+1 WHERE used<?
      RETURNING resets,used`,user,now+windowMs,maxDiagrams);
    if(!row){
      const {resets}=sql("SELECT resets FROM diagram_usage WHERE principal=?",user);
      return {remaining:0,resetAt:resets};
    }
    return {
      remaining:maxDiagrams-row.used,resetAt:row.resets,
      refund(){
        // A late failure must never debit the next window.
        sql("UPDATE diagram_usage SET used=used-1 WHERE principal=? AND resets=?",user,row.resets);
        sql("DELETE FROM diagram_usage WHERE principal=? AND used=0",user);
      }
    };
  };
}
