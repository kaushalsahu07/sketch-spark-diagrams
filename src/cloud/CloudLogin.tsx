import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import type {User} from "@supabase/supabase-js";
import {ArrowLeft,ArrowRight,Eye,EyeOff,MailCheck} from "lucide-react";
import {toast} from "sonner";
import {getClient,setSession} from "./api";
import {AccountContext,AuthPromptContext,sendReset} from "./account";
import {WorkspaceArt} from "./WorkspaceArt";
import {WorkspaceLoading} from "../components/WorkspaceLoading";
import {privacyVersion,termsVersion} from "../shared/policies";
import "./login.css";

type Page="login"|"signup"|"forgot"|"reset"|"sent";
const titles={login:"Welcome back",signup:"Create your account",forgot:"Forgot your password?",reset:"Set a new password",sent:"Check your email"};
const submitText={login:"Sign in",signup:"Create account",forgot:"Send reset link",reset:"Update password"};

function Password({name,label,newPassword=true}:{name:string;label:string;newPassword?:boolean}){
  const [visible,setVisible]=useState(false);
  return <div className="auth-field">
    <label htmlFor={name}>{label}</label>
    <div className="auth-password">
      <input id={name} name={name} type={visible?"text":"password"} minLength={newPassword?8:undefined}
        placeholder={newPassword?"At least 8 characters":"Enter your password"}
        autoComplete={newPassword?"new-password":"current-password"} required/>
      <button type="button" aria-label={(visible?"Hide ":"Show ")+label.toLowerCase()} onClick={()=>setVisible(!visible)}>
        {visible?<EyeOff/>:<Eye/>}
      </button>
    </div>
  </div>;
}

export function CloudLogin({children}:{children:ReactNode}){
  const [user,setUser]=useState<User|null>();
  const [page,setPage]=useState<Page>("login");
  const [email,setEmail]=useState("");
  const [agreed,setAgreed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [initializing,setInitializing]=useState(true);
  const [showAuth,setShowAuth]=useState(false);

  useEffect(()=>{
    let active=true,unsubscribe:()=>void;
    const params=new URLSearchParams(location.hash.slice(1));
    const recovery=params.get("type")==="recovery" && params.has("access_token");
    const callback=recovery||params.has("error")||params.has("access_token");
    getClient().then(async ({auth})=>{
      const result=await auth.initialize();
      if(!active)return;
      if(callback){
        setShowAuth(true);
        history.replaceState(null,"",location.pathname);
        if(result.error || params.has("error"))setError("This email link is invalid or has expired. Please request a new one.");
        else if(recovery)setPage("reset");
      }
      const {data}=auth.onAuthStateChange((event,session)=>{
        if(!active)return;
        setSession(session);
        setUser(session?.user??null);
        if(event==="PASSWORD_RECOVERY")setPage("reset");
        if(event==="SIGNED_OUT"){
          changePage("login");setEmail("");setShowAuth(false);
        }
        setInitializing(false);
      });
      unsubscribe=()=>data.subscription.unsubscribe();
    }).catch(()=>{
      if(active){
        setInitializing(false);
        setError("Cloud sign-in is unavailable. Please reload and try again.");
      }
    });
    return ()=>{active=false;unsubscribe?.();};
  },[]);

  function changePage(next:Page){
    setAgreed(false);
    setError("");setMessage("");setPage(next);
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||page==="sent")return;
    const fields=new FormData(event.currentTarget);
    const name=String(fields.get("name")??"").trim();
    const password=String(fields.get("password")??"");
    const address=email.trim();
    if(page==="signup"&&!name)return setError("Enter your name.");
    if(page==="signup"&&(!agreed||!fields.has("agreement")))return setError("Please agree to both the Terms & Conditions and the Privacy Policy.");
    if((page==="reset"||page==="signup")&&password!==fields.get("confirm"))return setError("Passwords do not match.");
    setBusy(true);setError("");setMessage("");
    try {
      const {auth}=await getClient();
      if(page==="forgot"){
        await sendReset(address);
        setMessage("If an account exists for "+address+", you’ll receive a link to reset your password.");
        setPage("sent");
      }else if(page==="reset"){
        const {error}=await auth.updateUser({password});
        if(error)throw error;
        changePage("login");
        toast.success("Password updated.");
      }else if(page==="signup"){
        const {data,error}=await auth.signUp({email:address,password,options:{
          data:{
            full_name:name,
            signup_consent:{accepted:agreed,terms_version:termsVersion,privacy_policy_version:privacyVersion}
          },emailRedirectTo:location.origin+"/"
        }});
        if(error)throw error;
        if(!data.session){
          setMessage("Check "+address+" for a confirmation link. If you already have an account, sign in instead.");
          setPage("sent");
        }
      }else{
        const {error}=await auth.signInWithPassword({email:address,password});
        if(error)throw error;
      }
    }catch(err){
      const code=(err as {code?:string})?.code;
      if(code==="email_not_confirmed")setError("Confirm your email before signing in.");
      else if(code==="signup_disabled")setError("New accounts are currently disabled.");
      else if(code==="weak_password"||code==="same_password")setError("Choose a stronger password you haven’t used before.");
      else if(code==="over_email_send_rate_limit"||code==="over_request_rate_limit")setError("Too many requests. Wait a few minutes before trying again.");
      else if(page==="login")setError("Couldn’t sign in. Check your email and password.");
      else if(page==="reset")setError("Couldn’t update your password. Try a new reset link.");
      else setError("Couldn’t send the email. Check the address and try again.");
    }finally{setBusy(false);}
  }
  if(initializing)return <WorkspaceLoading />;
  if(page!=="reset" && (user || !showAuth)){
    return <AccountContext.Provider value={user??null} key={user?.id??"guest"}>
      <AuthPromptContext.Provider value={user?null:next=>{changePage(next);setShowAuth(true);}}>
        {children}
      </AuthPromptContext.Provider>
    </AccountContext.Provider>;
  }
  const signup=page==="signup",login=page==="login";
  return <main className="cloud-login">
    <section className="auth-content">
      <div className="auth-brand"><svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="#7150ec"/>
        <path d="m6 22 5-11 3 10 5-13 3 13 4-7" stroke="white" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" fill="none"/>
        <circle cx="25" cy="7" r="2.2" fill="#fada8d"/></svg>SketchSpark</div>
      <form key={page} onSubmit={submit}>
        {!user && <button type="button" className="auth-link" disabled={busy} onClick={()=>{
          if(location.hash.startsWith("#room/"))history.replaceState(null,"",location.pathname);
          changePage("login");setShowAuth(false);
        }}><ArrowLeft size={16}/>Back to dashboard</button>}
          {page==="sent" && <MailCheck size={38} color="var(--brand)"/>}
          <h1>{titles[page]}</h1>
          <p>{login?"Sign in to open your boards and shared rooms.":signup?"Save your diagrams and open them on any device.":page==="forgot"?"Enter your email and we’ll send a reset link.":page==="reset"?"Choose a new password for "+user?.email+".":message}</p>
          {page!=="sent" && <fieldset disabled={busy}>
            {signup && <label>Full name<input name="name" placeholder="Your name" autoComplete="name" maxLength={60} required/></label>}
            {page!=="reset" && <label>Email<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required value={email} onChange={e=>setEmail(e.target.value)}/></label>}
            {page!=="forgot" && <Password name="password" label={page==="reset"?"New password":"Password"} newPassword={!login}/>}
            {(signup||page==="reset") && <Password name="confirm" label="Confirm password"/>}
            {login && <button className="auth-link forgot" type="button" onClick={()=>changePage("forgot")}>Forgot password?</button>}
            {signup && <label className="auth-agreement">
              <input type="checkbox" name="agreement" required checked={agreed}
                onChange={e=>setAgreed(e.target.checked)}/>
              <span>I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a> and the <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span>
            </label>}
            <button className="auth-primary" type="submit" disabled={signup&&!agreed}>{busy?"Please wait…":submitText[page]}<ArrowRight size={18}/></button>
          </fieldset>}
          {(signup||login)?<div className="auth-switch">{login?"New to SketchSpark?":"Already have an account?"} <button type="button" disabled={busy} className="auth-link" onClick={()=>changePage(login?"signup":"login")}>{login?"Create account":"Sign in"}</button></div>
            :<button className="auth-link" disabled={busy} type="button" onClick={()=>changePage("login")}><ArrowLeft size={16}/>{user?"Return to workspace":"Back to sign in"}</button>}
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
    <WorkspaceArt/>
  </main>;
}
