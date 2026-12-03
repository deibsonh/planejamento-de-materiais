import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasAdministrationAccess, PROFILE_ROLES } from '@/lib/model';
import { deleteIssuedNotificationsInput, notificationContentInput } from '@/lib/notification-input';
import { deleteIssuedNotifications, notificationInbox, notificationProfiles, publishCustomNotification, updateNotificationInbox } from '@/lib/notifications';
import { ForbiddenError, identify, load, mutate, sameOrigin, UserError } from '@/lib/server';

const audienceInput = z.discriminatedUnion('type',[
  z.object({type:z.literal('all')}),
  z.object({type:z.literal('roles'),roles:z.array(z.enum(PROFILE_ROLES)).min(1)}),
  z.object({type:z.literal('profiles'),ids:z.array(z.string().min(1).max(64)).min(1)})
]);
const notificationInput = z.discriminatedUnion('action',[
  z.object({action:z.literal('readNotification'),id:z.uuid()}),
  z.object({action:z.literal('readNotifications')}),
  z.object({action:z.literal('unreadNotification'),id:z.uuid()}),
  z.object({action:z.literal('deleteNotification'),id:z.uuid()}),
  z.object({action:z.literal('deleteNotifications')}),
  deleteIssuedNotificationsInput,
  notificationContentInput.extend({action:z.literal('sendNotification'),audience:audienceInput,
    requestId:z.string().trim().min(1).max(100).optional()})
]);
const headers = {'Cache-Control':'no-store'};

export async function GET(request:Request) {
  try {
    const {data,credentials} = await load();
    const profile = await identify(data,credentials);
    if (!profile) throw new ForbiddenError('Acesse sua conta para continuar');
    const params = new URL(request.url).searchParams;
    if (params.get('recipients')==='1') {
      if (!hasAdministrationAccess(profile)) throw new ForbiddenError('Seu perfil não pode enviar notificações');
      return NextResponse.json({profiles:notificationProfiles(data)},{headers});
    }
    const requestedPage = Number(params.get('page'));
    const page = Number.isSafeInteger(requestedPage) && requestedPage>0 ? requestedPage : 1;
    return NextResponse.json(notificationInbox(data,profile,page),{headers});
  } catch (error) {
    if (error instanceof ForbiddenError) return NextResponse.json({error:error.message},{status:403,headers});
    console.error(error);
    return NextResponse.json({error:'Não foi possível carregar as notificações'},{status:503,headers});
  }
}

export async function POST(request:Request) {
  if (!sameOrigin(request)) return NextResponse.json({error:'O endereço de acesso não está autorizado'},{status:403,headers});
  const body = await request.json().catch(()=>null);
  const parsed = notificationInput.safeParse(body);
  if (!parsed.success) {
    let error = 'Operação de notificação inválida';
    if (body?.action==='sendNotification') error = 'Confira o título, a mensagem e os destinatários da notificação';
    if (body?.action==='deleteIssuedNotifications') error = parsed.error.issues[0].message;
    return NextResponse.json({error},{status:400,headers});
  }
  const input = parsed.data;
  try {
    if (input.action==='sendNotification') {
      let recipientCount = 0;
      await mutate((data,profile)=>{
        const result = publishCustomNotification(data,profile,input.title,input.message,input.audience,input.requestId);
        recipientCount = result.recipientCount;
        if (!result.created) return false;
      });
      return NextResponse.json({ok:true,recipientCount},{headers});
    }
    if (input.action==='deleteIssuedNotifications') {
      let deletedCount = 0;
      await mutate((data,profile)=>{
        deletedCount = deleteIssuedNotifications(data,profile,input.start,input.end);
        if (deletedCount===0) return false;
      });
      return NextResponse.json({ok:true,deletedCount},{headers});
    }
    await mutate((data,profile)=>{
      if (!updateNotificationInbox(data,profile,input)) return false;
    });
    return NextResponse.json({ok:true},{headers});
  } catch (error) {
    if (!(error instanceof UserError)) console.error(error);
    const status = error instanceof ForbiddenError ? 403 : error instanceof UserError ? 400 : 500;
    return NextResponse.json({error:error instanceof UserError ? error.message : 'Não foi possível salvar a notificação'},{status,headers});
  }
}
