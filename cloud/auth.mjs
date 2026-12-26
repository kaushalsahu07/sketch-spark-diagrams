import {createRemoteJWKSet,jwtVerify} from "jose";

const keys=new Map();
export async function authenticate(request,project){
  const token=request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token || !project?.startsWith("https://") || new URL(project).origin!==project) throw Error();
  const issuer=project+"/auth/v1";
  if(!keys.has(issuer)) keys.set(issuer,createRemoteJWKSet(new URL(issuer+"/.well-known/jwks.json")));
  const {payload}=await jwtVerify(token,keys.get(issuer),{
    issuer,audience:"authenticated",algorithms:["ES256","RS256"],requiredClaims:["sub","exp"]
  });
  if(payload.role!=="authenticated" || payload.is_anonymous || !payload.sub) throw Error();
  return {user:payload.sub,expires:payload.exp*1000};
}
