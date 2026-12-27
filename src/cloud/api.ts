import type {Session} from "@supabase/supabase-js";

const origin=import.meta.env?.SKETCH_PUBLIC_API_ORIGIN;
const project=import.meta.env?.SKETCH_PUBLIC_SUPABASE_URL;
const key=import.meta.env?.SKETCH_PUBLIC_SUPABASE_KEY;
export const cloudEnabled=Boolean(origin || project || key);

let session:Session|null=null;
export function setSession(next:Session|null){session=next;}
export function accountId(){return session?.user.id;}

async function connect(){
  if(!origin || !project || !key?.startsWith("sb_publishable_") ||
    new URL(origin).origin!==origin || new URL(project).origin!==project ||
    !project.startsWith("https://") ||
    !(origin.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))) {
    throw Error("Invalid cloud configuration");
  }
  const {createClient}=await import("@supabase/supabase-js");
  return createClient(project,key,{auth:{detectSessionInUrl:false}});
}

let client:ReturnType<typeof connect>;
export const getClient=()=>client??=connect();

export function apiFetch(path:"/api/ai"|"/api/rooms"|"/api/rooms/cursor"|"/api/boards"|"/api/shared",options:RequestInit){
  if(!cloudEnabled)return fetch(path,options);
  if(!session)return Promise.reject(Error("Please sign in again."));
  const headers=new Headers(options.headers);
  headers.set("Authorization","Bearer "+session.access_token);
  return fetch(origin+path,{...options,headers,redirect:"error",credentials:"omit"});
}
