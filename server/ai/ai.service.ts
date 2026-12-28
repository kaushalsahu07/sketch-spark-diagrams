import {buildPrompt,type DiagramRequest} from "./prompt.ts";

type Environment={GEMINI_API_KEY?:string;GEMINI_MODEL?:string};
export async function generate(env:Environment,input:DiagramRequest,request:typeof fetch):Promise<[number,string]>{
  const key=env.GEMINI_API_KEY;
  if(!key) return [503,"AI is not configured on this server."];
  const {system,text}=buildPrompt(input);
  const flowchart=!input.labels && input.kind!=="diagram";
  const model=encodeURIComponent(env.GEMINI_MODEL || (flowchart?"gemini-3.1-flash-lite":"gemini-3-flash-preview"));
  const response=await request("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{
    // Workers supports manual redirects. Reject 3xx below without forwarding the key.
    method:"POST",redirect:"manual",signal:AbortSignal.timeout(45000),
    headers:{"Content-Type":"application/json","x-goog-api-key":key},
    body:JSON.stringify({
      systemInstruction:{parts:[{text:system}]},
      contents:[{role:"user",parts:[{text}]}],
      generationConfig:{temperature:0.2,maxOutputTokens:8192,responseMimeType:"application/json",
        responseSchema:input.labels?
          {type:"OBJECT",required:["labels"],properties:{labels:{type:"ARRAY",items:{type:"STRING"}}}}:
          {type:"OBJECT",required:["code"],properties:{code:{type:"STRING"}}}},
    }),
  });
  if(response.status===429) return [429,"Please wait before trying again."];
  if(response.status===504) return [504,"AI generation timed out."];
  if(!response.ok) return [502,"AI service unavailable."];
  const data=await response.json() as {candidates?:Array<{content?:{parts?:unknown}}>};
  const parts=data.candidates?.[0]?.content?.parts;
  type Part={text?:string;thought?:boolean;functionCall?:unknown;toolCall?:unknown};
  if(!Array.isArray(parts)||!parts.length||parts.some((p:Part)=>typeof p?.text!=="string"||p.functionCall||p.toolCall))
    return [502,"Invalid response from AI."];
  const result=parts.filter((p:Part)=>!p.thought).map((p:Part)=>p.text).join("\n").trim();
  if(key.length>=8 && result.includes(key)) return [422,"Response blocked."];
  return [200,result];
}
