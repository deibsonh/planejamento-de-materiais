import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { newPasswordInput } from '@/lib/password-input';
import { accountInput } from '@/lib/account-input';
import { bootstrapNotificationId } from '@/lib/model';
import { hasPassword, issueSession, loginCredential, makeCredential, verifyPassword } from '@/lib/passwords';
import { countLoginAttempt, demo, ForbiddenError, identify, isBootstrapAdmin, load, mutate, sameOrigin, UserError } from '@/lib/server';

const lockedAccountMessage = 'Operação indisponível';

export async function POST(request:Request) {
  if (!sameOrigin(request)) return NextResponse.json({error:'Operação indisponível'},{status:403});
  const parsed = accountInput.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) {
    return NextResponse.json({error:'Informe um nome e um e-mail válidos'},{status:400});
  }
  const input = parsed.data;
  const {name,email} = input;
  try {
    const {data,credentials} = await load();
    const profile = await identify(data,credentials);
    if (!profile) return NextResponse.json({error:'Acesse sua conta para continuar'},{status:403});
    if (profile.role==='developer') throw new ForbiddenError(lockedAccountMessage);
    const bootstrap = demo && profile.notificationId===bootstrapNotificationId;
    const credentialEmail = profile.email;
    const previous = loginCredential(credentialEmail,credentials);
    let next = previous;
    if (!demo) {
      if (!hasPassword(input.currentPassword)) throw new UserError('Informe a senha atual');
      if (!await countLoginAttempt(credentialEmail)) return NextResponse.json({error:'Aguarde alguns minutos antes de tentar novamente'},{status:429});
      const valid = previous && await verifyPassword(input.currentPassword,previous.hash);
      if (!valid) throw new UserError('Senha atual incorreta');
      if (hasPassword(input.password) && input.password!==input.confirmation) throw new UserError('As senhas não coincidem');
      if (hasPassword(input.password)) {
        const password = newPasswordInput.safeParse(input.password);
        if (!password.success) throw new UserError(password.error.issues[0].message);
        next = await makeCredential(password.data,false);
      } else if (previous && email!==profile.email) {
        next = {...previous,version:randomUUID()};
      }
    }
    await mutate((workspace,actor,current)=>{
      if (actor.role==='developer') throw new ForbiddenError(lockedAccountMessage);
      if (actor.email!==profile.email || (!demo && loginCredential(credentialEmail,current)?.version!==previous?.version)) {
        throw new UserError('A sessão mudou — entre novamente');
      }
      if ((!bootstrap && (isBootstrapAdmin(email) || workspace.bootstrapAccount?.email===email)) ||
          workspace.profiles.some(p=>p.email===email && (bootstrap || p.email!==actor.email))) {
        throw new UserError('Já existe um perfil com esse e-mail');
      }
      if (bootstrap) {
        workspace.bootstrapAccount = {name,email};
      } else {
        const target = workspace.profiles.find(p=>p.email===actor.email);
        if (!target) throw new UserError('Perfil indisponível');
        Object.assign(target,{name,email});
      }
      if (!demo && next && next!==previous) {
        delete current[credentialEmail];
        current[email] = next;
      }
      workspace.history.unshift({id:randomUUID(),category:'Perfis de acesso',date:new Date().toISOString(),
        author:name,email,detail:'Atualizou os dados da própria conta'});
    });
    if (demo) (await cookies()).set('planning-demo-profile',bootstrap ? '' : email,{httpOnly:true,sameSite:'lax',path:'/'});
    else if (next && next!==previous) await issueSession(email,next.version,request);
    return NextResponse.json({ok:true});
  } catch (error) {
    return NextResponse.json({error:error instanceof UserError ? error.message : 'Não foi possível atualizar a conta'},
      {status:error instanceof ForbiddenError ? 403 : error instanceof UserError ? 400 : 503});
  }
}
