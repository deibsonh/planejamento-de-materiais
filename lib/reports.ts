import { calendarDays, currentPlanningDay, dateLabel, monthLabel, planningBalance, planningStatus, round, type Data, type Entry, type MaterialGroupSelection, type Publication } from './model';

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
  }
} as const;

export const MONTHLY_CALENDAR_TITLE = 'Calendário da Programação Mensal';

export type ReportType = keyof typeof REPORTS;
export function reportAttachment(type: ReportType, month: string, format: string, groupName?: string) {
  const group = groupName?.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/u, '');
  const suffix = group ? ` - ${group}` : '';
  const title = type === 'mensal' ? MONTHLY_CALENDAR_TITLE : REPORTS[type].title;
  const filename = `${month.replace('-', '.')} - ${title}${suffix}.${format}`;
  const fallback = filename.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/g, '_');
  const encodedFilename = encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g, char=>`%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodedFilename}`;
}
export type ReportCell = string | number;
export type Report = {
  title: string;
  subtitle: string;
  columns: {label: string; numeric?: boolean}[];
  rows: ReportCell[][];
  materialPageBreaks?: Set<number>;
  holidayDates?: Set<string>;
};

const csvNumberFormatter = new Intl.NumberFormat('pt-BR', {
  useGrouping: false, maximumFractionDigits: 3
});

function orderEntries(a: Entry, b: Entry) {
  return a.date.localeCompare(b.date) || a.material.localeCompare(b.material, 'pt-BR') ||
    a.supplier.localeCompare(b.supplier, 'pt-BR') || a.id.localeCompare(b.id);
}

function quantitiesByEntry(receipts: Data['receipts']) {
  const quantities = new Map<string, number>();
  for (const receipt of receipts) {
    for (const allocation of receipt.allocations) {
      quantities.set(allocation.entry, (quantities.get(allocation.entry) ?? 0) + allocation.quantity);
    }
  }
  return quantities;
}

function monthlyReport(publication: Publication): Report {
  const {month, entries, materials, calendar, groupName} = publication;
  const catalog = new Map(materials.map(material => [material.id, material]));
  const holidays = new Set(calendar.holidays);
  const dailyTotals = new Map<string, Entry>();
  for (const entry of entries) {
    if (entry.canceled || !entry.date.startsWith(month + '-') || !catalog.has(entry.material)) continue;
    const key = JSON.stringify([entry.date, entry.material, entry.supplier]);
    const total = dailyTotals.get(key);
    if (total) total.quantity += entry.quantity;
    else dailyTotals.set(key, {...entry});
  }
  const scheduled = new Map<string, Entry[]>();
  for (const entry of [...dailyTotals.values()].sort(orderEntries)) {
    const day = scheduled.get(entry.date) ?? [];
    day.push(entry);
    scheduled.set(entry.date, day);
  }

  const rows = calendarDays(month).flatMap(({iso, label}): ReportCell[][] => {
    const holiday = holidays.has(iso);
    const dayLabel = holiday ? label + ' (feriado)' : label;
    const dayEntries = scheduled.get(iso);
    if (!dayEntries) return holiday ? [[dateLabel(iso), dayLabel, '', '', '', '', '']] : [];
    return dayEntries.map(entry => {
      const material = catalog.get(entry.material)!;
      return [dateLabel(iso), dayLabel, material.id, material.name, entry.supplier, material.unit, round(entry.quantity)];
    });
  });
  return {
    title: REPORTS.mensal.title,
    holidayDates: new Set(calendar.holidays.map(date=>dateLabel(date))),
    subtitle: [monthLabel(month), groupName].filter(Boolean).join(' · '),
    columns: [
      {label: 'Data'}, {label: 'Dia da semana'}, {label: 'Código'}, {label: 'Material'}, {label: 'Fornecedor'},
      {label: 'Unidade'}, {label: 'Programado', numeric: true}
    ],
    rows
  };
}

function materialsReport(data: Data, month: string, entries: Entry[], quantities: Map<string, number>): Report {
  const catalog = new Map(data.materials.map(material => [material.id, material]));
  const totals = new Map<string, {planned: number; actual: number; pending: number}>();
  for (const entry of entries) {
    if (entry.canceled) continue;
    const row = totals.get(entry.material) ?? {planned: 0, actual: 0, pending: 0};
    row.planned += entry.quantity;
    row.pending += planningBalance(entry, round(quantities.get(entry.id) ?? 0));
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
    subtitle: monthLabel(month),
    columns: [
      {label: 'Código'}, {label: 'Material'}, {label: 'Unidade'}, {label: 'Programado', numeric: true},
      {label: 'Recebido no mês', numeric: true}, {label: 'Pendente na programação', numeric: true}
    ],
    rows
  };
}

function trackingReport(data: Data, month: string, entries: Entry[], quantities: Map<string, number>): Report {
  const catalog = new Map(data.materials.map(material => [material.id, material]));
  const today = currentPlanningDay();
  return {
    title: REPORTS.acompanhamento.title,
    subtitle: monthLabel(month),
    columns: [
      {label: 'Data prevista'}, {label: 'Código'}, {label: 'Material'}, {label: 'Fornecedor'}, {label: 'Unidade'},
      {label: 'Programado', numeric: true}, {label: 'Recebido', numeric: true}, {label: 'Pendente', numeric: true},
      {label: 'Situação'}
    ],
    rows: entries.sort(orderEntries).map(entry => {
      const material = catalog.get(entry.material);
      const actual = round(quantities.get(entry.id) ?? 0);
      return [dateLabel(entry.date), entry.material, material?.name ?? entry.material, entry.supplier, material?.unit ?? '',
        entry.quantity, actual, planningBalance(entry, actual), planningStatus(entry, actual, today)];
    })
  };
}

function orderGroupRows(report: Report, materials: Data['materials'], pageSize: number) {
  const code = report.columns.findIndex(column => column.label === 'Código');
  const order = new Map(materials.map((material,index) => [material.id,index]));
  const rank = (row: ReportCell[]) => order.get(String(row[code])) ?? -1;
  report.rows.sort((a,b) => rank(a)-rank(b));
  const breaks = new Set<number>();
  let previousBatch = -1;
  report.rows.forEach((row,index) => {
    const batch = Math.floor(rank(row)/pageSize);
    if (previousBatch>=0 && batch!==previousBatch) breaks.add(index);
    previousBatch = batch;
  });
  report.materialPageBreaks = breaks;
  return report;
}

export function buildReport(type: ReportType, data: Data, month: string, publication?: Publication, group?: MaterialGroupSelection): Report {
  if (type === 'mensal') {
    if (!publication) throw new Error('Selecione um grupo de materiais ou uma versão da programação');
    const report = monthlyReport(publication);
    return publication.materialsPerPage ? orderGroupRows(report,publication.materials,publication.materialsPerPage) : report;
  }
  const materialIds = group && new Set(group.materials.map(material => material.id));
  const entries = data.entries.filter(entry => entry.date.startsWith(month + '-') && (!materialIds || materialIds.has(entry.material)));
  const quantities = quantitiesByEntry(data.receipts);
  const reportData = materialIds ? {...data, receipts: data.receipts.filter(receipt => materialIds.has(receipt.material))} : data;
  const report = type === 'materiais' ? materialsReport(reportData, month, entries, quantities) : trackingReport(data, month, entries, quantities);
  if (group) {
    report.subtitle += ' · ' + group.groupName;
    orderGroupRows(report,group.materials,group.materialsPerPage);
  }
  return report;
}

function csvCell(value: ReportCell) {
  if (typeof value === 'number') return csvNumberFormatter.format(value);
  const safeValue = /^(?:[\t\r\n]|[\s\p{Cf}]*[=+\-@＝＋－＠])/u.test(value) ? "'" + value : value;
  return '"' + safeValue.replaceAll('"', '""') + '"';
}

export function createReportCsv(report: Report) {
  const padding = report.columns.slice(1).map(() => '');
  const records = [
    [report.title, ...padding],
    [report.subtitle, ...padding],
    report.columns.map(column => column.label.toLocaleUpperCase('pt-BR')),
    ...report.rows
  ];
  return serializeReportCsv(records);
}

export function serializeReportCsv(records: ReportCell[][]) {
  return '\uFEFF' + records.map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
