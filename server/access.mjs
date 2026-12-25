import {createHash} from "node:crypto";

// A configured gateway must authenticate the user and overwrite both headers.
// Never rely on forwarded IP addresses or a browser-provided username.
export function principal(req,env){
  const secret=env.GATEWAY_SECRET;
  const user=secret ? req.headers["x-sketch-user"] : req.socket.remoteAddress;
  if(secret && req.headers["x-sketch-gateway"]!==secret) return;
  if(typeof user!=="string" || !user.trim() || user.length>256) return;
  return createHash("sha256").update(user).digest("hex");
}

export function limit(value,fallback){
  const n=Number(value);
  return Number.isSafeInteger(n) && n>0 ? n : fallback;
}
