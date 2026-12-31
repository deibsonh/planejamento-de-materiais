import { calendarDays, currentPlanningDay, dateLabel, fmt, formatCode, getSupplierDetails, holidaysForMonth, monthLabel, pendingDeliveryQuantities, planningBalance, planningStatus, round, type Entry, type MaterialGroupSelection, type PlanningData, type Receipt, type Shipment } from './model';
import { holidayBadge } from './calendar-holidays';

export const REPORTS = {
  mensal: {
    title: 'Calendário da Programação Mensal',
    description: 'Consulte as entregas programadas por dia, material e fornecedor'
  },
  materiais: {
    title: 'Resumo por material',
    description: 'Compare as quantidades programadas, recebidas no mês e pendentes por material'
  },
  acompanhamento: {
    title: 'Acompanhamento da programação',
    description: 'Confira a situação, os recebimentos vinculados e o saldo de cada linha da programação'
  },
  pedidos: {
    title: 'Pedidos entregues',
    description: 'Veja os dados dos pedidos entregues como situação e quantidade'
  },
  zeramento: {
    title: 'Cargas separadas para o zeramento',
    description: 'Consulte as entregas marcadas em Recebidos e os totais por material'
  }
} as const;

export type ReportType = keyof typeof REPORTS;
export function reportAttachment(type: ReportType, month: string, format: string, groupName?: string) {
  const group = groupName?.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/u, '');
  const suffix = group ? ` - ${group}` : '';
  const filename = `${month.replace('-', '.')} - ${REPORTS[type].title}${suffix}.${format}`;
  const fallback = filename.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/g, '_');
  const encodedFilename = encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g, char=>`%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodedFilename}`;
}
type ReportCell = string | number;
export type Report = {
  equalNumericWidths?: boolean;
  columns: {label: string; numeric?: boolean}[];
  rows: ReportCell[][];
  title: string;
  subtitle: string;
  materialPageBreaks?: Set<number>;
  subtotalRows?: Set<number>;
  statusSummaryRows?: Set<number>;
  calendar?: DeliveryCalendar;
};

type DeliveryRow = {
  date: string;
  dayLabel: string;
  supplier: string;
  planned: number;
  received: number;
  deliveries: {date: string; timing: string}[];
};
type DeliveryMaterial = {
  heading: string;
  code: string;
  orders: DeliveryRow[];
  planned: number;
  received: number;
};
type DeliveryCalendar = {
  materials: DeliveryMaterial[];
  holidays: {date: string; label: string; description: string}[];
  materialsPerPage?: number;
};

const csvNumberFormatter = new Intl.NumberFormat('pt-BR', {
  useGrouping: false, maximumFractionDigits: 3
});

type ReportRecord = Pick<Entry, 'date' | 'material' | 'supplier' | 'id'>;

function orderRecords(a: ReportRecord, b: ReportRecord) {
  return a.date.localeCompare(b.date) || a.material.localeCompare(b.material, 'pt-BR') ||
    a.supplier.localeCompare(b.supplier, 'pt-BR') || a.id.localeCompare(b.id);
}

function quantitiesByEntry(receipts: Receipt[]) {
  const quantities = new Map<string, number>();
  for (const receipt of receipts) {
    for (const allocation of receipt.allocations) {
      quantities.set(allocation.entry, (quantities.get(allocation.entry) ?? 0) + allocation.quantity);
    }
  }
  return quantities;
}

function materialsReport(data: PlanningData, month: string, entries: Entry[], quantities: Map<string, number>, pending: Map<string, number>): Report {
  const catalog = new Map(data.materials.map(material => [material.id, material]));
  const totals = new Map<string, {planned: number; actual: number; pending: number}>();
  for (const entry of entries) {
    if (entry.canceled) continue;
    const row = totals.get(entry.material) ?? {planned: 0, actual: 0, pending: 0};
    row.planned += entry.quantity;
    row.pending += planningBalance(entry, (quantities.get(entry.id) ?? 0)+(pending.get(entry.id) ?? 0));
    totals.set(entry.material, row);
  }
  for (const receipt of data.receipts) {
    if (!receipt.date.startsWith(month + '-')) continue;
    const row = totals.get(receipt.material) ?? {planned: 0, actual: 0, pending: 0};
    row.actual += receipt.converted;
    totals.set(receipt.material, row);
  }

  const rows: ReportCell[][] = Array.from(totals, ([id, {planned, actual, pending}]) => {
    const material = catalog.get(id);
    return [id, material?.name ?? id, material?.unit ?? '', round(planned), round(actual), round(pending)];
  });
  rows.sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR') || String(a[0]).localeCompare(String(b[0]), 'pt-BR'));
  return {
    title: REPORTS.materiais.title,
    equalNumericWidths: true,
    subtitle: monthLabel(month),
    columns: [
      {label: 'Código'}, {label: 'Material'}, {label: 'Unidade'}, {label: 'Programado', numeric: true},
      {label: 'Recebido', numeric: true}, {label: 'Pendente', numeric: true}
    ],
    rows
  };
}

export class MissingReportCodeError extends Error {}

function trackingReport(data: PlanningData, month: string, entries: Entry[], quantities: Map<string, number>, pending: Map<string, number>, materialIds?: Set<string>): Report {
  const catalog = new Map(data.materials.map(material => [material.id, material]));
  const today = currentPlanningDay();
  const order = new Map(Array.from(materialIds ?? catalog.keys(), (id, index) => [id, index]));
  const rank = (entry: Entry) => order.get(entry.material) ?? order.size;
  entries.sort((a, b) => rank(a) - rank(b) || a.material.localeCompare(b.material, 'pt-BR') || orderRecords(a, b));
  const materialPageBreaks = new Set<number>();
  const subtotalRows = new Set<number>();
  const statusSummaryRows = new Set<number>();
  const rows: ReportCell[][] = [];
  const statuses = ['Entregue', 'Parcial', 'Pendente', 'Atrasado', 'Cancelado'] as const;
  const counts = new Map<(typeof statuses)[number], number>();
  let orders = 0;
  let plannedTotal = 0;
  let receivedTotal = 0;
  let pendingTotal = 0;

  entries.forEach((entry, index) => {
    if (index && entries[index - 1].material !== entry.material) materialPageBreaks.add(rows.length);
    const supplierCode = getSupplierDetails(data, entry.supplier)?.code?.trim();
    if (!supplierCode) throw new MissingReportCodeError(`Informe o código do fornecedor ${entry.supplier} para exportar o acompanhamento.`);
    const material = catalog.get(entry.material);
    if (!entry.material.trim()) throw new MissingReportCodeError(`Informe o código do material ${material?.name || 'da programação de ' + dateLabel(entry.date)} para exportar o acompanhamento.`);
    const actual = round(quantities.get(entry.id) ?? 0);
    const balance = planningBalance(entry, actual + (pending.get(entry.id) ?? 0));
    const status = planningStatus(entry, actual, today);
    const label = [formatCode(entry.material), material?.name].filter(Boolean).join(' - ');
    const unit = material?.unit ?? '';
    rows.push([dateLabel(entry.date), unit ? `${label} • ${unit}` : label,
      `${formatCode(supplierCode)} - ${entry.supplier}`, entry.quantity, actual, balance, status]);

    orders++;
    plannedTotal += entry.quantity;
    receivedTotal += actual;
    pendingTotal += balance;
    counts.set(status, (counts.get(status) ?? 0) + 1);
    if (entries[index + 1]?.material === entry.material) return;

    subtotalRows.add(rows.length);
    rows.push(['Total', '', '', round(plannedTotal), round(receivedTotal), round(pendingTotal), orders]);
    statusSummaryRows.add(rows.length);
    rows.push(['', ...statuses.map(value => `${value}: ${counts.get(value) ?? 0}`), '']);
    orders = plannedTotal = receivedTotal = pendingTotal = 0;
    counts.clear();
  });

  return {
    materialPageBreaks,
    subtotalRows,
    statusSummaryRows,
    title: REPORTS.acompanhamento.title,
    subtitle: monthLabel(month),
    columns: [
      {label: 'Data'}, {label: 'Material'}, {label: 'Fornecedor'},
      {label: 'Programado', numeric: true}, {label: 'Recebido', numeric: true}, {label: 'Pendente', numeric: true},
      {label: 'Situação'}
    ],
    rows
  };
}

function orderProgressReport(data: PlanningData, month: string, group?: MaterialGroupSelection): Report {
  const catalog = new Map((group?.materials ?? data.materials).map(material => [material.id, material]));
  const days = new Map(reportDays(month).map(day => [day.iso, day.label]));
  const receiptsByEntry = new Map<string, {quantity: number; dates: Set<string>}>();
  for (const receipt of data.receipts) {
    for (const allocation of receipt.allocations) {
      const summary = receiptsByEntry.get(allocation.entry) ?? {quantity: 0, dates: new Set<string>()};
      summary.quantity += allocation.quantity;
      summary.dates.add(receipt.date);
      receiptsByEntry.set(allocation.entry, summary);
    }
  }
  const byMaterial = new Map<string, DeliveryMaterial>();
  const entries = data.entries.filter(entry => days.has(entry.date) && !entry.canceled &&
    (!group || catalog.has(entry.material))).sort(orderRecords);
  for (const entry of entries) {
    const receipt = receiptsByEntry.get(entry.id);
    if (!receipt) continue;
    const received = round(receipt.quantity);
    if (!entry.closed && received < entry.quantity) continue;
    const material = catalog.get(entry.material);
    const name = material?.name ?? formatCode(entry.material);
    const code = formatCode(entry.material);
    const heading = material?.unit ? `${name} ${material.unit.replaceAll('³', '3')}` : name;
    const section = byMaterial.get(entry.material) ?? {heading, code, orders: [], planned: 0, received: 0};
    section.orders.push({
      date: dateLabel(entry.date),
      dayLabel: `${entry.date.slice(8)}  ${days.get(entry.date) ?? ''}`,
      supplier: entry.supplier,
      planned: entry.quantity,
      received,
      deliveries: [...receipt.dates].sort().map(date => ({
        date: dateLabel(date),
        timing: date < entry.date ? 'Adiantado' : date > entry.date ? 'Atrasado' : 'Em dia'
      }))
    });
    section.planned += entry.quantity;
    section.received += received;
    byMaterial.set(entry.material, section);
  }

  const materials = group
    ? group.materials.flatMap(material => byMaterial.get(material.id) ?? [])
    : [...byMaterial.values()].sort((a, b) => a.heading.localeCompare(b.heading, 'pt-BR') || a.code.localeCompare(b.code));
  const holidayNames = new Map<string, Set<string>>();
  for (const holiday of data.holidays) {
    if (!holiday.active || !holiday.description.trim()) continue;
    const date = holiday.annual ? `${month.slice(0, 4)}-${holiday.date}` : holiday.date;
    const names = holidayNames.get(date) ?? new Set<string>();
    names.add(holiday.description.trim());
    holidayNames.set(date, names);
  }
  const holidays = holidaysForMonth(data, month).map(date => ({
    date: dateLabel(date), label: holidayBadge(date, days.get(date) ?? ''), description: [...(holidayNames.get(date) ?? [])].join(' · ')
  }));

  return {
    title: REPORTS.pedidos.title,
    subtitle: [monthLabel(month), group?.groupName].filter(Boolean).join(' · '),
    columns: [
      {label: 'Data programada'}, {label: 'Material'}, {label: 'Código'}, {label: 'Fornecedor'}, {label: 'Programado', numeric: true},
      {label: 'Situação'}, {label: 'Data da entrega'}, {label: 'Recebido', numeric: true}, {label: 'Diferença', numeric: true}
    ],
    rows: materials.flatMap(material => [
      ...material.orders.map(order => [
        order.date, material.heading, material.code, order.supplier, order.planned,
        order.deliveries.map(delivery => delivery.timing).join('\n'),
        order.deliveries.map(delivery => delivery.date).join('\n'),
        order.received, round(order.received - order.planned)
      ]),
      ['Total', material.heading, material.code, '', round(material.planned), '', '', round(material.received), round(material.received - material.planned)]
    ]),
    calendar: {materials, holidays, materialsPerPage: group?.materialsPerPage}
  };
}

type ZeroingLoad = {
  delivery: Shipment | Receipt;
  converted?: number;
};

function quantityWithUnit(quantity: number | undefined, unit?: string) {
  if (quantity === undefined) return '';
  return unit ? `${fmt(quantity)} ${unit}` : fmt(quantity);
}

function zeroingReport(data: PlanningData, month: string, materialIds?: Set<string>): Report {
  const catalog = new Map(data.materials.map(material => [material.id, material]));
  const linkedReceipts = new Map(data.receipts.map(receipt => [receipt.shipment, receipt]));

  const includesDelivery = ({date, material}: ReportRecord) =>
    date.startsWith(month + '-') && (!materialIds || materialIds.has(material));
  const loads: ZeroingLoad[] = [];
  for (const shipment of data.shipments) {
    if (shipment.separateForZeroing !== true) continue;
    const receipt = linkedReceipts.get(shipment.id);
    const delivery = receipt ?? shipment;
    if (!includesDelivery(delivery)) continue;
    loads.push({delivery, converted: receipt?.converted});
  }
  loads.sort((a, b) => orderRecords(a.delivery, b.delivery));

  const byMaterial = new Map<string, ZeroingLoad[]>();
  for (const load of loads) {
    const id = load.delivery.material;
    const materialLoads = byMaterial.get(id) ?? [];
    materialLoads.push(load);
    byMaterial.set(id, materialLoads);
  }
  const rows = Array.from(byMaterial, ([id, materialLoads]) => {
    const material = catalog.get(id);
    const name = material?.name ?? id;
    let quantity: number | undefined;
    const detail: ReportCell[][] = materialLoads.map(({delivery, converted}) => {
      if (converted !== undefined) quantity = (quantity ?? 0) + converted;
      return [dateLabel(delivery.date), id, name, delivery.supplier, delivery.nf || '—', delivery.freight || '—',
        quantityWithUnit(converted, material?.unit)];
    });
    const count = materialLoads.length;
    const loadsLabel = `Total de ${count} ${count === 1 ? 'carga' : 'cargas'} de ${name.toLocaleLowerCase('pt-BR')} ${count === 1 ? 'separada' : 'separadas'}`;
    const sentence = quantity === undefined ? loadsLabel : `${loadsLabel} com total de ${quantityWithUnit(quantity, material?.unit)}`;
    detail.push([sentence, id, '', '', '', '', '']);
    return detail;
  }).flat();
  return {
    title: REPORTS.zeramento.title,
    subtitle: monthLabel(month),
    columns: [
      {label: 'Entrega'}, {label: 'Código'}, {label: 'Material'}, {label: 'Fornecedor'},
      {label: 'Número da nota fiscal'}, {label: 'Número do frete'}, {label: 'Quantidade', numeric: true}
    ],
    rows
  };
}

function orderGroupRows(report: Report, materials: PlanningData['materials'], pageSize?: number) {
  const order = new Map(materials.map((material,index) => [material.id,index]));
  const code = report.columns.findIndex(column => column.label === 'Código');
  const rank = (row: ReportCell[]) => order.get(String(row[code])) ?? -1;
  report.rows.sort((a,b) => rank(a)-rank(b));
  if (!pageSize) return;
  const breaks = new Set<number>();
  let previousBatch = -1;
  report.rows.forEach((row,index) => {
    const batch = Math.floor(rank(row)/pageSize);
    if (previousBatch>=0 && batch!==previousBatch) breaks.add(index);
    previousBatch = batch;
  });
  report.materialPageBreaks = breaks;
}

function formatMaterialCodes(report: Report) {
  const code = report.columns.findIndex(column => column.label === 'Código');
  if (code >= 0) {
    for (const row of report.rows) row[code] = formatCode(String(row[code]));
  }
}

function buildPlanningReport(type: 'materiais' | 'acompanhamento', data: PlanningData, month: string, materialIds?: Set<string>) {
  const entries = data.entries.filter(entry => entry.date.startsWith(month + '-') && (!materialIds || materialIds.has(entry.material)));
  const quantities = quantitiesByEntry(data.receipts);
  const reportData = materialIds ? {...data, receipts: data.receipts.filter(receipt => materialIds.has(receipt.material))} : data;
  const pending = pendingDeliveryQuantities(data);
  return type === 'materiais' ? materialsReport(reportData, month, entries, quantities, pending) : trackingReport(data, month, entries, quantities, pending, materialIds);
}

export function buildReport(type: Exclude<ReportType, 'mensal'>, data: PlanningData, month: string, group?: MaterialGroupSelection): Report {
  if (type === 'pedidos') return orderProgressReport(data, month, group);
  const materialIds = group && new Set(group.materials.map(material => material.id));
  const report = type === 'zeramento' ? zeroingReport(data, month, materialIds) : buildPlanningReport(type, data, month, materialIds);
  if (group) {
    report.subtitle += ' · ' + group.groupName;
    if (type !== 'acompanhamento') orderGroupRows(report, group.materials, type === 'materiais' ? undefined : group.materialsPerPage);
  }
  formatMaterialCodes(report);
  return report;
}

function csvCell(value: ReportCell) {
  if (typeof value === 'number') return csvNumberFormatter.format(value);
  const safeValue = /^(?:[\t\r\n]|[\s\p{Cf}]*[=+\-@＝＋－＠])/u.test(value) ? "'" + value : value;
  return '"' + safeValue.replaceAll('"', '""') + '"';
}

export function createReportCsv(report: Report) {
  const padding = report.columns.slice(1).map(() => '');
  const rows = report.rows.filter((_, index) =>
    !report.subtotalRows?.has(index) && !report.statusSummaryRows?.has(index)
  );
  const records: ReportCell[][] = [
    [report.title, ...padding],
    [report.subtitle, ...padding],
    report.columns.map(column => column.label.toLocaleUpperCase('pt-BR')),
    ...rows
  ];
  if (report.calendar?.holidays.length) {
    records.push(['', ...padding], ['FERIADOS', ...padding], ...report.calendar.holidays.map(holiday =>
      [holiday.date, holiday.description, ...padding.slice(1)]
    ));
  }
  return serializeReportCsv(records);
}

export function serializeReportCsv(records: ReportCell[][]) {
  return '\uFEFF' + records.map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export function reportDays(month: string) {
  return calendarDays(month).map(day => ({...day, label: day.label.replace(/-feira$/, '')}));
}
