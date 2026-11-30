import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { countLoginAttempt, sameOrigin, demo, isConfiguredAdmin, load } from '@/lib/server';
import { adminEmail, hasPassword, issueSession, loginCredential, sessionVersion, verifyAdmin, verifyPassword } from '@/lib/passwords';
import { isProfileActive } from '@/lib/model';

const loginInput = z.object({email:z.string().trim().toLowerCase().default(''),password:z.string().optional()});

export async function POST(request:Request) {
  if (!sameOrigin(request)) return NextResponse.json({error:'O endereço de acesso não está autorizado'},{status:403});
  const invalid = () => NextResponse.json({error:'E-mail ou senha inválidos'},{status:401});
  const parsed = loginInput.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return invalid();
  const {email,password} = parsed.data;
  try {
    const {data,credentials} = await load();
    const hasActiveProfile = data.profiles.some(p=>p.email===email && isProfileActive(p));
    if (demo) {
      if (email && !hasActiveProfile) return NextResponse.json({error:'Selecione um perfil ativo'},{status:400});
      (await cookies()).set('planning-demo-profile',email,{httpOnly:true,sameSite:'lax',path:'/'});
      return NextResponse.json({ok:true});
    }
    if (!email || !hasPassword(password)) return invalid();
    const admin = data.bootstrapAccount ? email===data.bootstrapAccount.email : isConfiguredAdmin(email);
    const sessionEmail = admin ? adminEmail() : email;
    if (!admin && isConfiguredAdmin(email)) return invalid();
    const hasBootstrapAccount = Boolean(data.bootstrapAccount);
    const version = sessionVersion(sessionEmail,credentials,hasBootstrapAccount);
    if (!version || (!admin && !hasActiveProfile)) return invalid();
    if (!await countLoginAttempt(sessionEmail)) {
      return NextResponse.json({error:'Muitas tentativas — aguarde alguns minutos e tente novamente'},{status:429});
    }
    const credential = loginCredential(sessionEmail,credentials,hasBootstrapAccount);
    const valid = credential ? await verifyPassword(password,credential.hash) : admin && verifyAdmin(password);
    if (!valid) return invalid();
    await issueSession(sessionEmail,version,request);
    return NextResponse.json({ok:true});
  } catch {
    return NextResponse.json({error:'Não foi possível iniciar a sessão — tente novamente'},{status:503});
  }
}
