export type Scope = { supplier: string; material: string };
export const ACCESS_LEVELS = {
  developer:{label:'Nível 10 - Desenvolvedor',description:'Acesso a todas as áreas e visualização de todas as ações, reservado à conta configurada no servidor'},
  admin:{label:'Nível 5 - Acesso completo',description:'Acesso a todas as áreas e permissão exclusiva para excluir programações'},
  manager:{label:'Nível 4 - Administração',description:'Operações de planejamento, cadastros e envio de notificações manuais, com perfis, histórico e exclusão de programações reservados ao nível 5'},
  internal:{label:'Nível 3 - Planejamento',description:'Operações em todas as páginas de planejamento, incluindo relatórios, com exclusão de programações reservada ao nível 5'},
  receiving:{label:'Nível 2 - Recebidos',description:'Operações em Recebidos e consulta às demais páginas de planejamento'},
  delivery:{label:'Nível 2 - Entregas',description:'Operações em Entregas e consulta às demais páginas de planejamento'},
  planning:{label:'Nível 2 - Programação',description:'Operações em Programação e consulta às demais páginas de planejamento, com exclusão reservada ao nível 5'},
  partner:{label:'Nível 1 - Terceiros',description:'Operações em Entregas para os pares de fornecedor e material autorizados e consulta às demais páginas de planejamento'}
} as const;
const specialistSections = {receiving:'Recebidos',delivery:'Entregas',planning:'Programação'} as const;
export type ProfileRole = keyof typeof ACCESS_LEVELS;
export const PROFILE_ROLES = (Object.keys(ACCESS_LEVELS) as ProfileRole[]).filter(role=>role!=='developer');
export type Profile = { email: string; name: string; role: ProfileRole; scopes: Scope[]; active: boolean; notificationId:string };
export const MATERIAL_TYPES = [
  'Cimento','Pedra','Areia','Aditivo','Sílica','Coque','CA-50','CA-60',
  'Desmoldante','Combustível','Madeira','Arruela','Outro'
] as const;
export type MaterialType = typeof MATERIAL_TYPES[number];
export type Material = { id: string; name: string; unit: string; type: MaterialType };
export type SupplierDetails = { code: string; responsible: string; email: string; contact: string };
export const orderTypes = {normal:'Normal',extra:'Extra',monthly:'Mensal',urgent:'Urgente'} as const;
export type OrderType = keyof typeof orderTypes;
export type Entry = Scope & { id: string; date: string; quantity: number; orderType: OrderType; author?: string; canceled?: boolean; closed?: boolean };
export function getOrderType(entry?: Pick<Entry,'orderType'>): OrderType {
  return entry?.orderType ?? 'normal';
}
export function hasPlanningLinks(data: Pick<PlanningData,'shipments'|'receipts'>, entryId: string) {
  return data.shipments.some(shipment=>shipment.entry===entryId) ||
    data.receipts.some(receipt=>receipt.allocations.some(allocation=>allocation.entry===entryId));
}
export type Shipment = Scope & { converted?: number; id: string; date: string; quantity: number; unit: string; nf: string; freight: string; notes: string; author: string; creatorId:string; entry: string; rejected?: boolean; rejectedBy?: string; separateForZeroing?: boolean; registeredAt: string };
type PlanningInvoice = Pick<Shipment,'id'|'quantity'|'unit'|'nf'|'freight'|'notes'> & {
  entry:string; date:string; allocatedQuantity?:number;
};
export function planningInvoices(shipments: Shipment[], receipts: Receipt[]): PlanningInvoice[] {
  const allocationsByShipment = new Map<string,Map<string,number>>();
  for (const receipt of receipts) {
    const allocations = allocationsByShipment.get(receipt.shipment) ?? new Map<string,number>();
    for (const {entry,quantity} of receipt.allocations) {
      if (quantity>0) allocations.set(entry,(allocations.get(entry) ?? 0)+quantity);
    }
    allocationsByShipment.set(receipt.shipment,allocations);
  }
  return shipments.flatMap(({id,entry,rejected,quantity,unit,nf,freight,notes,date})=>{
    if (rejected) return [];
    const allocations = allocationsByShipment.get(id);
    const entries = new Set([entry,...(allocations?.keys() ?? [])]);
    return Array.from(entries,entry=>({
      id,entry,quantity,unit,nf,freight,notes,date,allocatedQuantity:allocations?.get(entry)
    }));
  });
}
export type Allocation = { entry: string; quantity: number; close: boolean; balanceBefore: number };
type ConversionOperation = 'divide' | 'multiply';
export type Receipt = Scope & { id: string; date: string; quantity: number; unit: string; converted: number; factor: number; operation: ConversionOperation | 'identity'; nf: string; freight: string; shipment: string; allocations: Allocation[]; author: string };
export type Conversion = Scope & { unit: string; factor: number; operation: ConversionOperation };
export type Holiday = {date:string; description:string; active:boolean; annual:boolean};
export const productionDayLabels = {blocked:'Bloqueio',released:'Liberação'} as const;
export type ProductionDayException = {date:string; status:keyof typeof productionDayLabels; active?:boolean; notes?:string};
export const MAX_MATERIALS_PER_PAGE = 6;
export type MaterialGroupSelection = {materials: Material[]; groupName: string; materialsPerPage: number};
type PdfMaterialGroup = { id: string; name: string; materialIds: string[]; materialsPerPage: number };
export type MonthlySchedule = { month: string; entries: Entry[]; holidays: string[]; materials: Material[]; groupName?: string };
export const NOTIFICATION_TITLE_LIMIT = 60;
export const NOTIFICATION_MESSAGE_LIMIT = 500;
export type NotificationSection = typeof specialistSections[keyof typeof specialistSections];
export type NotificationProfile = {id:string;name:string;role:ProfileRole};
export type NotificationAudience = {type:'all'} | {type:'roles';roles:ProfileRole[]} | {type:'profiles';ids:string[]};
type NotificationContent = {id:string;title:string;message:string;createdAt:string};
export type InboxNotification = NotificationContent & {read:boolean;section?:NotificationSection;destination?:NotificationSection;month?:string};
export type StoredNotification = NotificationContent & {
  recipients:Record<string,string|null>;
  operation?:{section:'Programação'|'Entregas';scope:Scope;month:string};
  request?:{sender:string;id:string;recipientCount:number};
};
export const HISTORY_CATEGORIES = ['Programação','Entregas','Recebidos','Cadastros','Perfis de acesso','Relatórios','Notificações'] as const;
export type HistoryCategory = typeof HISTORY_CATEGORIES[number];
type HistoryRecord = {
  id:string; category:HistoryCategory; date:string; author:string; detail:string; requestId?:string; email:string;
};
export type PlanningData = {
  materials: Material[]; suppliers: string[]; entries: Entry[]; shipments: Shipment[]; receipts: Receipt[];
  conversions: Conversion[]; profiles: Profile[];
  supplierMaterials: Scope[];
  holidays: Holiday[];
  productionDayExceptions?: ProductionDayException[];
  pdfMaterialGroups: PdfMaterialGroup[];
  supplierDetails: Record<string,SupplierDetails>;
  history: HistoryRecord[];
};
export type Data = PlanningData & {
  bootstrapAccount?: Pick<Profile,'email'|'name'>;
  notifications: StoredNotification[];
};

export function withSupplierMaterials(data:Omit<Data,'supplierMaterials'> & {supplierMaterials?:Scope[]}):Data {
  if (data.supplierMaterials) return {...data,supplierMaterials:data.supplierMaterials};
  const materials = new Set(data.materials.map(({id})=>id));
  const suppliers = new Set(data.suppliers);
  const links = new Map<string,Scope>();
  for (const {supplier,material} of [...data.entries,...data.conversions,...data.shipments,...data.receipts]) {
    if (suppliers.has(supplier) && materials.has(material)) links.set(JSON.stringify([supplier,material]),{supplier,material});
  }
  return {...data,supplierMaterials:[...links.values()]};
}

export function supplierMaterialAvailable(data:PlanningData,item:Scope,previous?:Scope) {
  const matches = (scope:Scope) => scope.supplier===item.supplier && scope.material===item.material;
  return Boolean(previous && matches(previous)) || data.supplierMaterials.some(matches);
}

export function getPdfMaterials(data:PlanningData,groupId:string):MaterialGroupSelection|undefined {
  const group = data.pdfMaterialGroups.find(item=>item.id===groupId);
  if (!group) return undefined;
  const catalog = new Map(data.materials.map(material=>[material.id,material]));
  const materials = group.materialIds.flatMap(id=>catalog.get(id) ?? []);
  return materials.length ? {materials,groupName:group.name,materialsPerPage:group.materialsPerPage} : undefined;
}

export function getMonthlySchedule(data:PlanningData,month:string,group?:MaterialGroupSelection):MonthlySchedule {
  const entries = data.entries.filter(entry=>!entry.canceled && entry.date.startsWith(month+'-'));
  const scheduledMaterials = new Set(entries.map(entry=>entry.material));
  const materials = group?.materials ?? data.materials.filter(material=>scheduledMaterials.has(material.id));
  const materialIds = new Set(materials.map(material=>material.id));
  return {month,holidays:holidaysForMonth(data,month),materials,groupName:group?.groupName,
    entries:entries.filter(entry=>materialIds.has(entry.material))};
}

export function getSupplierDetails(data:PlanningData,name:string) {
  const details = data.supplierDetails;
  return Object.hasOwn(details,name) ? details[name] : undefined;
}

export const REGISTERED_UNITS = [
  {value:'kg',label:'Quilograma (kg)'},
  {value:'t',label:'Tonelada (t)'},
  {value:'m³',label:'Metro cúbico (m³)'},
  {value:'un',label:'Unidade (un)'},
  {value:'L',label:'Litro (L)'}
] as const;

export function received(data: PlanningData, id: string) {
  return round(data.receipts.flatMap(r => r.allocations).filter(a => a.entry === id).reduce((sum, a) => sum + a.quantity, 0));
}
export function shipmentQuantityInMaterialUnit(data: PlanningData, shipment: Pick<Shipment,'supplier'|'material'|'unit'|'quantity'>) {
  const material = data.materials.find(item=>item.id===shipment.material);
  if (material?.unit===shipment.unit) return round(shipment.quantity);
  const conversion = data.conversions.find(item=>item.material===shipment.material && item.supplier===shipment.supplier && item.unit===shipment.unit);
  if (conversion) return round(conversion.operation==='divide' ? shipment.quantity/conversion.factor : shipment.quantity*conversion.factor);
}
export function pendingDeliveryQuantities(data: PlanningData, excludedShipmentId?: string) {
  const approved = new Set(data.receipts.map(receipt=>receipt.shipment));
  const quantities = new Map<string,number>();
  for (const shipment of data.shipments) {
    if (shipment.rejected || shipment.id===excludedShipmentId || approved.has(shipment.id)) continue;
    // A chave sinaliza uma entrega pendente mesmo sem conversão disponível.
    if (!quantities.has(shipment.entry)) quantities.set(shipment.entry,0);
    const quantity = shipment.converted ?? shipmentQuantityInMaterialUnit(data,shipment);
    if (quantity===undefined || !Number.isFinite(quantity) || quantity<=0) continue;
    quantities.set(shipment.entry,round((quantities.get(shipment.entry) ?? 0)+quantity));
  }
  return quantities;
}
export function round(value: number) { return Math.round((value + Number.EPSILON) * 1000) / 1000; }

const planningDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
});
export function currentPlanningDay() {
  return planningDayFormatter.format(new Date());
}
export function planningBalance(entry: Entry, actual: number) {
  return entry.canceled || entry.closed ? 0 : Math.max(0, round(entry.quantity - actual));
}
export function planningStatus(entry: Entry, actual: number, today: string): 'Cancelado'|'Entregue'|'Atrasado'|'Parcial'|'Pendente' {
  if (entry.canceled) return 'Cancelado';
  if (entry.closed || actual >= entry.quantity) return 'Entregue';
  if (actual > 0) return 'Parcial';
  return entry.date < today ? 'Atrasado' : 'Pendente';
}

type ProfileIdentity = Pick<Profile,'role'> | null | undefined;
export function canManageProfiles(profile: ProfileIdentity) {
  return profile?.role === 'admin' || profile?.role === 'developer';
}
export function hasAdministrationAccess(profile: ProfileIdentity) {
  return canManageProfiles(profile) || profile?.role === 'manager';
}
export function canManageReportGroups(profile: ProfileIdentity) {
  return canManageOperation(profile,'Recebidos');
}
export function hasOperationalAccess(profile: ProfileIdentity) {
  return Boolean(profile && profile.role !== 'partner');
}
function specialistSection(profile: ProfileIdentity) {
  return profile && Object.hasOwn(specialistSections,profile.role)
    ? specialistSections[profile.role as keyof typeof specialistSections] : undefined;
}
export function canManageOperation(profile: ProfileIdentity, section: typeof specialistSections[keyof typeof specialistSections]) {
  if (profile?.role === 'partner') return section === 'Entregas';
  const assigned = specialistSection(profile);
  return assigned ? assigned===section : hasOperationalAccess(profile);
}
export function allowed(profile: Profile, item: Scope) {
  return hasOperationalAccess(profile) || profile.scopes.some(s => s.material === item.material && s.supplier === item.supplier);
}
export function scopePlanningData(data: PlanningData, profile: Profile): PlanningData {
  if (hasOperationalAccess(profile)) return data;
  const materialIds = new Set(profile.scopes.map(scope=>scope.material));
  return {...data,
    entries:data.entries.filter(entry=>allowed(profile,entry)),
    shipments:data.shipments.filter(shipment=>allowed(profile,shipment)),
    receipts:data.receipts.filter(receipt=>allowed(profile,receipt)),
    conversions:data.conversions.filter(conversion=>allowed(profile,conversion)),
    supplierMaterials:data.supplierMaterials.filter(link=>allowed(profile,link)),
    suppliers:data.suppliers.filter(supplier=>profile.scopes.some(scope=>scope.supplier===supplier)),
    materials:data.materials.filter(material=>materialIds.has(material.id))};
}
export function calendarDays(month: string) {
  const [year, m] = month.split('-').map(Number);
  return Array.from({length:new Date(Date.UTC(year, m, 0)).getUTCDate()}, (_, i) => {
    const day = i + 1;
    const date = new Date(Date.UTC(year, m - 1, day));
    return {iso: month + '-' + String(day).padStart(2,'0'), day, weekday: date.getUTCDay(),
      label: date.toLocaleDateString('pt-BR',{weekday:'long',timeZone:'UTC'})};
  });
}
export function holidaysForMonth(data:PlanningData,month:string):string[] {
  const holidays = new Set<string>();
  for (const holiday of data.holidays) {
    if (!holiday.active) continue;
    const date = holiday.annual ? `${month.slice(0,4)}-${holiday.date}` : holiday.date;
    if (!date.startsWith(month+'-')) continue;
    const timestamp = Date.parse(date);
    if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === date) holidays.add(date);
  }
  return [...holidays].sort();
}
export function productionDayBlock(data:PlanningData,date:string) {
  const exception = data.productionDayExceptions?.find(item=>item.date===date && item.active!==false);
  if (exception) return exception.status==='blocked' ? 'Bloqueado' : undefined;
  if (holidaysForMonth(data,date.slice(0,7)).includes(date)) return 'Feriado';
  const weekday = new Date(date).getUTCDay();
  return weekday===0 || weekday===6 ? 'Bloqueado' : undefined;
}
export const bootstrapNotificationId = 'bootstrap';
export const demoProfile: Profile = {email:'planejamento@materiais.demo', name:'Administrador', role:'admin', scopes:[], active:true, notificationId:bootstrapNotificationId};
const months = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
export function monthLabel(month: string, abbreviated = false) {
  const name = months[Number(month.slice(5)) - 1];
  return `${abbreviated && name ? `${name.slice(0,3)}.` : name} ${month.slice(0,4)}`;
}
export function fmt(value: number, digits = 3) { return value.toLocaleString('pt-BR',{maximumFractionDigits:digits}); }
export function formatCode(code:string) {
  return /^\d+$/.test(code) ? code.replace(/\B(?=(?:\d{3})+$)/g,'.') : code;
}
export function dateLabel(date: string) { return date.split('-').reverse().join('/'); }
export function dateTimeLabel(iso:string) {
  return new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
}
export function currentMonth() { return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Sao_Paulo', year:'numeric',month:'2-digit'}).format(new Date()); }
