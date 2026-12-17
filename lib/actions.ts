import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { allowed, canManageOperation, canManageProfiles, canManageReportGroups, dateLabel, formatCode, getOrderType, getSupplierDetails, hasAdministrationAccess, hasOperationalAccess, hasPlanningLinks, MATERIAL_TYPES, MAX_MATERIALS_PER_PAGE, orderTypes, pendingDeliveryQuantities, productionDayBlock, productionDayLabels, PROFILE_ROLES, received, REGISTERED_UNITS, round, shipmentQuantityInMaterialUnit, supplierMaterialAvailable, type Data, type Entry, type Receipt, type HistoryCategory, type Profile, type Scope, type Allocation, type Conversion, type Shipment, type SupplierDetails } from './model';
import { CATALOG_NAME_LIMIT, movementNumberInputs, orderTypeInput, productionDayExceptionInput, separateForZeroingInput } from './form-input';
import { publishOperationalNotification, removeNotificationRecipient, renameNotificationScope } from './notifications';
import { ForbiddenError, isBootstrapAdmin, UserError } from './server';
type Input = Record<string, unknown>;
const textInput = z.string().trim();
const requiredText = textInput.min(1).max(180);
const quantityInput = z.union([z.number(),z.string().transform(Number)]).pipe(z.number().positive().max(1e10));
const dateInput = z.iso.date();
const inputObject = z.record(z.string(),z.unknown());
export const operationInput = z.looseObject({
  action:textInput.min(1), id:textInput.optional(), email:textInput.optional(),
  requestId:textInput.optional(), password:z.string().optional()
});
const value = (input:Input,key:string) => textInput.safeParse(input[key]).data ?? '';
function need(condition:unknown, message:string): asserts condition { if (!condition) throw new UserError(message); }
function readMovementNumbers(data:Data,input:Input,supplier:string,shipmentId?:string) {
  const read = (field:keyof typeof movementNumberInputs) => {
    const result = movementNumberInputs[field].safeParse(input[field]);
    if (!result.success) throw new UserError(result.error.issues[0].message);
    return result.data ?? '';
  };
  const nf = read('nf');
  const freight = read('freight');
  const key = (number:string) => number.trim().replace(/^(\d{1,3}(?:\.\d{3})+)$/, grouped=>grouped.replaceAll('.',''))
    .replace(/^0+(?=\d)/,'');
  const records = [
    ...data.shipments.filter(record=>record.supplier===supplier && record.id!==shipmentId),
    ...data.receipts.filter(record=>record.supplier===supplier && record.shipment!==shipmentId)
  ];
  const invoiceKey = key(nf);
  const freightKey = key(freight);
  need(!nf || !records.some(record=>key(record.nf)===invoiceKey),'Já existe uma nota fiscal com esse número para este fornecedor');
  need(!freight || !records.some(record=>key(record.freight)===freightKey),'Já existe um frete com esse número para este fornecedor');
  return {nf,freight};
}
function required(input:Input,key:string,label:string) {
  const result = requiredText.safeParse(input[key]);
  need(result.success, 'Informe ' + label);
  return result.data;
}
function supplierDetail(input:Input,key:keyof SupplierDetails,label:string,previous?:SupplierDetails) {
  if (!Object.hasOwn(input,key)) return previous?.[key] ?? '';
  const result = textInput.max(180).safeParse(input[key]);
  need(result.success, 'Informe ' + label + ' com até 180 caracteres');
  return result.data;
}
function number(input:Input,key:string) {
  const result = quantityInput.safeParse(input[key]);
  need(result.success,'Informe uma quantidade ou fator válido');
  return result.data;
}
function date(input:Input,key:string) {
  const text = value(input,key);
  need(dateInput.safeParse(text).success,'Informe uma data válida');
  return text;
}
function month(input:Input) {
  return date({d:value(input,'month')+'-01'},'d').slice(0,7);
}
function requireProductionDay(data:Data,day:string) {
  const block = productionDayBlock(data,day);
  need(!block,`${dateLabel(day)}: ${block==='Feriado' ? 'feriado' : 'dia bloqueado para produção'}`);
}
function readOrderType(input:Input,previous?:Entry) {
  const result = orderTypeInput.safeParse(input.orderType);
  need(result.success,'Selecione o tipo de pedido');
  return result.data ?? getOrderType(previous);
}
function same(a:Scope,b:Scope) { return a.supplier === b.supplier && a.material === b.material; }
function scope(data:Data,input:unknown,profile:Profile): Scope {
  const result = inputObject.safeParse(input);
  need(result.success,'Selecione um fornecedor e material autorizados');
  const fields = result.data;
  const item = {supplier:value(fields,'supplier'),material:value(fields,'material')};
  need(data.suppliers.includes(item.supplier) && data.materials.some(m => m.id === item.material) && allowed(profile,item),'Selecione um fornecedor e material autorizados');
  return item;
}
function registeredUnit(input:Input) {
  const unit = value(input,'unit');
  need(REGISTERED_UNITS.some(option=>option.value===unit),'Selecione uma unidade da lista');
  return unit;
}
function usedInOperations(data:Data,field:keyof Scope,key:string) {
  return data.entries.some(item=>item[field]===key) || data.shipments.some(item=>item[field]===key) || data.receipts.some(item=>item[field]===key);
}
function hasCatalogLinks(data:Data,field:keyof Scope,key:string) {
  return usedInOperations(data,field,key) || data.conversions.some(item=>item[field]===key) ||
    data.profiles.some(profile=>profile.scopes.some(item=>item[field]===key));
}
function renameReferences(data:Data,field:keyof Scope,previous:string,next:string) {
  if (previous === next) return;
  const rename = <T extends Scope>(items:T[]) => items.map(item=>item[field]===previous ? {...item,[field]:next} : item);
  data.entries = rename(data.entries);
  data.shipments = rename(data.shipments);
  data.receipts = rename(data.receipts);
  data.conversions = rename(data.conversions);
  data.supplierMaterials = rename(data.supplierMaterials);
  data.profiles = data.profiles.map(profile=>({...profile,scopes:rename(profile.scopes)}));
  renameNotificationScope(data,field,previous,next);
}
function describeConversion(conversion:Conversion) {
  const {material,supplier,unit,operation,factor} = conversion;
  return `${formatCode(material)} / ${supplier} · ${unit} ${operation==='divide' ? '÷' : '×'} ${factor}`;
}
export const profileActions = new Set(['profile','resetPassword','setProfileActive','revoke']);
const administrationActions = new Set([
  'material','deleteMaterial','supplier','deleteSupplier','conversion','deleteConversion',
  'supplierMaterial','deleteSupplierMaterial',
  'holiday','setHolidayActive','deleteHoliday','productionDayException','deleteProductionDayException'
]);
function notifyDeliveryDecision(data:Data,profile:Profile,shipment:Shipment,trigger:'deliveryApproved'|'deliveryRejected') {
  const {date,quantity,unit,creatorId} = shipment;
  publishOperationalNotification(data,profile,{trigger,scope:shipment,creatorId,date,quantity,unit});
}
function removeShipment(data:Data,key:string) {
  need(!data.receipts.some(receipt=>receipt.shipment===key),
    'Não é possível excluir esta entrega porque existe um recebimento aprovado vinculado');
  data.shipments = data.shipments.filter(shipment=>shipment.id!==key);
}
function removeReceipt(data:Data,receipt:Receipt) {
  data.receipts = data.receipts.filter(item=>item.id!==receipt.id);
  const closingEntries = new Set(receipt.allocations.filter(allocation=>allocation.close).map(allocation=>allocation.entry));
  for (const entry of data.entries) {
    if (closingEntries.has(entry.id) && !data.receipts.some(item=>item.allocations.some(allocation=>allocation.entry===entry.id && allocation.close))) {
      entry.closed = false;
    }
  }
}
const historyCategories:Partial<Record<string,HistoryCategory>> = {
  entry:'Programação',entryMonth:'Programação',cancel:'Programação',undoCancel:'Programação',deleteEntry:'Programação',
  shipment:'Entregas',deleteShipmentLogged:'Entregas',rejectShipment:'Recebidos',undoShipmentRejection:'Recebidos',receipt:'Recebidos',deleteReceiptLogged:'Recebidos',
  material:'Cadastros',deleteMaterial:'Cadastros',supplier:'Cadastros',deleteSupplier:'Cadastros',
  supplierMaterial:'Cadastros',deleteSupplierMaterial:'Cadastros',
  conversion:'Cadastros',deleteConversion:'Cadastros',holiday:'Cadastros',setHolidayActive:'Cadastros',deleteHoliday:'Cadastros',
  productionDayException:'Cadastros',deleteProductionDayException:'Cadastros',
  profile:'Perfis de acesso',resetPassword:'Perfis de acesso',setProfileActive:'Perfis de acesso',revoke:'Perfis de acesso',
  pdfMaterialGroup:'Relatórios',deletePdfMaterialGroup:'Relatórios'
};
export function apply(data:Data,profile:Profile,input:Input) {
  need(operationInput.safeParse(input).success,'Dados de registro inválidos');
  const action = value(input,'action');
  const section = historyCategories[action];
  if (((profileActions.has(action) || action==='deleteEntry' || action==='clearHistory') && !canManageProfiles(profile)) ||
      (administrationActions.has(action) && !hasAdministrationAccess(profile)) ||
      (section==='Relatórios' && !canManageReportGroups(profile)) ||
      ((section==='Programação' || section==='Entregas' || section==='Recebidos') && !canManageOperation(profile,section))) {
    throw new ForbiddenError('Seu perfil não pode realizar essa operação');
  }
  if (action==='clearHistory') {
    const ids = z.array(z.string().min(1).max(80)).nonempty().safeParse(input.historyIds);
    need(ids.success,'Selecione os registros do histórico a excluir');
    const selected = new Set(ids.data);
    data.history = data.history.filter(record=>!selected.has(record.id));
    return true;
  }
  need(section,'Operação inválida');
  const requestId = value(input,'requestId');
  if (requestId && data.history.some(h=>h.requestId===requestId && h.email===profile.email)) return false;
  const id = randomUUID();
  const author = profile.name;
  let log = '';
  switch (action) {
    case 'entry': {
      const item = scope(data,input,profile);
      const previous = data.entries.find(e => e.id === value(input,'id'));
      need(!value(input,'id') || previous,'Linha da programação não encontrada');
      need(!previous?.canceled && !previous?.closed,'Linha encerrada ou cancelada');
      need(supplierMaterialAvailable(data,item,previous),'Vincule o material ao fornecedor em Cadastros');
      const orderType = readOrderType(input,previous);
      const quantity = round(number(input,'quantity'));
      need(quantity > 0,'Informe uma quantidade de pelo menos 0,001');
      const plannedDate = date(input,'date');
      const retainsDelivery = previous?.date===plannedDate && same(previous,item) && quantity<=previous.quantity;
      if (!retainsDelivery) requireProductionDay(data,plannedDate);
      if (previous) {
        const actual = received(data,previous.id);
        const committed = round(actual+(pendingDeliveryQuantities(data).get(previous.id) ?? 0));
        need(actual < previous.quantity,'Não é possível editar uma programação concluída');
        need(same(previous,item) || !data.shipments.some(shipment=>shipment.entry===previous.id),
          'Mantenha fornecedor e material da programação vinculada à entrega');
        need(!actual || (same(previous,item) && quantity >= actual),'A programação deve preservar as baixas já registradas');
        need(quantity>=Math.min(previous.quantity,committed),'A programação deve preservar o saldo comprometido pelas entregas registradas');
        log = `Alterou ${formatCode(previous.material)} / ${previous.supplier}: ${previous.date} · ${previous.quantity} · ${orderTypes[getOrderType(previous)]} → ${formatCode(item.material)} / ${item.supplier}: ${plannedDate} · ${quantity} · ${orderTypes[orderType]}`;
        Object.assign(previous,{...item,date:plannedDate,quantity,orderType});
      } else {
        data.entries.push({...item,id,date:plannedDate,quantity,orderType,author});
        publishOperationalNotification(data,profile,{trigger:'planningLineCreated',scope:item,date:plannedDate});
        log = `Incluiu ${formatCode(item.material)} / ${item.supplier}: ${plannedDate} · ${quantity} · ${orderTypes[orderType]}`;
      }
      break;
    }
    case 'entryMonth': {
      const item = scope(data,input,profile);
      need(supplierMaterialAvailable(data,item),'Vincule o material ao fornecedor em Cadastros');
      const orderType = readOrderType(input);
      const selected = month(input);
      const days = z.array(inputObject).min(1).max(31).safeParse(input.days);
      need(days.success,'Informe as quantidades dos dias do mês');
      const seen = new Set<string>();
      const entries = days.data.map(fields=>{
        const plannedDate = date(fields,'date');
        need(plannedDate.startsWith(selected+'-') && !seen.has(plannedDate),'Use dias distintos do mês selecionado');
        requireProductionDay(data,plannedDate);
        seen.add(plannedDate);
        const quantity = round(number(fields,'quantity'));
        need(quantity > 0,'Informe uma quantidade de pelo menos 0,001');
        return {...item,id:randomUUID(),date:plannedDate,quantity,orderType,author};
      });
      data.entries.push(...entries);
      publishOperationalNotification(data,profile,{trigger:'planningCreated',scope:item,month:selected,days:entries.length});
      log = `Incluiu programação de ${formatCode(item.material)} / ${item.supplier} em ${selected} · ${entries.length} dia(s) · ${orderTypes[orderType]}`;
      break;
    }
    case 'deleteEntry': {
      const entry = data.entries.find(record=>record.id===value(input,'id'));
      need(entry,'Programação não encontrada');
      need(!hasPlanningLinks(data,entry.id),'A programação possui entregas ou recebimentos vinculados');
      data.entries = data.entries.filter(record=>record!==entry);
      log = `Excluiu programação de ${formatCode(entry.material)} / ${entry.supplier}: ${entry.date} · ${entry.quantity} · ${orderTypes[getOrderType(entry)]}`;
      break;
    }
    case 'cancel': {
      const entry = data.entries.find(e => e.id === value(input,'id'));
      need(entry && !entry.canceled && !entry.closed && received(data,entry.id) < entry.quantity,'Linha indisponível para cancelamento');
      need(!hasPlanningLinks(data,entry.id),'A programação possui entregas ou recebimentos vinculados');
      entry.canceled = true;
      publishOperationalNotification(data,profile,{trigger:'planningCanceled',scope:entry,date:entry.date});
      log = `Cancelou ${formatCode(entry.material)} / ${entry.supplier}: ${entry.date} · ${entry.quantity} · ${orderTypes[getOrderType(entry)]}`;
      break;
    }
    case 'undoCancel': {
      const entry = data.entries.find(record=>record.id===value(input,'id'));
      need(entry?.canceled,'Selecione uma programação cancelada');
      requireProductionDay(data,entry.date);
      entry.canceled = false;
      log = `Anulou o cancelamento de ${formatCode(entry.material)} / ${entry.supplier}: ${entry.date} · ${entry.quantity} · ${orderTypes[getOrderType(entry)]}`;
      break;
    }
    case 'shipment': {
      const key = value(input,'id');
      const previous = data.shipments.find(record=>record.id===key);
      need(!key || previous,'Entrega não encontrada');
      if (previous && !allowed(profile,previous)) throw new ForbiddenError('Seu perfil não pode alterar esta entrega');
      need(!previous?.rejected,'Não é possível editar esta entrega enquanto ela estiver reprovada');
      need(!previous || !data.receipts.some(receipt=>receipt.shipment===key),
        'Não é possível alterar esta entrega porque existe um recebimento aprovado vinculado');
      const item = scope(data,input,profile);
      need(supplierMaterialAvailable(data,item,previous),'Vincule o material ao fornecedor em Cadastros');
      const entryId = Object.hasOwn(input,'entry') || !previous ? required(input,'entry','o pedido programado') : previous.entry;
      const entry = data.entries.find(e=>e.id===entryId);
      need(entry && same(entry,item),'Selecione a programação correspondente à entrega');
      if (entryId!==previous?.entry) {
        const committed = round(received(data,entry.id)+(pendingDeliveryQuantities(data,previous?.id).get(entry.id) ?? 0));
        need(!entry.canceled && !entry.closed && committed<entry.quantity,
          'A programação está sem saldo disponível para registrar a entrega');
      }
      const notes = value(input,'notes');
      need(notes.length<=1000,'Informe observações com até 1.000 caracteres');
      const movementNumbers = readMovementNumbers(data,input,item.supplier,previous?.id);
      const shipment:Shipment = {...item,...movementNumbers,id:previous?.id ?? id,date:date(input,'date'),
        quantity:number(input,'quantity'),unit:registeredUnit(input),
        notes,entry:entryId,author:previous?.author ?? author,separateForZeroing:previous?.separateForZeroing,
        creatorId:previous ? previous.creatorId : profile.notificationId,
        registeredAt:previous?.registeredAt ?? new Date().toISOString()};
      const sameMeasurement = previous && same(previous,item) && previous.unit===shipment.unit && previous.quantity===shipment.quantity;
      const converted = (sameMeasurement ? previous.converted : undefined) ?? shipmentQuantityInMaterialUnit(data,shipment);
      if (!sameMeasurement || entryId!==previous?.entry) {
        need(converted!==undefined,'Cadastre a conversão para esta unidade antes de registrar a entrega');
        need(Number.isFinite(converted) && converted > 0 && converted <= 1e10,'A quantidade convertida precisa ser válida');
      }
      shipment.converted = converted;
      if (previous) data.shipments = data.shipments.map(item=>item===previous?shipment:item);
      else data.shipments.push(shipment);
      log = `${previous?'Editou':'Registrou'} entrega de ${shipment.quantity} ${shipment.unit} · ${item.supplier} · ${shipment.date}`;
      break;
    }
    case 'deleteShipmentLogged': {
      const key = value(input,'id');
      const target = data.shipments.find(item=>item.id===key);
      need(target,'Entrega não encontrada');
      if (!allowed(profile,target)) throw new ForbiddenError('Seu perfil não pode excluir esta entrega');
      removeShipment(data,key);
      log = `Excluiu entrega de ${target.supplier} · ${formatCode(target.material)} · ${dateLabel(target.date)}`;
      break;
    }
    case 'deleteReceiptLogged': {
      const target = data.receipts.find(item=>item.id===value(input,'id'));
      need(target,'Material recebido não encontrado');
      removeReceipt(data,target);
      log = `Excluiu material recebido de ${target.supplier} · ${formatCode(target.material)} · ${dateLabel(target.date)}`;
      break;
    }
    case 'rejectShipment':
    case 'undoShipmentRejection': {
      const shipment = data.shipments.find(record=>record.id===value(input,'id'));
      need(shipment,'Entrega não encontrada');
      const rejecting = action==='rejectShipment';
      need(rejecting ? !shipment.rejected : shipment.rejected,
        rejecting ? 'Esta entrega já foi reprovada' : 'Esta entrega não está reprovada');
      need(!data.receipts.some(record=>record.shipment===shipment.id),'Esta entrega já possui um recebimento registrado');
      shipment.rejected = rejecting;
      if (rejecting) notifyDeliveryDecision(data,profile,shipment,'deliveryRejected');
      log = `${rejecting?'Reprovou a entrega':'Desfez a reprovação da entrega'} de ${shipment.supplier} · ${shipment.date}`;
      break;
    }
    case 'receipt': {
      const key = value(input,'receiptId');
      const previous = data.receipts.find(record=>record.id===key);
      need(!key || previous,'Material recebido não encontrado');
      const existingIndex = previous ? data.receipts.indexOf(previous) : data.receipts.length;
      const item = scope(data,input,profile);
      const material = data.materials.find(m => m.id === item.material)!;
      const unit = registeredUnit(input);
      const retainedUnit = previous && same(previous,item) && previous.unit===unit;
      const conversion = retainedUnit ? previous.operation==='identity' ? undefined : previous :
        unit === material.unit ? undefined : data.conversions.find(c => same(c,item) && c.unit === unit);
      need(retainedUnit || unit === material.unit || conversion,'Cadastre a conversão para esta unidade antes de lançar a baixa');
      const quantity = number(input,'quantity');
      const converted = round(!conversion ? quantity : conversion.operation === 'divide' ? quantity / conversion.factor : quantity * conversion.factor);
      need(Number.isFinite(converted) && converted > 0 && converted <= 1e10,'A quantidade convertida precisa ser válida');
      const approval = value(input,'approveShipment');
      need(!approval || !previous,'A aprovação deve gerar um novo recebimento');
      const shipmentId = previous?.shipment ?? approval;
      const approvedDelivery = shipmentId ? data.shipments.find(record=>record.id===shipmentId && same(record,item)) : undefined;
      need(!shipmentId || approvedDelivery,'Entrega inválida para esse recebimento');
      need(supplierMaterialAvailable(data,item,previous ?? approvedDelivery),'Vincule o material ao fornecedor em Cadastros');
      need(!approvedDelivery?.rejected,'Esta entrega foi reprovada');
      const classification = separateForZeroingInput.safeParse(input.separateForZeroing);
      need(classification.success,'Informe a classificação da carga');
      const separateForZeroing = classification.data;
      const previousClassification = approvedDelivery?.separateForZeroing===true;
      const {nf,freight} = readMovementNumbers(data,input,item.supplier,approvedDelivery?.id);
      const receiptDate = date(input,'date');
      const linkedShipmentId = approvedDelivery?.id ?? randomUUID();
      if (approval) {
        need(!data.receipts.some(record=>record.shipment===approval),'Esta entrega já possui um recebimento registrado');
      }
      const selectedAllocations = z.array(inputObject).nonempty().safeParse(input.allocations);
      need(selectedAllocations.success,'Escolha pelo menos uma linha para baixar');
      if (previous) removeReceipt(data,previous);
      const pendingQuantities = pendingDeliveryQuantities(data,approvedDelivery?.id);
      const seen = new Set<string>();
      const allocations:Allocation[] = selectedAllocations.data.map(allocation => {
        const entry = data.entries.find(e => e.id === value(allocation,'entry'));
        const amount = round(number(allocation,'quantity'));
        need(amount > 0,'Informe uma baixa de pelo menos 0,001');
        const close = allocation.close === true;
        const unchanged = previous?.allocations.find(row=>row.entry===entry?.id && row.quantity===amount && row.close===close);
        const balance = entry ? round(entry.quantity-received(data,entry.id)-(pendingQuantities.get(entry.id) ?? 0)) : 0;
        need(entry && same(entry,item) && !seen.has(entry.id) && (unchanged || (!entry.canceled && !entry.closed && balance>0)),
          'Selecione linhas distintas com saldo pendente para este fornecedor e material');
        need(!close || !pendingQuantities.has(entry.id),
          'Não é possível encerrar o saldo enquanto houver outra entrega pendente de aprovação neste pedido');
        seen.add(entry.id);
        need(!approvedDelivery || unchanged || close || amount <= balance,
          'Distribua o excedente entre outros pedidos ou confirme o encerramento com excedente');
        const balanceBefore = unchanged ? unchanged.balanceBefore : balance;
        return {entry:entry.id,quantity:amount,close,balanceBefore};
      });
      const allocated = round(allocations.reduce((sum,a)=>sum+a.quantity,0));
      need(allocated === converted,'Distribua toda a quantidade recebida entre as linhas selecionadas');
      const receipt:Receipt = {...item,id:previous?.id ?? id,date:receiptDate,quantity,unit,converted,factor:conversion?.factor ?? 1,
        operation:conversion?.operation ?? 'identity',nf,freight,shipment:linkedShipmentId,allocations,author:previous?.author ?? author};
      const closingEntries = new Set(allocations.filter(allocation=>allocation.close).map(allocation=>allocation.entry));
      for (const entry of data.entries) {
        if (closingEntries.has(entry.id)) entry.closed = true;
      }
      if (approvedDelivery) {
        Object.assign(approvedDelivery,{quantity,unit,converted,nf:receipt.nf,freight,date:receiptDate});
        if (separateForZeroing!==undefined) approvedDelivery.separateForZeroing = separateForZeroing;
        if (approval) notifyDeliveryDecision(data,profile,approvedDelivery,'deliveryApproved');
      } else {
        data.shipments.push({...item,id:linkedShipmentId,date:receiptDate,quantity,unit,converted,nf:receipt.nf,freight,
          notes:'',entry:allocations[0].entry,author,creatorId:profile.notificationId,separateForZeroing,registeredAt:new Date().toISOString()});
      }
      data.receipts.splice(existingIndex,0,receipt);
      log = `${approval?'Aprovou':previous?'Editou':'Registrou'} material recebido de ${converted} ${material.unit} · ${item.supplier} · ${receipt.date}`;
      if (!approvedDelivery) log += ' · Entrega criada e vinculada';
      if (separateForZeroing!==undefined && separateForZeroing!==previousClassification) {
        log += separateForZeroing ? ' · Marcou carga separada para o zeramento' : ' · Desmarcou carga separada para o zeramento';
      }
      break;
    }
    case 'material': {
      const key = value(input,'id');
      const previous = data.materials.find(m=>m.id===key);
      need(!key || previous,'Material não encontrado');
      const code = required(input,'code','o código');
      need(!data.materials.some(m=>m.id===code && m!==previous),'Já existe um material com esse código');
      const name = required(input,'name','o material');
      need(name===previous?.name || name.length<=CATALOG_NAME_LIMIT,
        `Informe o nome do material com até ${CATALOG_NAME_LIMIT} caracteres`);
      const unit = registeredUnit(input);
      const requestedType = value(input,'type');
      const type = MATERIAL_TYPES.find(type=>type===requestedType);
      need(type,'Selecione um tipo de material válido');
      const material = {id:code,name,unit,type};
      const description = `${formatCode(code)} · ${name} (${unit}) · ${type}`;
      if (previous) {
        if (previous.unit!==unit) {
          need(!usedInOperations(data,'material',key),'A unidade deste material está vinculada a quantidades registradas na programação, em entregas ou em recebimentos');
          need(!data.conversions.some(c=>c.material===key),'Exclua as conversões vinculadas antes de alterar a unidade do material');
        }
        renameReferences(data,'material',key,code);
        if (key!==code) {
          data.pdfMaterialGroups = data.pdfMaterialGroups.map(group=>({...group,materialIds:group.materialIds.map(id=>id===key ? code : id)}));
        }
        data.materials = data.materials.map(m=>m===previous ? material : m);
        log = `Alterou material ${formatCode(previous.id)} · ${previous.name} (${previous.unit}) · ${previous.type} → ${description}`;
      } else {
        data.materials = [...data.materials,material];
        log = `Cadastrou material ${description}`;
      }
      break;
    }
    case 'deleteMaterial': {
      const key = value(input,'id');
      const material = data.materials.find(m=>m.id===key);
      need(material,'Material não encontrado');
      need(!hasCatalogLinks(data,'material',key),'Este material está vinculado à programação, a entregas, recebimentos, conversões ou perfis de acesso');
      data.materials = data.materials.filter(m=>m!==material);
      data.supplierMaterials = data.supplierMaterials.filter(link=>link.material!==key);
      data.pdfMaterialGroups = data.pdfMaterialGroups.map(group=>({...group,materialIds:group.materialIds.filter(id=>id!==key)}));
      log = `Excluiu material ${formatCode(material.id)} · ${material.name}`;
      break;
    }
    case 'supplier': {
      const key = value(input,'id');
      need(!key || data.suppliers.includes(key),'Fornecedor não encontrado');
      const name = required(input,'name','o fornecedor');
      need(name===key || name.length<=CATALOG_NAME_LIMIT,
        `Informe o nome do fornecedor com até ${CATALOG_NAME_LIMIT} caracteres`);
      need(!data.suppliers.some(s=>s!==key && s.toLowerCase()===name.toLowerCase()),'Fornecedor já cadastrado');
      const previous = getSupplierDetails(data,key);
      const details:SupplierDetails = {
        code:supplierDetail(input,'code','o código',previous),
        responsible:supplierDetail(input,'responsible','o nome do responsável',previous),
        email:supplierDetail(input,'email','o e-mail',previous),
        contact:supplierDetail(input,'contact','o contato',previous)
      };
      const code = details.code.toLowerCase();
      need(!code || !data.suppliers.some(s=>s!==key && getSupplierDetails(data,s)?.code.toLowerCase()===code),'Já existe um fornecedor com esse código');
      need(!details.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email),'Informe um e-mail válido');
      if (key) {
        renameReferences(data,'supplier',key,name);
        data.suppliers = data.suppliers.map(s=>s===key ? name : s);
        log = `Alterou fornecedor ${key} → ${name}`;
      } else {
        data.suppliers.push(name);
        log = 'Cadastrou fornecedor ' + name;
      }
      data.supplierDetails = {...data.supplierDetails,[name]:details};
      if (key && key!==name) delete data.supplierDetails[key];
      break;
    }
    case 'deleteSupplier': {
      const key = value(input,'id');
      need(data.suppliers.includes(key),'Fornecedor não encontrado');
      need(!hasCatalogLinks(data,'supplier',key),'Este fornecedor está vinculado à programação, a entregas, recebimentos, conversões ou perfis de acesso');
      data.suppliers = data.suppliers.filter(s=>s!==key);
      data.supplierMaterials = data.supplierMaterials.filter(link=>link.supplier!==key);
      delete data.supplierDetails[key];
      log = 'Excluiu fornecedor ' + key;
      break;
    }
    case 'supplierMaterial': {
      const item = scope(data,input,profile);
      const original = {supplier:value(input,'previousSupplier'),material:value(input,'previousMaterial')};
      const previous = data.supplierMaterials.find(link=>same(link,original));
      need(!(original.supplier || original.material) || previous,'Vínculo não encontrado');
      need(!data.supplierMaterials.some(link=>link!==previous && same(link,item)),'Este material já está vinculado ao fornecedor');
      if (previous) {
        data.supplierMaterials = data.supplierMaterials.map(link=>link===previous ? item : link);
        log = `Alterou vínculo de ${previous.supplier} / ${formatCode(previous.material)} para ${item.supplier} / ${formatCode(item.material)}`;
      } else {
        data.supplierMaterials.push(item);
        log = `Vinculou ${formatCode(item.material)} a ${item.supplier}`;
      }
      break;
    }
    case 'deleteSupplierMaterial': {
      const item = {supplier:value(input,'supplier'),material:value(input,'material')};
      const link = data.supplierMaterials.find(link=>same(link,item));
      need(link,'Vínculo não encontrado');
      data.supplierMaterials = data.supplierMaterials.filter(record=>record!==link);
      log = `Removeu o vínculo de ${formatCode(item.material)} com ${item.supplier}`;
      break;
    }
    case 'conversion': {
      const item = scope(data,input,profile);
      const original = {supplier:value(input,'previousSupplier'),material:value(input,'previousMaterial')};
      const previous = data.conversions.find(c=>same(c,original));
      need(!(original.supplier || original.material) || previous,'Conversão não encontrada');
      need(!data.conversions.some(c=>c!==previous && same(c,item)),'Já existe uma conversão para este fornecedor e material');
      const operation = value(input,'operation');
      need(operation === 'divide' || operation === 'multiply','Selecione a operação');
      const unit = registeredUnit(input);
      const orderUnit = data.materials.find(m=>m.id===item.material)!.unit;
      need(unit!==orderUnit,'Escolha uma unidade diferente da unidade programada');
      const conversion:Conversion = {...item,unit,operation,factor:number(input,'factor')};
      if (previous) {
        data.conversions = data.conversions.map(c=>c===previous ? conversion : c);
        log = `Alterou conversão de ${describeConversion(previous)} → ${describeConversion(conversion)}`;
      } else {
        data.conversions.push(conversion);
        log = `Cadastrou conversão de ${describeConversion(conversion)}`;
      }
      break;
    }
    case 'deleteConversion': {
      const item = {supplier:value(input,'supplier'),material:value(input,'material')};
      const conversion = data.conversions.find(c=>same(c,item));
      need(conversion,'Conversão não encontrada');
      data.conversions = data.conversions.filter(c=>c!==conversion);
      log = `Excluiu conversão de ${describeConversion(conversion)}`;
      break;
    }
    case 'profile': {
      const key = value(input,'id').toLowerCase();
      const previous = key ? data.profiles.find(p=>p.email===key) : undefined;
      need(!key || previous,'Perfil de acesso não encontrado');
      need(!isBootstrapAdmin(key),'O administrador padrão não pode ser alterado por aqui');
      const email = required(input,'email','o e-mail').toLowerCase();
      need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Informe um e-mail válido');
      need(!data.profiles.some(p=>p!==previous && p.email===email),'Já existe um perfil com esse e-mail');
      need(!isBootstrapAdmin(email) && email!==data.bootstrapAccount?.email,'Este e-mail pertence ao administrador padrão — informe outro e-mail');
      const role = PROFILE_ROLES.find(role=>role===input.role);
      need(role,'Selecione um tipo de acesso');
      const operational = hasOperationalAccess({role});
      const scopes = !operational && Array.isArray(input.scopes) ? input.scopes.map(item=>scope(data,item,profile)) : [];
      need(operational || scopes.length,'Selecione pelo menos uma combinação de fornecedor e material');
      const name = required(input,'name','o nome do perfil');
      const updated:Profile = {email,name,role,scopes,active:previous?.active ?? true,
        notificationId:previous ? previous.notificationId : randomUUID()};
      if (previous) {
        data.profiles = data.profiles.map(p=>p===previous ? updated : p);
        log = key === email ? `Alterou acesso de ${email}` : `Alterou acesso de ${previous.email} para ${email}`;
      } else {
        data.profiles.push(updated);
        log = `Cadastrou acesso de ${email}`;
      }
      break;
    }
    case 'resetPassword': {
      const email = value(input,'id').toLowerCase();
      need(!isBootstrapAdmin(email) && data.profiles.some(p=>p.email===email),'Perfil indisponível para redefinição');
      log = 'Redefiniu a senha de ' + email;
      break;
    }
    case 'setProfileActive': {
      const email = value(input,'id').toLowerCase();
      const target = data.profiles.find(p=>p.email===email);
      need(target && email!==profile.email && !isBootstrapAdmin(email),'Perfil indisponível para alterar a situação do acesso');
      const active = input.active;
      need(typeof active === 'boolean','Informe a situação do acesso');
      if (target.active === active) return false;
      target.active = active;
      log = `${active ? 'Reativou' : 'Desativou'} o acesso de ${email}`;
      break;
    }
    case 'revoke': {
      const email = value(input,'email');
      const target = data.profiles.find(p=>p.email===email);
      need(email !== profile.email && !isBootstrapAdmin(email) && target,'Perfil indisponível para revogação');
      data.profiles = data.profiles.filter(p=>p!==target);
      removeNotificationRecipient(data,target);
      log = 'Revogou acesso de ' + email;
      break;
    }
    case 'holiday': {
      const key = value(input,'id');
      const holidays = data.holidays;
      const previous = holidays.find(holiday=>holiday.date===key);
      need(!key || previous,'Feriado não encontrado');
      const annual = input.annual === 'true';
      const selectedDate = date(input,'date');
      const day = annual ? selectedDate.slice(5) : selectedDate;
      need(!holidays.some(holiday=>holiday!==previous && holiday.date===day),'Já existe um feriado cadastrado para esta data');
      const description = required(input,'description','o nome do feriado');
      const holiday = {date:day,description,active:previous?.active ?? true,annual};
      data.holidays = previous ? holidays.map(item=>item===previous?holiday:item) : [...holidays,holiday];
      log = `${previous?'Alterou':'Cadastrou'} feriado de ${dateLabel(day)} · ${description} · ${annual?'Anual':'Data única'} · ${holiday.active?'Ativo':'Inativo'}`;
      break;
    }
    case 'setHolidayActive': {
      const holidays = data.holidays;
      const holiday = holidays.find(item=>item.date===value(input,'id'));
      need(holiday,'Feriado não encontrado');
      const active = input.active;
      need(typeof active==='boolean','Informe se o feriado está ativo');
      if (holiday.active===active) return false;
      data.holidays = holidays.map(item=>item===holiday ? {...item,active} : item);
      log = `${active?'Reativou':'Desativou'} feriado de ${dateLabel(holiday.date)} · ${holiday.description}`;
      break;
    }
    case 'deleteHoliday': {
      const holidays = data.holidays;
      const holiday = holidays.find(item=>item.date===value(input,'id'));
      need(holiday,'Feriado não encontrado');
      data.holidays = holidays.filter(item=>item!==holiday);
      log = `Excluiu feriado de ${dateLabel(holiday.date)} · ${holiday.description}`;
      break;
    }
    case 'productionDayException': {
      const parsed = productionDayExceptionInput.safeParse(input);
      if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
      const key = value(input,'id');
      const exceptions = data.productionDayExceptions ?? [];
      const previous = exceptions.find(item=>item.date===key);
      need(!key || previous,'Exceção de produção não encontrada');
      const {date:day,status,active=previous?.active ?? true,notes=previous?.notes ?? ''} = parsed.data;
      const exception = {date:day,status,active,notes};
      need(!exceptions.some(item=>item!==previous && item.date===exception.date),'Já existe uma exceção de produção para esta data');
      data.productionDayExceptions = previous
        ? exceptions.map(item=>item===previous ? exception : item)
        : [...exceptions,exception];
      const change = previous ? `${productionDayLabels[previous.status]} de ${dateLabel(previous.date)} → ` : '';
      log = `${previous?'Alterou':'Cadastrou'} exceção de produção: ${change}${productionDayLabels[status]} de ${dateLabel(day)} · ${active?'Ativa':'Inativa'}`;
      break;
    }
    case 'deleteProductionDayException': {
      const exceptions = data.productionDayExceptions ?? [];
      const previous = exceptions.find(item=>item.date===value(input,'id'));
      need(previous,'Exceção de produção não encontrada');
      data.productionDayExceptions = exceptions.filter(item=>item!==previous);
      log = `Excluiu exceção de produção: ${productionDayLabels[previous.status]} de ${dateLabel(previous.date)}`;
      break;
    }
    case 'pdfMaterialGroup': {
      const key = value(input,'id');
      const groups = data.pdfMaterialGroups;
      const previous = groups.find(group=>group.id===key);
      need(!key || previous,'Grupo não encontrado');
      const name = required(input,'name','o nome do grupo');
      need(!groups.some(group=>group!==previous && group.name.toLowerCase()===name.toLowerCase()),'Já existe um grupo com esse nome');
      const materialIds = z.array(z.string()).nonempty().safeParse(input.materialIds);
      need(materialIds.success && materialIds.data.every(id=>data.materials.some(material=>material.id===id)),
        'Selecione pelo menos um material cadastrado');
      const materialsPerPage = z.number().int().min(1).max(MAX_MATERIALS_PER_PAGE)
        .safeParse(input.materialsPerPage);
      need(materialsPerPage.success,
        `Informe de 1 a ${MAX_MATERIALS_PER_PAGE} materiais por página`);
      const group = {id:key || id,name,materialIds:[...new Set(materialIds.data)],materialsPerPage:materialsPerPage.data};
      data.pdfMaterialGroups = previous ? groups.map(item=>item===previous ? group : item) : [...groups,group];
      log = (previous ? 'Alterou grupo de materiais ' : 'Cadastrou grupo de materiais ') + name;
      break;
    }
    case 'deletePdfMaterialGroup': {
      const groups = data.pdfMaterialGroups;
      const group = groups.find(item=>item.id===value(input,'id'));
      need(group,'Grupo não encontrado');
      data.pdfMaterialGroups = groups.filter(item=>item!==group);
      log = 'Excluiu grupo de materiais ' + group.name;
      break;
    }
    default: throw new UserError('Operação inválida');
  }
  data.history.unshift({id,category:section,date:new Date().toISOString(),author,detail:log,requestId,email:profile.email});
  return true;
}
