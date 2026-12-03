import { randomUUID } from 'node:crypto';
import { allowed, canManageOperation, dateLabel, fmt, formatCode, hasAdministrationAccess, monthLabel, type Data, type InboxNotification, type NotificationAudience, type NotificationProfile, type Profile, type Scope, type StoredNotification } from './model';
import { ForbiddenError, getBootstrapProfile, UserError } from './server';

const pageSize = 20;

function activeRecipients(data:Data) {
  const admin = getBootstrapProfile(data);
  const recipients = data.profiles.filter(profile=>profile.active && profile.role!=='developer' && profile.email!==admin.email);
  if (admin.email && admin.role!=='developer') recipients.push(admin);
  return recipients;
}

export function notificationProfiles(data:Data):NotificationProfile[] {
  return activeRecipients(data).map(({notificationId:id,name,role})=>({id,name,role}))
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}

type Operation = NonNullable<StoredNotification['operation']>;
type OperationTrigger = {scope:Scope} & (
  {trigger:'planningCreated';month:string;days:number} |
  {trigger:'planningLineCreated'|'planningCanceled';date:string} |
  {trigger:'deliveryApproved'|'deliveryRejected';date:string;quantity:number;unit:string;creatorId:string}
);

function operationDestination(profile:Profile,{section,scope}:Operation) {
  if (profile.role==='partner') return section==='Entregas' && allowed(profile,scope) ? 'Entregas' : undefined;
  if (profile.role==='receiving' && section==='Entregas') return 'Recebidos';
  return canManageOperation(profile,section) ? section : undefined;
}

function store(data:Data,title:string,message:string,ids:string[],details:Pick<StoredNotification,'operation'|'request'>) {
  const notification:StoredNotification = {
    id:randomUUID(),title,message,createdAt:new Date().toISOString(),
    recipients:Object.fromEntries(ids.map(id=>[id,null])),...details
  };
  data.notifications.unshift(notification);
  return notification;
}

export function publishOperationalNotification(data:Data,actor:Profile,input:OperationTrigger) {
  const {trigger,scope} = input;
  const delivery = 'creatorId' in input ? input : undefined;
  const section = delivery ? 'Entregas' : 'Programação';
  const month = trigger==='planningCreated' ? input.month : input.date.slice(0,7);
  const operation:Operation = {section,month,scope:{supplier:scope.supplier,material:scope.material}};
  const ids = activeRecipients(data).filter(profile=>profile.notificationId!==actor.notificationId && allowed(profile,scope) &&
    (!delivery || profile.notificationId===delivery.creatorId || (trigger==='deliveryRejected' && hasAdministrationAccess(profile))))
    .map(profile=>profile.notificationId);
  if (!ids.length) return;

  const material = data.materials.find(record=>record.id===scope.material);
  const item = `${material?.name ?? formatCode(scope.material)} · ${scope.supplier}`;
  if (trigger==='planningCreated') {
    const days = `${input.days} ${input.days===1 ? 'dia programado' : 'dias programados'}`;
    store(data,'Nova programação',`${item} · ${days} em ${monthLabel(month)}`,ids,{operation});
    return;
  }
  if (delivery) {
    const title = trigger==='deliveryApproved' ? 'Entrega aprovada' : 'Entrega recusada';
    store(data,title,`${item} · ${fmt(delivery.quantity)} ${delivery.unit} · ${dateLabel(delivery.date)}`,ids,{operation});
    return;
  }
  const title = trigger==='planningCanceled' ? 'Programação cancelada' : 'Nova programação';
  store(data,title,`${item} · ${dateLabel(input.date)}`,ids,{operation});
}

export function publishCustomNotification(data:Data,actor:Profile,title:string,message:string,audience:NotificationAudience,requestId?:string) {
  if (!hasAdministrationAccess(actor)) throw new ForbiddenError('Seu perfil não pode enviar notificações');
  const sender = actor.notificationId;
  const previous = requestId && data.notifications.find(item=>item.request?.id===requestId && item.request.sender===sender)?.request;
  if (previous) return {recipientCount:previous.recipientCount,created:false};

  const recipients = activeRecipients(data);
  let ids:string[];
  if (audience.type==='profiles') {
    ids = [...new Set(audience.ids)];
    const activeIds = new Set(recipients.map(profile=>profile.notificationId));
    if (ids.some(id=>!activeIds.has(id))) throw new UserError('Atualize a lista e tente novamente, pois um dos perfis selecionados está indisponível');
  } else {
    ids = recipients.filter(profile=>audience.type==='all' || audience.roles.includes(profile.role)).map(profile=>profile.notificationId);
  }
  ids = ids.filter(id=>id!==sender);
  if (!ids.length) throw new UserError('Selecione pelo menos um destinatário ativo além do seu perfil');

  const request = requestId ? {sender,id:requestId,recipientCount:ids.length} : undefined;
  const notification = store(data,title,message,ids,{request});
  const detail = `Enviou uma notificação para ${ids.length} ${ids.length===1 ? 'perfil' : 'perfis'}`;
  data.history.unshift({id:notification.id,category:'Notificações',date:notification.createdAt,author:actor.name,email:actor.email,detail});
  return {recipientCount:ids.length,created:true};
}

// Swedish formatting puts the calendar date and 24-hour time in sortable order.
const notificationMinute = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
});
const notificationPeriodLabel = (value:string)=>`${dateLabel(value.slice(0,10))} ${value.slice(11)}`;

export function deleteIssuedNotifications(data:Data,actor:Profile,start:string,end:string) {
  if (!hasAdministrationAccess(actor)) throw new ForbiddenError('Seu perfil não pode excluir notificações emitidas');
  const startMinute = start.replace('T',' ');
  const endMinute = end.replace('T',' ');
  const retained = data.notifications.filter(({createdAt})=>{
    const timestamp = Date.parse(createdAt);
    if (!Number.isFinite(timestamp)) return true;
    const minute = notificationMinute.format(timestamp);
    return minute<startMinute || minute>endMinute;
  });
  const deletedCount = data.notifications.length-retained.length;
  if (deletedCount===0) return 0;
  data.notifications = retained;
  data.history.unshift({id:randomUUID(),category:'Notificações',date:new Date().toISOString(),
    author:actor.name,email:actor.email,
    detail:`Excluiu ${deletedCount} ${deletedCount===1?'notificação emitida':'notificações emitidas'} de ${notificationPeriodLabel(start)} a ${notificationPeriodLabel(end)}`});
  return deletedCount;
}

function personalNotifications(data:Data,profile:Profile) {
  if (profile.role==='developer') return [];
  return data.notifications.filter(notification=>Object.hasOwn(notification.recipients,profile.notificationId) &&
    (!notification.operation || allowed(profile,notification.operation.scope)));
}

export function notificationInbox(data:Data,profile:Profile,requestedPage:number) {
  const recipient = profile.notificationId;
  const items = personalNotifications(data,profile);
  const pageCount = Math.max(1,Math.ceil(items.length/pageSize));
  const page = Math.min(requestedPage,pageCount);
  const offset = (page-1)*pageSize;
  const toInbox = ({id,title,message,createdAt,operation,recipients}:StoredNotification):InboxNotification => ({
    id,title,message,createdAt,read:recipients[recipient]!==null,section:operation?.section,month:operation?.month,
    destination:operation && operationDestination(profile,operation)
  });
  const notifications = items.slice(offset,offset+pageSize).map(toInbox);
  const unreadCount = items.reduce((total,item)=>total+Number(item.recipients[recipient]===null),0);
  return {notifications,unreadCount,page,pageCount,recent:items.slice(0,pageSize).map(toInbox)};
}

type InboxMutation = {action:'readNotifications'|'deleteNotifications'} | {action:'readNotification'|'unreadNotification'|'deleteNotification';id:string};

export function updateNotificationInbox(data:Data,profile:Profile,input:InboxMutation) {
  const id = profile.notificationId;
  const visible = personalNotifications(data,profile);
  const selected = 'id' in input ? visible.filter(item=>item.id===input.id) : visible;
  if ('id' in input && !selected.length) throw new UserError('Notificação indisponível');
  if (input.action==='deleteNotifications' && selected.some(item=>item.recipients[id]===null)) {
    throw new UserError('Marque todas as notificações como lidas antes de excluí-las');
  }
  if (input.action==='deleteNotification' || input.action==='deleteNotifications') {
    for (const item of selected) delete item.recipients[id];
    return selected.length>0;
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
  for (const {operation} of data.notifications) {
    if (operation?.scope[field]===previous) operation.scope[field] = next;
  }
}

export function removeNotificationRecipient(data:Data,{notificationId:id}:Profile) {
  for (const item of data.notifications) {
    delete item.recipients[id];
    if (item.request?.sender===id) delete item.request;
  }
}
