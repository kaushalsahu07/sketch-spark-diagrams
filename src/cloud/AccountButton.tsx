import {useContext,useState,type FormEvent} from "react";
import {BookOpen,LogOut,Mail,KeyRound} from "lucide-react";
import {DialogTrigger} from "@radix-ui/react-dialog";
import {Dialog,DialogTitle,DialogContent,DialogDescription} from "@/components/ui/dialog";
import {getClient} from "./api";
import {AccountContext,AuthPromptContext,sendReset} from "./account";

export function AccountButton(){
  const user=useContext(AccountContext);
  const prompt=useContext(AuthPromptContext);
  const [open,setOpen]=useState(false);
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  if(!user)return prompt && <button className="project-btn guest-login" onClick={()=>prompt("login")}>Sign in</button>;
  const fullName=typeof user.user_metadata.full_name==="string"?user.user_metadata.full_name.trim():"";
  const label=fullName || user.email?.split("@")[0] || "Account";
  const initials=label.split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
  async function run(action:()=>Promise<string>){
    setBusy(true);setStatus("");setError("");
    try{setStatus(await action());}
    catch{setError("Couldn’t complete that request. Please try again in a moment.");}
    finally{setBusy(false);}
  }
  function save(event:FormEvent){
    event.preventDefault();
    if(!name.trim()||busy)return;
    void run(async()=>{
      const {auth}=await getClient();
      const {error}=await auth.updateUser({data:{full_name:name.trim()}});
      if(error)throw error;
      return "Name saved.";
    });
  }
  return <Dialog open={open} onOpenChange={next=>{
    if(next){setName(fullName);setStatus("");setError("");}
    setOpen(next);
  }}>
    <DialogTrigger type="button" className="account-btn" aria-label="My account" title={label}>
      <span className="account-avatar">{initials}</span><span>{label}</span>
    </DialogTrigger>
    <DialogContent className="transfer account-panel">
      <DialogTitle>My account</DialogTitle>
      <DialogDescription>Manage your profile and sign-in details.</DialogDescription>
      <div className="account-identity"><span className="account-avatar">{initials}</span>
        <div><strong>{label}</strong><p><Mail size={15}/>{user.email}</p></div>
      </div>
      <form onSubmit={save}>
        <label>Full name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={60} placeholder="Your name"/></label>
        <button className="project-btn primary" disabled={busy||!name.trim()||name.trim()===fullName}>Save name</button>
      </form>
      <button className="project-btn" disabled={busy||!user.email} onClick={()=>run(async()=>{
        await sendReset(user.email);
        return "Check your email for a password reset link.";
      })}><KeyRound/>Email password reset link</button>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      <a className="project-btn" href="/guide.html" target="_blank" rel="noopener noreferrer"><BookOpen/>Diagram guide and examples</a>
      <button className="project-btn" disabled={busy} onClick={()=>run(async()=>{
        const {auth}=await getClient();
        const {error}=await auth.signOut({scope:"local"});
        if(error)throw error;
        return "";
      })}><LogOut/>Sign out</button>
      <nav aria-label="Account policies" className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[var(--muted-ink)] underline-offset-4">
        <a className="underline hover:text-[var(--brand)]" href="/terms" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a>
        <a className="underline hover:text-[var(--brand)]" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
      </nav>
    </DialogContent>
  </Dialog>;
}
