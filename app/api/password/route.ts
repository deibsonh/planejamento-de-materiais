import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isConfiguredAdmin, demo, identify, load, mutate, sameOrigin, UserError } from '@/lib/server';
import { newPasswordInput } from '@/lib/password-input';
import { issueSession, makeCredential } from '@/lib/passwords';

const passwordInput = z.object({password:newPasswordInput});

export async function POST(request:Request) {
  if (demo || !sameOrigin(request)) return NextResponse.json({error:'Operação indisponível'},{status:403});
  const parsed = passwordInput.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) {
    return NextResponse.json({error:parsed.error.issues[0].message},{status:400});
  }
  try {
    const {data,credentials} = await load();
    const profile = await identify(data,credentials,true);
    const previous = profile && !isConfiguredAdmin(profile.email) ? credentials[profile.email] : null;
    if (!profile || !previous?.temporary) {
      return NextResponse.json({error:'Acesse sua conta com a senha temporária'},{status:403});
    }
    const next = await makeCredential(parsed.data.password,false);
    await mutate((_data,actor,current)=>{
      if (actor.email!==profile.email || current[actor.email]?.version!==previous.version) {
        throw new UserError('A sessão mudou — entre novamente');
      }
      current[actor.email] = next;
    },true);
    await issueSession(profile.email,next.version,request);
    return NextResponse.json({ok:true});
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({error:error.message},{status:403});
    return NextResponse.json({error:'Não foi possível alterar a senha — tente novamente'},{status:503});
  }
}
