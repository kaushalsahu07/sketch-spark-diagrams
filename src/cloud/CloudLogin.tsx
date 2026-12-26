import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import {getClient,setSession} from "./api";
import "./login.css";

export function CloudLogin({children}:{children:ReactNode}){
  const [user,setUser]=useState<string|null>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true,unsubscribe:()=>void;
    getClient().then(({auth})=>{
      if(!active)return;
      const {data}=auth.onAuthStateChange((_,session)=>{
        setSession(session);
        setUser(session?.user.id??null);
      });
      unsubscribe=()=>data.subscription.unsubscribe();
    }).catch(()=>{setError("Cloud sign-in is unavailable. Check the deployment settings.");});
    return ()=>{active=false;unsubscribe?.();};
  },[]);
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const {auth}=await getClient();
      const {error}=await auth.signInWithPassword({email:String(fields.get("email")).trim(),password:String(fields.get("password"))});
      if(error)setError("Unable to sign in. Check your account details and connection.");
    }catch{setError("Could not reach the sign-in service. Try again.");}
    finally{setBusy(false);}
  }
  if(user)return <div key={user} style={{display:"contents"}}>{children}</div>;
  return <main className="cloud-login"><form onSubmit={login}>
    <strong>SketchSpark</strong>
    <h1>Sign in to your workspace</h1>
    {user===undefined ? !error && <p>Checking your session…</p> : <>
      <label>Email<input name="email" type="email" autoComplete="username" required/></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
      <button disabled={busy}>{busy?"Signing in…":"Sign in"}</button>
      <p>Use the account provided by your workspace administrator.</p>
    </>}
    {error && <p role="alert">{error}</p>}
  </form></main>;
}
