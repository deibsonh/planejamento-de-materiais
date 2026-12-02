import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { bootstrapNotificationId, demoProfile, type Data, type Profile } from './model';
import { removeExpiredNotifications } from './notification-retention';
import { demoData } from './seed';
import { adminEmail, readSession, type Credentials } from './passwords';

export const demo = process.env.VERCEL !== '1' && (process.env.DEMO_MODE === 'true' ||
  (process.env.NODE_ENV === 'development' && !process.env.SUPABASE_URL));
export function sameOrigin(request:Request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (process.env.SITE_URL && !demo) {
      if (url.origin === new URL(process.env.SITE_URL).origin) return true;
      if (process.env.VERCEL === '1' || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return false;
    }
    return url.host === request.headers.get('host');
  } catch { return false; }
}
export function isConfiguredAdmin(email:string) {
  const normalized = email.trim().toLowerCase();
  return Boolean(normalized) && normalized === adminEmail();
}
export function isBootstrapAdmin(email:string) {
  return demo ? email.trim().toLowerCase() === demoProfile.email : isConfiguredAdmin(email);
}
export function getBootstrapProfile(data:Data):Profile {
  if (demo) return {...demoProfile,...data.bootstrapAccount};
  return {email:adminEmail(),name:'Administrador',...data.bootstrapAccount,role:'admin',scopes:[],active:true,notificationId:bootstrapNotificationId};
}
export class UserError extends Error {}
export class ForbiddenError extends UserError {}

export async function identify(data:Data,credentials:Credentials,allowTemporary=false):Promise<Profile|null> {
  if (demo) {
    const selected = (await cookies()).get('planning-demo-profile')?.value;
    if (!selected || isBootstrapAdmin(selected)) return getBootstrapProfile(data);
    const profile = data.profiles.find(p=>p.email===selected);
    if (!profile) return getBootstrapProfile(data);
    return profile.active ? profile : null;
  }
  const email = await readSession(credentials);
  if (!email) return null;
  if (isConfiguredAdmin(email)) return getBootstrapProfile(data);
  if (credentials[email]?.temporary && !allowTemporary) return null;
  return data.profiles.find(p=>p.email===email && p.active) ?? null;
}
function db() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEYS) throw new Error('Configure o Supabase para executar o site');
  return createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SECRET_KEYS,{auth:{persistSession:false,autoRefreshToken:false}});
}
const demoFile = '.data/planejamento-v2.json';
type WorkspacePayload = Data & {notificationRules?:unknown};
async function loadDemo():Promise<Data> {
  try {
    const {notificationRules: _legacyRules,...workspace} = JSON.parse(await readFile(demoFile,'utf8')) as WorkspacePayload;
    return workspace;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return demoData();
  }
}
export async function load():Promise<{data:Data; credentials:Credentials; version:number}> {
  if (demo) return {data:await loadDemo(),credentials:{},version:0};
  const {data,error} = await db().from('planning_workspace').select('payload,version').eq('id',1).single();
  if (error) throw error;
  const {credentials,notificationRules: _legacyRules,...workspace} = data.payload as WorkspacePayload & {credentials:Credentials};
  return {data:workspace,credentials,version:data.version};
}
export async function countLoginAttempt(email:string) {
  const {data,error} = await db().rpc('planning_allow_login',{account:email});
  if (error) throw error;
  return data === true;
}

type Mutation = (data:Data,profile:Profile,credentials:Credentials) => void | false;
let pending = Promise.resolve();
export async function mutate(fn:Mutation,allowTemporary=false) {
  async function execute() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const {data,version,credentials} = await load();
      const profile = await identify(data,credentials,allowTemporary);
      if (!profile) throw new UserError('Acesse sua conta para continuar');
      const expiredNotificationsRemoved = removeExpiredNotifications(data);
      if (fn(data,profile,credentials)===false && !expiredNotificationsRemoved) return;
      if (demo) {
        await mkdir('.data',{recursive:true});
        await writeFile(demoFile+'.tmp',JSON.stringify(data),{mode:0o600});
        await rename(demoFile+'.tmp',demoFile);
        return;
      }
      const {data: rows,error} = await db().from('planning_workspace').update({payload:{...data,credentials},version:version+1})
        .eq('id',1).eq('version',version).select('id');
      if (error) throw error;
      if (rows.length) return;
    }
    throw new UserError('Houve uma atualização simultânea — tente novamente');
  }
  if (!demo) return execute();
  const result = pending.then(execute);
  pending = result.catch(() => {});
  return result;
}
