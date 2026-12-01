import { createHash, randomUUID } from 'node:crypto';
import { allowed, canManageOperation, demoProfile, hasAdministrationAccess, type Data, type InboxNotification, type NotificationAudience, type NotificationProfile, type Profile, type Scope, type StoredNotification } from './model';
import { notificationCutoff, notificationIsExpired } from './notification-retention';
import { adminEmail } from './passwords';
import { demo, ForbiddenError, isBootstrapAdmin, UserError } from './server';

const bootstrapId = 'bootstrap';
const pageSize = 20;

export function notificationProfileId({email,notificationId}:Profile) {
  return notificationId ?? createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

function recipientId(data:Data,profile:Profile) {
  return isBootstrapAdmin(profile.email) || profile.email===data.bootstrapAccount?.email
    ? bootstrapId : notificationProfileId(profile);
}

function activeRecipients(data:Data) {
  const recipients = data.profiles.filter(profile=>profile.active).map(profile=>({id:recipientId(data,profile),profile}))
    .filter(({id})=>id!==bootstrapId);
  const email = demo ? demoProfile.email : adminEmail();
  if (email) recipients.push({id:bootstrapId,profile:{email,name:'Administrador',...data.bootstrapAccount,role:'admin',scopes:[],active:true}});
  return recipients;
}

export function notificationProfiles(data:Data):NotificationProfile[] {
  return activeRecipients(data).map(({id,profile:{name,role}})=>({id,name,role}))
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}

type Operation = NonNullable<StoredNotification['operation']>;
function operationDestination(profile:Profile,{section,scope}:Operation) {
  if (profile.role==='partner') return section!=='Programação' && allowed(profile,scope) ? 'Entregas' : undefined;
  if (profile.role==='receiving' && section==='Entregas') return 'Recebidos';
  if (profile.role==='delivery' && section==='Recebidos') return 'Entregas';
  return canManageOperation(profile,section) ? section : undefined;
}

function store(data:Data,title:string,message:string,ids:string[],details:Pick<StoredNotification,'operation'|'request'>) {
  const notification:StoredNotification = {
    id:randomUUID(),title,message,createdAt:new Date().toISOString(),
    recipients:Object.fromEntries(ids.map(id=>[id,null])),...details
  };
  (data.notifications ??= []).unshift(notification);
  return notification;
}

export function publishOperationalNotification(data:Data,actor:Profile,{title,message,section,month,scope}:Operation & {title:string;message:string}) {
  const operation = {section,month,scope:{supplier:scope.supplier,material:scope.material}};
  const ids = activeRecipients(data).filter(({profile})=>operationDestination(profile,operation)).map(({id})=>id);
  const actorId = recipientId(data,actor);
  if (operationDestination(actor,operation) && !ids.includes(actorId)) ids.push(actorId);
  if (ids.length) store(data,title,message,ids,{operation});
}

export function publishCustomNotification(data:Data,actor:Profile,title:string,message:string,audience:NotificationAudience,requestId?:string) {
  if (!hasAdministrationAccess(actor)) throw new ForbiddenError('Seu perfil não pode enviar notificações');
  const sender = recipientId(data,actor);
  const previous = requestId && data.notifications?.find(item=>item.request?.id===requestId && item.request.sender===sender);
  if (previous) return {recipientCount:previous.request?.recipientCount ?? Object.keys(previous.recipients).length,created:false};

  const recipients = activeRecipients(data);
  let ids:string[];
  if (audience.type==='profiles') {
    ids = [...new Set(audience.ids)];
    const activeIds = new Set(recipients.map(({id})=>id));
    if (ids.some(id=>!activeIds.has(id))) throw new UserError('Um dos perfis selecionados está indisponível. Atualize a lista e tente novamente.');
  } else {
    ids = recipients.filter(({profile})=>audience.type==='all' || audience.roles.includes(profile.role)).map(({id})=>id);
  }
  if (!ids.length) throw new UserError('Nenhum perfil ativo foi encontrado para os destinatários selecionados');

  const request = requestId ? {sender,id:requestId,recipientCount:ids.length} : undefined;
  const notification = store(data,title,message,ids,{request});
  const detail = `Enviou uma notificação para ${ids.length} ${ids.length===1 ? 'perfil' : 'perfis'}`;
  data.history.unshift({id:notification.id,category:'Notificações',date:notification.createdAt,author:actor.name,email:actor.email,detail});
  return {recipientCount:ids.length,created:true};
}

function personalNotifications(data:Data,profile:Profile,id:string) {
  const cutoff = notificationCutoff();
  return (data.notifications ?? []).filter(notification=>Object.hasOwn(notification.recipients,id) &&
    !notificationIsExpired(notification,cutoff) &&
    (!notification.operation || operationDestination(profile,notification.operation)));
}

export function notificationInbox(data:Data,profile:Profile,requestedPage:number) {
  const recipient = recipientId(data,profile);
  const items = personalNotifications(data,profile,recipient);
  const pageCount = Math.max(1,Math.ceil(items.length/pageSize));
  const page = Math.min(requestedPage,pageCount);
  const offset = (page-1)*pageSize;
  const notifications:InboxNotification[] = items.slice(offset,offset+pageSize).map(({id,title,message,createdAt,operation,recipients})=>({
    id,title,message,createdAt,read:recipients[recipient]!==null,section:operation?.section,month:operation?.month,
    destination:operation && operationDestination(profile,operation)
  }));
  const unreadCount = items.reduce((total,item)=>total+Number(item.recipients[recipient]===null),0);
  return {notifications,unreadCount,page,pageCount};
}

type InboxMutation = {action:'readNotifications'} | {action:'readNotification'|'unreadNotification'|'deleteNotification';id:string};

export function updateNotificationInbox(data:Data,profile:Profile,input:InboxMutation) {
  const id = recipientId(data,profile);
  const visible = personalNotifications(data,profile,id);
  const selected = input.action==='readNotifications' ? visible : visible.filter(item=>item.id===input.id);
  if (input.action!=='readNotifications' && !selected.length) throw new UserError('Notificação indisponível');
  if (input.action==='deleteNotification') {
    const item = selected[0];
    if (item.request && item.request.recipientCount===undefined) {
      item.request.recipientCount = Object.keys(item.recipients).length;
    }
    delete item.recipients[id];
    return true;
  }

  const read = input.action!=='unreadNotification';
  const readAt = read ? new Date().toISOString() : null;
  let changed = false;
  for (const item of selected) {
    if ((item.recipients[id]!==null) === read) continue;
    item.recipients[id] = readAt;
    changed = true;
  }
  return changed;
}

export function renameNotificationScope(data:Data,field:keyof Scope,previous:string,next:string) {
  for (const {operation} of data.notifications ?? []) {
    if (operation?.scope[field]===previous) operation.scope[field] = next;
  }
}

export function removeNotificationRecipient(data:Data,profile:Profile) {
  const id = notificationProfileId(profile);
  for (const item of data.notifications ?? []) {
    delete item.recipients[id];
    if (item.request?.sender===id) delete item.request;
  }
}
