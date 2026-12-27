import {createContext} from "react";
import type {User} from "@supabase/supabase-js";
import {getClient} from "./api";

export const AccountContext=createContext<User|null>(null);
export const AuthPromptContext=createContext<((page:"login"|"signup")=>void)|null>(null);

export async function sendReset(email:string){
  const {auth}=await getClient();
  const {error}=await auth.resetPasswordForEmail(email,{redirectTo:location.origin+"/"});
  if(error)throw error;
}
