'use client';

import { PaginationButton } from './pagination-button';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { deleteIssuedNotificationsInput, notificationContentInput } from '@/lib/notification-input';
import { clearChangedFieldError, clearFormFieldErrors, highlightFormField } from './form-validation';
import { ArrowRight, Bell, BellRing, CalendarDays, Check, CheckCheck, Mail, PackageCheck, Send, Trash2, Truck, X } from 'lucide-react';
import {
  ACCESS_LEVELS, NOTIFICATION_MESSAGE_LIMIT, NOTIFICATION_TITLE_LIMIT, PROFILE_ROLES,
  type InboxNotification, type NotificationAudience, type NotificationProfile, type Profile
} from '@/lib/model';

type InboxPage = {
  notifications: InboxNotification[];
  unreadCount: number;
  page: number;
  pageCount: number;
  recent: InboxNotification[];
};

export function unreadNotificationLabel(count:number) {
  return `${count} ${count===0 ? 'notificação não lida' : 'notificações não lidas'}`;
}

type InboxAction =
  | {action:'readNotification'|'unreadNotification'|'deleteNotification'; id:string}
  | {action:'readNotifications'|'deleteNotifications'};

type NotificationRequest = InboxAction
  | ReturnType<typeof deleteIssuedNotificationsInput.parse>
  | {action:'sendNotification'; title:string; message:string; audience:NotificationAudience; requestId?:string};

async function notificationRequest<T>(query:string,options:RequestInit={}):Promise<T> {
  const response = await fetch('/api/notifications'+query,{...options,cache:'no-store'});
  const result = await response.json().catch(()=>null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'Não foi possível acessar as notificações');
  return result;
}

function updateNotifications<T>(input:NotificationRequest) {
  return notificationRequest<T>('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
}

function errorMessage(error:unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir a operação';
}

export function useNotificationInbox(email:string|undefined,viewingInbox:boolean) {
  const [selection,setSelection] = useState<{email:string;page:number}|null>(null);
  const page = selection && selection.email===email ? selection.page : 1;
  const [result,setResult] = useState<{email:string;page:number;data:InboxPage}|null>(null);
  const [failure,setFailure] = useState<{email:string;page:number;message:string}|null>(null);
  const refresh = useRef<(()=>Promise<void>)|null>(null);
  const observed = useRef<{email:string;latest:string;ids:Set<string>}|null>(null);
  const [alert,setAlert] = useState<{email:string;items:InboxNotification[]}|null>(null);

  useEffect(()=>{
    if (!email) observed.current = null;
  },[email]);

  useEffect(()=>{
    if (!email) return;
    const account = email;
    let request:AbortController|undefined;
    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const data = await notificationRequest<InboxPage>('?page='+page,{signal:controller.signal});
        if (controller.signal.aborted) return;
        const previous = observed.current;
        const latest = data.recent[0]?.createdAt ?? '';
        if (previous?.email===account) {
          const arrivals = data.recent.filter(item=>!item.read && item.createdAt>=previous.latest && !previous.ids.has(item.id));
          if (arrivals.length) setAlert({email:account,items:arrivals});
        }
        observed.current = {email:account,latest:previous?.email===account && previous.latest>latest ? previous.latest : latest,
          ids:new Set([...(previous?.email===account ? previous.ids : []),...data.recent.map(item=>item.id)])};
        setResult({email:account,page:data.page,data});
        if (data.page!==page) setSelection({email:account,page:data.page});
        setFailure(null);
      } catch (error) {
        if (!controller.signal.aborted) setFailure({email:account,page,message:errorMessage(error)});
      }
    }
    refresh.current = load;
    void load();
    const refreshVisible = () => {if (!document.hidden) void load();};
    const timer = window.setInterval(refreshVisible,30_000);
    document.addEventListener('visibilitychange',refreshVisible);
    window.addEventListener('focus',refreshVisible);
    return ()=>{
      request?.abort();
      refresh.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',refreshVisible);
      window.removeEventListener('focus',refreshVisible);
    };
  },[email,page,viewingInbox]);

  const inbox = result?.email===email ? result : null;
  return {
    data:inbox?.page===page ? inbox.data : undefined,
    unreadCount:inbox?.data.unreadCount ?? 0,
    arrivals:alert?.email===email ? alert?.items : undefined,
    dismissArrivals:()=>setAlert(null),
    error:failure?.email===email && failure?.page===page ? failure?.message : undefined,
    selectPage:(nextPage:number)=>{if (email) setSelection({email,page:nextPage});},
    refresh:useCallback(async()=>{await refresh.current?.();},[])
  };
}

export function NewNotificationToast({items,onDismiss}:{items:InboxNotification[];onDismiss:()=>void}) {
  const [hovered,setHovered] = useState(false);
  const dismiss = useEffectEvent(onDismiss);
  useEffect(()=>{
    if (hovered) return;
    const timer = window.setTimeout(()=>dismiss(),8500);
    return ()=>window.clearTimeout(timer);
  },[items,hovered]);
  return <aside className="notification-arrival" onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)}>
    <span className="notification-arrival-icon"><Bell size={18} aria-hidden="true"/></span>
    <div role="status"><strong>{items.length===1 ? items[0].title : `${items.length} novas notificações`}</strong>
      {items.length===1 && <p>{items[0].message}</p>}
    </div>
    <button type="button" className="icon-button" aria-label="Dispensar aviso" onClick={onDismiss}><X size={17}/></button>
  </aside>;
}

const notificationIcons = {'Programação':CalendarDays,'Entregas':Truck,'Recebidos':PackageCheck};
const sectionActions = {'Programação':'Ver programação','Entregas':'Ver entregas','Recebidos':'Ver recebidos'};
const dateTime = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
const inboxAnnouncements: Record<InboxAction['action'],string> = {
  readNotification:'Notificação marcada como lida',
  unreadNotification:'Notificação marcada como não lida',
  deleteNotification:'Notificação excluída da sua caixa de entrada',
  deleteNotifications:'Todas as notificações foram excluídas da sua caixa de entrada',
  readNotifications:'Todas as notificações foram marcadas como lidas'
};

export function NotificationInbox({data,error,selectPage,refresh,onOpen}:ReturnType<typeof useNotificationInbox> & {
  onOpen:(section:NonNullable<InboxNotification['section']>,month?:string)=>void;
}) {
  const [pending,setPending] = useState(false);
  const [actionError,setActionError] = useState('');
  const [announcement,setAnnouncement] = useState('');
  async function changeInbox(input:InboxAction) {
    if (pending) return;
    setPending(true);
    setActionError('');
    setAnnouncement('');
    try {
      await updateNotifications(input);
      await refresh();
      setAnnouncement(inboxAnnouncements[input.action]);
    } catch (error) {
      setActionError(errorMessage(error));
      await refresh();
    } finally {
      setPending(false);
    }
  }

  return <section className="panel notification-inbox" aria-labelledby="inbox-title">
    <div className="panel-heading">
      <div><h2 id="inbox-title">Notificações recebidas</h2>
        {data && <p>{unreadNotificationLabel(data.unreadCount)}</p>}
      </div>
      {Boolean(data?.unreadCount) && <button className="button" type="button" disabled={pending} onClick={()=>void changeInbox({action:'readNotifications'})}>
        <CheckCheck size={16} aria-hidden="true"/> Marcar todas como lidas
      </button>}
      {data?.unreadCount===0 && data.notifications.length>0 && <button className="button notification-delete" type="button" disabled={pending} onClick={()=>void changeInbox({action:'deleteNotifications'})}>
        <Trash2 size={16} aria-hidden="true"/> Excluir todas mensagens
      </button>}
    </div>
    {actionError && <p className="notification-feedback" role="alert">{actionError}</p>}
    <span className="visually-hidden" role="status">{announcement}</span>
    {error && <div className="panel-body notification-feedback" role="alert">
      <p>{error}</p><button className="button" type="button" onClick={()=>void refresh()}>Tentar novamente</button>
    </div>}
    {!data && !error && <p className="panel-body" role="status">Carregando notificações…</p>}
    {data?.notifications.length===0 && <div className="panel-body notification-empty">
      <p>Nenhuma notificação recebida</p>
    </div>}
    {data && data.notifications.length>0 && <ul className="notification-list">
      {data.notifications.map(item=>{
        const section = item.section;
        const destination = item.destination;
        const Icon = section ? notificationIcons[section] : BellRing;
        const ReadIcon = item.read ? Mail : Check;
        const readLabel = item.read ? 'Marcar como não lida' : 'Marcar como lida';
        return <li key={item.id} className={item.read ? undefined : 'notification-unread'}>
          <span className="notification-symbol"><Icon size={19} aria-hidden="true"/></span>
          <div className="notification-content">
            <header><h3>{item.title}</h3>{!item.read && <span className="notification-new">Não lida</span>}</header>
            <p>{item.message}</p>
            <footer><time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time>
              {destination && <button type="button" className="text-button" onClick={()=>onOpen(destination,item.month)}>
                {sectionActions[destination]} <ArrowRight size={13} aria-hidden="true"/>
              </button>}
            </footer>
          </div>
          <div className="notification-actions">
            <button className="icon-button" type="button" disabled={pending} title={readLabel} aria-label={`${readLabel} a notificação ${item.title}`}
              onClick={()=>void changeInbox({action:item.read ? 'unreadNotification' : 'readNotification',id:item.id})}>
              <ReadIcon size={15} aria-hidden="true"/>
            </button>
            <button className="icon-button notification-delete" type="button" disabled={pending} title="Excluir" aria-label={`Excluir a notificação ${item.title}`}
              onClick={()=>void changeInbox({action:'deleteNotification',id:item.id})}>
              <Trash2 size={15} aria-hidden="true"/>
            </button>
          </div>
        </li>;
      })}
    </ul>}
    {data && data.pageCount>1 && <nav className="catalog-pagination" aria-label="Paginação de notificações">
      <PaginationButton direction="previous" disabled={data.page===1 || pending} onClick={()=>selectPage(data.page-1)}/>
      <span><span className="pagination-page-label">Página </span>{data.page} de {data.pageCount}</span>
      <PaginationButton direction="next" disabled={data.page===data.pageCount || pending} onClick={()=>selectPage(data.page+1)}/>
    </nav>}
  </section>;
}

const audienceOptions = {
  all:'Todos os perfis ativos',
  profiles:'Perfis específicos',
  roles:'Níveis de acesso'
} as const;

export function DeleteIssuedNotifications({onDeleted}:{onDeleted:(count:number)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    clearFormFieldErrors(form);
    const fields = new FormData(form);
    const input = deleteIssuedNotificationsInput.safeParse({action:'deleteIssuedNotifications',start:fields.get('start'),end:fields.get('end')});
    if (!input.success) {
      const issue = input.error.issues[0];
      highlightFormField(form,String(issue.path[0]));
      setError(issue.message);
      return;
    }
    setError('');
    setPending(true);
    try {
      const {deletedCount} = await updateNotifications<{deletedCount:number}>(input.data);
      dialog.current?.close();
      form.reset();
      onDeleted(deletedCount);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return <>
    <button className="button primary full-width-mobile-button" type="button" onClick={()=>{setError('');dialog.current?.showModal();}}>
      <Trash2 size={16} aria-hidden="true"/> Excluir notificações emitidas
    </button>
    <dialog className="dialog" ref={dialog} aria-labelledby="delete-issued-title" aria-describedby="delete-issued-description"
      onCancel={event=>{if (pending) event.preventDefault();}}
      onClick={event=>{if (!pending && event.target===event.currentTarget) event.currentTarget.close();}}>
      <form className="dialog-content" onSubmit={submit} onChange={event=>{clearFormFieldErrors(event.currentTarget);setError('');}}>
        <div className="dialog-head">
          <h2 id="delete-issued-title">Excluir notificações emitidas</h2>
          <button className="icon-button" type="button" aria-label="Fechar" disabled={pending} onClick={()=>dialog.current?.close()}><X size={18} aria-hidden="true"/></button>
        </div>
        <div className="form-content">
          <p id="delete-issued-description">As notificações emitidas no período serão excluídas permanentemente de todas as caixas de entrada. O intervalo inclui os minutos inicial e final no horário de Brasília.</p>
          <label>Data e hora iniciais<input type="datetime-local" name="start" required disabled={pending}/></label>
          <label>Data e hora finais<input type="datetime-local" name="end" required disabled={pending}/></label>
          {error && <p className="notification-feedback" role="alert">{error}</p>}
        </div>
        <div className="dialog-footer">
          <button className="button" type="button" disabled={pending} onClick={()=>dialog.current?.close()}>Cancelar</button>
          <button className="button primary" type="submit" disabled={pending}>{pending?'Excluindo…':'Excluir'}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function NotificationComposer({onSent,onError}:{onSent:(recipientCount:number)=>void;onError:(message:string)=>void}) {
  const [mode,setMode] = useState<NotificationAudience['type']>('all');
  const [profiles,setProfiles] = useState<NotificationProfile[]|null>(null);
  const [selectedProfiles,setSelectedProfiles] = useState<string[]>([]);
  const [profilesError,setProfilesError] = useState('');
  const [profilesAttempt,setProfilesAttempt] = useState(0);
  const [pending,setPending] = useState(false);
  const lastRequest = useRef<{payload:string;id?:string}|null>(null);
  const needsProfiles = mode==='profiles' && profiles===null;

  useEffect(()=>{
    if (!needsProfiles) return;
    const controller = new AbortController();
    setProfilesError('');
    notificationRequest<{profiles:NotificationProfile[]}>('?recipients=1',{signal:controller.signal})
      .then(result=>{
        if (controller.signal.aborted) return;
        setProfiles(result.profiles);
        const eligibleIds = new Set(result.profiles.map(profile=>profile.id));
        setSelectedProfiles(ids=>ids.filter(id=>eligibleIds.has(id)));
      })
      .catch(error=>{if (!controller.signal.aborted) setProfilesError(errorMessage(error));});
    return ()=>controller.abort();
  },[needsProfiles,profilesAttempt]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    clearFormFieldErrors(form);
    const formData = new FormData(form);
    const content = {title:'',message:''};
    for (const field of ['title','message'] as const) {
      const result = notificationContentInput.shape[field].safeParse(formData.get(field));
      if (!result.success) {
        highlightFormField(form,field);
        onError(result.error.issues[0].message);
        return;
      }
      content[field] = result.data;
    }
    const roles = formData.getAll('roles') as Profile['role'][];
    const ids = formData.getAll('profiles') as string[];
    if ((mode==='roles' && !roles.length) || (mode==='profiles' && !ids.length)) {
      highlightFormField(form,mode);
      onError('Selecione pelo menos um destinatário');
      return;
    }
    const audience:NotificationAudience = mode==='all' ? {type:'all'} : mode==='roles' ? {type:'roles',roles} : {type:'profiles',ids};
    const details = {...content,audience};
    const payload = JSON.stringify(details);
    if (lastRequest.current?.payload!==payload) lastRequest.current = {payload,id:globalThis.crypto?.randomUUID?.()};
    setPending(true);
    try {
      const result = await updateNotifications<{recipientCount:number}>({action:'sendNotification',...details,requestId:lastRequest.current.id});
      lastRequest.current = null;
      form.reset();
      setMode('all');
      setSelectedProfiles([]);
      onSent(result.recipientCount);
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <section className="panel notification-compose" aria-labelledby="compose-title">
    <div className="panel-heading"><h2 id="compose-title">Notificação manual</h2></div>
    <form className="form-content" noValidate onSubmit={submit} onChange={clearChangedFieldError}>
      <fieldset className="notification-fields" disabled={pending}>
        <label>Título<input name="title" required maxLength={NOTIFICATION_TITLE_LIMIT}/></label>
        <label>Mensagem<textarea name="message" rows={5} required maxLength={NOTIFICATION_MESSAGE_LIMIT}/></label>
        <fieldset className="notification-recipients">
          <legend>Destinatários</legend>
          <div className="notification-audience">{Object.entries(audienceOptions).map(([value,label])=>
            <label key={value}><input type="radio" name="audience" value={value} checked={mode===value}
              onChange={()=>setMode(value as NotificationAudience['type'])}/>{label}</label>)}</div>
          <div className="notification-recipient-selection">
            {mode==='roles' && <div className="notification-options" role="group" aria-label="Selecionar níveis de acesso">
              {PROFILE_ROLES.map(role=><label key={role}><input name="roles" type="checkbox" value={role}/>{ACCESS_LEVELS[role].label}</label>)}
            </div>}
            {mode==='profiles' && <>
              {profilesError ? <div className="notification-feedback" role="alert">
                <p>{profilesError}</p><button className="button" type="button" onClick={()=>setProfilesAttempt(attempt=>attempt+1)}>Tentar novamente</button>
              </div> : !profiles ? <p className="info" role="status">Carregando perfis…</p> : null}
              {profiles?.length===0 && <p className="info">Nenhum perfil cadastrado ativo disponível</p>}
              {profiles && profiles.length>0 && <div className="notification-options notification-profiles" role="group" aria-label="Selecionar perfis">
                {profiles.map(({id,name,role})=><label key={id}><input name="profiles" type="checkbox" value={id}
                  checked={selectedProfiles.includes(id)} onChange={event=>{
                    const checked = event.currentTarget.checked;
                    setSelectedProfiles(ids=>checked ? [...ids,id] : ids.filter(selected=>selected!==id));
                  }}/>
                  <span>{name}<small>{ACCESS_LEVELS[role].label}</small></span>
                </label>)}
              </div>}
            </>}
            <button className="button primary notification-submit" type="submit" disabled={needsProfiles || mode==='profiles' && !profiles?.length}>
              <Send size={16} aria-hidden="true"/> {pending ? 'Enviando…' : 'Enviar notificação'}
            </button>
          </div>
        </fieldset>
      </fieldset>
    </form>
  </section>;
}
