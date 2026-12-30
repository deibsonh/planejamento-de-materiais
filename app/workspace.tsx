'use client';

import { PaginationButton } from './pagination-button';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { PasswordField } from './password-field';
import { clearChangedFieldError, clearFormFieldErrors, highlightFormField } from './form-validation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Bell, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CircleDot, Clock3, Container, Ellipsis, FileText, Flame, FlaskConical, Fuel, Gem, Grid3x3, Grip, History, Hourglass, Info, ListFilter, Tags, KeyRound, LayoutDashboard, LogOut, Menu, Mountain, Package, PackageCheck, Plus, Search, Settings2, Shapes, SprayCan, Trash2, TriangleAlert, TreePine, Truck, UserRound, Users, X, type LucideIcon } from 'lucide-react';
import { ACCESS_LEVELS, PROFILE_ROLES, allowed, canManageOperation, canManageProfiles, canManageReportGroups, currentMonth, currentPlanningDay, dateLabel, dateTimeLabel, fmt, formatCode, getOrderType, getPdfMaterials, getSupplierDetails, hasAdministrationAccess, hasPlanningLinks, monthLabel, orderTypes, pendingDeliveryQuantities, planningBalance, planningInvoices, planningStatus, productionDayLabels, received, type PlanningData, type MaterialType, type OrderType, type Profile } from '@/lib/model';
import { REPORTS, type ReportType } from '@/lib/reports';
import { demoMonth } from '@/lib/seed';
import { changePasswordFormInput, loginFormInput } from '@/lib/form-input';
import { OperationForm, type Operation } from './workspace-forms';
import { DeleteIssuedNotifications, NewNotificationToast, NotificationComposer, NotificationInbox, unreadNotificationLabel, useNotificationInbox } from './workspace-notifications';
import { catalogPages, catalogPath, getCatalogPage, getWorkspaceTab, overviewPath, workspacePath, workspaceTabLabel, type Tab } from './workspace-routes';

const toastIcons = {info:Info,success:CircleCheck,warning:TriangleAlert,error:CircleAlert,default:Bell} as const;
type ToastMessage = {type:keyof typeof toastIcons;title:string;description:string};
function Toast({message,onDismiss}:{message:ToastMessage;onDismiss:()=>void}) {
  const Icon = toastIcons[message.type];
  const [hovered,setHovered] = useState(false);
  const dismiss = useEffectEvent(onDismiss);
  useEffect(()=>{
    if (hovered) return;
    const timer = window.setTimeout(()=>dismiss(),message.type==='error'||message.type==='warning'?7000:5500);
    return ()=>window.clearTimeout(timer);
  },[message,hovered]);
  return <div className={`toast toast-${message.type}`} role={message.type==='error'?'alert':'status'}
    onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)}>
    <span className="toast-symbol"><Icon size={20} aria-hidden="true"/></span>
    <div className="toast-content"><strong>{message.title}</strong><p>{message.description}</p></div>
    <button type="button" className="icon-button" aria-label="Dispensar notificação" onClick={onDismiss}><X size={17} aria-hidden="true"/></button>
  </div>;
}

type State = {demo:boolean; profile:Profile|null; data:PlanningData|null; mustChangePassword:boolean; canManageProfiles:boolean};
const planningMenu = [
  {label:'Dashboard',icon:LayoutDashboard},{label:'Programação',icon:CalendarDays},{label:'Entregas',icon:Truck},
  {label:'Recebidos',icon:PackageCheck},{label:'Relatórios',icon:FileText}
] as const;
const administrationMenu: {section:Tab;label?:string;icon:LucideIcon}[] = [
  {section:'Cadastros',icon:Settings2},{section:'Notificações',icon:Bell},
  {section:'Perfis',icon:Users},{section:'Histórico',icon:History}
];
type AccessProfile = Pick<Profile,'role'>;
function canViewTab(tab:Tab,{profile,canManageProfiles}:{profile:AccessProfile|null;canManageProfiles:boolean}) {
  if (!profile) return false;
  if (tab==='Perfis' || tab==='Histórico') return canManageProfiles;
  if (tab==='Cadastros' || tab==='Notificações') return hasAdministrationAccess(profile);
  if (tab==='Caixa de entrada') return profile.role!=='developer';
  return true;
}
type AccessCell = boolean | 'Operar' | 'Consultar' | 'Parcial';
function operationAccess(profile:AccessProfile,tab:'Programação'|'Entregas'|'Recebidos'):AccessCell {
  if (profile.role==='partner' && tab==='Entregas') return 'Parcial';
  if (canManageOperation(profile,tab)) return 'Operar';
  return canViewTab(tab,{profile,canManageProfiles:canManageProfiles(profile)}) && 'Consultar';
}
const accessComparison: {label:string;access:(profile:AccessProfile)=>AccessCell}[] = [
  ...([...planningMenu.map(({label})=>label),...administrationMenu.map(({section})=>section)]).map(tab=>({
    label:`Acessa a página ${workspaceTabLabel(tab)}`,
    access:(profile:AccessProfile)=>canViewTab(tab,{profile,canManageProfiles:canManageProfiles(profile)})
  })),
  {label:'Acessa a caixa de entrada',access:profile=>canViewTab('Caixa de entrada',{profile,canManageProfiles:canManageProfiles(profile)})},
  {label:'Programações',access:profile=>operationAccess(profile,'Programação')},
  {label:'Entregas',access:profile=>operationAccess(profile,'Entregas')},
  {label:'Recebidos',access:profile=>operationAccess(profile,'Recebidos')},
  {label:'Excluir programações',access:canManageProfiles},
  {label:'Exportar relatório de zeramento',access:profile=>canManageOperation(profile,'Recebidos')},
  {label:'Gerenciar grupos de materiais',access:canManageReportGroups}
];
function AccessLevelComparison() {
  return <section className="panel profile-levels" aria-labelledby="profile-levels-title">
    <div className="panel-heading"><div>
      <h2 id="profile-levels-title">Níveis de acesso</h2>
      <p>Compare as permissões por nível</p>
    </div></div>
    <div className="table-scroll access-comparison-scroll" role="region" aria-labelledby="profile-levels-title" tabIndex={0}>
      <table className="access-comparison" aria-labelledby="profile-levels-title">
        <thead><tr>
          <th scope="col"><strong>Permissões</strong></th>
          {PROFILE_ROLES.map(role=>{
            const [level,name] = ACCESS_LEVELS[role].label.split(' - ');
            return <th scope="col" key={role} data-access-role={role} aria-label={ACCESS_LEVELS[role].label} title={name}>
              <small>{level}</small><strong>{name}</strong>
            </th>;
          })}
        </tr></thead>
        <tbody>{accessComparison.map(({label,access})=><tr key={label}>
          <th scope="row">{label}</th>
          {PROFILE_ROLES.map(role=>{
            const value = access({role});
            return <td key={role} data-access-role={role}>
              {value===false ? <><span aria-hidden="true">—</span><span className="visually-hidden">Sem acesso</span></>
              : <span className="access-granted">{value===true ? 'Sim' : value}</span>}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
const panelDescriptions: Partial<Record<Tab,string>> = {
  'Dashboard':'Acompanhe a programação e o andamento das entregas de materiais',
  'Programação':'Planeje as entregas do mês e acompanhe o saldo de cada linha',
  'Entregas':'Acompanhe as entregas registradas por fornecedores e transportadoras',
  'Recebidos':'Consulte as entradas de materiais e as baixas realizadas na programação',
  'Relatórios':'Consulte e exporte os dados do mês selecionado',
  'Cadastros':'Gerencie materiais, fornecedores e o calendário de produção',
  'Perfis':'Gerencie os tipos de acesso e as permissões dos perfis cadastrados',
  'Histórico':'Consulte quem fez cada alteração no planejamento',
  'Notificações':'Envie comunicados e gerencie as notificações emitidas',
  'Caixa de entrada':'Acompanhe os avisos da plataforma'
};
const blank = '—';
const reportFormats = [
  {format:'pdf',label:'PDF'},
  {format:'png',label:'PNG'},
  {format:'csv',label:'CSV'}
] as const;
const reportTypes = Object.keys(REPORTS) as ReportType[];
const receiptStatuses = {
  'Aguardando':'planning-partial',
  'Aprovado':'planning-delivered',
  'Reprovado':'shipment-rejected'
} as const;
function quantityCell(quantity:number,unit?:string) {
  return <td><strong>{fmt(quantity)}</strong> <span className="muted">{unit}</span></td>;
}
const historyDayFormatter = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short'});
const normalizeSearch = (value:string) => value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
const emptyHistoryFilters = {date:'',author:'',category:''};
const nonce = (month:string, diff:number) => {
  const [y,m] = month.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+diff,1)).toISOString().slice(0,7);
};
const inProgressFilter = 'andamento';
function defaultStatusFilter(tab:Tab) {
  if (tab==='Programação') return inProgressFilter;
  return tab==='Entregas' || tab==='Recebidos' ? 'Aguardando' : '';
}
const planningStatuses = {
  Pendente:{tone:'planning-pending'},
  Parcial:{tone:'planning-partial'},
  Atrasado:{tone:'planning-overdue'},
  Entregue:{tone:'planning-delivered'},
  Cancelado:{tone:'planning-canceled'}
} as const;
const weekdayFormatter = new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'});
const materialIcons:Record<MaterialType,LucideIcon> = {
  Cimento:Container, Pedra:Mountain, Areia:Hourglass, Aditivo:FlaskConical, Sílica:Gem, Coque:Flame,
  'CA-50':Grip, 'CA-60':Grid3x3, Desmoldante:SprayCan, Combustível:Fuel, Madeira:TreePine, Arruela:CircleDot, Outro:Shapes
};
function MaterialIcon({type}:{type?:MaterialType}) {
  const Icon = type ? materialIcons[type] : Package;
  return <span className="material-icon" title={type}><Icon size={15} aria-hidden="true"/></span>;
}
function DateCell({date}:{date:string}) {
  return <td className="date-cell"><time dateTime={date}>{dateLabel(date)}<small>{weekdayFormatter.format(new Date(date))}</small></time></td>;
}
function MaterialCell({code,material}:{code:string;material?:PlanningData['materials'][number]}) {
  const formattedCode = formatCode(code);
  return <td><div className="material-cell"><MaterialIcon type={material?.type}/><div><strong>{material?.name || formattedCode}</strong>{material?.name&&<small>{formattedCode}</small>}</div></div></td>;
}
function SupplierCell({supplier,orderKinds=[],code}:{supplier:string;orderKinds?:OrderType[];code?:string}) {
  return <td className="supplier-cell"><strong>{supplier}</strong>
    {code && <small>{formatCode(code)}</small>}
    {orderKinds.length>0 && <small>{orderKinds.map(kind=>`Pedido ${orderTypes[kind].toLowerCase()}`).join(' · ')}</small>}
  </td>;
}
function Badge({label,tone}:{label:string;tone:string}) {
  return <span className={'badge '+tone}><i/>{label}</span>;
}
function Table({columns,children,empty,emptyLabel='Nenhuma programação para os filtros selecionados',tableClassName}:{columns:string[];children:ReactNode;empty?:boolean;emptyLabel?:string;tableClassName?:string}) {
  const header = useRef<HTMLTableRowElement>(null);
  const [visibleColumnCount,setVisibleColumnCount] = useState<number>();

  useLayoutEffect(()=>{
    const row = header.current;
    const table = row?.closest('table');
    const scroller = table?.parentElement;
    if (!row || !table || !scroller) return;
    const labels = [...row.querySelectorAll<HTMLSpanElement>('.column-label')];
    if (labels.length<2) return;
    const allowBodyWrapping = table.classList.contains('registered-deliveries-table');
    const measureBody = table.classList.contains('movement-table') && !empty && !allowBodyWrapping;
    const distributeColumns = () => {
      const visibleLabels = labels.filter(label=>label.getClientRects().length>0);
      const gapCount = visibleLabels.length-1;
      if (gapCount<1) return;
      setVisibleColumnCount(visibleLabels.length===labels.length ? undefined : visibleLabels.length);
      const cells = visibleLabels.map(label=>label.parentElement!);
      const compactDashboard = table.classList.contains('dashboard-deliveries-table') && visibleLabels.length===3;
      const edgePadding = compactDashboard ? 6 : 16;
      const widths = visibleLabels.map(label=>label.getBoundingClientRect().width);
      const occupied = widths.reduce((total,width)=>total+width,2*edgePadding);
      let minimumGap = compactDashboard ? 12 : allowBodyWrapping ? 26 : 32;
      if (measureBody && !compactDashboard) {
        // Measure the narrowest layout that fits the cell contents without splitting words.
        table.style.tableLayout = 'auto';
        table.style.width = 'min-content';
        table.style.minWidth = '0';
        cells.forEach(cell=>cell.style.removeProperty('width'));
        const requiredGaps = cells.map((cell,index)=>{
          const extra = cell.getBoundingClientRect().width-widths[index];
          return index===0 || index===gapCount ? 2*(extra-edgePadding) : extra;
        });
        minimumGap = Math.max(minimumGap,...requiredGaps);
        table.style.removeProperty('table-layout');
        table.style.removeProperty('width');
        table.style.removeProperty('min-width');
      }
      table.style.setProperty('--table-label-min-width',`${Math.ceil(occupied+minimumGap*gapCount)}px`);
      const minWidth = Number.parseFloat(getComputedStyle(table).minWidth) || 0;
      // The table's current width can still include column widths from before a resize.
      const gap = (Math.max(scroller.clientWidth,minWidth)-occupied)/gapCount;
      cells.forEach((cell,index)=>{
        const edge = index===0 || index===gapCount;
        // Split each gap equally between its two neighboring columns.
        const width = widths[index]+(edge ? edgePadding+gap/2 : gap);
        cell.style.width = `${width}px`;
      });
    };
    distributeColumns();
    const observer = new ResizeObserver(distributeColumns);
    observer.observe(scroller);
    labels.forEach(label=>observer.observe(label));
    return ()=>observer.disconnect();
  },[children,columns.length,empty,tableClassName]);

  return <div className="table-scroll"><table className={tableClassName ? `data-table ${tableClassName}` : 'data-table'}><thead><tr ref={header}>{columns.map((column,index)=><th key={index} scope="col"><span className="column-label">{column}</span></th>)}</tr></thead><tbody>
    {empty ? <tr><td colSpan={visibleColumnCount ?? columns.length} className="empty">{emptyLabel}</td></tr> : children}
  </tbody></table></div>;
}
const planningPageSizes = [10,20,50,100];
const catalogPageSizes = [5,20,50,100];

function PaginatedTable<T>({label,columns,items,emptyLabel,renderRow,preserveOrder=false,pageSize:controlledPageSize,onPageSizeChange,pageSizeOptions,tableClassName}:{
  label:string;columns:string[];items:T[];emptyLabel?:string;renderRow:(item:T,index:number)=>ReactNode;
  preserveOrder?:boolean;pageSize?:number;onPageSizeChange?:(size:number)=>void;pageSizeOptions?:number[];tableClassName?:string;
}) {
  const [localPageSize,setLocalPageSize] = useState(pageSizeOptions?.[0] ?? 10);
  const pageSize = controlledPageSize ?? localPageSize;
  const adjustable = Boolean(onPageSizeChange || pageSizeOptions);
  const pageCount = Math.max(1,Math.ceil(items.length/pageSize));
  const [selectedPage,setPage] = useState(1);
  const page = Math.min(selectedPage,pageCount);
  if (page !== selectedPage) setPage(page);
  const offset = (page-1)*pageSize;
  const end = items.length-offset;
  const pageItems = preserveOrder ? items.slice(offset,offset+pageSize) : items.slice(Math.max(0,end-pageSize),end).reverse();
  return <>
    <Table columns={columns} empty={!items.length} emptyLabel={emptyLabel} tableClassName={tableClassName}>
      {pageItems.map((item,index)=>renderRow(item,offset+index))}
    </Table>
    <nav className={adjustable?'catalog-pagination adjustable-pagination':'catalog-pagination'} aria-label={`Paginação de ${label}`}>
      <PaginationButton direction="previous" disabled={page===1} onClick={()=>setPage(page-1)}/>
      <span aria-live="polite"><span className="pagination-page-label">Página </span>{page} de {pageCount}</span>
      <PaginationButton direction="next" disabled={page===pageCount} onClick={()=>setPage(page+1)}/>
      {adjustable&&<label><span>Itens<span className="pagination-page-label"> por página</span></span> <select aria-label="Itens por página" value={pageSize} onChange={event=>{
        setPage(1);
        (onPageSizeChange ?? setLocalPageSize)(Number(event.target.value));
      }}>{(pageSizeOptions ?? planningPageSizes).map(size=><option key={size}>{size}</option>)}</select></label>}
    </nav>
  </>;
}
function RowActions({label,children}:{label:string;children:ReactNode}) {
  const popover = useRef<HTMLDivElement>(null);
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    if (!open) return;
    const dismiss = (event:Event) => {
      const menu = popover.current;
      if (menu?.matches(':popover-open') && !(event.target instanceof Node && menu.contains(event.target))) menu.hidePopover();
    };
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('resize',dismiss);
    return ()=>{
      window.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('resize',dismiss);
    };
  },[open]);
  return <td className="row-actions">
    <button type="button" className="icon-button" aria-label={label} aria-expanded={open} onClick={event=>{
      const menu = popover.current;
      if (!menu || menu.matches(':popover-open')) {menu?.hidePopover();return;}
      const anchor = event.currentTarget.getBoundingClientRect();
      menu.showPopover();
      const {width,height} = menu.getBoundingClientRect();
      menu.style.left = Math.max(8,anchor.right-width)+'px';
      menu.style.top = Math.max(8,Math.min(anchor.bottom,window.innerHeight-height-8))+'px';
      const firstAction = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')].find(button=>button.getClientRects().length>0);
      firstAction?.focus({preventScroll:true});
    }}><Ellipsis size={18} aria-hidden="true"/></button>
    <div ref={popover} className="pop row-pop" popover="auto" onToggle={event=>setOpen(event.newState==='open')}
      onClickCapture={event=>{
        if (event.target instanceof Element && event.target.closest('button:not(:disabled)')) event.currentTarget.hidePopover();
      }}>{children}</div>
  </td>;
}
function ItemAction({available,showUnavailable,reason,onClick,children,danger=false}:{
  available:boolean;showUnavailable:boolean;reason:string;onClick:()=>void;children:ReactNode;danger?:boolean;
}) {
  if (!available && !showUnavailable) return null;
  return <button type="button" className={danger?'danger':undefined} disabled={!available}
    title={available?undefined:reason} onClick={onClick}>{children}</button>;
}
function ReportExportLinks({type,month,group}:{type:ReportType;month:string;group?:string}) {
  return reportFormats.map(({format,label})=>{
    const query = new URLSearchParams({type,month,format});
    if (group) query.set('group',group);
    return <a key={format} className="button" href={`/api/reports?${query}`} download
      aria-label={`Baixar ${label} · ${REPORTS[type].title}`}>{label}</a>;
  });
}
const catalogSubjects = {material:'material',pdfMaterialGroup:'grupo',supplier:'fornecedor',supplierMaterial:'vínculo',conversion:'conversão',holiday:'feriado',productionDayException:'exceção'} as const;
function CatalogActions({operation,label,onOpen,children}:{operation:Operation & {kind:keyof typeof catalogSubjects};label:string;onOpen:(value:Operation)=>void;children?:ReactNode}) {
  return <RowActions label={'Ações de '+label}>
    <button type="button" onClick={()=>onOpen(operation)}>Editar {catalogSubjects[operation.kind]}</button>
    {children}
    <button type="button" className="danger" onClick={()=>onOpen({...operation,remove:true})}>Excluir {catalogSubjects[operation.kind]}</button>
  </RowActions>;
}
function FilterField({icon:Icon,children}:{icon:LucideIcon;children:ReactNode}) {
  return <span className="filter-field"><Icon size={15} aria-hidden="true"/>{children}</span>;
}
function HeroArt() {
  return <svg className="hero-art" width="305" height="160" viewBox="0 0 305 160" fill="none" aria-hidden="true">
    <defs><pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="var(--hero-art-mark)" opacity=".35"/></pattern></defs>
    <path d="M6 0h299v160H6z" fill="url(#dots)"/>
    <circle cx="212" cy="79" r="69" stroke="var(--hero-art-line)"/>
    <circle cx="212" cy="79" r="51" stroke="var(--hero-art-line)"/>
    <path d="M44 117h230M69 36h200M90 145h171" stroke="var(--hero-art-line)" strokeDasharray="4 5"/>
    <g transform="translate(173 78) rotate(-11)">
      <rect x="-57" y="-48" width="114" height="96" rx="13" fill="var(--hero-art-line)"/>
      <rect x="-60" y="-53" width="114" height="96" rx="13" fill="var(--paper)" stroke="var(--accent-border)"/>
      <path d="M-60-39a14 14 0 0 1 14-14h86a14 14 0 0 1 14 14v10H-60z" fill="var(--primary-fill)"/>
      <path d="M-33-59v14m59-14v14" stroke="var(--hero-art-mark)" strokeWidth="5" strokeLinecap="round"/>
      {Array.from({length:12},(_,index)=><rect key={index} x={-45+(index%4)*22} y={-19+Math.floor(index/4)*18} width="13" height="10" rx="3" fill={index===6?'var(--hero-art-mark)':'var(--accent-surface)'}/>)}
    </g>
    <g transform="translate(235 106)">
      <rect x="-1" width="43" height="43" rx="11" fill="var(--hero-art-line)"/>
      <rect x="-3" y="-3" width="43" height="43" rx="11" fill="var(--primary-fill)"/>
      <path d="M8 20l7 7 14-16" stroke="var(--primary-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
    <path d="M96 35v14m-7-7h14m151-8v12m-6-6h12" stroke="var(--hero-art-mark)" strokeWidth="2" strokeLinecap="round"/>
  </svg>;
}

function AppName() {
  return <>Planejamento<br/> de Materiais</>;
}

export default function Workspace() {
  const router = useRouter();
  const pathname = usePathname();
  const [state,setState] = useState<State|null>(null);
  const [section, subpage] = pathname.slice(1).split('/');
  const requestedTab = getWorkspaceTab(section) ?? 'Dashboard';
  const catalogPage = requestedTab==='Cadastros' ? getCatalogPage(subpage) ?? catalogPages[0] : undefined;
  const restricted = Boolean(state?.data && !canViewTab(requestedTab,state));
  const tab = restricted ? 'Dashboard' : requestedTab;
  const [failure,setFailure] = useState('');
  const [month,setMonth] = useState(demoMonth);
  const [reportGroupId,setReportGroupId] = useState('');
  const [selectedReportType,setSelectedReportType] = useState<ReportType>('mensal');
  const [today,setToday] = useState(currentPlanningDay);
  const [movementSearch,setMovementSearch] = useState('');
  const [dashboardSearch,setDashboardSearch] = useState('');
  const [planningPageSize,setPlanningPageSize] = useState(10);
  const planningStatusFilter = useState<string>();
  const deliveryStatusFilter = useState<string>();
  const [selectedStatus,setStatusFilter] = tab==='Programação' ? planningStatusFilter : deliveryStatusFilter;
  const statusFilter = selectedStatus ?? (movementSearch.trim() ? '' : defaultStatusFilter(tab));
  const [historyFilters,setHistoryFilters] = useState(emptyHistoryFilters);
  const [operation,setOperation] = useState<Operation|null>(null);
  const [toast,setToast] = useState<ToastMessage|null>(null);
  const [account,setAccount] = useState(false);
  const [mobile,setMobile] = useState(false);
  const [accessPending,setAccessPending] = useState(false);
  const notifications = useNotificationInbox(state?.data && canViewTab('Caixa de entrada',state) ? state.profile?.email : undefined,tab==='Caixa de entrada');
  const recoveryDialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    setDashboardSearch('');
    setOperation(null);
    setMobile(false);
  },[tab,catalogPage]);
  useEffect(()=>{if (restricted) router.replace(workspacePath(tab));},[restricted,router,tab]);
  async function reload() {
    const response = await fetch('/api/data',{cache:'no-store'});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setState(result);
    return result as State;
  }
  useEffect(()=>{reload().then(result=>setMonth(result.demo ? demoMonth : currentMonth())).catch(e=>setFailure(e.message));},[]);
  useEffect(()=>{
    const refreshDay = () => setToday(currentPlanningDay());
    const timer = window.setInterval(refreshDay,60_000);
    window.addEventListener('focus',refreshDay);
    return ()=>{
      window.clearInterval(timer);
      window.removeEventListener('focus',refreshDay);
    };
  },[]);
  async function send(input:Record<string,unknown>) {
    const response = await fetch(input.action==='accountSettings' ? '/api/account' : '/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    void notifications.refresh();
    await reload();
    if (input.action==='deletePdfMaterialGroup' && input.id===reportGroupId) setReportGroupId('');
    if (input.action==='accountSettings') {
      setToast({type:'success',title:'Configurações salvas',description:'Os dados da sua conta foram atualizados'});
    } else if (input.action==='setProfileActive') {
      setToast(input.active
        ? {type:'success',title:'Acesso reativado',description:'O perfil pode voltar a entrar no portal'}
        : {type:'warning',title:'Acesso desativado',description:'O perfil perdeu o acesso ao portal'});
    } else if (input.action==='clearHistory') {
      setToast({type:'success',title:'Histórico atualizado',description:'Os registros selecionados foram excluídos'});
    } else if (['deleteEntry','deleteMaterial','deletePdfMaterialGroup','deleteSupplier','deleteSupplierMaterial','deleteConversion','deleteHoliday','deleteProductionDayException','deleteShipmentLogged','deleteReceiptLogged'].includes(String(input.action))) {
      setToast({type:'success',title:'Registro excluído',description:'O registro foi removido da listagem'});
    } else if (input.action==='entryMonth') {
      setToast({type:'success',title:'Programação salva',description:'As quantidades informadas foram registradas no calendário'});
    } else if (input.action==='shipment' && !input.id) {
      setToast({type:'success',title:'Entrega registrada',description:'A entrega está aguardando aprovação na aba Recebidos'});
    } else if (input.action==='receipt' && input.approveShipment) {
      setToast({type:'success',title:'Recebimento aprovado',description:'A baixa foi registrada na programação'});
    } else if (input.action==='receipt' && !input.receiptId) {
      setToast({type:'success',title:'Recebimento registrado',description:'A entrega vinculada foi criada e a baixa foi registrada'});
    } else if (input.action==='rejectShipment') {
      setToast({type:'warning',title:'Entrega reprovada',description:'A situação da entrega foi atualizada'});
    } else if (input.action==='undoShipmentRejection') {
      setToast({type:'success',title:'Reprovação desfeita',description:'A entrega voltou a aguardar aprovação'});
    } else if (input.action==='cancel') {
      setToast({type:'warning',title:'Programação cancelada',description:'A entrega foi retirada da programação ativa'});
    } else if (input.action==='undoCancel') {
      setToast({type:'success',title:'Cancelamento anulado',description:'A programação foi restaurada'});
    } else {
      setToast({type:'default',title:'Alteração salva',description:'Os dados do planejamento foram atualizados'});
    }
  }
  function go(next:Tab) {router.push(workspacePath(next));}
  async function openNotification(section:Tab,notificationMonth?:string) {
    try {
      await reload();
      if (notificationMonth) setMonth(notificationMonth);
      go(section);
    } catch (error) {
      setToast({type:'error',title:'Não foi possível abrir a notificação',
        description:error instanceof Error ? error.message : 'Tente novamente'});
    }
  }
  async function access(email:string,password?:string) {
    const response = await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    const next = await reload();
    setAccount(false);
    if (next.demo && next.profile) setToast({type:'info',title:'Perfil de demonstração',description:`Você está visualizando o portal como ${next.profile.name}`});
  }
  async function submitAccess(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (accessPending) return;
    const formElement = event.currentTarget;
    clearFormFieldErrors(formElement);
    const form = Object.fromEntries(new FormData(formElement));
    setAccessPending(true);
    setToast(null);
    try {
      if (state?.demo) {
        await access('');
      } else if (state?.mustChangePassword) {
        const validation = changePasswordFormInput.safeParse(form);
        if (!validation.success) {
          const {path,message} = validation.error.issues[0];
          highlightFormField(formElement,path.map(String).join('.'));
          throw new Error(message);
        }
        const {password} = validation.data;
        const response = await fetch('/api/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
        if (!response.ok) throw new Error((await response.json()).error);
        await reload();
      } else {
        const validation = loginFormInput.safeParse(form);
        if (!validation.success) {
          const {path,message} = validation.error.issues[0];
          highlightFormField(formElement,path.map(String).join('.'));
          throw new Error(message);
        }
        const {email,password} = validation.data;
        await access(email,password);
      }
    } catch (error) {
      setToast({type:'error',title:'Confira os dados',description:error instanceof Error ? error.message : 'Não foi possível acessar a conta'});
    } finally {
      setAccessPending(false);
    }
  }
  async function signOut() {
    try {
      const response = await fetch('/api/logout',{method:'POST'});
      if (!response.ok) throw new Error('Não foi possível sair');
      setAccount(false);
      setToast(null);
      await reload();
      router.replace(overviewPath);
    } catch {
      setToast({type:'error',title:'Falha ao sair',description:'Tente encerrar a sessão novamente'});
    }
  }
  const data = state?.data;
  const profile = state?.profile;
  const notification = toast && <Toast message={toast} onDismiss={()=>setToast(null)}/>;
  if (!profile || !data) {
    const changingPassword = state?.mustChangePassword;
    return <main className="login">
      {state ? <div className="login-layout">
        <div className="login-brand">
          <span className="login-brand-mark"><CalendarDays size={28} aria-hidden="true"/></span>
          <p><AppName/></p>
          <span>Gerenciamento de ponta a ponta</span>
        </div>
        <section className="login-card" aria-labelledby="login-title">
          <h1 id="login-title">{state.demo ? 'Perfil indisponível' : changingPassword ? 'Defina sua nova senha' : 'Acesse sua conta'}</h1>
          <form key={changingPassword ? 'change' : 'login'} noValidate onSubmit={submitAccess} onChange={clearChangedFieldError}>
            {!state.demo && (changingPassword ? <>
              <p id="new-password-description">Substitua a senha temporária para acessar o planejamento, a senha deve conter de 8 a 50 caracteres contendo número, letra minúscula e maiúscula</p>
              <PasswordField label="Nova senha" name="password" autoComplete="new-password" placeholder="Informe a nova senha" aria-describedby="new-password-description"/>
              <PasswordField label="Confirme a nova senha" name="confirmation" autoComplete="new-password" placeholder="Repita a nova senha"/>
            </> : <>
              <label>E-mail<input name="email" type="email" autoComplete="username" placeholder="Seu e-mail de trabalho"/></label>
              <PasswordField label="Senha" name="password" autoComplete="current-password" placeholder="Informe sua senha"/>
            </>)}
            <button className="button primary login-submit" type="submit" disabled={accessPending}>
              {accessPending ? (changingPassword?'Salvando…':'Entrando…') : state.demo ? 'Voltar como administrador' : changingPassword ? 'Salvar senha' : 'Entrar'}
              <ArrowRight size={17} aria-hidden="true"/>
            </button>
            {!state.demo && (changingPassword
              ? <button className="button" type="button" disabled={accessPending} onClick={()=>void signOut()}>Sair</button>
              : <button className="text-button login-recovery" type="button" onClick={()=>recoveryDialog.current?.showModal()}>Recuperar senha</button>)}
          </form>
        </section>
      </div> : <section className="login-loading" aria-labelledby="loading-title" role={failure?'alert':'status'}>
        <span className="login-brand-mark"><CalendarDays size={27} aria-hidden="true"/></span>
        <span className="app-title">Planejamento de Materiais</span>
        {failure ? <p>{failure}</p> : <div className="login-progress" aria-hidden="true"><span/></div>}
        <p id="loading-title">{failure ? 'configuração do ambiente' : 'carregando'}</p>
      </section>}
      <dialog className="dialog recovery-dialog" ref={recoveryDialog} aria-labelledby="recovery-title" aria-describedby="recovery-description"
        onClick={event=>{if(event.target===event.currentTarget) event.currentTarget.close();}}>
        <div className="recovery-content">
          <div className="recovery-heading">
            <span className="material-icon"><KeyRound size={20} aria-hidden="true"/></span>
            <button className="icon-button" type="button" aria-label="Fechar" onClick={()=>recoveryDialog.current?.close()}><X size={18}/></button>
          </div>
          <h2 id="recovery-title">Recuperar senha</h2>
          <p id="recovery-description">Entre em contato com o administrador para solicitar uma nova senha temporária</p>
          <button className="button primary" type="button" autoFocus onClick={()=>recoveryDialog.current?.close()}>Entendi</button>
        </div>
      </dialog>
      {notification}
    </main>;
  }
  const showUnavailable = profile.role==='developer';
  const canReceiveNotifications = canViewTab('Caixa de entrada',state);
  const canSendNotifications = canViewTab('Notificações',state);
  const canPlan = canManageOperation(profile,'Programação');
  const canDeliver = canManageOperation(profile,'Entregas');
  const canReceive = canManageOperation(profile,'Recebidos');
  const canManageGroups = canManageReportGroups(profile);
  const availableReportTypes = canReceive ? reportTypes : reportTypes.filter(type=>type!=='zeramento');
  const activeReportType = availableReportTypes.includes(selectedReportType) ? selectedReportType : 'mensal';
  const visiblePlanningMenu = planningMenu.filter(({label})=>canViewTab(label,state));
  const visibleAdministrationMenu = administrationMenu.filter(({section})=>canViewTab(section,state));
  const materials = new Map(data.materials.map(m=>[m.id,m]));
  const reportGroups = data.pdfMaterialGroups;
  const reportGroup = tab==='Relatórios' && canManageGroups ? reportGroups.find(group=>group.id===reportGroupId) : undefined;
  const reportGroupSelection = reportGroup ? getPdfMaterials(data,reportGroup.id) : undefined;
  const reportGroupUnavailable = Boolean(reportGroup && !reportGroupSelection);
  const selectedMonth = data.entries.filter(e=>e.date.startsWith(month+'-'));
  const entries = selectedMonth.filter(e=>!e.canceled);
  const shipments = data.shipments.filter(e=>e.date.startsWith(month+'-'));
  const receipts = data.receipts.filter(e=>e.date.startsWith(month+'-'));
  const linkedShipments = new Set(data.receipts.map(receipt=>receipt.shipment));
  const registerPlanningReceipt = (entryId:string) => {
    const pending = data.shipments.filter(shipment=>shipment.entry===entryId && !shipment.rejected && !linkedShipments.has(shipment.id));
    setOperation({kind:'receipt',entryId,shipmentId:pending.length===1 ? pending[0].id : undefined});
  };
  const shipmentSituation = (shipment:{id:string;rejected?:boolean}):keyof typeof receiptStatuses =>
    shipment.rejected ? 'Reprovado' : linkedShipments.has(shipment.id) ? 'Aprovado' : 'Aguardando';
  const entryStatuses = entries.map(entry=>planningStatus(entry,received(data,entry.id),today));
  const pendingCount = entryStatuses.filter(status=>status!=='Entregue').length;
  const counts = [
    {label:'Entregas programadas',value:entries.length,description:'Programações do mês selecionado',icon:CalendarDays},
    {label:'Entregas atrasadas',value:entryStatuses.filter(status=>status==='Atrasado').length,description:'Programações com prazo expirado',icon:Clock3},
    {label:'Entregas aguardando',value:shipments.filter(shipment=>shipmentSituation(shipment)==='Aguardando').length,description:'Entregas pendentes de aprovação',icon:Truck},
    {label:'Entregas finalizadas',value:receipts.length,description:'Registros de recebimento no mês',icon:PackageCheck}
  ];
  const overview = tab==='Dashboard';
  const planning = tab==='Programação';
  const scheduledView = planning || overview;
  const pendingQuantities = scheduledView ? pendingDeliveryQuantities(data) : undefined;
  const movementQuery = normalizeSearch(overview ? dashboardSearch : movementSearch);
  const invoices = planningInvoices(data.shipments,data.receipts);
  const searchTerms = overview ? [movementQuery] : movementQuery.split(/\s+/);
  type SearchDocument = {nf:string;freight:string};
  const documentsByEntry = new Map<string,SearchDocument[]>();
  if (planning && movementQuery) {
    for (const invoice of invoices) {
      const documents = documentsByEntry.get(invoice.entry);
      if (documents) documents.push(invoice);
      else documentsByEntry.set(invoice.entry,[invoice]);
    }
  }
  const matchesSearch = (record:{supplier:string;material:string},documents:SearchDocument[] = []) => {
    if (!movementQuery) return true;
    const fields = [
      materials.get(record.material)?.name ?? '', record.material,
      record.supplier, getSupplierDetails(data,record.supplier)?.code ?? ''
    ].map(normalizeSearch);
    const contains = (field:string,term:string) => field.includes(term) ||
      (/^\d+(?:\.\d+)*$/.test(term) && field.replaceAll('.','').includes(term.replaceAll('.','')));
    const remaining = searchTerms.filter(term=>!fields.some(field=>contains(field,term)));
    // A NF e o frete devem pertencer à mesma entrega.
    return !remaining.length || documents.some(({nf,freight})=>{
      const numbers = [nf || '',freight || ''].map(normalizeSearch);
      return remaining.every(term=>numbers.some(number=>contains(number,term)));
    });
  };
  const scheduledEntries = overview ? data.entries.filter(entry=>entry.date===today && allowed(profile,entry)) : selectedMonth;
  const ordered = scheduledView ? scheduledEntries.filter(entry=>matchesSearch(entry,documentsByEntry.get(entry.id)))
    .map(entry=>({entry,actual:received(data,entry.id)}))
    .map(row=>({...row,label:planningStatus(row.entry,row.actual,today)}))
    .filter(({label})=>overview || !statusFilter ||
      (statusFilter===inProgressFilter ? label==='Pendente' || label==='Parcial' || label==='Atrasado' : label===statusFilter))
    .sort((a,b)=>a.entry.date.localeCompare(b.entry.date)) : [];
  const holidays = [...data.holidays].sort((a,b)=>
    Number(a.annual)-Number(b.annual) || b.date.localeCompare(a.date)
  );
  const profileInitials = profile.name.trim().slice(0,2).toUpperCase();
  const entriesById = new Map(tab==='Entregas' || tab==='Recebidos' ? data.entries.map(entry=>[entry.id,entry]) : []);
  const linkedOrderKind = (entryId:string) => getOrderType(entriesById.get(entryId));
  const matchesMovement = (record:{supplier:string;material:string;nf:string;freight:string}) =>
    matchesSearch(record,[record]);
  const deliveryRows = tab==='Entregas' ? shipments.filter(matchesMovement).reverse().map(shipment=>({
    shipment, situation:shipmentSituation(shipment)
  })).filter(row=>!statusFilter || row.situation===statusFilter) : [];
  const shipmentOrder = new Map(tab==='Recebidos' ? data.shipments.map((shipment,index)=>[shipment.id,{
    index, registeredAt:shipment.registeredAt
  }]) : []);
  const receiptRows = tab==='Recebidos' ? [
    ...shipments.filter(shipment=>!linkedShipments.has(shipment.id)).map(shipment=>({
      shipment, date:shipment.date, situation:shipmentSituation(shipment), order:shipmentOrder.get(shipment.id)!
    })),
    ...receipts.slice().reverse().map(receipt=>({
      receipt, date:receipt.date, situation:'Aprovado' as const, order:shipmentOrder.get(receipt.shipment)!
    }))
  ].filter(row=>matchesMovement('receipt' in row ? row.receipt : row.shipment) && (!statusFilter || row.situation===statusFilter))
    .sort((a,b)=>b.order.registeredAt.localeCompare(a.order.registeredAt) || b.order.index-a.order.index) : [];
  const paginationKey = JSON.stringify([month,movementQuery,statusFilter]);
  const toolbar = () => {
    const searchLabel = overview ? 'Buscar material ou fornecedor' : 'Material, fornecedor, NF ou frete';
    return <div className="tools movement-filters">
      <FilterField icon={Search}>
        <input type="search" aria-label={searchLabel} placeholder={searchLabel} title={overview ? undefined : 'Combine partes do material, fornecedor, NF ou frete em qualquer ordem, por exemplo, cimento 451'}
          value={overview ? dashboardSearch : movementSearch} onChange={e=>(overview ? setDashboardSearch : setMovementSearch)(e.target.value)}/>
      </FilterField>
      {!overview&&<FilterField icon={ListFilter}><select aria-label="Filtrar situação" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
        <option value="">Todas situações</option>
        {planning ? <>
          <option value={inProgressFilter}>Andamento</option>
          {Object.keys(planningStatuses).map(label=><option key={label} value={label}>{label}</option>)}
        </> : Object.keys(receiptStatuses).map(option=><option key={option}>{option}</option>)}
      </select></FilterField>}
    </div>;
  };
  const invoicedEntries = new Set(invoices.map(invoice=>invoice.entry));
  const canDeletePlanning = state.canManageProfiles;
  const planningData = data;
  function planningTable() {
    const columns = ['Entrega','Material','Fornecedor','Programado','Recebido','Pendente','Faturado','Situação','Ações'];
    const renderRow = ({entry:e,actual,label}:typeof ordered[number])=>{
        const material=materials.get(e.material);
        const balance = planningBalance(e,actual+(pendingQuantities?.get(e.id) ?? 0));
        const invoiced = invoicedEntries.has(e.id);
        const urgent = !e.canceled && getOrderType(e)==='urgent' && !invoiced;
        const linked = canPlan && hasPlanningLinks(planningData,e.id);
        const canDeleteEntry = canDeletePlanning && !linked;
        const openEntry = !e.canceled && !e.closed && label!=='Entregue';
        const canEditEntry = canPlan && openEntry && !linked;
        const canRegisterDelivery = openEntry && balance>0 && (planning || canPlan) && canDeliver && Boolean(profile && allowed(profile,e));
        const canRegisterReceipt = openEntry && (planning || canPlan) && canReceive;
        return <tr key={e.id} className={urgent?'urgent-planning-entry':undefined}><DateCell date={e.date}/><MaterialCell code={e.material} material={material}/>
          <SupplierCell supplier={e.supplier} code={getSupplierDetails(planningData,e.supplier)?.code}/>
          {quantityCell(e.quantity,material?.unit)}
          {quantityCell(actual,material?.unit)}
          {quantityCell(balance,material?.unit)}
          <td>{invoiced ? <Badge label="Sim" tone={planningStatuses.Entregue.tone}/> : <Badge label="Não" tone={e.canceled ? planningStatuses.Cancelado.tone : "gray"}/>}</td>
          <td><Badge label={label} tone={planningStatuses[label].tone}/></td>
          <RowActions label="Ações da programação">
            <button type="button" onClick={()=>setOperation({kind:'planningReceiptDetails',entryId:e.id})}>Ver detalhes</button>
            <ItemAction available={canEditEntry} showUnavailable={showUnavailable}
              reason={linked ? 'A programação possui entregas ou recebimentos vinculados' : 'Programação encerrada, concluída ou cancelada'} onClick={()=>setOperation({kind:'entry',id:e.id})}>Editar programação</ItemAction>
            <ItemAction available={canRegisterDelivery} showUnavailable={showUnavailable}
              reason="Programação sem saldo disponível" onClick={()=>setOperation({kind:'shipment',entryId:e.id})}>Registrar entrega</ItemAction>
            <ItemAction available={canRegisterReceipt} showUnavailable={showUnavailable}
              reason="Programação sem saldo disponível" onClick={()=>registerPlanningReceipt(e.id)}>Registrar recebido</ItemAction>
            <ItemAction available={canPlan && Boolean(e.canceled)} showUnavailable={showUnavailable}
              reason="A programação precisa estar cancelada" onClick={()=>setOperation({kind:'undoCancel',id:e.id})}>Anular cancelamento</ItemAction>
            <ItemAction available={canEditEntry} showUnavailable={showUnavailable} danger
              reason="O cancelamento exige uma programação em aberto e sem vínculos" onClick={()=>setOperation({kind:'cancel',id:e.id})}>Cancelar programação</ItemAction>
            <ItemAction available={canDeleteEntry} showUnavailable={showUnavailable} danger
              reason="A programação possui entregas ou recebimentos vinculados" onClick={()=>setOperation({kind:'deleteEntry',id:e.id})}>Excluir programação</ItemAction>
          </RowActions>
        </tr>;
    };
    if (planning) return <PaginatedTable key={paginationKey}
      label="programações do mês" columns={columns} items={ordered} preserveOrder renderRow={renderRow} tableClassName="movement-table planning-month-table"
      pageSize={planningPageSize} onPageSizeChange={setPlanningPageSize}/>;
    return <Table columns={columns} tableClassName="movement-table dashboard-deliveries-table" empty={!ordered.length} emptyLabel="Nenhuma entrega para hoje com os filtros selecionados">{ordered.map(renderRow)}</Table>;
  }
  const history = tab==='Histórico' ? data.history : [];
  const authorQuery = normalizeSearch(historyFilters.author);
  const categoryQuery = normalizeSearch(historyFilters.category);
  const dateQuery = historyFilters.date.trim();
  const filteredHistory = history.filter(record=>{
    if (authorQuery && !normalizeSearch(record.author).includes(authorQuery)) return false;
    if (categoryQuery && !normalizeSearch(record.category).includes(categoryQuery)) return false;
    return !dateQuery || historyDayFormatter.format(new Date(record.date)).includes(dateQuery);
  });
  function setHistoryFilter(key:keyof typeof historyFilters,value:string) {
    setHistoryFilters(filters=>({...filters,[key]:value}));
  }
  return <div className="shell">
    {mobile && <button className="mobile-overlay" aria-label="Fechar navegação" onClick={()=>setMobile(false)}/>}
    <aside className={'sidebar '+(mobile?'mobile-open':'')}>
      <span className="app-title"><AppName/></span>
      <div className="nav"><p>PLANEJAMENTO</p>{visiblePlanningMenu.map(({label,icon:Icon})=><Link key={label} href={workspacePath(label)} aria-current={tab===label?'page':undefined} onClick={()=>setMobile(false)}><Icon size={17}/>{workspaceTabLabel(label)}</Link>)}
        {visibleAdministrationMenu.length>0&&<><p>ADMINISTRAÇÃO</p>{visibleAdministrationMenu.map(({section,label=section,icon:Icon})=>{
          const href = workspacePath(section);
          const current = tab===section ? pathname===href ? 'page' : 'location' : undefined;
          return <Link key={section} href={href} aria-current={current} onClick={()=>setMobile(false)}><Icon size={17}/>{label}</Link>;
        })}</>}
      </div>
      <div className="sidebar-bottom">
        <div className="account-wrap">
          <button className="account" type="button" aria-expanded={account} onClick={()=>setAccount(!account)}><span className="avatar">{profileInitials}</span><span><strong>{profile.name}</strong><small title={profile.email}>{profile.email}</small></span></button>
          {account && <div className="pop account-pop">
            {state.demo && <><span>Visualizar como</span><button onClick={()=>void access('').catch(e=>setToast({type:'error',title:'Perfil indisponível',description:e.message}))}>Administrador</button>
              {data.profiles.filter(p=>p.active).map(p=><button key={p.email} onClick={()=>void access(p.email).catch(e=>setToast({type:'error',title:'Perfil indisponível',description:e.message}))}>{p.name}</button>)}</>}
            <button type="button" onClick={()=>{setAccount(false);setOperation({kind:'accountSettings'});}}><Settings2 size={15}/> Configurações</button>
            {!state.demo && <button onClick={()=>void signOut()}><LogOut size={15}/> Sair</button>}
          </div>}
        </div>
      </div>
    </aside>
    <div>
      <header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Abrir navegação" onClick={()=>setMobile(true)}><Menu size={20}/></button><span>Planejamento</span><ChevronRight size={14}/><strong>{workspaceTabLabel(tab)}</strong></div><div className="top-actions">
        {state.demo && <span className="environment"><i/> Demonstração</span>}
        {canReceiveNotifications && <Link className="icon-button notification-bell" href={workspacePath('Caixa de entrada')}
          aria-current={tab==='Caixa de entrada' ? 'page' : undefined}
          aria-label={`Caixa de entrada, ${unreadNotificationLabel(notifications.unreadCount)}`}
          title="Caixa de entrada">
          <Bell size={20} aria-hidden="true"/>
          {notifications.unreadCount>0 && <span aria-hidden="true">{notifications.unreadCount>99 ? '99+' : notifications.unreadCount}</span>}
        </Link>}
      </div></header>
      <main className="content">
        <div className="page-heading"><div><h1>{workspaceTabLabel(tab)}</h1>{tab!=='Cadastros' && panelDescriptions[tab] && <p className="page-description">{panelDescriptions[tab]}</p>}</div>
          {tab==='Cadastros'&&catalogPage&&canViewTab(tab,state) ? <>
            <p className="page-description">{panelDescriptions[tab]}</p>
            <nav className="catalog-navigation" aria-label="Páginas de Cadastros">
              {catalogPages.map(({slug,label})=><Link key={slug} href={catalogPath(slug)} aria-current={catalogPage.slug===slug?'page':undefined}>
                {label}
              </Link>)}
            </nav>
          </> : <div className="heading-actions">
            {visiblePlanningMenu.some(item=>item.label===tab) && <div className={tab==='Relatórios'?'month-control report-month-control':'month-control'}>
              <button aria-label="Mês anterior" onClick={()=>setMonth(nonce(month,-1))}><ChevronLeft size={15}/></button>
              <label>
                <CalendarDays size={16}/>
                <span className="month-label-full">{monthLabel(month)}</span>
                <span className="month-label-short" title={monthLabel(month)}>{monthLabel(month,true)}</span>
                <input type="month" aria-label="Selecionar mês" value={month} onChange={e=>{if(/^\d{4}-\d{2}$/.test(e.target.value))setMonth(e.target.value);}}/>
              </label>
              <button aria-label="Próximo mês" onClick={()=>setMonth(nonce(month,1))}><ChevronRight size={15}/></button>
            </div>}
            {scheduledView && canPlan && <button className="button primary" onClick={()=>setOperation({kind:'entryMonth'})}><Plus size={17}/> Nova programação</button>}
            {tab==='Entregas' && canDeliver && <button className="button primary" onClick={()=>setOperation({kind:'shipment'})}><Plus size={17}/> Registrar entrega</button>}
            {tab==='Recebidos' && canReceive && <button className="button primary" onClick={()=>setOperation({kind:'receipt'})}><Plus size={17}/> Registrar recebido</button>}
            {tab==='Notificações' && canSendNotifications && <DeleteIssuedNotifications key={profile.email} onDeleted={count=>{
              void notifications.refresh();
              setToast({type:'success',title:count===0?'Nenhuma notificação no período':'Exclusão concluída',
                description:count===0?'Nenhuma notificação emitida corresponde às datas selecionadas'
                  : count===1?'1 notificação foi excluída':`${count} notificações foram excluídas`});
            }}/>}
            {tab==='Perfis' && canViewTab(tab,state) && <button className="button primary full-width-mobile-button" onClick={()=>setOperation({kind:'profile'})}><Plus size={17}/> Novo perfil</button>}
          </div>}
        </div>
        {tab==='Notificações' && canSendNotifications && <NotificationComposer key={profile.email}
          onError={description=>setToast({type:'error',title:'Confira os dados da notificação',description})}
          onSent={recipientCount=>setToast({type:'success',title:'Notificação enviada',description:recipientCount===1
            ? 'O comunicado foi enviado para 1 perfil'
            : `O comunicado foi enviado para ${recipientCount} perfis`})}/>}
        {tab==='Caixa de entrada' && canReceiveNotifications && <NotificationInbox key={profile.email} {...notifications} onOpen={openNotification}/>}
        {tab==='Dashboard' && <>
          <section className="hero"><div className="hero-content"><span className="hero-kicker"><CalendarDays size={14}/> PROGRAMAÇÕES DO MÊS</span><h2>{monthLabel(month)}</h2><p>{pendingCount ? `${pendingCount} ${pendingCount===1 ? 'programação' : 'programações'} com situação em andamento` : 'Nenhuma programação pendente neste mês'}</p><button onClick={()=>go('Programação')}>Ver programações <ArrowRight size={15}/></button></div><HeroArt/></section>
          <section className="metrics" aria-label="Indicadores do mês">{counts.map(({label,value,description,icon:Icon})=><article key={label} className="metric"><span className="metric-icon"><Icon size={19} aria-hidden="true"/></span><div className="metric-value">{value.toLocaleString('pt-BR')}</div><h3>{label}</h3><p>{description}</p></article>)}</section>
        </>}
        {scheduledView&& <section className="panel movement-panel">
          <div className="panel-heading">
            <div>
              <h2>{overview?'Entregas de hoje':'Programações do mês'}</h2>
              <p>{overview
                ? 'Estas são as entregas para hoje'
                : 'Acompanhe as entregas do mês'}</p>
            </div>
            {toolbar()}
          </div>
          {planningTable()}
          {!planning&&<div className="panel-footer"><span>{ordered.length} {ordered.length===1?'registro':'registros'}</span><button className="text-button" onClick={()=>{setMonth(today.slice(0,7));go('Programação');}}>Ver todas as programações <ArrowRight size={15}/></button></div>}
        </section>}
        {tab==='Entregas'&& <section className="panel movement-panel">
          <div className="panel-heading">
            <div>
              <h2>Entregas registradas</h2>
              <p>Acompanhe a situação das entregas</p>
            </div>
            {toolbar()}
          </div>
          <PaginatedTable key={paginationKey} label="entregas" tableClassName="movement-table delivery-receipt-table registered-deliveries-table" pageSize={planningPageSize} onPageSizeChange={setPlanningPageSize}
            columns={['Entrega','Material','Fornecedor','Nota fiscal','Frete','Quantidade','Situação','Ações']}
            items={deliveryRows} preserveOrder renderRow={({shipment:s,situation})=>
              <tr key={s.id}><DateCell date={s.date}/><MaterialCell code={s.material} material={materials.get(s.material)}/><SupplierCell supplier={s.supplier} orderKinds={[linkedOrderKind(s.entry)]}/>
                <td>{formatCode(s.nf || blank)}</td><td>{formatCode(s.freight || blank)}</td>{quantityCell(s.quantity,s.unit)}
                <td><Badge label={situation} tone={receiptStatuses[situation]}/></td>
                <RowActions label="Ações da entrega">
                  <button type="button" onClick={()=>setOperation({kind:'shipmentDetails',id:s.id})}>Ver detalhes</button>
                  <ItemAction available={situation==='Aguardando' && canDeliver && allowed(profile,s)} showUnavailable={showUnavailable}
                    reason="A entrega precisa estar aguardando aprovação" onClick={()=>setOperation({kind:'shipment',id:s.id})}>Editar entrega</ItemAction>
                  <ItemAction available={situation!=='Aprovado' && canDeliver && allowed(profile,s)} showUnavailable={showUnavailable} danger
                    reason="A entrega possui recebimento aprovado" onClick={()=>setOperation({kind:'deleteShipmentLogged',id:s.id})}>Excluir entrega</ItemAction>
                </RowActions>
              </tr>}/>
        </section>}
        {tab==='Recebidos'&& <section className="panel movement-panel">
          <div className="panel-heading">
            <div>
              <h2>Materiais recebidos</h2>
              <p>Consulte os recebidos informados</p>
            </div>
            {toolbar()}
          </div>
          <PaginatedTable key={paginationKey} label="recebidos" tableClassName="movement-table delivery-receipt-table received-materials-table" pageSize={planningPageSize} onPageSizeChange={setPlanningPageSize}
            columns={['Entrega','Material','Fornecedor','Nota fiscal','Frete','Quantidade','Situação','Ações']}
            emptyLabel="Nenhum recebimento para os filtros selecionados"
            items={receiptRows} preserveOrder renderRow={row=>{
              const r = 'receipt' in row ? row.receipt : undefined;
              const movement = 'shipment' in row ? row.shipment : row.receipt;
              const awaiting = !r && row.situation==='Aguardando';
              const rejected = !r && row.situation==='Reprovado';
              const orderKinds = 'shipment' in row ? [linkedOrderKind(row.shipment.entry)] :
                [...new Set(row.receipt.allocations.map(({entry})=>linkedOrderKind(entry)))];
              return <tr key={movement.id}><DateCell date={row.date}/><MaterialCell code={movement.material} material={materials.get(movement.material)}/>
                <SupplierCell supplier={movement.supplier} orderKinds={orderKinds}/>
                <td>{formatCode(movement.nf || blank)}</td><td>{formatCode(movement.freight || blank)}</td>
                {r ? quantityCell(r.converted,materials.get(r.material)?.unit) : <td>{blank}</td>}
                <td><Badge label={row.situation} tone={receiptStatuses[row.situation]}/></td>
                <RowActions label={r ? 'Ações do recebimento' : 'Ações da entrega'}>
                  <button type="button" onClick={()=>setOperation({kind:r ? 'receiptDetails' : 'shipmentDetails',id:movement.id,receivedView:true})}>Ver detalhes</button>
                  {canReceive && (!r || showUnavailable) && <>
                    <ItemAction available={awaiting} showUnavailable={showUnavailable}
                      reason="A entrega precisa estar aguardando aprovação" onClick={()=>setOperation({kind:'receipt',shipmentId:movement.id})}>Aprovar entrega</ItemAction>
                    <ItemAction available={awaiting} showUnavailable={showUnavailable}
                      reason="A entrega precisa estar aguardando aprovação" onClick={()=>setOperation({kind:'rejectShipment',id:movement.id})}>Reprovar entrega</ItemAction>
                    <ItemAction available={rejected} showUnavailable={showUnavailable}
                      reason="A entrega precisa estar reprovada" onClick={()=>setOperation({kind:'undoShipmentRejection',id:movement.id})}>Desfazer reprovação</ItemAction>
                  </>}
                  {canReceive && <>
                    <ItemAction available={Boolean(r)} showUnavailable={showUnavailable}
                      reason="Nenhum recebimento registrado"
                      onClick={()=>setOperation({kind:'receipt',id:r?.id})}>Editar recebido</ItemAction>
                    <ItemAction available={Boolean(r)} showUnavailable={showUnavailable} danger
                      reason="Nenhum recebimento registrado" onClick={()=>setOperation({kind:'deleteReceiptLogged',id:r?.id})}>Excluir recebido</ItemAction>
                  </>}
                </RowActions>
              </tr>;
            }}/>
        </section>}
        {tab==='Relatórios'&&canViewTab(tab,state)&& <div className="report-grid">
          <section className="panel" aria-labelledby="report-export-title">
            <div className="panel-heading">
              <div>
                <h2 id="report-export-title">Gerar relatório</h2>
                <p>{canManageGroups ? 'Escolha o grupo de materiais e o tipo de relatório para exportar' : 'Escolha o tipo de relatório para exportar todos os materiais disponíveis no seu perfil'}</p>
              </div>
              <div className="report-export-controls">
                {canManageGroups && <div className="tools report-group-filter">
                  <select aria-label="Grupo de materiais" value={reportGroup?.id ?? ''} onChange={event=>setReportGroupId(event.target.value)}>
                    <option value="">Todos os materiais</option>
                    {reportGroups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}
                  </select>
                </div>}
                <div className="report-downloads">
                  {reportGroupUnavailable ? <span>Adicione materiais ao grupo para exportar</span> :
                    <ReportExportLinks type={activeReportType} month={month} group={reportGroup?.id}/>}
                </div>
              </div>
            </div>
            <div className="report-options">
              <fieldset aria-label="Tipo de relatório">
                {availableReportTypes.map(type=>{
                  const {title,description} = REPORTS[type];
                  return <label key={type} className="report-option">
                    <input type="radio" name="report-type" value={type} checked={activeReportType===type}
                      onChange={()=>setSelectedReportType(type)} aria-describedby={`report-description-${type}`}/>
                    <span><strong>{title}</strong><small id={`report-description-${type}`}>{description}</small></span>
                  </label>;
                })}
              </fieldset>
            </div>
          </section>
          {canManageGroups && <section className="panel">
            <div className="panel-heading">
              <div><h2>Grupos de materiais</h2><p>Consulte os grupos usados nos relatórios</p></div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'pdfMaterialGroup'})}>
                <Plus size={16} aria-hidden="true"/> Novo grupo
              </button>
            </div>
            <PaginatedTable label="grupos de materiais" tableClassName="report-groups-table" pageSizeOptions={planningPageSizes} columns={['Grupo','Materiais','Máximo por página','Ações']} items={reportGroups} emptyLabel="Nenhum grupo cadastrado"
              renderRow={group=><tr key={group.id}>
                <td><strong>{group.name}</strong></td><td>{group.materialIds.length}</td>
                <td>{group.materialsPerPage}</td>
                <CatalogActions operation={{kind:'pdfMaterialGroup',id:group.id}} label={`grupo ${group.name}`} onOpen={setOperation}/>
              </tr>}/>
          </section>}
        </div>}
        {tab==='Cadastros'&&catalogPage&&canViewTab(tab,state)&& <>
          {catalogPage.slug==='materiais-e-fornecedores'&&<div className="stack catalog">
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Materiais</h2>
                <p>Gerencie os dados dos materiais</p>
              </div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'material'})}>
                <Plus size={16} aria-hidden="true"/> Novo material
              </button>
            </div>
            <PaginatedTable label="materiais" tableClassName="catalog-materials" pageSizeOptions={catalogPageSizes} columns={['Código','Nome do material','Unidade','Tipo','Ações']} items={data.materials} emptyLabel="Nenhum material cadastrado"
              renderRow={m=><tr key={m.id}>
                <td>{formatCode(m.id)}</td><td><strong>{m.name}</strong></td><td>{m.unit}</td><td><span className="material-cell"><MaterialIcon type={m.type}/><span>{m.type}</span></span></td>
                <CatalogActions operation={{kind:'material',id:m.id}} label={`material ${m.name} (${formatCode(m.id)})`} onOpen={setOperation}/>
              </tr>}/>
          </section>
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Fornecedores</h2>
                <p>Gerencie os dados dos fornecedores</p>
              </div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'supplier'})}>
                <Plus size={16} aria-hidden="true"/> Novo fornecedor
              </button>
            </div>
            <PaginatedTable label="fornecedores" tableClassName="catalog-suppliers" pageSizeOptions={catalogPageSizes} columns={['Código','Nome do fornecedor','Nome do responsável','E-mail','Contato','Ações']} items={data.suppliers} emptyLabel="Nenhum fornecedor cadastrado"
              renderRow={name=>{
                const details = getSupplierDetails(data,name);
                return <tr key={name}>
                  <td>{details?.code ? formatCode(details.code) : blank}</td><td><strong>{name}</strong></td><td>{details?.responsible || blank}</td>
                  <td>{details?.email || blank}</td><td>{details?.contact || blank}</td>
                  <CatalogActions operation={{kind:'supplier',id:name}} label={`fornecedor ${name}`} onOpen={setOperation}/>
                </tr>;
              }}/>
          </section>
          </div>}
          {catalogPage.slug==='vinculos-e-conversoes'&&<div className="stack catalog">
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Materiais por fornecedor</h2>
                <p>Relacionamento dos materiais com seu fornecedor</p>
              </div>
              <button type="button" className="button" disabled={!data.suppliers.length || !data.materials.length}
                onClick={()=>setOperation({kind:'supplierMaterial'})}>
                <Plus size={16} aria-hidden="true"/> Novo vínculo
              </button>
            </div>
            <PaginatedTable label="vínculos de materiais" tableClassName="catalog-material-links" columns={['Código do material','Material','Código do fornecedor','Fornecedor','Ações']} items={data.supplierMaterials}
              pageSizeOptions={catalogPageSizes} emptyLabel={data.suppliers.length && data.materials.length ? 'Nenhum vínculo cadastrado' :
                'Cadastre os fornecedores e materiais que deseja vincular'} renderRow={link=>{
                const materialName = materials.get(link.material)?.name;
                const materialCode = formatCode(link.material);
                const supplierCode = getSupplierDetails(data,link.supplier)?.code;
                return <tr key={JSON.stringify([link.supplier,link.material])}>
                  <td>{materialCode}</td><td>{materialName || blank}</td>
                  <td>{supplierCode ? formatCode(supplierCode) : blank}</td><td>{link.supplier}</td>
                  <CatalogActions operation={{kind:'supplierMaterial',scope:link}} onOpen={setOperation}
                    label={`vínculo de ${link.supplier} com ${materialName || materialCode}`}/>
                </tr>;
              }}/>
          </section>
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Conversões</h2>
                <p>Gerencie as conversões</p>
              </div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'conversion'})}>
                <Plus size={16} aria-hidden="true"/> Nova conversão
              </button>
            </div>
            <PaginatedTable label="conversões" tableClassName="catalog-conversions" pageSizeOptions={catalogPageSizes} columns={['Fornecedor','Material','Unidade do fornecedor','Fator','Operação','Ações']} items={data.conversions} emptyLabel="Nenhuma conversão cadastrada"
              renderRow={({supplier,material,unit,operation,factor})=>{
                const materialName = materials.get(material)?.name || formatCode(material);
                return <tr key={JSON.stringify([supplier,material])}>
                  <td>{supplier}</td><td>{materialName}</td>
                  <td>{unit}</td><td>{fmt(factor,8)}</td><td>{operation==='divide'?'Divisão':'Multiplicação'}</td>
                  <CatalogActions operation={{kind:'conversion',scope:{supplier,material}}} label={`conversão de ${supplier} para ${materialName} (${formatCode(material)})`} onOpen={setOperation}/>
                </tr>;
              }}/>
          </section>
          </div>}
          {catalogPage.slug==='feriados-e-calendario'&&<div className="stack catalog">
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Feriados</h2>
                <p>Gerencie os feriados</p>
              </div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'holiday'})}>
                <Plus size={16} aria-hidden="true"/> Novo feriado
              </button>
            </div>
            <PaginatedTable label="feriados" tableClassName="catalog-holidays" pageSizeOptions={catalogPageSizes} columns={['Nome do feriado','Data','Recorrência','Ações']} items={holidays} preserveOrder emptyLabel="Nenhum feriado cadastrado"
              renderRow={holiday=>{
                return <tr key={holiday.date}>
                  <td><strong>{holiday.description}</strong></td>
                  <td><time dateTime={holiday.date}>{dateLabel(holiday.date)}</time></td>
                  <td>{holiday.annual?'Todos os anos':'Data única'}</td>
                  <CatalogActions operation={{kind:'holiday',id:holiday.date}} label={`feriado de ${dateLabel(holiday.date)}`} onOpen={setOperation}>
                    <ItemAction available={holiday.active} showUnavailable={showUnavailable} reason="O feriado já está inativo"
                      onClick={()=>setOperation({kind:'setHolidayActive',id:holiday.date,active:false})}>Desativar feriado</ItemAction>
                    <ItemAction available={!holiday.active} showUnavailable={showUnavailable} reason="O feriado já está ativo"
                      onClick={()=>setOperation({kind:'setHolidayActive',id:holiday.date,active:true})}>Reativar feriado</ItemAction>
                  </CatalogActions>
                </tr>;
              }}/>
          </section>
          <section className="panel catalog-table">
            <div className="panel-heading">
              <div>
                <h2>Bloqueio e Liberação</h2>
                <p>Sábados e domingos ficam bloqueados por padrão</p>
              </div>
              <button type="button" className="button" onClick={()=>setOperation({kind:'productionDayException'})}>
                <Plus size={16} aria-hidden="true"/> Nova exceção
              </button>
            </div>
            <PaginatedTable label="exceções de produção" tableClassName="catalog-production-exceptions" pageSizeOptions={catalogPageSizes} columns={['Data','Ação','Observação','Opções']}
              items={(data.productionDayExceptions ?? []).toSorted((a,b)=>b.date.localeCompare(a.date))} preserveOrder
              emptyLabel="Nenhuma exceção de produção cadastrada" renderRow={item=><tr key={item.date}>
                <td><strong><time dateTime={item.date}>{dateLabel(item.date)}</time></strong></td>
                <td>{productionDayLabels[item.status]}</td>
                <td className="production-exception-notes">{item.notes || '—'}</td>
                <CatalogActions operation={{kind:'productionDayException',id:item.date}} label={`exceção de ${dateLabel(item.date)}`} onOpen={setOperation}/>
              </tr>}/>
          </section>
          </div>}
        </>}
        {tab==='Perfis'&&canViewTab(tab,state)&& <>
          <section className="panel catalog-table profiles-table"><div className="panel-heading"><div><h2>Perfis cadastrados</h2><p>Gerencie os perfis</p></div></div>
            <PaginatedTable label="perfis de acesso" pageSizeOptions={planningPageSizes} columns={['Nome do perfil','E-mail','Nível de acesso','Ações']} items={data.profiles} emptyLabel="Nenhum perfil cadastrado" renderRow={p=>{
              const {active} = p;
              const ownProfile = profile.email===p.email;
              const accessAction = active ? 'Desativar perfil' : 'Reativar acesso';
              return <tr key={p.email}>
                <td><div className="profile-name"><strong>{p.name}</strong>{!active&&<Badge label="Inativo" tone="gray"/>}</div></td><td>{p.email}</td><td>{ACCESS_LEVELS[p.role].label}</td>
                <RowActions label={`Ações de ${p.name}`}>
                  <button type="button" onClick={()=>setOperation({kind:'profile',id:p.email})}>Editar perfil</button>
                  {!state.demo&&<button type="button" onClick={()=>setOperation({kind:'resetPassword',id:p.email})}>Redefinir senha</button>}
                  <button type="button" disabled={ownProfile} onClick={()=>setOperation({kind:'setProfileActive',id:p.email,active:!active})}>{accessAction}</button>
                  {showUnavailable && <button type="button" disabled title={active?'O perfil já está ativo':'O perfil já está inativo'}>
                    {active?'Reativar acesso':'Desativar perfil'}
                  </button>}
                  <button type="button" className="danger" disabled={ownProfile} onClick={()=>setOperation({kind:'revoke',id:p.email})}>Excluir perfil</button>
                </RowActions>
              </tr>;
            }}/>
          </section>
          <AccessLevelComparison/>
        </>}
        {tab==='Histórico'&&canViewTab(tab,state)&& <section className="panel history-table">
          <div className="panel-heading">
            <div>
              <h2>Alterações registradas</h2>
              <p>Verifique o que foi alterado</p>
            </div>
            <div className="tools history-filters" role="group" aria-label="Filtros do histórico">
              <FilterField icon={UserRound}><input type="search" aria-label="Responsável" placeholder="Buscar responsável" value={historyFilters.author}
                onChange={e=>setHistoryFilter('author',e.target.value)}/></FilterField>
              <FilterField icon={CalendarDays}><input type="search" aria-label="Data" placeholder="Buscar data" value={historyFilters.date}
                onChange={e=>setHistoryFilter('date',e.target.value)}/></FilterField>
              <FilterField icon={Tags}><input type="search" aria-label="Tipo" placeholder="Buscar tipo" value={historyFilters.category}
                onChange={e=>setHistoryFilter('category',e.target.value)}/></FilterField>
              <button type="button" className="button danger" disabled={!filteredHistory.length}
                onClick={()=>setOperation({kind:'clearHistory',historyIds:filteredHistory.map(record=>record.id)})}>
                <Trash2 size={15} aria-hidden="true"/> Limpar histórico
              </button>
            </div>
          </div>
          <PaginatedTable key={JSON.stringify(historyFilters)} label="histórico"
            columns={['Data e hora','Responsável','Tipo','Alteração','Ações']}
            items={filteredHistory} preserveOrder
            renderRow={record=><tr key={record.id}>
              <td>{dateTimeLabel(record.date)}</td><td><strong>{record.author}</strong></td><td>{record.category}</td><td>{record.detail}</td>
              <RowActions label={`Ações do registro de ${record.author} em ${dateTimeLabel(record.date)}`}>
                <button type="button" className="history-details-action" onClick={()=>setOperation({kind:'historyDetails',id:record.id})}>Ver detalhes</button>
                <button type="button" className="danger" onClick={()=>setOperation({kind:'clearHistory',historyIds:[record.id]})}>Excluir histórico</button>
              </RowActions>
            </tr>}/>
        </section>}
      </main>
    </div>
    {((!operation && notification) || notifications.arrivals) && <div className="workspace-alerts">
      {canReceiveNotifications && notifications.arrivals && <NewNotificationToast items={notifications.arrivals} onDismiss={notifications.dismissArrivals}/>}
      {!operation && notification}
    </div>}
    {operation && <OperationForm operation={operation} profile={profile} data={data} month={month} demo={state.demo}
      onClose={()=>setOperation(null)} onSave={send} notification={notification}
      onError={description=>setToast({type:'error',title:'Confira os dados',description})}/>}
  </div>;
}
