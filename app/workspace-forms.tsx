'use client';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { MAX_MATERIALS_PER_PAGE } from '@/lib/model';
import { allowed, calendarDays, catalogUnit, dateLabel, deliveryDate, getCalendar, fmt, getSupplierDetails, hasOperationalAccess, listHolidays, MATERIAL_TYPES, monthLabel, received, REGISTERED_UNITS, round, type Data, type Profile, type Scope } from '@/lib/model';

const permanentDeletionTitles = {
  deleteEntry:'Excluir programação definitivamente',
  deleteShipment:'Excluir entrega definitivamente',
  deleteShipmentLogged:'Excluir entrega',
  deleteReceipt:'Excluir recebimento definitivamente',
  deleteReceiptLogged:'Excluir recebido',
  clearHistory:'Limpar histórico'
} as const;
const titles = {
  ...permanentDeletionTitles,
  entry:'Editar programação', entryMonth:'Nova programação', receipt:'Registrar recebido', shipment:'Registrar entrega', cancel:'Cancelar programação',
  material:'Novo material', supplier:'Novo fornecedor', conversion:'Cadastrar conversão', profile:'Configurar perfil',
  calendar:'Calendário do mês', holiday:'Novo feriado', pdfMaterialGroup:'Novo grupo de materiais',
  receiptDetails:'Detalhes do recebimento', rejectShipment:'Reprovar entrega', undoShipmentRejection:'Desfazer reprovação', revoke:'Revogar acesso', resetPassword:'Redefinir senha', setProfileActive:'Desativar acesso', setHolidayActive:'Desativar feriado'
};
const catalogOperations = {
  material:{editTitle:'Editar material',deleteTitle:'Excluir material',deleteAction:'deleteMaterial',subject:'o material'},
  pdfMaterialGroup:{editTitle:'Editar grupo de materiais',deleteTitle:'Excluir grupo de materiais',deleteAction:'deletePdfMaterialGroup',subject:'o grupo'},
  supplier:{editTitle:'Editar fornecedor',deleteTitle:'Excluir fornecedor',deleteAction:'deleteSupplier',subject:'o fornecedor'},
  conversion:{editTitle:'Editar conversão',deleteTitle:'Excluir conversão',deleteAction:'deleteConversion',subject:'a conversão'},
  holiday:{editTitle:'Editar feriado',deleteTitle:'Excluir feriado',deleteAction:'deleteHoliday',subject:'o feriado'}
};
export type Operation = {id?:string;scope?:Scope;remove?:boolean;shipmentId?:string} & (
  {kind:Exclude<keyof typeof titles,'setProfileActive'|'setHolidayActive'|'clearHistory'>} | {kind:'setProfileActive'|'setHolidayActive';id:string;active:boolean} | {kind:'clearHistory';historyIds:string[]}
);
const accessOptions = {
  partner:'Nível 1 - Terceiro',
  internal:'Nível 2 - Auxiliar',
  manager:'Nível 3 - Gerenciador',
  admin:'Nível 4 - Administrador'
} satisfies Record<Exclude<Profile['role'],'operator'>,string>;
export const roleLabel = {...accessOptions,operator:accessOptions.partner};
type Props = {operation:Operation;profile:Profile;data:Data;month:string;demo:boolean;onClose:()=>void;onSave:(input:Record<string,unknown>)=>Promise<void>};
const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Sao_Paulo'}).formatToParts(new Date());
  return ['year','month','day'].map(key=>parts.find(part=>part.type===key)?.value).join('-');
};
function parseQuantity(value:string) {
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text)) return NaN;
  return Number(text.replaceAll('.','').replace(',','.'));
}
function validPlannedQuantity(quantity:number) {
  return Number.isFinite(quantity) && round(quantity)>=0.001 && quantity<=1e10;
}
function Field({label,children,wide=false}:{label:string;children:ReactNode;wide?:boolean}) {
  return <label className={wide?'wide':''}>{label}{children}</label>;
}
function Input({name,type='text',placeholder,initial,optional=false}:{name:string;type?:string;placeholder?:string;initial?:string|number;optional?:boolean}) {
  return <input name={name} type={type} placeholder={placeholder} defaultValue={initial} required={!optional} maxLength={180} autoComplete="off"/>;
}
function quantityInputValue(value:number) {
  return value.toLocaleString('pt-BR',{useGrouping:false,maximumSignificantDigits:21});
}
function Quantity({name='quantity',initial,placeholder='0,000'}:{name?:string;initial?:number;placeholder?:string}) {
  return <input name={name} inputMode="decimal" defaultValue={initial===undefined ? '' : quantityInputValue(initial)} placeholder={placeholder} required/>;
}
function CatalogUnitSelect({initial,onChange}:{initial?:string;onChange?:(unit:string)=>void}) {
  const standard = initial ? catalogUnit(initial) : undefined;
  return <select name="unit" defaultValue={standard ?? initial ?? ''} onChange={onChange ? event=>onChange(event.target.value) : undefined} required>
    <option value="" disabled>Selecione a unidade</option>
    {REGISTERED_UNITS.map(({value,label})=><option key={value} value={value}>{label}</option>)}
    {initial && !standard && <option value={initial}>{initial}</option>}
  </select>;
}
export function OperationForm({operation,profile,data,month,demo,onClose,onSave}:Props) {
  const {kind,id,scope:previousScope} = operation;
  const catalog = kind in catalogOperations ? catalogOperations[kind as keyof typeof catalogOperations] : undefined;
  const deleting = Boolean(catalog && operation.remove);
  const initial = data.entries.find(e=>e.id===id);
  const shipment = data.shipments.find(e=>e.id===id);
  const receipt = data.receipts.find(e=>e.id===id);
  const pendingShipment = kind==='receipt' ? data.shipments.find(e=>e.id===operation.shipmentId) : undefined;
  const existingProfile = data.profiles.find(e=>e.email===id);
  const showTemporaryPassword = !demo && !existingProfile;
  const existingMaterial = kind==='material' ? data.materials.find(m=>m.id===id) : undefined;
  const existingGroup = kind==='pdfMaterialGroup' ? data.pdfMaterialGroups?.find(group=>group.id===id) : undefined;
  const [groupMaterialIds,setGroupMaterialIds] = useState(()=>existingGroup?.materialIds.filter(id=>data.materials.some(item=>item.id===id)) ?? []);
  const [groupMaterialChoice,setGroupMaterialChoice] = useState('');
  const availableGroupMaterials = kind==='pdfMaterialGroup' ? data.materials.filter(item=>!groupMaterialIds.includes(item.id)) : [];
  const existingSupplier = kind==='supplier' && id ? getSupplierDetails(data,id) : undefined;
  const existingConversion = kind==='conversion' && previousScope ? data.conversions.find(c=>c.supplier===previousScope.supplier&&c.material===previousScope.material) : undefined;
  const movement = kind==='shipment' ? shipment : kind==='receipt' ? receipt ?? pendingShipment : undefined;
  const editingReceipt = kind==='receipt' ? receipt : undefined;
  const initialScope = kind==='conversion' ? previousScope : movement ?? initial;
  const calendar = getCalendar(data,month);
  const existingHoliday = (kind==='holiday'||kind==='setHolidayActive') && id ? listHolidays(data).find(holiday=>holiday.date===id) : undefined;
  const [annualHoliday,setAnnualHoliday] = useState(existingHoliday?.annual ?? false);
  const planningDays = kind==='entryMonth' ? calendarDays(month) : [];
  const [dailyQuantities,setDailyQuantities] = useState<Record<string,string>>({});
  const [supplier,setSupplier] = useState(initialScope?.supplier || '');
  const [material,setMaterial] = useState(initialScope?.material || '');
  const [unit,setUnit] = useState(movement?.unit ?? '');
  const [quantity,setQuantity] = useState(movement ? quantityInputValue(movement.quantity) : '');
  const [nf,setNf] = useState(movement?.nf ?? '');
  const [role,setRole] = useState<Profile['role']>(existingProfile?.role ?? 'partner');
  const needsScopes = role==='partner';
  const [scopes,setScopes] = useState<Scope[]>(existingProfile?.scopes.length?existingProfile.scopes:[{supplier:'',material:''}]);
  const [allocations,setAllocations] = useState(editingReceipt?.allocations.map(row=>({entry:row.entry,amount:quantityInputValue(row.quantity),close:row.close}))
    ?? [{entry:initial?.id || '',amount:'',close:false}]);
  const [error,setError] = useState('');
  const [saving,setSaving] = useState(false);
  const requestId = useRef('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  const chosen = data.materials.find(m=>m.id===material);
  const canSchedule = Boolean(supplier && chosen && allowed(profile,{supplier,material}));
  const plannedEntries = kind==='entryMonth' && canSchedule ? planningDays.flatMap(({iso})=>{
    const raw = dailyQuantities[iso]?.trim();
    if (!raw || calendar.holidays.includes(iso)) return [];
    const quantity = parseQuantity(raw);
    return quantity===0 ? [] : [{date:iso,quantity}];
  }) : [];
  const plannedTotal = round(plannedEntries.reduce((sum,{quantity})=>validPlannedQuantity(quantity)?sum+round(quantity):sum,0));
  const conversion = data.conversions.find(c=>c.supplier===supplier && c.material===material);
  const sameMovementScope = movement?.supplier===supplier && movement.material===material;
  const matchingUnit = kind==='receipt' && [sameMovementScope ? editingReceipt?.unit : undefined,chosen?.unit,conversion?.unit].find(option=>
    option && (catalogUnit(option) ?? option)===(catalogUnit(unit) ?? unit));
  const actualUnit = matchingUnit || unit || chosen?.unit || '';
  const retainedFactor = editingReceipt && sameMovementScope && editingReceipt.unit===actualUnit ? editingReceipt : undefined;
  const factor = retainedFactor ? retainedFactor.operation==='identity'?undefined:retainedFactor :
    actualUnit === conversion?.unit && actualUnit !== chosen?.unit ? conversion : undefined;
  const missingReceiptConversion = kind==='receipt' && !!chosen && actualUnit !== chosen.unit && !factor && !retainedFactor;
  const amount = parseQuantity(quantity);
  const convert = round(!factor ? amount : factor.operation==='divide' ? amount/factor.factor : amount*factor.factor);
  const unallocated = round(convert-allocations.reduce((sum,row)=>sum+(row.entry ? parseQuantity(row.amount)||0 : 0),0));
  const previousAllocations = new Map(editingReceipt?.allocations.map(row=>[row.entry,row]));
  const balanceFor = (entry:Data['entries'][number]) => round(entry.quantity-received(data,entry.id)+(previousAllocations.get(entry.id)?.quantity ?? 0));
  const available = data.entries.filter(entry=>entry.supplier===supplier && entry.material===material &&
    (previousAllocations.has(entry.id) || (!entry.canceled && !entry.closed && balanceFor(entry)>0))).sort((a,b)=>a.date.localeCompare(b.date));
  const kindsWithScope = ['receipt','entry','entryMonth','shipment','conversion'];
  const scoped = !deleting && kindsWithScope.includes(kind);
  const title = pendingShipment ? 'Aprovar recebimento' : catalog && deleting ? catalog.deleteTitle : catalog && (id || previousScope) ? catalog.editTitle :
    kind==='profile'&&existingProfile ? 'Editar perfil' : kind==='setProfileActive'&&operation.active ? 'Reativar acesso' :
    movement ? kind==='shipment'?'Editar entrega':'Editar recebido' : kind==='setHolidayActive'&&operation.active ? 'Reativar feriado' : titles[kind];
  const permanentDeletion = Object.hasOwn(permanentDeletionTitles,kind);
  const submitLabel = deleting || permanentDeletion ? 'Confirmar exclusão' : kind==='rejectShipment'||kind==='undoShipmentRejection'||kind==='cancel'||kind==='revoke'||kind==='setProfileActive'||kind==='setHolidayActive' ? title :
    pendingShipment ? 'Aprovar recebimento' : kind==='entryMonth' ? 'Salvar programação' : 'Salvar registro';
  const catalogName = kind==='material' && existingMaterial ? `${existingMaterial.name} (${existingMaterial.id})` :
    kind==='supplier' ? id : existingGroup ? existingGroup.name : existingHoliday ? `${existingHoliday.description} (${dateLabel(existingHoliday.date)})` :
    previousScope && `${previousScope.supplier} / ${data.materials.find(m=>m.id===previousScope.material)?.name ?? previousScope.material}`;
  const readonly = kind==='receiptDetails';
  const linkedDelivery = editingReceipt && data.shipments.find(record=>record.id===editingReceipt.shipment);
  const sourceDelivery = shipment ?? pendingShipment;
  const detailsDelivery = readonly ? data.shipments.find(record=>record.id===(receipt?.shipment ?? operation.shipmentId)) : undefined;
  const detailsRecord = readonly ? receipt ?? detailsDelivery : undefined;
  const detailsMaterial = detailsRecord && data.materials.find(record=>record.id===detailsRecord.material);
  const updateAllocation = (index:number, update:Partial<typeof allocations[number]>)=>setAllocations(rows=>rows.map((r,i)=>i===index?{...r,...update}:r));
  function selectOrder(index:number,entryId:string) {
    const entry = available.find(order=>order.id===entryId);
    if (!pendingShipment || !entry || missingReceiptConversion || !Number.isFinite(convert) || convert<=0) {
      updateAllocation(index,{entry:entryId,close:false});
      return;
    }
    setAllocations(rows=>{
      const otherRows = rows.filter((_,i)=>i!==index);
      const remaining = round(convert-otherRows.reduce((sum,row)=>sum+(row.entry ? parseQuantity(row.amount)||0 : 0),0));
      const hasAnotherOrder = available.some(order=>order.id!==entryId && !otherRows.some(row=>row.entry===order.id));
      const balance = balanceFor(entry);
      const suggested = hasAnotherOrder ? Math.min(remaining,balance) : remaining;
      const next = rows.map((row,i)=>i===index
        ? {entry:entryId,amount:suggested>0 ? quantityInputValue(suggested) : '',close:false} : row);
      if (hasAnotherOrder && remaining>balance && next.every(row=>row.entry)) {
        next.push({entry:'',amount:'',close:false});
      }
      return next;
    });
  }
  function changeScope(nextSupplier:string,nextMaterial:string) {
    setSupplier(nextSupplier);
    setMaterial(nextMaterial);
    setUnit('');
    if(kind==='receipt')setAllocations([{entry:'',amount:'',close:false}]);
  }
  function changeSupplier(nextSupplier:string) {
    const keepMaterial = kind==='entryMonth' && (!nextSupplier || allowed(profile,{supplier:nextSupplier,material}));
    changeScope(nextSupplier,keepMaterial ? material : '');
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
    if (saving) return;
    setError('');
    const fields = new FormData(event.currentTarget);
    const form = Object.fromEntries(fields.entries());
    if (!requestId.current) requestId.current = crypto.randomUUID();
    const input:Record<string,unknown> = {...form,action:deleting && catalog ? catalog.deleteAction : kind,id,month,requestId:requestId.current};
    if (kind==='pdfMaterialGroup' && !deleting) {
      if (!groupMaterialIds.length) {
        setError('Selecione pelo menos um material cadastrado.');
        return;
      }
      input.materialIds = groupMaterialIds;
      input.materialsPerPage = Number(form.materialsPerPage);
    }
    if (scoped) Object.assign(input,{supplier,material});
    if (kind==='entry') input.quantity = parseQuantity(String(form.quantity));
    if (kind==='entryMonth') {
      planningDays.forEach(({iso})=>delete input[iso]);
      const invalid = plannedEntries.find(({quantity})=>!validPlannedQuantity(quantity));
      if (invalid || !plannedEntries.length) {
        setError(invalid ? 'Informe uma quantidade válida para '+dateLabel(invalid.date)+'.' : 'Informe a quantidade de pelo menos um dia.');
        return;
      }
      input.days = plannedEntries;
    }
    if (kind==='conversion' && !deleting) {
      input.factor = parseQuantity(String(form.factor));
      if (previousScope) Object.assign(input,{previousSupplier:previousScope.supplier,previousMaterial:previousScope.material});
    }
    if (kind==='conversion' && deleting) Object.assign(input,previousScope);
    if (kind==='shipment'||kind==='receipt') input.quantity = amount;
    if (kind==='receipt') input.unit = actualUnit;
    if (kind==='receipt') {
      if (editingReceipt) {
        input.receiptId = editingReceipt.id;
        input.shipment = editingReceipt.shipment;
      }
      if (pendingShipment) input.approveShipment = pendingShipment.id;
      input.allocations = allocations.map(a=>({entry:a.entry,quantity:parseQuantity(a.amount),close:a.close}));
      if (nf.trim() && editingReceipt?.unit===actualUnit) input.invoicedQuantity = editingReceipt.invoicedQuantity;
    }
    if (kind==='revoke') input.email = id;
    if (kind==='clearHistory') input.historyIds = operation.historyIds;
    if (kind==='setProfileActive'||kind==='setHolidayActive') input.active = operation.active;
    if (kind==='profile') Object.assign(input,{role,scopes:needsScopes?scopes:[]});
    setSaving(true);
    try {await onSave(input);onClose();}
    catch(error){setError(error instanceof Error ? error.message:'Não foi possível salvar.');}
    finally{setSaving(false);}
  }
  return <dialog ref={dialog} className={kind==='entryMonth'?'dialog planning-dialog':'dialog'} aria-labelledby="operation-title" onCancel={e=>{e.preventDefault();if(!saving)onClose();}} onClick={e=>{if(e.target===dialog.current&&!saving)onClose();}}>
    <form className="dialog-content" onSubmit={submit}>
      <div className="dialog-head"><h2 id="operation-title">{title}</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={saving} onClick={onClose}><X size={20}/></button></div>
      <div className="form-content">
        {scoped && <div className="form-grid">
          <Field label="Fornecedor"><select value={supplier} required disabled={!!pendingShipment} onChange={e=>changeSupplier(e.target.value)}><option value="">Selecione um fornecedor</option>{data.suppliers.filter(s=>hasOperationalAccess(profile)||profile.scopes.some(p=>p.supplier===s)).map(s=><option key={s}>{s}</option>)}</select></Field>
          <Field label="Material"><select value={material} required disabled={!!pendingShipment} onChange={e=>changeScope(supplier,e.target.value)}><option value="">Selecione um material</option>{data.materials.filter(m=>allowed(profile,{supplier,material:m.id})).map(m=><option key={m.id} value={m.id}>{m.name} · {m.id}{kind==='entryMonth' ? ' · '+m.unit : ''}</option>)}</select></Field>
        </div>}
        {kind==='entryMonth'&&<fieldset className="planning-calendar" disabled={!canSchedule || saving}>
          <legend>{monthLabel(month)}</legend>
          <div className="planning-scroll">
            <div className="planning-grid" inert={!canSchedule}>
              {['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'].map(day=><span key={day} className="planning-weekday" aria-hidden="true">{day}</span>)}
              {planningDays.map(({iso,day,weekday})=>{
                const holiday = calendar.holidays.includes(iso);
                return <label key={iso} className={holiday?'planning-day planning-holiday':'planning-day'}
                  style={day===1 ? {gridColumnStart:weekday+1} : undefined}>
                  <span>Dia {String(day).padStart(2,'0')}</span>
                  <input name={iso} inputMode="decimal" maxLength={18} placeholder="0,000" disabled={!canSchedule || holiday || saving} value={dailyQuantities[iso] ?? ''}
                    onChange={event=>setDailyQuantities({...dailyQuantities,[iso]:event.target.value})}
                    aria-label={`Quantidade em ${dateLabel(iso)}${chosen ? ' ('+chosen.unit+')' : ''}${holiday?' — feriado':''}`}/>
                </label>;
              })}
            </div>
          </div>
        </fieldset>}
        {kind==='entry'&&<div className="form-grid"><Field label="Data prevista"><Input name="date" type="date" initial={initial?.date || month+'-01'}/></Field><Field label={chosen?'Quantidade programada ('+chosen.unit+')':'Quantidade programada'}><Quantity initial={initial?.quantity}/></Field></div>}
        {(kind==='receipt'||kind==='shipment')&&<>
          <div className="form-grid">
            <Field label="Quantidade na nota fiscal"><input value={quantity} onChange={e=>setQuantity(e.target.value)} inputMode="decimal" placeholder="0,000" required/></Field>
            <Field label="Unidade na nota fiscal">{kind==='shipment' ? <CatalogUnitSelect initial={shipment?.unit}/> :
              <CatalogUnitSelect key={JSON.stringify([supplier,material])} initial={actualUnit} onChange={setUnit}/>}</Field>
            <Field label="Número da nota fiscal"><input name="nf" value={nf} onChange={e=>setNf(e.target.value)} maxLength={180} placeholder="Opcional"/></Field>
            <Field label="Número do frete"><Input name="freight" initial={movement?.freight} optional placeholder="Opcional"/></Field>
            {kind==='shipment'&&<Field label="Observações" wide><textarea name="notes" rows={3} maxLength={1000} defaultValue={shipment?.notes} placeholder="Opcional"/></Field>}
            <Field label="Data de entrega"><Input name="date" type="date" initial={editingReceipt?.date ?? (sourceDelivery ? deliveryDate(sourceDelivery) : today())}/></Field>
            <Field label="Registrado por"><input className="delivery-author" value={shipment?.author ?? pendingShipment?.author ?? linkedDelivery?.author ?? editingReceipt?.author ?? profile.name} disabled/></Field>
          </div>
          {kind==='receipt'&& <div className="allocation">
            <div className="allocation-title">
              <h3>Relacione a um pedido</h3>
              <button type="button" className="text-button" onClick={()=>setAllocations(rows=>[...rows,{entry:'',amount:'',close:false}])}><Plus size={15}/> Adicionar outro pedido</button>
            </div>
            {pendingShipment && !available.length && <p className="info">Nenhuma linha com saldo pendente para este fornecedor e material. Cadastre uma programação para aprovar o recebimento.</p>}
            {missingReceiptConversion && <p className="info">Cadastre a conversão para a unidade informada ou lance a quantidade recebida na unidade da programação.</p>}
            {allocations.map((a,i)=>{
              const entry=available.find(e=>e.id===a.entry);
              const balance=entry?balanceFor(entry):0;
              const allocated=parseQuantity(a.amount);
              const difference=round(balance-allocated);
              const excess = difference<0 ? -difference :
                pendingShipment && !missingReceiptConversion && difference===0 && unallocated>0 ? unallocated : 0;
              return <div className="allocation-row" key={i}><div className="form-grid allocation-grid">
                <Field label="Pedidos"><select required value={a.entry} onChange={e=>selectOrder(i,e.target.value)}><option value="">Selecione</option>{available.filter(e=>e.id===a.entry||!allocations.some(other=>other.entry===e.id)).map(e=><option key={e.id} value={e.id}>{dateLabel(e.date)} · Saldo {fmt(balanceFor(e))} {chosen?.unit}</option>)}</select></Field>
                <Field label="Quantidade a abater"><input required value={a.amount} onChange={e=>{
                  const nextAmount=parseQuantity(e.target.value);
                  updateAllocation(i,{amount:e.target.value,close:nextAmount>0 && Math.sign(round(balance-nextAmount))===Math.sign(difference) && a.close});
                }} inputMode="decimal" placeholder="0,000"/></Field>
                {allocations.length>1&&<button type="button" className="icon-button danger" aria-label="Remover baixa" onClick={()=>setAllocations(allocations.filter((_,index)=>index!==i))}><Trash2 size={17}/></button>}
              </div>
              {entry&&allocated>0&&difference>0&&<label className="check">
                <input type="checkbox" checked={a.close} onChange={e=>updateAllocation(i,{close:e.target.checked})}/>
                Encerrar saldo restante de {fmt(difference)} {chosen?.unit}
              </label>}
              {entry&&allocated>0&&excess>0&&<label className="check">
                <input type="checkbox" checked={a.close} onChange={e=>{
                  const close=e.target.checked;
                  if (!pendingShipment) {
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
                Encerrar pedido com excedente de {fmt(excess)} {chosen?.unit}
              </label>}
              </div>;
            })}
          </div>}
        </>}
        {kind==='pdfMaterialGroup'&&!deleting&&<>
          <Field label="Nome do grupo"><Input name="name" initial={existingGroup?.name}/></Field>
          <Field label="Máximo de materiais por página">
            <input name="materialsPerPage" type="number" min={1} max={MAX_MATERIALS_PER_PAGE} defaultValue={existingGroup?.materialsPerPage ?? MAX_MATERIALS_PER_PAGE} required/>
          </Field>
          <div className="report-material-picker">
            <select aria-label="Selecionar material para o grupo" value={groupMaterialChoice} disabled={!availableGroupMaterials.length} onChange={event=>setGroupMaterialChoice(event.target.value)}>
              <option value="">{availableGroupMaterials.length ? 'Selecione um material' : 'Nenhum material disponível'}</option>
              {availableGroupMaterials.map(item=><option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}
            </select>
            <button type="button" className="button" disabled={!groupMaterialChoice} onClick={addGroupMaterial}><Plus size={16} aria-hidden="true"/> Adicionar</button>
          </div>
          {groupMaterialIds.length>0&&<fieldset className="report-group-materials">
            <legend>Ordem no relatório</legend>
            <ol className="report-material-order">
              {groupMaterialIds.map((id,index)=>{
                const name = data.materials.find(item=>item.id===id)?.name ?? id;
                return <li key={id}><div><span>{name} · {id}</span><div>
                  <button type="button" className="icon-button" aria-label={`Mover ${name} para cima`} disabled={index===0} onClick={()=>moveGroupMaterial(index,-1)}><ArrowUp size={16}/></button>
                  <button type="button" className="icon-button" aria-label={`Mover ${name} para baixo`} disabled={index===groupMaterialIds.length-1} onClick={()=>moveGroupMaterial(index,1)}><ArrowDown size={16}/></button>
                  <button type="button" className="icon-button" aria-label={`Remover ${name} do grupo`} onClick={()=>setGroupMaterialIds(ids=>ids.filter(materialId=>materialId!==id))}><Trash2 size={16}/></button>
                </div></div></li>;
              })}
            </ol>
          </fieldset>}
        </>}
        {kind==='material'&&!deleting&&<div className="form-grid">
          <Field label="Código"><Input name="code" placeholder="Informe o código" initial={existingMaterial?.id}/></Field>
          <Field label="Unidade"><CatalogUnitSelect initial={existingMaterial?.unit}/></Field>
          <Field label="Nome do material"><Input name="name" placeholder="Informe o material" initial={existingMaterial?.name}/></Field>
          <Field label="Tipo de material"><select name="type" defaultValue={existingMaterial?.type ?? ''} required={!existingMaterial || Boolean(existingMaterial.type)}>
            <option value="" disabled={!existingMaterial || Boolean(existingMaterial.type)}>{existingMaterial && !existingMaterial.type ? 'Sem tipo definido' : 'Selecione um tipo'}</option>
            {MATERIAL_TYPES.map(type=><option key={type}>{type}</option>)}
          </select></Field>
        </div>}
        {kind==='supplier'&&!deleting&&<div className="form-grid">
          <Field label="Código"><Input name="code" placeholder="Informe o código" initial={existingSupplier?.code} optional/></Field>
          <Field label="Nome do fornecedor"><Input name="name" placeholder="Informe o fornecedor" initial={id}/></Field>
          <Field label="Nome do responsável" wide><Input name="responsible" placeholder="Informe o responsável" initial={existingSupplier?.responsible} optional/></Field>
          <Field label="E-mail"><Input name="email" type="email" placeholder="ana@email.com.br" initial={existingSupplier?.email} optional/></Field>
          <Field label="Contato"><Input name="contact" type="tel" placeholder="11 98765-4321" initial={existingSupplier?.contact} optional/></Field>
        </div>}
        {kind==='conversion'&&!deleting&&<div className="form-grid">
          <Field label="Unidade do fornecedor"><CatalogUnitSelect initial={existingConversion?.unit}/></Field>
          <Field label="Fator"><Quantity name="factor" placeholder="Informe o valor" initial={existingConversion?.factor}/></Field>
          <Field label="Operação aplicada à quantidade" wide><select name="operation" defaultValue={existingConversion?.operation}><option value="divide">Divisão</option><option value="multiply">Multiplicação</option></select></Field>
        </div>}
        {deleting&&catalog&&<p>Excluir {catalog.subject} <strong>{catalogName}</strong>?</p>}
        {kind==='profile'&&<>
          <div className="form-grid">
            <Field label="Tipo de acesso"><select value={role==='operator'?'partner':role} onChange={e=>setRole(e.target.value as Profile['role'])}>{Object.entries(accessOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="Nome do perfil"><Input name="name" initial={existingProfile?.name} placeholder="Informe o nome do perfil"/></Field>
            <Field label="E-mail autorizado" wide={!showTemporaryPassword}><Input name="email" type="email" initial={existingProfile?.email} placeholder="contato@empresa.com.br"/></Field>
            {showTemporaryPassword&&<Field label="Senha temporária"><input name="password" type="password" autoComplete="new-password" placeholder="Informe a senha temporária" required/></Field>}
          </div>
          {needsScopes&&<div className="allocation permissions">
            <div className="allocation-title permission-heading">
              <h3>Permissões de acesso</h3>
              <button type="button" className="text-button" onClick={()=>setScopes([...scopes,{supplier:'',material:''}])}><Plus size={15}/> Adicionar permissão</button>
            </div>
            {scopes.map((s,i)=><div key={i} className="form-grid allocation-grid">
              <Field label="Fornecedor"><select required value={s.supplier} onChange={e=>setScopes(scopes.map((other,j)=>j===i?{...other,supplier:e.target.value}:other))}><option value="" disabled>Selecione o fornecedor</option>{data.suppliers.map(s=><option key={s}>{s}</option>)}</select></Field>
              <Field label="Material"><select required value={s.material} onChange={e=>setScopes(scopes.map((other,j)=>j===i?{...other,material:e.target.value}:other))}><option value="" disabled>Selecione o material</option>{data.materials.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
              {scopes.length>1&&<button type="button" className="icon-button danger" aria-label="Remover permissão" onClick={()=>setScopes(scopes.filter((_,j)=>i!==j))}><Trash2 size={17}/></button>}
            </div>)}
          </div>}
        </>}
        {kind==='calendar'&&<div className="form-grid">
          <Field label="Turnos"><Input name="shifts" type="number" initial={calendar.shifts}/></Field>
          <Field label="Dias de segunda a sexta"><Input name="weekdays" type="number" initial={calendar.weekdays} optional placeholder="Calcular automaticamente"/></Field>
          <Field label="Sábados"><Input name="saturdays" type="number" initial={calendar.saturdays} optional placeholder="Calcular automaticamente"/></Field>
        </div>}
        {kind==='holiday'&&!deleting&&<div className="form-grid">
          <Field label="Recorrência"><select name="annual" value={String(annualHoliday)} onChange={e=>setAnnualHoliday(e.target.value==='true')}>
            <option value="false">Data única</option>
            <option value="true">Todos os anos</option>
          </select></Field>
          <Field label="Data"><Input name="date" type="date" initial={existingHoliday?.annual
            ? `${existingHoliday.date==='02-29' ? '2000' : month.slice(0,4)}-${existingHoliday.date}` : existingHoliday?.date}/></Field>
          <Field label="Nome do feriado" wide><Input name="description" placeholder="Descreva o feriado" initial={existingHoliday?.description}/></Field>
        </div>}
        {permanentDeletion&&<>
          {kind==='deleteEntry'&&<p>A programação de <strong>{initial?.supplier}</strong> em {initial && dateLabel(initial.date)} será removida também de versões salvas anteriormente. Exclua os recebimentos vinculados primeiro.</p>}
          {(kind==='deleteShipment'||kind==='deleteShipmentLogged')&&<p>A entrega de <strong>{shipment?.supplier}</strong> em {shipment && dateLabel(deliveryDate(shipment))} será excluída. Os registros vinculados serão mantidos e ficarão sem o vínculo com essa entrega.</p>}
          {(kind==='deleteReceipt'||kind==='deleteReceiptLogged')&&<p>O recebimento de <strong>{receipt?.supplier}</strong> em {receipt && dateLabel(receipt.date)} será excluído e suas baixas serão estornadas.</p>}
          {kind==='clearHistory'&&<p>{operation.historyIds.length===1
            ? 'O registro selecionado será apagado do histórico.'
            : `Os ${operation.historyIds.length} registros selecionados serão apagados do histórico.`}</p>}
          {kind!=='deleteShipmentLogged'&&kind!=='deleteReceiptLogged'&&
            <p>Esta exclusão é definitiva e não gera um novo registro no histórico.</p>}
        </>}
        {kind==='cancel'&&<p>Cancelar a programação de {initial?.supplier} em {initial?dateLabel(initial.date):''}? O registro ficará disponível no histórico.</p>}
        {kind==='rejectShipment'&&shipment&&<p>Reprovar a entrega de <strong>{shipment.supplier}</strong> de {dateLabel(deliveryDate(shipment))}? Ela ficará registrada como reprovada.</p>}
        {kind==='undoShipmentRejection'&&shipment&&<p>A entrega de <strong>{shipment.supplier}</strong> de {dateLabel(deliveryDate(shipment))} voltará a aguardar aprovação.</p>}
        {kind==='resetPassword'&&<>
          <p>Defina uma senha temporária para <b>{existingProfile?.email}</b></p>
          <Field label="Nova senha temporária"><input name="password" type="password" autoComplete="new-password" placeholder="Informe a nova senha temporária" required/></Field>
        </>}
        {kind==='revoke'&&<p>Revogar o acesso de <b>{existingProfile?.name}</b>? O histórico dos lançamentos continuará disponível</p>}
        {kind==='setProfileActive'&&<p>{title} de <strong>{existingProfile?.name}</strong>? {!operation.active&&'As sessões desse perfil serão encerradas.'}</p>}
        {kind==='setHolidayActive'&&<p>{title} <strong>{catalogName}</strong>?</p>}
        {detailsRecord&&<>
          <div className="form-grid">
            <Field label="Fornecedor"><input readOnly value={detailsRecord.supplier}/></Field>
            <Field label="Material"><input readOnly value={detailsMaterial ? `${detailsMaterial.name} · ${detailsMaterial.id}` : detailsRecord.material}/></Field>
            <Field label="Quantidade na nota fiscal"><input readOnly value={fmt(receipt?.invoicedQuantity ?? detailsRecord.quantity)}/></Field>
            <Field label="Unidade na nota fiscal"><input readOnly value={REGISTERED_UNITS.find(unit=>unit.value===catalogUnit(detailsRecord.unit))?.label ?? detailsRecord.unit}/></Field>
            <Field label="Número da nota fiscal"><input readOnly value={detailsRecord.nf || '—'}/></Field>
            <Field label="Número do frete"><input readOnly value={detailsRecord.freight || '—'}/></Field>
            <Field label="Data de entrega"><input readOnly value={dateLabel(receipt?.date ?? (detailsDelivery ? deliveryDate(detailsDelivery) : detailsRecord.date))}/></Field>
            <Field label="Registrado por"><input readOnly value={detailsDelivery?.author ?? detailsRecord.author}/></Field>
            {receipt&&<Field label="Quantidade final"><input readOnly value={`${fmt(receipt.converted)} ${detailsMaterial?.unit ?? ''}`.trim()}/></Field>}
            {receipt&&<Field label="Fator aplicado"><input readOnly value={receipt.operation==='identity' ? '× 1' : `${receipt.operation==='divide'?'÷':'×'} ${fmt(receipt.factor,8)}`}/></Field>}
          </div>
          <div className="allocation">
            <div className="allocation-title"><h3>Pedidos vinculados</h3></div>
            {receipt?.allocations.length ? receipt.allocations.map(allocation=>{
              const entry=data.entries.find(record=>record.id===allocation.entry);
              const orderDate=entry ? dateLabel(entry.date) : 'Pedido indisponível';
              const unit=detailsMaterial?.unit ?? '';
              return <div className="allocation-row" key={allocation.entry}>
                <div className="form-grid">
                  <Field label="Pedidos"><input readOnly value={allocation.balanceBefore===undefined ? orderDate : `${orderDate} · Saldo ${fmt(allocation.balanceBefore)} ${unit}`.trim()}/></Field>
                  <Field label="Quantidade a abater"><input readOnly value={`${fmt(allocation.quantity)} ${unit}`.trim()}/></Field>
                </div>
                {allocation.close&&<p className="info">Encerramento confirmado</p>}
              </div>;
            }) : <p className="info">Nenhum pedido vinculado.</p>}
          </div>
        </>}
        {error&&<div className="form-error" role="alert">{error}</div>}
      </div>
      <div className="dialog-footer">
        {kind==='entryMonth'&&<output className="planning-total">{canSchedule
          ? <>Total informado<strong>{fmt(plannedTotal)}{chosen ? ' '+chosen.unit : ''}</strong></>
          : 'Selecione o fornecedor e o material para preencher as quantidades'}</output>}
        {kind==='holiday'&&!deleting&&annualHoliday&&<small className="holiday-note">O ano escolhido não afeta a recorrência.</small>}
        <button type="button" className="button" disabled={saving} onClick={onClose}>{readonly?'Fechar':'Cancelar'}</button>
        {!readonly&&<button type="submit" className="button primary" disabled={saving || missingReceiptConversion || (!!pendingShipment && !available.length)}>{saving ? deleting||permanentDeletion?'Excluindo…':'Salvando…' : submitLabel}</button>}</div>
    </form>
  </dialog>;
}
