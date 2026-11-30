import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { allowed, canEditReceipts, canManageOperation, canManageProfiles, catalogUnit, getCalendar, getCurrentPublication, getSupplierDetails, hasAdministrationAccess, hasOperationalAccess, hasPdfAccess, isHoliday, isProfileActive, listHolidays, MATERIAL_TYPES, normalizeProfileRole, dateLabel, received, round, type Data, type Receipt, type HistoryCategory, type Profile, type Scope, type Allocation, type Conversion, type SupplierDetails } from './model';
import { ForbiddenError, isBootstrapAdmin, UserError } from './server';
import { MAX_MATERIALS_PER_PAGE } from './model';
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
function same(a:Scope,b:Scope) { return a.supplier === b.supplier && a.material === b.material; }
function scope(data:Data,input:unknown,profile:Profile): Scope {
  const result = inputObject.safeParse(input);
  need(result.success,'Selecione um fornecedor e material autorizados');
  const fields = result.data;
  const item = {supplier:value(fields,'supplier'),material:value(fields,'material')};
  need(data.suppliers.includes(item.supplier) && data.materials.some(m => m.id === item.material) && allowed(profile,item),'Selecione um fornecedor e material autorizados');
  return item;
}
function sameUnit(first:string,second:string) {
  return (catalogUnit(first) ?? first) === (catalogUnit(second) ?? second);
}
function registeredUnit(input:Input,previous?:string) {
  const unit = required(input,'unit','a unidade');
  const canonical = catalogUnit(unit);
  need(canonical || unit === previous,'Selecione uma unidade da lista');
  return previous && sameUnit(unit,previous) ? previous : canonical ?? unit;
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
  data.profiles = data.profiles.map(profile=>({...profile,scopes:rename(profile.scopes)}));
}
function describeConversion(conversion:Conversion) {
  const {material,supplier,unit,operation,factor} = conversion;
  return `${material} / ${supplier} · ${unit} ${operation==='divide' ? '÷' : '×'} ${factor}`;
}
export const profileActions = new Set(['profile','resetPassword','setProfileActive','revoke']);
const administrationActions = new Set([
  'material','deleteMaterial','supplier','deleteSupplier','conversion','deleteConversion',
  'holiday','setHolidayActive','deleteHoliday'
]);
function removeShipment(data:Data,key:string) {
  need(!data.receipts.some(receipt=>receipt.shipment===key),
    'Não é possível excluir esta entrega porque existe um recebimento aprovado vinculado.');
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
  entry:'Programação',entryMonth:'Programação',cancel:'Programação',
  shipment:'Entregas',deleteShipmentLogged:'Entregas',rejectShipment:'Recebidos',undoShipmentRejection:'Recebidos',receipt:'Recebidos',deleteReceiptLogged:'Recebidos',
  material:'Cadastros',deleteMaterial:'Cadastros',supplier:'Cadastros',deleteSupplier:'Cadastros',
  conversion:'Cadastros',deleteConversion:'Cadastros',holiday:'Cadastros',setHolidayActive:'Cadastros',deleteHoliday:'Cadastros',
  profile:'Perfis de acesso',resetPassword:'Perfis de acesso',setProfileActive:'Perfis de acesso',revoke:'Perfis de acesso',
  calendar:'Relatórios',publish:'Relatórios',pdfMaterialGroup:'Relatórios',deletePdfMaterialGroup:'Relatórios'
};
export function apply(data:Data,profile:Profile,input:Input) {
  need(operationInput.safeParse(input).success,'Dados de registro inválidos');
  const action = value(input,'action');
  const section = historyCategories[action];
  const modifyingReceipt = action==='deleteReceiptLogged' || (action==='receipt' && Boolean(value(input,'receiptId')));
  const canWriteDelivery = profile.role==='partner' || canManageOperation(profile,'Entregas');
  if ((profileActions.has(action) && !canManageProfiles(profile)) ||
      (action==='clearHistory' && !hasAdministrationAccess(profile)) ||
      (modifyingReceipt && !canEditReceipts(profile)) ||
      (administrationActions.has(action) && !hasAdministrationAccess(profile)) ||
      (section==='Relatórios' && !hasPdfAccess(profile)) ||
      (section==='Programação' && !canManageOperation(profile,section)) ||
      (section==='Entregas' && !canWriteDelivery) ||
      (section==='Recebidos' && !canManageOperation(profile,section))) {
    throw new ForbiddenError('Seu perfil não pode realizar essa operação');
  }
  if (action==='clearHistory') {
    if (input.historyIds !== undefined) {
      const ids = z.array(z.string().min(1).max(80)).nonempty().safeParse(input.historyIds);
      need(ids.success,'Selecione os registros do histórico a excluir');
      const selected = new Set(ids.data);
      data.history = data.history.filter(record=>!selected.has(record.id));
      return true;
    }
    const through = value(input,'through');
    need(Number.isFinite(Date.parse(through)) && new Date(through).toISOString()===through,'Não foi possível identificar o histórico selecionado');
    data.history = data.history.filter(record=>record.date>through);
    return true;
  }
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
      const quantity = round(number(input,'quantity'));
      need(quantity > 0,'Informe uma quantidade de pelo menos 0,001');
      const plannedDate = date(input,'date');
      const retainsDelivery = previous?.date===plannedDate && same(previous,item);
      need(retainsDelivery || !isHoliday(data,plannedDate),`Não é possível programar entregas no feriado de ${dateLabel(plannedDate)}`);
      if (previous) {
        const actual = received(data,previous.id);
        need(actual < previous.quantity,'Não é possível editar uma programação concluída.');
        need(same(previous,item) || !data.shipments.some(shipment=>shipment.entry===previous.id),
          'Mantenha fornecedor e material da programação vinculada à entrega');
        need(!actual || (same(previous,item) && quantity >= actual),'A programação deve preservar as baixas já registradas');
        log = `Alterou ${previous.material} / ${previous.supplier}: ${previous.date} · ${previous.quantity} → ${item.material} / ${item.supplier}: ${plannedDate} · ${quantity}`;
        Object.assign(previous,{...item,date:plannedDate,quantity});
      } else {
        data.entries.push({...item,id,date:plannedDate,quantity});
        log = `Incluiu ${item.material} / ${item.supplier}: ${plannedDate} · ${quantity}`;
      }
      break;
    }
    case 'entryMonth': {
      const item = scope(data,input,profile);
      const selected = month(input);
      const days = z.array(inputObject).min(1).max(31).safeParse(input.days);
      need(days.success,'Informe as quantidades dos dias do mês');
      const seen = new Set<string>();
      const entries = days.data.map(fields=>{
        const plannedDate = date(fields,'date');
        need(plannedDate.startsWith(selected+'-') && !seen.has(plannedDate),'Use dias distintos do mês selecionado');
        need(!isHoliday(data,plannedDate),`Não é possível programar entregas no feriado de ${dateLabel(plannedDate)}`);
        seen.add(plannedDate);
        const quantity = round(number(fields,'quantity'));
        need(quantity > 0,'Informe uma quantidade de pelo menos 0,001');
        return {...item,id:randomUUID(),date:plannedDate,quantity};
      });
      data.entries.push(...entries);
      log = `Incluiu programação de ${item.material} / ${item.supplier} em ${selected} · ${entries.length} dia(s)`;
      break;
    }
    case 'cancel': {
      const entry = data.entries.find(e => e.id === value(input,'id'));
      need(entry && !entry.canceled && !entry.closed && received(data,entry.id) < entry.quantity,'Linha indisponível para cancelamento');
      entry.canceled = true;
      log = `Cancelou ${entry.material} / ${entry.supplier}: ${entry.date} · ${entry.quantity}`;
      break;
    }
    case 'shipment': {
      const key = value(input,'id');
      const previous = data.shipments.find(record=>record.id===key);
      need(!key || previous,'Entrega não encontrada');
      if (previous && !allowed(profile,previous)) throw new ForbiddenError('Seu perfil não pode alterar esta entrega');
      need(!previous?.rejected,'Não é possível editar esta entrega enquanto ela estiver reprovada.');
      need(!previous || !data.receipts.some(receipt=>receipt.shipment===key),
        'Não é possível alterar esta entrega porque existe um recebimento aprovado vinculado.');
      const item = scope(data,input,profile);
      const entryId = previous?.entry || required(input,'entry','o pedido programado');
      if (entryId) {
        const entry = data.entries.find(e=>e.id===entryId);
        need(entry && same(entry,item),'Selecione a programação correspondente à entrega');
        if (!previous?.entry) {
          need(!entry.canceled && !entry.closed && received(data,entry.id)<entry.quantity,
            'A programação está indisponível para registrar uma entrega');
        }
      }
      const notes = value(input,'notes');
      need(notes.length<=1000,'Informe observações com até 1.000 caracteres');
      const enteredDate = date(input,'date');
      const retainLegacyDates = previous?.arrival===enteredDate && !value(input,'arrival');
      const shipment = {...previous,...item,id:previous?.id ?? id,
        date:retainLegacyDates ? previous.date : enteredDate,
        arrival:retainLegacyDates ? previous.arrival : value(input,'arrival') ? date(input,'arrival') : '',
        quantity:number(input,'quantity'),unit:required(input,'unit','a unidade'),nf:value(input,'nf'),freight:value(input,'freight'),
        notes,entry:entryId || undefined,author:previous?.author ?? author};
      need(shipment.freight.length <= 180,'Informe um número de frete com até 180 caracteres');
      const orderUnit = data.materials.find(m => m.id === item.material)!.unit;
      const standardUnit = sameUnit(shipment.unit,orderUnit);
      const conversion = standardUnit ? undefined : data.conversions.find(c=>same(c,item) && sameUnit(c.unit,shipment.unit));
      const sameMeasurement = previous && same(previous,item) && previous.unit===shipment.unit && previous.quantity===shipment.quantity;
      const converted = sameMeasurement && previous.converted!==undefined ? previous.converted : conversion
        ? round(conversion.operation==='divide' ? shipment.quantity/conversion.factor : shipment.quantity*conversion.factor)
        : standardUnit ? round(shipment.quantity) : undefined;
      need(converted===undefined || (Number.isFinite(converted) && converted > 0 && converted <= 1e10),'A quantidade convertida precisa ser válida');
      need(!shipment.arrival || shipment.arrival >= shipment.date,'A previsão de chegada deve ser igual ou posterior à expedição');
      const record = {...shipment,converted,registeredAt:previous ? previous.registeredAt : new Date().toISOString()};
      data.shipments = previous ? data.shipments.map(item=>item===previous?record:item) : [...data.shipments,record];
      log = `${previous?'Editou':'Registrou'} entrega de ${shipment.quantity} ${shipment.unit} · ${item.supplier} · ${shipment.arrival || shipment.date}`;
      break;
    }
    case 'deleteShipmentLogged': {
      const key = value(input,'id');
      const target = data.shipments.find(item=>item.id===key);
      need(target,'Entrega não encontrada');
      if (!allowed(profile,target)) throw new ForbiddenError('Seu perfil não pode excluir esta entrega');
      removeShipment(data,key);
      log = `Excluiu entrega de ${target.supplier} · ${target.material} · ${dateLabel(target.arrival || target.date)}`;
      break;
    }
    case 'deleteReceiptLogged': {
      const target = data.receipts.find(item=>item.id===value(input,'id'));
      need(target,'Material recebido não encontrado');
      removeReceipt(data,target);
      log = `Excluiu material recebido de ${target.supplier} · ${target.material} · ${dateLabel(target.date)}`;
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
      log = `${rejecting?'Reprovou a entrega':'Desfez a reprovação da entrega'} de ${shipment.supplier} · ${shipment.arrival || shipment.date}`;
      break;
    }
    case 'receipt': {
      const key = value(input,'receiptId');
      const previous = data.receipts.find(record=>record.id===key);
      need(!key || previous,'Material recebido não encontrado');
      need(!previous?.shipment,'Não é possível editar um recebimento aprovado.');
      const existingIndex = previous ? data.receipts.indexOf(previous) : data.receipts.length;
      const item = scope(data,input,profile);
      const material = data.materials.find(m => m.id === item.material)!;
      const unit = required(input,'unit','a unidade');
      const retainedUnit = previous && same(previous,item) && previous.unit===unit;
      const conversion = retainedUnit ? previous.operation==='identity' ? undefined : previous :
        unit === material.unit ? undefined : data.conversions.find(c => same(c,item) && c.unit === unit);
      need(retainedUnit || unit === material.unit || conversion,'Cadastre a conversão para esta unidade antes de lançar a baixa');
      const quantity = number(input,'quantity');
      const converted = round(!conversion ? quantity : conversion.operation === 'divide' ? quantity / conversion.factor : quantity * conversion.factor);
      need(Number.isFinite(converted) && converted > 0 && converted <= 1e10,'A quantidade convertida precisa ser válida');
      const approval = value(input,'approveShipment');
      const shipment = approval || value(input,'shipment');
      const linkedDelivery = data.shipments.find(record=>record.id===shipment && same(record,item));
      need(!shipment || linkedDelivery,'Entrega inválida para esse recebimento');
      need(!linkedDelivery?.rejected,'Esta entrega foi reprovada');
      const approvedDelivery = approval ? linkedDelivery : undefined;
      const previousDelivery = data.shipments.find(record=>record.id===previous?.shipment);
      need(!previousDelivery?.entry || shipment===previousDelivery.id,'Mantenha a entrega vinculada ao recebimento');
      need(!linkedDelivery?.entry || approvedDelivery || previous?.shipment===shipment,'Aprove a entrega pela lista em Recebidos');
      const freight = value(input,'freight');
      const receiptDate = date(input,'date');
      if (approvedDelivery) {
        need(!previous,'A aprovação deve gerar um novo recebimento');
        need(!data.receipts.some(record=>record.shipment===shipment),'Esta entrega já possui um recebimento registrado');
        need(freight.length <= 180,'Informe um número de frete com até 180 caracteres');
      }
      const selectedAllocations = z.array(inputObject).nonempty().safeParse(input.allocations);
      need(selectedAllocations.success,'Escolha pelo menos uma linha para baixar');
      if (previous) removeReceipt(data,previous);
      const seen = new Set<string>();
      const allocations:Allocation[] = selectedAllocations.data.map(allocation => {
        const entry = data.entries.find(e => e.id === value(allocation,'entry'));
        const amount = round(number(allocation,'quantity'));
        need(amount > 0,'Informe uma baixa de pelo menos 0,001');
        const close = allocation.close === true;
        const unchanged = previous?.allocations.find(row=>row.entry===entry?.id && row.quantity===amount && row.close===close);
        need(entry && same(entry,item) && !seen.has(entry.id) && (unchanged || (!entry.canceled && !entry.closed && received(data,entry.id) < entry.quantity)),
          'Selecione linhas distintas com saldo pendente para este fornecedor e material');
        seen.add(entry.id);
        const balance = round(entry.quantity-received(data,entry.id));
        need(!approvedDelivery || close || amount <= balance,
          'Distribua o excedente entre outros pedidos ou confirme o encerramento com excedente.');
        const balanceBefore = unchanged ? unchanged.balanceBefore : balance;
        return {entry:entry.id,quantity:amount,close,balanceBefore};
      });
      const allocated = round(allocations.reduce((sum,a)=>sum+a.quantity,0));
      need(allocated === converted,'Distribua toda a quantidade recebida entre as linhas selecionadas');
      const invoicedQuantity = input.invoicedQuantity === undefined ? undefined : number(input,'invoicedQuantity');
      need(invoicedQuantity === undefined || value(input,'nf'),'Informe a nota fiscal para registrar a quantidade faturada');
      const receipt = {...item,id:previous?.id ?? id,date:receiptDate,quantity,invoicedQuantity,unit,converted,factor:conversion?.factor || 1,
        operation:conversion?.operation || 'identity',nf:value(input,'nf'),freight,shipment,allocations,author:previous?.author ?? author,
        registeredAt:previous ? previous.registeredAt : new Date().toISOString()};
      const closingEntries = new Set(allocations.filter(allocation=>allocation.close).map(allocation=>allocation.entry));
      for (const entry of data.entries) {
        if (closingEntries.has(entry.id)) entry.closed = true;
      }
      if (approvedDelivery) {
        const keepDates = receiptDate === (approvedDelivery.arrival || approvedDelivery.date);
        Object.assign(approvedDelivery,{
          quantity,unit,converted,nf:receipt.nf,freight,
          date:keepDates ? approvedDelivery.date : receiptDate,
          arrival:keepDates ? approvedDelivery.arrival : ''
        });
      }
      data.receipts.splice(existingIndex,0,receipt);
      log = `${approval?'Aprovou':previous?'Editou':'Registrou'} material recebido de ${converted} ${material.unit} · ${item.supplier} · ${receipt.date}`;
      break;
    }
    case 'material': {
      const key = value(input,'id');
      const previous = data.materials.find(m=>m.id===key);
      need(!key || previous,'Material não encontrado');
      const code = required(input,'code','o código');
      need(!data.materials.some(m=>m.id===code && m!==previous),'Já existe um material com esse código');
      const name = required(input,'name','o material');
      const unit = registeredUnit(input,previous?.unit);
      const requestedType = value(input,'type');
      const selectedType = MATERIAL_TYPES.find(type=>type===requestedType);
      need(input.type === undefined || input.type === '' || selectedType,'Selecione um tipo de material válido');
      const type = selectedType ?? previous?.type;
      const material = {id:code,name,unit,type};
      const description = `${code} · ${name} (${unit})${type ? ' · '+type : ''}`;
      if (previous) {
        if (!sameUnit(previous.unit,unit)) {
          need(!usedInOperations(data,'material',key),'A unidade deste material está vinculada a quantidades registradas na programação, em entregas ou em recebimentos');
          need(!data.conversions.some(c=>c.material===key),'Exclua as conversões vinculadas antes de alterar a unidade do material');
        }
        renameReferences(data,'material',key,code);
        if (key!==code && data.pdfMaterialGroups) {
          data.pdfMaterialGroups = data.pdfMaterialGroups.map(group=>({...group,materialIds:group.materialIds.map(id=>id===key ? code : id)}));
        }
        data.materials = data.materials.map(m=>m===previous ? material : m);
        log = `Alterou material ${previous.id} · ${previous.name} (${previous.unit})${previous.type ? ' · '+previous.type : ''} → ${description}`;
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
      if (data.pdfMaterialGroups) {
        data.pdfMaterialGroups = data.pdfMaterialGroups.map(group=>({...group,materialIds:group.materialIds.filter(id=>id!==key)}));
      }
      log = `Excluiu material ${material.id} · ${material.name}`;
      break;
    }
    case 'supplier': {
      const key = value(input,'id');
      need(!key || data.suppliers.includes(key),'Fornecedor não encontrado');
      const name = required(input,'name','o fornecedor');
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
      if (data.supplierDetails) delete data.supplierDetails[key];
      log = 'Excluiu fornecedor ' + key;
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
      const unit = registeredUnit(input,previous?.unit);
      const orderUnit = data.materials.find(m=>m.id===item.material)!.unit;
      const keepingLegacyUnit = previous && same(previous,item) && previous.unit===unit && unit!==orderUnit;
      need(!sameUnit(unit,orderUnit) || keepingLegacyUnit,'Escolha uma unidade diferente da unidade programada');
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
      const previous = key ? data.profiles.find(p=>p.email.trim().toLowerCase()===key) : undefined;
      need(!key || previous,'Perfil de acesso não encontrado');
      need(!isBootstrapAdmin(key),'O administrador padrão não pode ser alterado por aqui');
      const email = required(input,'email','o e-mail').toLowerCase();
      need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Informe um e-mail válido');
      need(!data.profiles.some(p=>p!==previous && p.email.trim().toLowerCase()===email),'Já existe um perfil com esse e-mail');
      need(!isBootstrapAdmin(email) && email!==data.bootstrapAccount?.email,'Este e-mail pertence ao administrador padrão — informe outro e-mail');
      const role = normalizeProfileRole(value(input,'role'));
      need(role,'Selecione um tipo de acesso');
      const operational = hasOperationalAccess({role});
      const scopes = !operational && Array.isArray(input.scopes) ? input.scopes.map(item=>scope(data,item,profile)) : [];
      need(operational || scopes.length,'Selecione pelo menos uma combinação de fornecedor e material');
      const name = required(input,'name','o nome do perfil');
      const updated:Profile = {...previous,email,name,role,scopes};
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
      if (isProfileActive(target) === active) return false;
      target.active = active;
      log = `${active ? 'Reativou' : 'Desativou'} o acesso de ${email}`;
      break;
    }
    case 'revoke': {
      const email = value(input,'email');
      need(email !== profile.email && !isBootstrapAdmin(email) && data.profiles.some(p=>p.email===email),'Perfil indisponível para revogação');
      data.profiles = data.profiles.filter(p=>p.email!==email);
      log = 'Revogou acesso de ' + email;
      break;
    }
    case 'holiday': {
      const key = value(input,'id');
      const holidays = listHolidays(data);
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
      const holidays = listHolidays(data);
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
      const holidays = listHolidays(data);
      const holiday = holidays.find(item=>item.date===value(input,'id'));
      need(holiday,'Feriado não encontrado');
      data.holidays = holidays.filter(item=>item!==holiday);
      log = `Excluiu feriado de ${dateLabel(holiday.date)} · ${holiday.description}`;
      break;
    }
    case 'calendar': {
      const selected = month(input);
      const shifts = number(input,'shifts');
      need(Number.isInteger(shifts) && shifts <= 24,'Informe um número inteiro de turnos entre 1 e 24');
      const count = (key:string,max:number) => {
        const raw = value(input,key);
        if (!raw) return undefined;
        const n = Number(raw);
        need(Number.isInteger(n) && n>=0 && n<=max,'Informe uma quantidade válida de dias do mês');
        return n;
      };
      data.calendars[selected] = {holidays:data.calendars[selected]?.holidays ?? [],shifts,weekdays:count('weekdays',23),saturdays:count('saturdays',5)};
      log = 'Atualizou calendário de ' + selected;
      break;
    }
    case 'pdfMaterialGroup': {
      const key = value(input,'id');
      const groups = data.pdfMaterialGroups ?? [];
      const previous = groups.find(group=>group.id===key);
      need(!key || previous,'Grupo não encontrado');
      const name = required(input,'name','o nome do grupo');
      need(!groups.some(group=>group!==previous && group.name.toLowerCase()===name.toLowerCase()),'Já existe um grupo com esse nome');
      const materialIds = z.array(z.string()).nonempty().safeParse(input.materialIds);
      need(materialIds.success && materialIds.data.every(id=>data.materials.some(material=>material.id===id)),
        'Selecione pelo menos um material cadastrado');
      const materialsPerPage = z.number().int().min(1).max(MAX_MATERIALS_PER_PAGE)
        .safeParse(input.materialsPerPage ?? previous?.materialsPerPage ?? MAX_MATERIALS_PER_PAGE);
      need(materialsPerPage.success,
        `Informe de 1 a ${MAX_MATERIALS_PER_PAGE} materiais por página`);
      const group = {id:key || id,name,materialIds:[...new Set(materialIds.data)],materialsPerPage:materialsPerPage.data};
      data.pdfMaterialGroups = previous ? groups.map(item=>item===previous ? group : item) : [...groups,group];
      log = (previous ? 'Alterou grupo de materiais ' : 'Cadastrou grupo de materiais ') + name;
      break;
    }
    case 'deletePdfMaterialGroup': {
      const groups = data.pdfMaterialGroups ?? [];
      const group = groups.find(item=>item.id===value(input,'id'));
      need(group,'Grupo não encontrado');
      data.pdfMaterialGroups = groups.filter(item=>item!==group);
      log = 'Excluiu grupo de materiais ' + group.name;
      break;
    }
    case 'publish': {
      const selected = month(input);
      const group = required(input,'group','o grupo de materiais');
      const publication = getCurrentPublication(data,selected,group);
      need(publication,'Grupo de materiais indisponível');
      data.publications.push({...publication,id,date:new Date().toISOString()});
      log = 'Publicou programação de ' + selected + (publication.groupName ? ' · '+publication.groupName : '');
      break;
    }
    default: throw new UserError('Operação inválida');
  }
  data.history.unshift({id,category:historyCategories[action] ?? 'Outros',date:new Date().toISOString(),author,detail:log,requestId,email:profile.email});
  return true;
}
