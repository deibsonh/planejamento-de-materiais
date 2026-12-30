'use client';
import { PasswordField, passwordRulesText } from './password-field';
import { clearChangedFieldError, clearFormFieldErrors, highlightFormField } from './form-validation';
import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { accountInput, accountWithPasswordInput } from '@/lib/account-input';
import { CATALOG_NAME_LIMIT, materialFormInput, operationFormInputs, profileFormInput, supplierFormInput, validPlannedQuantity } from '@/lib/form-input';
import type { Material, Receipt, Shipment } from '@/lib/model';
import { ACCESS_LEVELS, PROFILE_ROLES, allowed, calendarDays, currentPlanningDay, dateLabel, dateTimeLabel, fmt, formatCode, getOrderType, getSupplierDetails, hasOperationalAccess, MATERIAL_TYPES, MAX_MATERIALS_PER_PAGE, monthLabel, orderTypes, pendingDeliveryQuantities, planningBalance, productionDayBlock, productionDayLabels, received, REGISTERED_UNITS, round, supplierMaterialAvailable, type PlanningData, type Entry, type Profile, type Scope } from '@/lib/model';

const deletionTitles = {
  deleteEntry:'Excluir programação',
  deleteShipmentLogged:'Excluir entrega',
  deleteReceiptLogged:'Excluir recebido',
  clearHistory:'Limpar histórico'
} as const;
const titles = {
  ...deletionTitles,
  accountSettings:'Configurações', entry:'Editar programação', entryMonth:'Nova programação', receipt:'Registrar recebido', shipment:'Registrar entrega', cancel:'Cancelar programação', undoCancel:'Anular cancelamento',
  material:'Novo material', supplier:'Novo fornecedor', conversion:'Nova conversão', profile:'Configurar perfil',
  supplierMaterial:'Novo vínculo',
  holiday:'Novo feriado', productionDayException:'Nova exceção de produção', pdfMaterialGroup:'Novo grupo de materiais',
  receiptDetails:'Detalhes', shipmentDetails:'Detalhes', planningReceiptDetails:'Detalhes', historyDetails:'Detalhes do registro', rejectShipment:'Reprovar entrega', undoShipmentRejection:'Desfazer reprovação', revoke:'Excluir perfil', resetPassword:'Redefinir senha', setProfileActive:'Desativar perfil', setHolidayActive:'Desativar feriado'
};
const catalogOperations = {
  material:{editTitle:'Editar material',deleteTitle:'Excluir material',deleteAction:'deleteMaterial',subject:'o material'},
  pdfMaterialGroup:{editTitle:'Editar grupo de materiais',deleteTitle:'Excluir grupo de materiais',deleteAction:'deletePdfMaterialGroup',subject:'o grupo'},
  supplier:{editTitle:'Editar fornecedor',deleteTitle:'Excluir fornecedor',deleteAction:'deleteSupplier',subject:'o fornecedor'},
  supplierMaterial:{editTitle:'Editar vínculo',deleteTitle:'Excluir vínculo',deleteAction:'deleteSupplierMaterial',subject:'o vínculo'},
  conversion:{editTitle:'Editar conversão',deleteTitle:'Excluir conversão',deleteAction:'deleteConversion',subject:'a conversão'},
  holiday:{editTitle:'Editar feriado',deleteTitle:'Excluir feriado',deleteAction:'deleteHoliday',subject:'o feriado'},
  productionDayException:{editTitle:'Editar exceção de produção',deleteTitle:'Excluir exceção de produção',deleteAction:'deleteProductionDayException',subject:'a exceção'}
};
export type Operation = {id?:string;scope?:Scope;remove?:boolean;shipmentId?:string;entryId?:string;receivedView?:boolean} & (
  {kind:Exclude<keyof typeof titles,'setProfileActive'|'setHolidayActive'|'clearHistory'>} | {kind:'setProfileActive'|'setHolidayActive';id:string;active:boolean} | {kind:'clearHistory';historyIds:string[]}
);
type Props = {operation:Operation;profile:Profile;data:PlanningData;month:string;demo:boolean;onClose:()=>void;onSave:(input:Record<string,unknown>)=>Promise<void>;onError:(message:string)=>void;notification:ReactNode};
type AllocationRow = {entry:string;amount:string;close:boolean};
const planningWeekdays = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
function parseQuantity(value:string) {
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text)) return NaN;
  return Number(text.replaceAll('.','').replace(',','.'));
}
function Field({label,children,wide=false}:{label:string;children:ReactNode;wide?:boolean}) {
  return <label className={wide?'wide':''}>{label}{children}</label>;
}
// Trate a data e o botão nativo do calendário como uma única parada de Tab.
function handleDateTab(event: React.KeyboardEvent<HTMLFormElement>) {
  if (event.key!=='Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const form = event.currentTarget;
  if (!form.querySelector('input[type="date"]') || !(event.target instanceof HTMLElement)) return;
  const fields = Array.from(form.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href], [tabindex]'))
    .filter(field=>field.tabIndex>=0 && !field.matches(':disabled') && !field.closest('[inert]') &&
      field.getClientRects().length && getComputedStyle(field).visibility==='visible');
  const index = fields.indexOf(event.target);
  if (index<0) return;
  const next = fields[index+(event.shiftKey ? -1 : 1)];
  if (!next || !(event.target.matches('input[type="date"]') || next.matches('input[type="date"]'))) return;
  event.preventDefault();
  next.focus();
}

function Input({name,type='text',placeholder,initial,maxLength}:{name:string;type?:string;placeholder?:string;initial?:string|number;maxLength?:number}) {
  return <input name={name} type={type} placeholder={placeholder} defaultValue={initial} maxLength={maxLength} autoComplete="off"/>;
}
function quantityInputValue(value:number) {
  return value.toLocaleString('pt-BR',{maximumSignificantDigits:21});
}
function GroupedInput({code=false,maxDigits,onValueChange,placeholder='0,000',...props}:Omit<ComponentProps<'input'>,'onChange'|'type'|'inputMode'> & {
  code?:boolean;
  maxDigits?:number;
  onValueChange?:(value:string)=>void;
}) {
  const groupedCode = useRef(code && typeof props.defaultValue==='string' && /^[\d.]+$/.test(props.defaultValue));
  return <input {...props} inputMode={maxDigits!==undefined ? 'numeric' : code ? 'text' : 'decimal'} placeholder={placeholder} onKeyDown={event=>{
    const input = event.currentTarget;
    const caret = input.selectionStart;
    if (caret===null || caret!==input.selectionEnd || (code && !/^[\d.]+$/.test(input.value))) return;
    if (event.key==='Backspace' && input.value[caret-1]==='.') input.setSelectionRange(caret-1,caret-1);
    if (event.key==='Delete' && input.value[caret]==='.') input.setSelectionRange(caret+1,caret+1);
  }} onChange={event=>{
    const input = event.currentTarget;
    const text = input.value;
    const caret = input.selectionStart ?? text.length;
    const raw = text.replaceAll('.','');
    if (maxDigits!==undefined && (!/^\d*$/.test(raw) || raw.length>maxDigits)) return;
    const previousWasGrouped = groupedCode.current;
    groupedCode.current = code && /^\d[\d.]*$/.test(text);
    if (code ? /^[\d.]+$/.test(text) : /^[\d.]*(?:,\d*)?$/.test(text)) {
      const digitsBeforeCaret = text.slice(0,caret).replaceAll('.','').length;
      const formatted = raw.replace(/^\d+/,formatCode);
      if (formatted!==text) {
        let position = 0;
        let characters = 0;
        while (characters<digitsBeforeCaret && position<formatted.length) {
          if (formatted[position]!=='.') characters++;
          position++;
        }
        input.value = formatted;
        input.setSelectionRange(position,position);
      }
    } else if (previousWasGrouped) {
      // Preserve punctuation in newly inserted text and remove separators from the previous numeric value.
      const inserted = (event.nativeEvent as InputEvent).data ?? '';
      const start = Math.max(0,caret-inserted.length);
      const prefix = text.slice(0,start).replaceAll('.','');
      const insertion = text.slice(start,caret);
      input.value = prefix + insertion + text.slice(caret).replaceAll('.','');
      input.setSelectionRange(prefix.length+insertion.length,prefix.length+insertion.length);
    }
    onValueChange?.(input.value);
  }}/>;
}
function CodeInput({initial='',name='code',placeholder='Informe o código'}:{initial?:string;name?:string;placeholder?:string}) {
  return <GroupedInput code required name={name} defaultValue={formatCode(initial)} placeholder={placeholder} autoComplete="off"/>;
}
function submittedCode(value:string,previous='') {
  const code = value.trim();
  if (code===formatCode(previous)) return previous;
  return /^\d{1,3}(?:\.\d{3})+$/.test(code) ? code.replaceAll('.','') : code;
}
function MovementNumberInput({name,initial='',placeholder}:{name:'nf'|'freight';initial?:string;placeholder:string}) {
  const [value,setValue] = useState(()=>formatCode(submittedCode(initial)));
  return <GroupedInput code maxDigits={180} name={name} autoComplete="off"
    placeholder={placeholder} value={value} onValueChange={setValue}/>;
}
function Quantity({name='quantity',initial,placeholder='0,000'}:{name?:string;initial?:number;placeholder?:string}) {
  return <GroupedInput name={name} defaultValue={initial===undefined ? '' : quantityInputValue(initial)} placeholder={placeholder}/>;
}
function CatalogUnitSelect({initial,onChange}:{initial?:string;onChange?:(unit:string)=>void}) {
  return <select name="unit" defaultValue={initial ?? ''} onChange={event=>onChange?.(event.target.value)}>
    <option value="" disabled>Selecione a unidade</option>
    {REGISTERED_UNITS.map(({value,label})=><option key={value} value={value}>{label}</option>)}
  </select>;
}
function scheduledOrderLabel(entry:Entry) {
  return `${dateLabel(entry.date)} · ${orderTypes[getOrderType(entry)]}`;
}
function supplierNameWithCode(data:PlanningData,name:string) {
  const code = getSupplierDetails(data,name)?.code;
  return code ? `${name} · ${formatCode(code)}` : name;
}
function materialNameWithCodeAndUnit(material:Material|string) {
  return typeof material==='string' ? formatCode(material) : `${material.name} · ${formatCode(material.id)} · ${material.unit}`;
}
function MovementDetails({data,profile,record,receivedView}:{data:PlanningData;profile:Profile;record:Entry|Shipment|Receipt;receivedView?:boolean}) {
  const receipt = 'allocations' in record ? record : undefined;
  const shipment = 'entry' in record ? record : undefined;
  const entry = !('unit' in record) ? record : undefined;
  const material = data.materials.find(item=>item.id===record.material);
  const unit = material?.unit ?? '';
  const quantity = receipt ? `${fmt(receipt.converted)} ${unit}`.trim() :
    shipment ? `${fmt(shipment.quantity)} ${shipment.unit}` : fmt(record.quantity);
  const receipts = receipt ? [receipt] : data.receipts.filter(item=>entry
    ? item.allocations.some(allocation=>allocation.entry===entry.id)
    : item.shipment===shipment?.id);
  const displayedShipmentIds = new Set(receipts.map(item=>item.shipment));
  const shipments = entry ? data.shipments.filter(item=>item.entry===entry.id && !displayedShipmentIds.has(item.id)) :
    shipment && !displayedShipmentIds.has(shipment.id) ? [shipment] : [];
  const deliveries = new Map(data.shipments.map(item=>[item.id,item]));
  const movements = [...receipts,...shipments].sort((a,b)=>b.date.localeCompare(a.date)).map(movement=>{
    const delivery = 'entry' in movement ? movement : deliveries.get(movement.shipment);
    const approvedReceipt = 'allocations' in movement ? movement : undefined;
    return {movement,delivery,approvedReceipt,receiver:approvedReceipt?.author ?? (delivery?.rejected ? delivery.rejectedBy : undefined)};
  });
  const orderIds = new Set(receipts.flatMap(item=>item.allocations.map(allocation=>allocation.entry)));
  const linkedShipment = shipment ?? (receipt && deliveries.get(receipt.shipment));
  if (linkedShipment) orderIds.add(linkedShipment.entry);
  const orders = entry ? [entry] : data.entries.filter(order=>orderIds.has(order.id));
  const plannedQuantity = orders.length ? `${fmt(orders.reduce((total,order)=>total+order.quantity,0))} ${unit}`.trim() : '—';
  const distinctValues = (names:(string|undefined)[]) => [...new Set(names.filter(Boolean))].join(', ') || '—';

  return <>
    <div className="form-grid movement-summary">
      <Field label="Material"><input readOnly value={materialNameWithCodeAndUnit(material ?? record.material)}/></Field>
      <Field label="Fornecedor"><input readOnly value={supplierNameWithCode(data,record.supplier)}/></Field>
      <Field label={receivedView ? "Recebido" : entry ? "Data programado" : "Entrega"}><input readOnly value={dateLabel(record.date)}/></Field>
      <Field label={receivedView || entry ? "Quantidade programada" : "Quantidade"}><input readOnly value={receivedView || entry ? plannedQuantity : quantity}/></Field>
      <Field label="Tipo de pedido"><output>{distinctValues(orders.map(order=>orderTypes[getOrderType(order)]))}</output></Field>
      <Field label="Programador"><output>{distinctValues(orders.map(order=>order.author))}</output></Field>
      {!entry&&<>
        <Field label="Entregador"><output>{distinctValues(movements.map(item=>item.delivery?.author))}</output></Field>
        <Field label="Recebedor"><output>{distinctValues(movements.map(item=>item.receiver))}</output></Field>
      </>}
    </div>
    {!movements.length&&<p className="info">Nenhuma entrega ou recebimento registrado</p>}
    {movements.map(({movement,delivery,approvedReceipt,receiver})=>{
      const deliveryOrder = 'entry' in movement ? data.entries.find(item=>item.id===movement.entry) : undefined;
      const separateLoad = delivery?.separateForZeroing && hasOperationalAccess(profile);
      const hasReceipt = !!approvedReceipt || data.receipts.some(item=>item.shipment===movement.id);
      const awaitingApproval = !delivery?.rejected && !hasReceipt;
      const finalQuantity = approvedReceipt ? `${fmt(approvedReceipt.converted)} ${unit}`.trim() : undefined;
      const status = approvedReceipt ? `Recebido ${finalQuantity}` : delivery?.rejected ? 'Entrega reprovada' :
        hasReceipt ? 'Entrega aprovada' : 'Aguardando aprovação';

      return <details className="planning-receipt-details" key={`${approvedReceipt?'receipt':'shipment'}-${movement.id}`}>
        <summary>{status} · DIA {dateLabel(movement.date)}{movement.nf && ` · NF ${formatCode(movement.nf)}`}</summary>
        <div className="planning-receipt-content">
          <div className="form-grid">
            {entry && <>
              <Field label="Entregador"><input readOnly value={delivery?.author || '—'}/></Field>
              <Field label="Recebedor"><input readOnly value={receiver || '—'}/></Field>
            </>}
            <Field label="Quantidade na nota fiscal"><input readOnly value={`${fmt(movement.quantity)} ${movement.unit}`.trim()}/></Field>
            {!entry&&!receivedView&&!approvedReceipt&&<Field label="Data da entrega"><input readOnly value={dateLabel(movement.date)}/></Field>}
            <Field label="Número do frete"><input readOnly value={formatCode(movement.freight || '—')}/></Field>
            {delivery?.notes&&<Field label="Observações" wide><textarea readOnly rows={3} value={delivery.notes}/></Field>}
          </div>
          {!(entry && awaitingApproval) && (approvedReceipt?.allocations.length || deliveryOrder) ? <div className="allocation">
            <div className="allocation-title"><h3>Pedidos relacionados</h3></div>
            {approvedReceipt?.allocations.map(allocation=>{
              const order = data.entries.find(item=>item.id===allocation.entry);
              return <div className="allocation-row" key={allocation.entry}>
                <div className="form-grid">
                  <Field label="Pedido"><input readOnly value={`${order ? dateLabel(order.date) : 'Pedido indisponível'} · ${fmt(allocation.balanceBefore)} ${unit}`.trim()}/></Field>
                  <Field label="Quantidade"><input readOnly value={`${fmt(allocation.quantity)} ${unit}`.trim()}/></Field>
                </div>
                {separateLoad&&<p className="info">Carga separada</p>}
                {allocation.close&&<p className="info">Saldo encerrado</p>}
              </div>;
            })}
            {deliveryOrder&&<div className="allocation-row">
              <div className="form-grid">
                <Field label="Pedido"><input readOnly value={dateLabel(deliveryOrder.date)}/></Field>
                <Field label="Quantidade programada"><input readOnly value={`${fmt(deliveryOrder.quantity)} ${unit}`.trim()}/></Field>
              </div>
              {separateLoad&&<p className="info">Carga separada</p>}
            </div>}
          </div> : null}
        </div>
      </details>;
    })}
  </>;
}
export function OperationForm({operation,profile,data,month,demo,onClose,onSave,onError,notification}:Props) {
  const {kind,id,scope:previousScope} = operation;
  const catalog = kind in catalogOperations ? catalogOperations[kind as keyof typeof catalogOperations] : undefined;
  const deleting = Boolean(catalog && operation.remove);
  const initial = data.entries.find(e=>e.id===(operation.entryId ?? (kind==='entry'||kind==='cancel'||kind==='undoCancel'||kind==='deleteEntry' ? id : undefined)));
  const shipment = data.shipments.find(e=>e.id===id);
  const receipt = data.receipts.find(e=>e.id===id);
  const pendingShipment = kind==='receipt' ? data.shipments.find(e=>e.id===operation.shipmentId) : undefined;
  const receiptFromPlanning = kind==='receipt' && Boolean(operation.entryId);
  const existingProfile = data.profiles.find(e=>e.email===id);
  const showTemporaryPassword = !demo && !existingProfile;
  const existingMaterial = kind==='material' ? data.materials.find(m=>m.id===id) : undefined;
  const existingGroup = kind==='pdfMaterialGroup' ? data.pdfMaterialGroups.find(group=>group.id===id) : undefined;
  const [groupMaterialIds,setGroupMaterialIds] = useState(existingGroup?.materialIds ?? []);
  const [groupMaterialChoice,setGroupMaterialChoice] = useState('');
  const availableGroupMaterials = kind==='pdfMaterialGroup' ? data.materials.filter(item=>!groupMaterialIds.includes(item.id)) : [];
  const existingSupplier = kind==='supplier' && id ? getSupplierDetails(data,id) : undefined;
  const existingConversion = kind==='conversion' && previousScope ? data.conversions.find(c=>c.supplier===previousScope.supplier&&c.material===previousScope.material) : undefined;
  const movement = kind==='shipment' ? shipment : kind==='receipt' ? receipt ?? pendingShipment : undefined;
  const initialInvoiceNumber = receiptFromPlanning ? undefined : movement?.nf;
  const initialFreightNumber = receiptFromPlanning ? undefined : movement?.freight;
  const editingReceipt = kind==='receipt' ? receipt : undefined;
  const receiptShipment = pendingShipment ?? (editingReceipt && data.shipments.find(item=>item.id===editingReceipt.shipment));
  const [initialSeparateLoad] = useState(()=>Boolean(receiptShipment?.separateForZeroing));
  const [separateForZeroing,setSeparateForZeroing] = useState(initialSeparateLoad);
  const lockedEntryId = kind==='shipment' ? shipment?.entry : undefined;
  const shipmentOrder = kind==='shipment' ? data.entries.find(entry=>entry.id===(lockedEntryId ?? operation.entryId)) : undefined;
  const linkForm = kind==='supplierMaterial';
  const catalogPair = kind==='conversion' || linkForm;
  const initialScope = catalogPair ? previousScope : movement ?? initial;
  const planningForm = kind==='entryMonth' || kind==='entry';
  const movementForm = kind==='shipment' || kind==='receipt';
  const filterSuppliersByMaterial = planningForm || movementForm;
  const retainedScope = kind==='entry' ? initial : movement;
  const existingHoliday = kind==='holiday'||kind==='setHolidayActive' ? data.holidays.find(holiday=>holiday.date===id) : undefined;
  const existingProductionException = kind==='productionDayException' ? data.productionDayExceptions?.find(item=>item.date===id) : undefined;
  const [annualHoliday,setAnnualHoliday] = useState(existingHoliday?.annual ?? false);
  const planningDays = kind==='entryMonth' ? calendarDays(month).map(day=>({...day,block:productionDayBlock(data,day.iso)})) : [];
  const firstWeekday = planningDays[0]?.weekday ?? 0;
  const today = kind==='entryMonth' ? currentPlanningDay() : undefined;
  const [dailyQuantities,setDailyQuantities] = useState<Record<string,string>>({});
  const [supplier,setSupplier] = useState(()=>initialScope &&
    (!filterSuppliersByMaterial || supplierMaterialAvailable(data,initialScope,retainedScope)) ? initialScope.supplier : '');
  const [material,setMaterial] = useState(initialScope?.material || '');
  const [unit,setUnit] = useState(receiptFromPlanning ? '' : movement?.unit ?? '');
  const [quantity,setQuantity] = useState(movement && !receiptFromPlanning ? quantityInputValue(movement.quantity) : '');
  const [role,setRole] = useState<Profile['role']>(existingProfile?.role ?? 'partner');
  const needsScopes = role==='partner';
  const [scopes,setScopes] = useState<Scope[]>(existingProfile?.scopes.length?existingProfile.scopes:[{supplier:'',material:''}]);
  const [saving,setSaving] = useState(false);
  const requestId = useRef('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    if (kind==='accountSettings') return;
    const fields = modal.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>(
      'input:enabled:not([readonly],[type="hidden"],[type="checkbox"],[type="radio"]), select:enabled, textarea:enabled:not([readonly])'
    );
    const firstEmpty = Array.from(fields).find(field=>!field.value.trim() && field.getClientRects().length>0);
    firstEmpty?.focus();
  },[kind]);
  const chosen = data.materials.find(m=>m.id===material);
  const supplierOptions = data.suppliers.filter(name=>filterSuppliersByMaterial
    ? allowed(profile,{supplier:name,material}) && supplierMaterialAvailable(data,{supplier:name,material},retainedScope)
    : hasOperationalAccess(profile) || profile.scopes.some(scope=>scope.supplier===name));
  const canSchedule = Boolean(chosen && supplierOptions.includes(supplier));
  const plannedEntries = kind==='entryMonth' && canSchedule ? planningDays.flatMap(({iso,block})=>{
    const raw = dailyQuantities[iso]?.trim();
    if (!raw || block) return [];
    const quantity = parseQuantity(raw);
    return quantity===0 ? [] : [{date:iso,quantity}];
  }) : [];
  const plannedTotal = round(plannedEntries.reduce((sum,{quantity})=>validPlannedQuantity(quantity)?sum+round(quantity):sum,0));
  const conversion = data.conversions.find(c=>c.supplier===supplier && c.material===material);
  const sameMovementScope = movement?.supplier===supplier && movement.material===material;
  const amount = parseQuantity(quantity);
  function receiptMeasurement(selectedUnit:string, invoiceAmount=amount) {
    const actualUnit = selectedUnit;
    const retainedFactor = editingReceipt && sameMovementScope && editingReceipt.unit===actualUnit ? editingReceipt : undefined;
    const factor = retainedFactor ? retainedFactor.operation==='identity'?undefined:retainedFactor :
      actualUnit === conversion?.unit && actualUnit !== chosen?.unit ? conversion : undefined;
    const missingReceiptConversion = kind==='receipt' && !!chosen && !!actualUnit && actualUnit !== chosen.unit && !factor && !retainedFactor;
    const convert = round(!factor ? invoiceAmount : factor.operation==='divide' ? invoiceAmount/factor.factor : invoiceAmount*factor.factor);
    return {actualUnit,missingReceiptConversion,convert};
  }
  const {actualUnit,missingReceiptConversion,convert} = receiptMeasurement(unit);
  const previousAllocations = new Map(editingReceipt?.allocations.map(row=>[row.entry,row]));
  const pendingQuantities = movementForm ? pendingDeliveryQuantities(data,kind==='shipment' ? shipment?.id : receiptShipment?.id) : undefined;
  // A programação inclui a nota em aprovação. A alocação precisa mantê-la disponível.
  const scheduledPending = pendingShipment ? pendingDeliveryQuantities(data) : undefined;
  const orderBalance = (entry:Entry) => round(entry.quantity-received(data,entry.id)-(pendingQuantities?.get(entry.id) ?? 0));
  const displayedBalance = (entry:Entry) => scheduledPending
    ? planningBalance(entry,received(data,entry.id)+(scheduledPending.get(entry.id) ?? 0))
    : Math.max(0,orderBalance(entry));
  // Apenas a validação e a distribuição podem reutilizar a quantidade já recebida.
  const balanceFor = (entry:Entry) => round(orderBalance(entry)+(previousAllocations.get(entry.id)?.quantity ?? 0));
  const available = data.entries.filter(entry=>entry.supplier===supplier && entry.material===material &&
    (entry.id===lockedEntryId || previousAllocations.has(entry.id) || (!entry.canceled && !entry.closed && balanceFor(entry)>0))).sort((a,b)=>a.date.localeCompare(b.date));
  function allocateOrder(rows:AllocationRow[],index:number,entryId:string,measurement=receiptMeasurement(unit)) {
    const {convert,missingReceiptConversion} = measurement;
    const entry = available.find(order=>order.id===entryId);
    if (!entry || !measurement.actualUnit || missingReceiptConversion || !Number.isFinite(convert) || convert<=0) {
      return rows.map((row,i)=>i===index
        ? {entry:entryId,amount:entry ? quantityInputValue(balanceFor(entry)) : '',close:false}
        : row);
    }
    const otherRows = rows.filter((_,i)=>i!==index);
    const remaining = round(convert-otherRows.reduce((sum,row)=>sum+(row.entry ? parseQuantity(row.amount)||0 : 0),0));
    const hasAnotherOrder = available.some(order=>order.id!==entryId && !otherRows.some(row=>row.entry===order.id));
    const balance = balanceFor(entry);
    const suggested = Math.min(remaining,balance);
    const next = rows.map((row,i)=>i===index
      ? {entry:entryId,amount:suggested>0 ? quantityInputValue(suggested) : '',close:false} : row);
    if (hasAnotherOrder && remaining>balance && next.every(row=>row.entry)) {
      next.push({entry:'',amount:'',close:false});
    }
    return next;
  }
  const [allocations,setAllocations] = useState<AllocationRow[]>(()=>{
    if (editingReceipt) return editingReceipt.allocations.map(row=>({entry:row.entry,amount:quantityInputValue(row.quantity),close:row.close}));
    const rows = [{entry:'',amount:'',close:false}];
    const suggestedEntry = available.find(entry=>entry.id===(operation.entryId ?? pendingShipment?.entry));
    return suggestedEntry ? allocateOrder(rows,0,suggestedEntry.id) : rows;
  });
  function changeReceiptUnit(nextUnit:string) {
    setUnit(nextUnit);
    if (editingReceipt) return;
    const measurement = receiptMeasurement(nextUnit);
    if (measurement.actualUnit!==actualUnit) suggestAllocations(measurement);
  }
  function changeInvoiceQuantity(nextQuantity:string) {
    setQuantity(nextQuantity);
    if (kind==='receipt' && !editingReceipt) suggestAllocations(receiptMeasurement(unit,parseQuantity(nextQuantity)));
  }
  function suggestAllocations(measurement:ReturnType<typeof receiptMeasurement>) {
    if (!measurement.actualUnit || measurement.missingReceiptConversion ||
      !Number.isFinite(measurement.convert) || measurement.convert<=0) return;
    setAllocations(rows=>{
      if (!rows.some(row=>row.entry)) return rows;
      const cleared = rows.map(row=>({...row,amount:'',close:false}));
      const recalculated = cleared.reduce((next,row,index)=>
        row.entry ? allocateOrder(next,index,row.entry,measurement) : next,cleared);
      const filled = recalculated.filter(row=>row.entry);
      const remaining = round(measurement.convert-filled.reduce((sum,row)=>sum+(parseQuantity(row.amount)||0),0));
      const hasAnotherOrder = available.some(order=>!filled.some(row=>row.entry===order.id));
      if (!filled.length || (remaining>0 && hasAnotherOrder)) filled.push({entry:'',amount:'',close:false});
      return filled;
    });
  }
  const unallocated = round(convert-allocations.reduce((sum,row)=>sum+(row.entry ? parseQuantity(row.amount)||0 : 0),0));
  const hasUnconfirmedExcess = allocations.some(row=>{
    const entry = available.find(order=>order.id===row.entry);
    return entry && !row.close && round(parseQuantity(row.amount))>balanceFor(entry);
  });
  const allocationBlocked = kind==='receipt' && !editingReceipt && available.length>0 && !missingReceiptConversion && Number.isFinite(convert) && convert>0
    && (hasUnconfirmedExcess || unallocated!==0);
  const scoped = !deleting && (planningForm || movementForm || catalogPair);
  const title = pendingShipment ? 'Aprovar entrega' : catalog && deleting ? catalog.deleteTitle : catalog && (id || previousScope) ? catalog.editTitle :
    kind==='profile'&&existingProfile ? 'Editar perfil' : kind==='setProfileActive'&&operation.active ? 'Reativar acesso' :
    movement ? kind==='shipment'?'Editar entrega':'Editar recebido' : kind==='setHolidayActive'&&operation.active ? 'Reativar feriado' : titles[kind];
  const confirmingDeletion = Object.hasOwn(deletionTitles,kind);
  const submitLabel = deleting || confirmingDeletion ? 'Salvar' : kind==='rejectShipment'||kind==='undoShipmentRejection'||kind==='revoke'||kind==='setProfileActive'||kind==='setHolidayActive' ? title :
    pendingShipment ? 'Aprovar entrega' : 'Salvar';
  const catalogName = kind==='material' && existingMaterial ? `${existingMaterial.name} (${formatCode(existingMaterial.id)})` :
    existingProductionException ? `${productionDayLabels[existingProductionException.status]} de ${dateLabel(existingProductionException.date)}` :
    kind==='supplier' ? id : existingGroup ? existingGroup.name : existingHoliday ? `${existingHoliday.description} (${dateLabel(existingHoliday.date)})` :
    previousScope && `${previousScope.supplier} / ${data.materials.find(m=>m.id===previousScope.material)?.name ?? formatCode(previousScope.material)}`;
  const accountLocked = kind==='accountSettings' && profile.role==='developer';
  const detailsRecord = kind==='planningReceiptDetails' ? initial : kind==='shipmentDetails' ? shipment : kind==='receiptDetails' ? receipt : undefined;
  const historyRecord = kind==='historyDetails' ? data.history.find(record=>record.id===id) : undefined;
  const readonly = accountLocked || kind==='receiptDetails' || kind==='shipmentDetails' || kind==='planningReceiptDetails' || kind==='historyDetails';
  const updateAllocation = (index:number, update:Partial<typeof allocations[number]>)=>setAllocations(rows=>rows.map((r,i)=>i===index?{...r,...update}:r));
  function changeScope(nextSupplier:string,nextMaterial:string) {
    setSupplier(nextSupplier);
    setMaterial(nextMaterial);
    setUnit('');
    if(kind==='receipt')setAllocations([{entry:'',amount:'',close:false}]);
  }
  function moveGroupMaterial(index:number, offset:number) {
    setGroupMaterialIds(ids=>{
      const next = [...ids];
      const [materialId] = next.splice(index,1);
      next.splice(index+offset,0,materialId);
      return next;
    });
  }
  function addGroupMaterial() {
    if (!groupMaterialChoice) return;
    setGroupMaterialIds(ids=>ids.includes(groupMaterialChoice) ? ids : [...ids,groupMaterialChoice]);
    setGroupMaterialChoice('');
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || readonly) return;
    const formElement = event.currentTarget;
    clearFormFieldErrors(formElement);
    const fields = new FormData(formElement);
    const form = Object.fromEntries(fields.entries());
    const input:Record<string,unknown> = {...form,action:deleting && catalog ? catalog.deleteAction : kind,id,month};
    if ((kind==='material' || kind==='supplier') && !deleting) {
      input.code = submittedCode(String(form.code),existingMaterial?.id ?? existingSupplier?.code);
    }
    if (kind==='pdfMaterialGroup' && !deleting) {
      input.materialIds = groupMaterialIds;
      input.materialsPerPage = Number(form.materialsPerPage);
    }
    if (scoped) Object.assign(input,{supplier,material});
    if (kind==='entry') input.quantity = parseQuantity(String(form.quantity));
    if (kind==='entryMonth') {
      planningDays.forEach(({iso})=>delete input[iso]);
      input.days = plannedEntries;
    }
    if (kind==='conversion' && !deleting) input.factor = parseQuantity(String(form.factor));
    if (catalogPair && previousScope) {
      if (deleting) Object.assign(input,previousScope);
      else Object.assign(input,{previousSupplier:previousScope.supplier,previousMaterial:previousScope.material});
    }
    if (movementForm) {
      input.quantity = amount;
      input.nf = submittedCode(String(form.nf));
      input.freight = submittedCode(String(form.freight));
    }
    if (kind==='receipt') {
      input.unit = actualUnit;
      if (editingReceipt) input.receiptId = editingReceipt.id;
      if (pendingShipment) input.approveShipment = pendingShipment.id;
      if (separateForZeroing!==initialSeparateLoad) input.separateForZeroing = separateForZeroing;
      input.allocations = allocations.map(a=>({entry:a.entry,quantity:parseQuantity(a.amount),close:a.close && !pendingQuantities?.has(a.entry)}));
    }
    if (kind==='revoke') input.email = id;
    if (kind==='clearHistory') input.historyIds = operation.historyIds;
    if (kind==='setProfileActive'||kind==='setHolidayActive') input.active = operation.active;
    if (kind==='profile') Object.assign(input,{role,scopes:needsScopes?scopes:[]});
    const schema = deleting ? undefined : kind==='accountSettings' ? (demo ? accountInput : accountWithPasswordInput)
      : kind==='material' ? materialFormInput(existingMaterial?.name)
      : kind==='supplier' ? supplierFormInput(id)
      : kind==='profile' ? profileFormInput(showTemporaryPassword)
      : operationFormInputs[kind];
    const validation = schema?.safeParse(input);
    if (validation && !validation.success) {
      const {path,message} = validation.error.issues[0];
      const day = path[0]==='days' && typeof path[1]==='number' ? plannedEntries[path[1]] : undefined;
      highlightFormField(formElement,day?.date ?? path.map(String).join('.'));
      onError(message);
      return;
    }
    if (missingReceiptConversion || allocationBlocked || (pendingShipment && !available.length)) {
      onError(missingReceiptConversion ? 'Cadastre a conversão para a unidade selecionada'
        : !available.length ? 'Cadastre uma programação com saldo pendente para aprovar a entrega'
        : hasUnconfirmedExcess ? 'Distribua o excedente ou confirme o encerramento com excedente'
        : 'Distribua toda a quantidade recebida entre os pedidos selecionados');
      return;
    }
    if (!requestId.current) requestId.current = crypto.randomUUID();
    input.requestId = requestId.current;
    setSaving(true);
    try {await onSave(input);onClose();}
    catch(error){onError(error instanceof Error ? error.message:'Não foi possível salvar');}
    finally{setSaving(false);}
  }
  const scopeLocked = Boolean(receiptShipment || editingReceipt || lockedEntryId);
  const materialOptions = !scoped || linkForm ? data.materials : data.materials.filter(({id})=>filterSuppliersByMaterial
    ? hasOperationalAccess(profile) || profile.scopes.some(scope=>scope.material===id)
    : allowed(profile,{supplier,material:id}));
  const supplierPlaceholder = filterSuppliersByMaterial && !material ? 'Selecione primeiro o material'
    : filterSuppliersByMaterial && !supplierOptions.length ? 'Nenhum fornecedor vinculado' : 'Selecione um fornecedor';
  const supplierField = scoped && <Field label="Fornecedor">
    <select data-validation-field="supplier" value={supplier} disabled={scopeLocked || (filterSuppliersByMaterial && !supplierOptions.length)}
      onChange={e=>changeScope(e.target.value,filterSuppliersByMaterial || linkForm ? material : '')}>
      <option value="">{supplierPlaceholder}</option>
      {supplierOptions.map(name=><option key={name} value={name}>{supplierNameWithCode(data,name)}</option>)}
    </select>
  </Field>;
  const materialField = scoped && <Field label="Material">
    <select data-validation-field="material" value={material} disabled={scopeLocked}
      onChange={e=>changeScope(filterSuppliersByMaterial ? '' : supplier,e.target.value)}>
      <option value="">Selecione um material</option>
      {materialOptions.map(m=><option key={m.id} value={m.id}>{materialNameWithCodeAndUnit(m)}</option>)}
    </select>
  </Field>;
  return <dialog ref={dialog} className={kind==='entryMonth'?'dialog planning-dialog':'dialog'} aria-labelledby="operation-title" onCancel={e=>{e.preventDefault();if(!saving)onClose();}} onClick={e=>{if(e.target===dialog.current&&!saving)onClose();}}>
    <form className="dialog-content" onKeyDown={handleDateTab} noValidate onSubmit={submit} onChange={clearChangedFieldError}>
      <div className="dialog-head">
        <h2 id="operation-title">{title}</h2>
        <button type="button" className="icon-button" aria-label="Fechar" disabled={saving} onClick={onClose}><X size={20}/></button>
      </div>
      <div className="form-content">
        {kind==='accountSettings' && <div className="form-grid">
          <Field label="Nome"><input name="name" defaultValue={profile.name} disabled={accountLocked} placeholder="Informe seu nome" autoComplete="name"/></Field>
          <Field label="E-mail"><input name="email" type="email" defaultValue={profile.email} disabled={accountLocked} placeholder="Informe seu e-mail" autoComplete="email"/></Field>
          {!demo && <>
            <PasswordField label="Senha atual" wide name="currentPassword" disabled={accountLocked} autoComplete="new-password" placeholder="Informe sua senha atual"/>
            <PasswordField label="Nova senha" name="password" disabled={accountLocked} autoComplete="new-password" placeholder="Informe a nova senha"/>
            <PasswordField label="Confirme a nova senha" name="confirmation" disabled={accountLocked} autoComplete="new-password" placeholder="Repita a nova senha"/>
            {!accountLocked && <p className="password-rules wide">{passwordRulesText}</p>}
          </>}
        </div>}
        {scoped && <div className="form-grid">
          {filterSuppliersByMaterial || linkForm ? <>{materialField}{supplierField}</> : <>{supplierField}{materialField}</>}
          {planningForm&&<Field label="Tipo de pedido" wide>
            <select name="orderType" defaultValue={getOrderType(initial)}>
              {Object.entries(orderTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </Field>}
        </div>}
        {kind==='entryMonth'&&<fieldset className="planning-calendar" disabled={!canSchedule || saving}>
          <legend className="visually-hidden">{monthLabel(month)}</legend>
          <div className="planning-calendar-head" aria-hidden="true">{monthLabel(month)}</div>
          <div className="planning-grid">
            {planningWeekdays.map(day=><span key={day} className="planning-weekday" aria-hidden="true">{day}</span>)}
            {firstWeekday>0 && <div className="planning-grid-offset" style={{gridColumn:`span ${firstWeekday}`}} aria-hidden="true"/>}
            {planningDays.map(({iso,day,weekday,block})=>{
              return <label key={iso} className={block ? 'planning-day planning-blocked' : 'planning-day'}>
                <span className="planning-day-heading">
                  <time dateTime={iso} aria-current={iso===today ? 'date' : undefined}>{String(day).padStart(2,'0')}</time>
                  <span className="planning-day-weekday" aria-hidden="true">{planningWeekdays[weekday]}</span>
                  {block && <span className="planning-day-block">{block}</span>}
                </span>
                <GroupedInput name={iso} data-validation-field="days" disabled={!canSchedule || Boolean(block) || saving} value={block ? '' : dailyQuantities[iso] ?? ''}
                  placeholder={block ? '—' : undefined}
                  onValueChange={value=>setDailyQuantities(quantities=>({...quantities,[iso]:value}))}
                  aria-label={`Quantidade em ${dateLabel(iso)}${chosen ? ' ('+chosen.unit+')' : ''}${block ? ' · '+block : ''}`}/>
              </label>;
            })}
          </div>
        </fieldset>}
        {kind==='entry'&&<div className="form-grid">
          <Field label="Entrega"><Input name="date" type="date" initial={initial?.date || month+'-01'}/></Field>
          <Field label="Quantidade"><Quantity initial={initial?.quantity}/></Field>
        </div>}
        {kind==='shipment'&& <div className="form-grid">
          <Field label="Pedido">
            <select className="scheduled-order-select" key={JSON.stringify([supplier,material])} name="entry" disabled={!available.length}
              defaultValue={available.some(entry=>entry.id===shipmentOrder?.id) ? shipmentOrder?.id : ''}>
              <option value="">{!supplier || !material ? 'Selecione o material e o fornecedor' : available.length ? 'Selecione um pedido' : 'Nenhum pedido com saldo pendente'}</option>
              {available.map(entry=><option key={entry.id} value={entry.id}>{scheduledOrderLabel(entry)} · {fmt(Math.max(0,balanceFor(entry)))} {chosen?.unit}</option>)}
            </select>
          </Field>
          <Field label="Entrega"><Input name="date" type="date" initial={shipment?.date ?? (shipmentOrder ? shipmentOrder.date : currentPlanningDay())}/></Field>
        </div>}
        {movementForm&&<>
          <div className="form-grid">
            <Field label="Quantidade na nota fiscal"><GroupedInput name="quantity" value={quantity} onValueChange={changeInvoiceQuantity}/></Field>
            <Field label="Unidade na nota fiscal">{kind==='shipment' ? <CatalogUnitSelect initial={shipment?.unit}/> :
              <CatalogUnitSelect key={JSON.stringify([supplier,material])} initial={actualUnit} onChange={changeReceiptUnit}/>}</Field>
            <Field label="Número da nota fiscal"><MovementNumberInput name="nf" initial={initialInvoiceNumber} placeholder="Informe o número da nota fiscal"/></Field>
            <Field label="Número do frete"><MovementNumberInput name="freight" initial={initialFreightNumber} placeholder="Informe o número do frete"/></Field>
            {kind==='shipment'&&<Field label="Observações" wide><textarea name="notes" rows={3} defaultValue={shipment?.notes} placeholder="Adicione sua observações"/></Field>}
            {kind==='receipt'&&<>
              <Field label="Entrega"><Input name="date" type="date" initial={editingReceipt?.date ?? pendingShipment?.date ?? currentPlanningDay()}/></Field>
              <Field label="Carga separada"><select value={separateForZeroing ? 'sim' : 'nao'} onChange={e=>setSeparateForZeroing(e.target.value==='sim')}>
                <option value="nao">Não</option><option value="sim">Sim</option>
              </select></Field>
              {(receiptShipment || receiptFromPlanning)&&<Field label="Observações" wide><textarea readOnly rows={3} value={receiptShipment?.notes || 'Sem observações'}/></Field>}
            </>}
          </div>
          {kind==='receipt'&& <div className="allocation">
            <div className="allocation-title">
              <h3>Relacionamento</h3>
              <button type="button" className="text-button" onClick={()=>setAllocations(rows=>[...rows,{entry:'',amount:'',close:false}])}><Plus size={15}/> Adicionar</button>
            </div>
            {pendingShipment && !available.length && <p className="info">Não existe mais nenhum pedido programado pendente para este fornecedor e material, cadastre uma programação para aprovar o recebimento</p>}
            {missingReceiptConversion && <p className="info">Não existe uma conversão cadastrada para este material com essa unidade deste fornecedor, cadastre uma em cadastros ou converta de forma manual</p>}
            {allocationBlocked && hasUnconfirmedExcess&&<p className="info" role="status">Distribua o excedente entre outros pedidos ou confirme o encerramento quando disponível</p>}
            {allocations.map((a,i)=>{
              const entry=available.find(e=>e.id===a.entry);
              const balance=entry?balanceFor(entry):0;
              const hasOtherPending = pendingQuantities?.has(a.entry);
              const allocated=parseQuantity(a.amount);
              const difference=round(balance-allocated);
              const excess = difference<0 ? -difference :
                !editingReceipt && actualUnit && !missingReceiptConversion && difference===0 && unallocated>0 ? unallocated : 0;
              return <div className="allocation-row" key={i}><div className="form-grid allocation-grid">
                <Field label="Pedido"><select data-validation-field={`allocations.${i}.entry`} value={a.entry} onChange={e=>{
                  const entryId = e.target.value;
                  setAllocations(rows=>allocateOrder(rows,i,entryId));
                }}><option value="">Selecione</option>{available.filter(e=>e.id===a.entry||!allocations.some(other=>other.entry===e.id)).map(e=><option key={e.id} value={e.id}>{scheduledOrderLabel(e)} · {fmt(displayedBalance(e))} {chosen?.unit}</option>)}</select></Field>
                <Field label="Quantidade"><GroupedInput data-validation-field={`allocations.${i}.quantity`} value={a.amount} onValueChange={value=>{
                  const nextAmount=parseQuantity(value);
                  updateAllocation(i,{amount:value,close:nextAmount>0 && Math.sign(round(balance-nextAmount))===Math.sign(difference) && a.close});
                }}/></Field>
                {allocations.length>1&&<button type="button" className="icon-button danger" aria-label="Remover baixa" onClick={()=>setAllocations(allocations.filter((_,index)=>index!==i))}><Trash2 size={17}/></button>}
                {entry&&allocated>0&&hasOtherPending&&(difference>0||excess>0)&&<p className="info allocation-notice">Há outra entrega pendente de aprovação relacionado a este pedido</p>}
              </div>
              <div className="form-grid">
              {entry&&allocated>0&&!hasOtherPending&&difference>0&&<label className="check allocation-close">
                <input type="checkbox" checked={a.close} onChange={e=>updateAllocation(i,{close:e.target.checked})}/>
                Encerrar saldo faltante de {fmt(difference)} {chosen?.unit}?
              </label>}
              {entry&&allocated>0&&!hasOtherPending&&excess>0&&<label className="check allocation-close">
                <input type="checkbox" checked={a.close} onChange={e=>{
                  const close=e.target.checked;
                  if (editingReceipt) {
                    updateAllocation(i,{close});
                    return;
                  }
                  setAllocations(rows=>{
                    const next=rows.map((row,index)=>index===i
                      ? {...row,close,amount:quantityInputValue(close ? round(balance+excess) : balance)} : row);
                    if (close && difference===0) return next.filter(row=>row.entry || row.amount);
                    if (!close && next.every(row=>row.entry) && available.some(order=>!next.some(row=>row.entry===order.id))) {
                      next.push({entry:'',amount:'',close:false});
                    }
                    return next;
                  });
                }}/>
                Encerrar saldo excedente de {fmt(excess)} {chosen?.unit}?
              </label>}
              </div></div>;
            })}
          </div>}
        </>}
        {kind==='pdfMaterialGroup'&&!deleting&&<>
          <Field label="Nome do grupo"><Input name="name" initial={existingGroup?.name} placeholder="Informe o nome do grupo"/></Field>
          <Field label="Máximo de materiais por página">
            <input name="materialsPerPage" type="number" defaultValue={existingGroup?.materialsPerPage ?? MAX_MATERIALS_PER_PAGE} placeholder={`De 1 a ${MAX_MATERIALS_PER_PAGE}`}/>
          </Field>
          <div className="report-material-picker">
            <select data-validation-field="materialIds" aria-label="Selecionar material para o grupo" value={groupMaterialChoice} disabled={!availableGroupMaterials.length} onChange={event=>setGroupMaterialChoice(event.target.value)}>
              <option value="">{availableGroupMaterials.length ? 'Selecione um material' : 'Nenhum material disponível'}</option>
              {availableGroupMaterials.map(item=><option key={item.id} value={item.id}>{materialNameWithCodeAndUnit(item)}</option>)}
            </select>
            <button type="button" className="button" disabled={!groupMaterialChoice} onClick={addGroupMaterial}><Plus size={16} aria-hidden="true"/> Adicionar</button>
          </div>
          {groupMaterialIds.length>0&&<fieldset className="report-group-materials">
            <legend>Ordem no relatório</legend>
            <ol className="report-material-order">
              {groupMaterialIds.map((id,index)=>{
                const material = data.materials.find(item=>item.id===id);
                const name = material?.name ?? formatCode(id);
                return <li key={id}><div><span>{materialNameWithCodeAndUnit(material ?? id)}</span><div>
                  <button type="button" className="icon-button" aria-label={`Mover ${name} para cima`} disabled={index===0} onClick={()=>moveGroupMaterial(index,-1)}><ArrowUp size={16}/></button>
                  <button type="button" className="icon-button" aria-label={`Mover ${name} para baixo`} disabled={index===groupMaterialIds.length-1} onClick={()=>moveGroupMaterial(index,1)}><ArrowDown size={16}/></button>
                  <button type="button" className="icon-button" aria-label={`Remover ${name} do grupo`} onClick={()=>setGroupMaterialIds(ids=>ids.filter(materialId=>materialId!==id))}><Trash2 size={16}/></button>
                </div></div></li>;
              })}
            </ol>
          </fieldset>}
        </>}
        {kind==='material'&&!deleting&&<div className="form-grid">
          <Field label="Código"><CodeInput initial={existingMaterial?.id}/></Field>
          <Field label="Nome do material"><Input name="name" placeholder="Informe o material" initial={existingMaterial?.name} maxLength={CATALOG_NAME_LIMIT}/></Field>
          <Field label="Unidade"><CatalogUnitSelect initial={existingMaterial?.unit}/></Field>
          <Field label="Tipo"><select name="type" defaultValue={existingMaterial?.type ?? ''}>
            <option value="" disabled>Selecione um tipo</option>
            {MATERIAL_TYPES.map(type=><option key={type}>{type}</option>)}
          </select></Field>
        </div>}
        {kind==='supplier'&&!deleting&&<div className="form-grid">
          <Field label="Código"><CodeInput initial={existingSupplier?.code}/></Field>
          <Field label="Nome do fornecedor"><Input name="name" placeholder="Informe o fornecedor" initial={id} maxLength={CATALOG_NAME_LIMIT}/></Field>
          <Field label="Nome do responsável" wide><Input name="responsible" placeholder="Informe o responsável" initial={existingSupplier?.responsible}/></Field>
          <Field label="E-mail"><Input name="email" type="email" placeholder="ana@email.com.br" initial={existingSupplier?.email}/></Field>
          <Field label="Contato"><Input name="contact" type="tel" placeholder="11 98765-4321" initial={existingSupplier?.contact}/></Field>
        </div>}
        {kind==='conversion'&&!deleting&&<div className="form-grid">
          <Field label="Unidade do fornecedor"><CatalogUnitSelect initial={existingConversion?.unit}/></Field>
          <Field label="Fator"><Quantity name="factor" placeholder="Informe o valor" initial={existingConversion?.factor}/></Field>
          <Field label="Operação aplicada à quantidade" wide><select name="operation" defaultValue={existingConversion?.operation}><option value="divide">Divisão</option><option value="multiply">Multiplicação</option></select></Field>
        </div>}
        {deleting&&catalog&&<p>Excluir {catalog.subject} <strong>{catalogName}</strong>?</p>}
        {kind==='profile'&&<>
          <div className="form-grid">
            <Field label="Nome do perfil"><Input name="name" initial={existingProfile?.name} placeholder="Informe o nome do perfil"/></Field>
            <Field label="E-mail"><Input name="email" type="email" initial={existingProfile?.email} placeholder="contato@empresa.com.br"/></Field>
            {showTemporaryPassword&&<PasswordField label="Senha temporária" name="password" autoComplete="new-password" placeholder="Informe a senha temporária"/>}
            <Field label="Nível de acesso" wide={!showTemporaryPassword}><select data-validation-field="role" value={role} onChange={e=>setRole(e.target.value as Profile['role'])}>
              {PROFILE_ROLES.map(role=><option key={role} value={role}>{ACCESS_LEVELS[role].label}</option>)}
            </select></Field>
          </div>
          {needsScopes&&<div className="allocation permissions">
            <div className="allocation-title permission-heading">
              <h3>Permissões de acesso</h3>
              <button type="button" className="text-button" onClick={()=>setScopes([...scopes,{supplier:'',material:''}])}><Plus size={15} aria-hidden="true"/> Adicionar</button>
            </div>
            {scopes.map((s,i)=><div key={i} className="form-grid allocation-grid">
              <Field label="Material">
                <select data-validation-field={`scopes.${i}.material`} value={s.material} onChange={e=>setScopes(scopes.map((other,j)=>j===i?{...other,material:e.target.value}:other))}>
                  <option value="" disabled>Selecione o material</option>
                  {data.materials.map(m=><option key={m.id} value={m.id}>{materialNameWithCodeAndUnit(m)}</option>)}
                </select>
              </Field>
              <Field label="Fornecedor">
                <select data-validation-field={`scopes.${i}.supplier`} value={s.supplier} onChange={e=>setScopes(scopes.map((other,j)=>j===i?{...other,supplier:e.target.value}:other))}>
                  <option value="" disabled>Selecione o fornecedor</option>
                  {data.suppliers.map(name=><option key={name} value={name}>{supplierNameWithCode(data,name)}</option>)}
                </select>
              </Field>
              {scopes.length>1&&<button type="button" className="icon-button danger" aria-label="Remover permissão" onClick={()=>setScopes(scopes.filter((_,j)=>i!==j))}><Trash2 size={17}/></button>}
            </div>)}
          </div>}
        </>}
        {kind==='holiday'&&!deleting&&<div className="form-grid">
          <Field label="Nome do feriado" wide><Input name="description" placeholder="Descreva o feriado" initial={existingHoliday?.description}/></Field>
          <Field label="Data"><Input name="date" type="date" initial={existingHoliday?.annual
            ? `${existingHoliday.date==='02-29' ? '2000' : month.slice(0,4)}-${existingHoliday.date}` : existingHoliday?.date}/></Field>
          <Field label="Recorrência"><select name="annual" value={String(annualHoliday)} onChange={e=>setAnnualHoliday(e.target.value==='true')}>
            <option value="false">Data única</option>
            <option value="true">Todos os anos</option>
          </select></Field>
        </div>}
        {kind==='productionDayException'&&!deleting&&<div className="form-grid">
          <Field label="Data"><Input name="date" type="date" initial={existingProductionException?.date}/></Field>
          <Field label="Ação"><select name="status" defaultValue={existingProductionException?.status ?? ''}>
            <option value="" disabled>Selecione a ação</option>
            <option value="blocked">{productionDayLabels.blocked}</option>
            <option value="released">{productionDayLabels.released}</option>
          </select></Field>
          <Field label="Observação" wide>
            <textarea name="notes" rows={3} maxLength={1000} defaultValue={existingProductionException?.notes}/>
          </Field>
        </div>}
        {confirmingDeletion&&<>
          {kind==='deleteEntry'&&<p>Excluir definitivamente a programação de {initial && formatCode(initial.material)} para {initial?.supplier} em {initial && dateLabel(initial.date)}?</p>}
          {kind==='deleteShipmentLogged'&&<p>A entrega de {shipment?.supplier} em {shipment && dateLabel(shipment.date)} será excluída</p>}
          {kind==='deleteReceiptLogged'&&<p>O recebimento de {receipt?.supplier} em {receipt && dateLabel(receipt.date)} será excluído e suas baixas serão estornadas</p>}
          {kind==='clearHistory'&&<p>{operation.historyIds.length===1
            ? 'O registro selecionado será apagado do histórico'
            : `Os ${operation.historyIds.length} registros selecionados serão apagados do histórico`}</p>}
          {kind==='clearHistory'&&
            <p>Esta exclusão é definitiva e não gera um novo registro no histórico</p>}
        </>}
        {kind==='cancel'&&<p>Cancelar a programação de {initial?.supplier} em {initial?dateLabel(initial.date):''}?</p>}
        {kind==='undoCancel'&&<p>Anular o cancelamento da programação de {initial && formatCode(initial.material)} para {initial?.supplier} em {initial && dateLabel(initial.date)}?</p>}
        {kind==='rejectShipment'&&shipment&&<p>Deseja realmente reprovar a entrega de {shipment.supplier} de {dateLabel(shipment.date)}?</p>}
        {kind==='undoShipmentRejection'&&shipment&&<p>A entrega de {shipment.supplier} de {dateLabel(shipment.date)} voltará a aguardar aprovação</p>}
        {kind==='resetPassword'&&<>
          <p>Defina uma senha temporária para <b>{existingProfile?.email}</b></p>
          <PasswordField label="Nova senha temporária" name="password" showRules autoComplete="new-password" placeholder="Informe a nova senha temporária"/>
        </>}
        {kind==='revoke'&&<p>Excluir o perfil de {existingProfile?.name}? O histórico dos lançamentos continuará disponível</p>}
        {kind==='setProfileActive'&&<p>{title} de {existingProfile?.name}? {!operation.active&&'As sessões desse perfil serão encerradas'}</p>}
        {kind==='setHolidayActive'&&<p>{title} {catalogName}?</p>}
        {detailsRecord&&<MovementDetails data={data} profile={profile} record={detailsRecord} receivedView={operation.receivedView}/>}
        {kind==='historyDetails'&&(historyRecord ? <>
          <Field label="Data e hora"><input readOnly value={dateTimeLabel(historyRecord.date)}/></Field>
          <Field label="Responsável"><input readOnly value={historyRecord.author}/></Field>
          <Field label="Tipo"><input readOnly value={historyRecord.category}/></Field>
          <Field label="Alteração"><textarea readOnly rows={4} value={historyRecord.detail}/></Field>
        </> : <p className="info">Registro indisponível.</p>)}
      </div>
      <div className="dialog-footer">
        {kind==='entryMonth'&&<output className="planning-total">{canSchedule
          ? <>Total informado<strong>{fmt(plannedTotal)}{chosen ? ' '+chosen.unit : ''}</strong></>
          : chosen && !supplierOptions.length ? 'Vincule um fornecedor a este material em Cadastros'
          : 'Selecione o material e depois o fornecedor para preencher as quantidades'}</output>}
        {kind==='holiday'&&!deleting&&annualHoliday&&<small className="holiday-note">O ano escolhido não afeta a recorrência</small>}
        <button type="button" className="button" disabled={saving} onClick={onClose}>{readonly?'Fechar':'Cancelar'}</button>
        {!readonly&&<button type="submit" className="button primary" disabled={saving}>{saving ? deleting||confirmingDeletion?'Excluindo…':'Salvando…' : submitLabel}</button>}</div>
    </form>
    {notification}
  </dialog>;
}
