// Only use familiar abbreviations or plain-language equivalents.
const terms = new Map(Object.entries({
  "application programming interface":"API", "application programming interfaces":"APIs",
  "user interface":"UI", "user experience":"UX", "artificial intelligence":"AI",
  "machine learning":"ML", "central processing unit":"CPU", "random access memory":"RAM",
  "uniform resource locator":"URL", "internet protocol":"IP", "domain name system":"DNS",
  "one time password":"OTP", "one-time password":"OTP", "two-factor authentication":"2FA",
  "single sign-on":"SSO", "single sign on":"SSO", "multi-factor authentication":"MFA",
  "frequently asked questions":"FAQ", "estimated time of arrival":"ETA",
  "electronic mail":"Email", "e-mail":"Email", "user authentication":"Sign in",
  "user registration":"Sign up", "create an account":"Sign up", "make a payment":"Pay",
  "payment processing":"Process payment", "send a notification":"Notify",
  "in order to":"to", "at this point in time":"now", "end user":"User",
  "application":"App", "administrator":"Admin", "administration":"Admin",
  "identification number":"ID", "identifier":"ID", "information":"Info",
  "configuration":"Settings", "documentation":"Docs", "synchronize":"Sync",
  "synchronization":"Sync", "maximum":"Max", "minimum":"Min",
  "authentication":"Verify identity", "authorization":"Check access",
  "initiate":"Start", "initialize":"Start", "terminate":"End", "utilize":"Use",
  "obtain":"Get", "retrieve":"Get", "validate":"Check", "verify":"Check",
  "purchase":"Buy", "modify":"Edit", "remove":"Delete", "submit request":"Send request",
  "database":"DB", "databases":"DBs", "development":"Dev", "production":"Prod",
}));
const common = new Set(("a an the and or to from for on in of by with if as is are has have can do does not " +
  "start end yes no ok true false done next back stop exit success failure failed fail error retry " +
  "sign up out log login logout register reset password email name phone account customer user users " +
  "client server web mobile data file files page home dashboard profile form message notification " +
  "request response send receive save load open close add update create read delete edit get set post " +
  "upload download search find view show display select enter check confirm review approve approved " +
  "reject rejected revise publish build test deploy release order cart checkout payment pay process " +
  "valid invalid ready complete completed pending access token key gateway service services code " +
  "input output cache storage queue system network cloud security team product manager design " +
  "api apis ui ux db dbs app id url http https html css json sql xml ai ml cpu ram ip dns otp faq " +
  "pdf sso mfa 2fa eta admin info docs sync min max settings dev prod").split(" "));
const maxWords=Math.max(...[...terms.keys()].map(k=>k.split(" ").length));

export function localLabel(label:string):string|undefined {
  const match=label.trim().match(/^(.+?)([?!.:]?)$/);
  if(!match) return;
  const words=match[1].split(/\s+/);
  const output:string[]=[];
  for(let i=0;i<words.length;){
    let length=Math.min(maxWords,words.length-i);
    for(;length>0;length--){
      const term=terms.get(words.slice(i,i+length).join(" ").toLowerCase());
      if(term){output.push(term);break;}
    }
    if(!length){
      if(!common.has(words[i].toLowerCase()) && !/^\d+$/.test(words[i])) return;
      output.push(words[i]);
    }
    i+=length||1;
  }
  return output.join(" ")+match[2];
}

const cache=new Map<string,string>();
export async function simplifyLabels(labels:string[],ask:(labels:string[])=>Promise<string[]>) {
  const changes=new Map<string,string>();
  const pending:string[]=[];
  let skipped=0, warning="";
  for(const label of new Set(labels)){
    if(!label.trim() || label.length>160 || /[\r\n]/.test(label)){skipped++;continue;}
    const replacement=localLabel(label)??cache.get(label);
    if(replacement===undefined) pending.push(label);
    else if(replacement!==label) changes.set(label,replacement);
  }
  if(pending.length){
    try{
      if(pending.length>100 || JSON.stringify(pending).length>7000) throw Error("Select fewer labels for AI suggestions.");
      const result=await ask(pending);
      if(!Array.isArray(result)||result.length!==pending.length ||
        result.some(s=>typeof s!=="string"||!s.trim()||s.length>160||/[\r\n<>]/.test(s))) throw Error("Invalid AI label suggestions.");
      pending.forEach((original,i)=>{
        const value=result[i].trim();
        if(cache.size>=500) cache.delete(cache.keys().next().value!);
        cache.set(original,value);
        if(original!==value) changes.set(original,value);
      });
    }catch(err){warning=err instanceof Error?err.message:"AI suggestions unavailable.";}
  }
  return {changes,warning,skipped,unknown:pending.length};
}
