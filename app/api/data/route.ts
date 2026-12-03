import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { temporaryPasswordInput } from '@/lib/password-input';
import { makeCredential } from '@/lib/passwords';
import { apply, operationInput, profileActions } from '@/lib/actions';
import { canManageProfiles, canManageReportGroups, hasAdministrationAccess, hasOperationalAccess, scopePlanningData, type Data, type PlanningData, type Profile } from '@/lib/model';
import { sameOrigin, demo, ForbiddenError, identify, isBootstrapAdmin, isConfiguredAdmin, load, mutate, UserError } from '@/lib/server';

function visible({bootstrapAccount: _bootstrapAccount,notifications: _notifications,...data}:Data,profile:Profile):PlanningData {
  if (canManageProfiles(profile)) return {...data,profiles:data.profiles.filter(p=>!isBootstrapAdmin(p.email) && p.role!=='developer')};
  const restricted = {...data,history:[],profiles:[],
    supplierDetails:hasAdministrationAccess(profile) ? data.supplierDetails : {},
    pdfMaterialGroups:canManageReportGroups(profile) ? data.pdfMaterialGroups : []};
  if (hasOperationalAccess(profile)) return restricted;
  const scoped = scopePlanningData(restricted,profile);
  return {...scoped,
    shipments:scoped.shipments.map(({separateForZeroing: _separateForZeroing,...shipment})=>shipment)};
}
export async function GET() {
  try {
    const {data,credentials} = await load();
    const profile = await identify(data,credentials,true);
    const mustChangePassword = !demo && Boolean(profile && !isConfiguredAdmin(profile.email) && credentials[profile.email]?.temporary);
    return NextResponse.json({demo,profile,mustChangePassword,canManageProfiles:canManageProfiles(profile),
      data:profile && !mustChangePassword ? visible(data,profile) : null},{headers:{'Cache-Control':'no-store'}});
  } catch (error) {
    console.error(error);
    return NextResponse.json({error:'O ambiente precisa estar configurado para carregar os dados'},{status:503});
  }
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({error:'O endereço de acesso não está autorizado'},{status:403});
  try {
    const parsed = operationInput.safeParse(await request.json().catch(()=>null));
    if (!parsed.success) throw new UserError('Operação inválida');
    const input = parsed.data;
    const action = input.action;
    const key = input.id?.toLowerCase() ?? '';
    const email = input.email?.toLowerCase() ?? '';
    if (!demo && profileActions.has(action)) {
      const {data,credentials} = await load();
      const actor = await identify(data,credentials);
      if (!canManageProfiles(actor)) throw new ForbiddenError('Seu perfil não pode gerenciar perfis de acesso');
    }
    const needsPassword = !demo && (action==='resetPassword' || (action==='profile' && !key));
    const password = needsPassword ? temporaryPasswordInput.safeParse(input.password) : null;
    if (password && !password.success) throw new UserError(password.error.issues[0].message);
    const credential = password ? await makeCredential(password.data,true) : null;
    const renamedVersion = action==='profile' && key && key!==email ? randomUUID() : null;
    delete input.password;
    await mutate((data,profile,credentials)=>{
      const applied = apply(data,profile,input);
      if (!applied) return false;
      if (demo) return;
      if (action==='profile') {
        if (renamedVersion && Object.hasOwn(credentials,key)) {
          credentials[email] = {...credentials[key],version:renamedVersion};
          delete credentials[key];
        }
        if (credential) credentials[email] = credential;
      }
      if (action==='resetPassword' && credential) credentials[key] = credential;
      if (action==='setProfileActive' && input.active===false && Object.hasOwn(credentials,key)) {
        credentials[key] = {...credentials[key],version:randomUUID()};
      }
      if (action==='revoke') delete credentials[email];
    });
    return NextResponse.json({ok:true});
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error);
    const status = error instanceof ForbiddenError ? 403 : error instanceof UserError ? 400 : 500;
    return NextResponse.json({error:error instanceof UserError ? error.message : 'Não foi possível salvar o registro'},{status});
  }
}
