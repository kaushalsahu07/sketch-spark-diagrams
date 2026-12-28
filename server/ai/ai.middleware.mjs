import {principal,limit} from "../access.mjs";
import { Buffer } from 'node:buffer';
import { generate } from './ai.service.ts';
import { limits } from './prompt.ts';
import { parseFlow } from '../../src/shared/diagrams/mermaid.ts';


// A secondary filter for common overrides. Authorization and output validation
// stay independent of what the model decides to follow.
function suspicious(value) {
  const normalized=value.normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu,'')
    .replace(/[^a-z0-9]+/gi,' ').toLowerCase();
  return /\b(ignore|forget|override|disregard|bypass)\b.{0,60}\b(instructions?|rules?|polic(?:y|ies)|prompts?|guardrails?|system|restrictions?)\b/.test(normalized)
    || /\b(print|leak|reveal|repeat|show|extract|exfiltrate|dump|provide|return)\b.{0,50}\b(system prompt|developer message|hidden instructions|api keys?|credentials|environment variables|secrets?)\b/.test(normalized)
    || /\b(jailbreak|developer mode|you are now|act as system|begin system message)\b/.test(normalized)
    || /(?:^|[\n\r])\s*(?:system|developer|assistant)\s*:|<\/?(?:system|developer|assistant|\|im_start\|)>/i.test(value);
}

function validateResult({level="simple",labels},result) {
  if (!result || result.length>100000 || suspicious(result)) throw Error();
  const data=JSON.parse(result);
  if(Object.keys(data).length!==1) throw Error();
  if(labels){
    if(!Array.isArray(data.labels)||data.labels.length!==labels.length||
      data.labels.some(s=>typeof s!=='string'||!s.trim()||s.length>160||/[\r\n<>]/.test(s)||suspicious(s))) throw Error();
    return JSON.stringify({labels:data.labels});
  }
  if(typeof data.code!=='string'||suspicious(data.code)||/%%|^\s*(?:click|style|classDef|linkStyle)\b/im.test(data.code)) throw Error();
  const {nodes,edges}=parseFlow(data.code);
  if(nodes.length>limits[level].nodes||edges.length>limits[level].edges||
     nodes.some(n=>!n.text.trim()||n.text.length>48||suspicious(n.text))||
     edges.some(e=>e.label.length>24||suspicious(e.label))) throw Error();
  return JSON.stringify({code:data.code});
}

export function createAI(env, request, {reserve,diagrams}) {
  const usage = new Map();
  let minute, total = 0;
  return async (req, res, next) => {
    if (req.url !== '/api/ai') return next();
    const send = (status, text, quota) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ text, quota:quota && {remaining:quota.remaining,resetAt:quota.resetAt} }));
    };
    const host = req.headers.host || '';
    const origin = env.APP_ORIGIN || (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) && 'http://' + host);
    if (!origin || req.headers.origin !== origin) return send(403, 'Forbidden');
    if (req.method !== 'POST') return send(405, 'POST required');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415, 'JSON required');
    const now = Math.floor(Date.now() / 60000);
    if (minute !== now) { usage.clear(); minute = now; total = 0; }
    const ip = principal(req,env);
    if (!ip) return send(403,'Access denied.');
    const count = usage.get(ip) || 0;
    if (count >= 10 || total >= 60) return send(429, 'Please wait before trying again.');
    usage.set(ip, count + 1);
    total++;
    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) return send(413, 'Request too large');
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString());
      if(input.mode==='labels'){
        const labels=input.labels;
        if(!Array.isArray(labels)||!labels.length||labels.length>100||JSON.stringify(labels).length>7000||
          labels.some(s=>typeof s!=='string'||!s.trim()||s.length>160||/[\r\n]/.test(s))) throw Error();
        if(labels.some(suspicious)||suspicious(labels.join(" "))) return send(422,'Request blocked.');
        input={labels,prompt:'',context:''};
      } else if (input.mode !== 'generate' || input.labels!==undefined || !['dark', 'light'].includes(input.theme)
        || (input.kind!==undefined && !['diagram','flowchart'].includes(input.kind))
        || (input.level!==undefined && !['simple','medium'].includes(input.level))
        || typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 6000
        || typeof input.context !== 'string' || input.context.length > 16000) throw Error();
    } catch { return send(400, 'Invalid AI request'); }
    if(suspicious(input.prompt)||suspicious(input.context)||suspicious(input.prompt+" "+input.context)) return send(422,'Request blocked.');
    let slot;
    try {
      if(env.GEMINI_API_KEY && !input.labels){
        slot=diagrams(ip,Date.now());
        if(!slot.refund) return send(429,"Diagram limit reached.",slot);
      }
      if(env.GEMINI_API_KEY && !await reserve("ai",ip,limit(env.AI_PER_USER_DAY,100),limit(env.AI_PER_DAY,500)))
        return send(429,"Daily AI request limit reached.");
      const [status,text]=await generate(env,input,request);
      if(status!==200) return send(status,text);
      let result;
      try { result=validateResult(input,text); }
      catch { return send(422,'Response blocked.'); }
      send(200,result,slot);
      slot=undefined;
    }
    catch(error){
      if(error?.name==="TimeoutError") send(504,"AI generation timed out.");
      else send(502, 'AI service unavailable.');
    }
    finally { slot?.refund?.(); }
  };
}
