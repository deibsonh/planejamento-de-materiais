import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { hasPassword, makeCredential } from '@/lib/passwords';
import { apply, operationInput, profileActions } from '@/lib/actions';
import { allowed, canManageProfiles, hasAdministrationAccess, hasOperationalAccess, hasPdfAccess, planningInvoices, type Data, type Profile } from '@/lib/model';
import { sameOrigin, demo, ForbiddenError, identify, isBootstrapAdmin, isConfiguredAdmin, load, mutate, UserError } from '@/lib/server';

function visible({bootstrapAccount: _bootstrapAccount,...data}:Data,profile:Profile):Data {
  if (hasAdministrationAccess(profile)) return {...data,profiles:canManageProfiles(profile) ? data.profiles.filter(p=>!isBootstrapAdmin(p.email)) : []};
  if (profile.role==='planning') {
    const totals = new Map<string,number>();
    for (const receipt of data.receipts) {
      for (const {entry,quantity} of receipt.allocations) totals.set(entry,(totals.get(entry) ?? 0)+quantity);
    }
    return {...data,shipments:[],receipts:[],receivedByEntry:Object.fromEntries(totals),planningInvoices:planningInvoices(data.shipments,data.receipts),conversions:[],
      supplierDetails:undefined,history:[],profiles:[],pdfMaterialGroups:undefined,publications:[]};
  }
  if (hasOperationalAccess(profile)) return {...data,supplierDetails:undefined,history:[],profiles:[],pdfMaterialGroups:hasPdfAccess(profile) ? data.pdfMaterialGroups : undefined,
    publications:hasPdfAccess(profile) ? data.publications : []};
  const entries = data.entries.filter(e=>allowed(profile,e));
  const shipments = data.shipments.filter(e=>allowed(profile,e));
  return {...data,entries,shipments,receipts:data.receipts.filter(e=>allowed(profile,e)),
    conversions:data.conversions.filter(e=>allowed(profile,e)),
    suppliers:data.suppliers.filter(s=>profile.scopes.some(p=>p.supplier===s)),
    supplierDetails:undefined,pdfMaterialGroups:undefined,
    materials:data.materials.filter(m=>profile.scopes.some(p=>p.material===m.id)),
    history:[],publications:[],profiles:[]};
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
    const password = needsPassword && hasPassword(input.password) ? input.password : null;
    if (needsPassword && password === null) throw new UserError('Informe a senha temporária');
    const credential = password === null ? null : await makeCredential(password,true);
    const renamedVersion = action==='profile' && key && key!==email ? randomUUID() : null;
    delete input.password;
    await mutate((data,profile,credentials)=>{
      const applied = apply(data,profile,input);
      if (!applied || demo) return;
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
