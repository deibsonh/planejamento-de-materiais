import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import { MONTHLY_CALENDAR_TITLE, serializeReportCsv } from './reports';
import { xmlText } from './report-render';
import { calendarDays, dateLabel, fmt, monthLabel, type Publication } from './model';

function abbreviate(doc: jsPDF, text: string, width: number) {
  if (doc.getTextWidth(text) <= width) return text;
  const characters = Array.from(text);
  while (characters.length && doc.getTextWidth(characters.join('').trimEnd() + '.') > width) characters.pop();
  return characters.join('').trimEnd() + '.';
}

function monthlyCalendar(publication: Publication) {
  const { month, calendar, entries, materials, groupName } = publication;
  const title = MONTHLY_CALENDAR_TITLE;
  const subtitle = [monthLabel(month), groupName].filter(Boolean).join(' · ');
  const days = calendarDays(month);
  const holidays = new Set(calendar.holidays);
  const holidayLabels = days.filter(day => holidays.has(day.iso)).map(day =>
    day.iso.slice(8) + '/' + day.iso.slice(5, 7) + ' - ' + day.label.slice(0, 3)
  );
  const columns = materials.length ? materials : [{ id: '', name: '', unit: '' }];
  const units = columns.map(material => material.unit.toUpperCase().replaceAll('³', '3'));
  const quantities = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.date, entry.material]);
    const suppliers = quantities.get(key) ?? new Map<string, number>();
    suppliers.set(entry.supplier, (suppliers.get(entry.supplier) ?? 0) + entry.quantity);
    quantities.set(key, suppliers);
    totals.set(entry.material, (totals.get(entry.material) ?? 0) + entry.quantity);
  }
  const values = days.map(day => columns.map(material => [
    ...(quantities.get(JSON.stringify([day.iso, material.id])) ?? [])
  ]));
  const headings = columns.map((material, index) => material.id ? material.name.toUpperCase() + ' - ' + units[index] : '');
  const totalLabels = columns.map((material, index) => material.id
    ? fmt(totals.get(material.id) ?? 0, material.unit === 'kg' ? 0 : 3) + ' ' + units[index]
    : '');
  return { title, subtitle, days, holidays, holidayLabels, columns, headings, totalLabels, values };
}

export function createMonthlyCsv(publication: Publication) {
  const { title, subtitle, days, holidays, columns, values } = monthlyCalendar({
    ...publication, entries: publication.entries.filter(entry => !entry.canceled)
  });
  const scheduled = days.flatMap((day, dayIndex) => columns.flatMap((material, columnIndex) =>
    values[dayIndex][columnIndex].map(([supplier, quantity]) => [
      dateLabel(day.iso), day.label, material.id, material.name.toUpperCase(), quantity,
      material.unit.replaceAll('³', '3'), supplier
    ])
  ));
  const holidayDays = days.filter(day => holidays.has(day.iso));
  const emptySchedule = Array<string>(7).fill('');
  const padding = Array<string>(9).fill('');
  return serializeReportCsv([
    [title, ...padding],
    [subtitle, ...padding],
    ['DATA', 'SEMANA', 'CÓDIGO', 'MATERIAL', 'QUANTIDADE', 'UNIDADE', 'EMPRESA', '', 'FERIADOS', 'SEMANA'],
    ...Array.from({ length: Math.max(scheduled.length, holidayDays.length) }, (_, index) => {
      const holiday = holidayDays[index];
      return [...(scheduled[index] ?? emptySchedule), '', holiday ? dateLabel(holiday.iso) : '', holiday?.label ?? ''];
    })
  ]);
}

function calendarDocument() {
  return new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
}

type CalendarPainter = {
  rect: (x: number, y: number, width: number, height: number, color: string, radius?: number) => void;
  line: (x1: number, y1: number, x2: number, y2: number, color: string, width: number) => void;
  text: (value: string, x: number, y: number, color: string, centered: boolean) => void;
};

function drawCalendar(calendar: ReturnType<typeof monthlyCalendar>, doc: jsPDF, painter: CalendarPainter) {
  const { title, subtitle, days, holidays, holidayLabels, columns, headings, totalLabels, values } = calendar;
  const left = 8;
  const width = doc.internal.pageSize.getWidth() - 2 * left;
  const dateWidth = 30;
  const headerTop = 21;
  const bodyTop = 32;
  const totalsHeight = 6;
  const badgesPerLine = 9;
  const holidayHeight = 4 + Math.max(1, Math.ceil(holidayLabels.length / badgesPerLine)) * 6;
  const colWidth = (width - dateWidth) / columns.length;
  const padding = Math.min(2, colWidth / 8);
  const positions = columns.map((_, index) => left + dateWidth + index * colWidth);
  const gridLine = (x1: number, y1: number, x2: number, y2: number) =>
    painter.line(x1, y1, x2, y2, '#dcdde0', 0.14);
  const text = (value: string, x: number, y: number, color: string, centered = false) =>
    painter.text(value, x, y, color, centered);
  const rowWeights = values.map(row => Math.max(1, ...row.map(lines => lines.length)));
  const bodyHeight = doc.internal.pageSize.getHeight() - 8 - bodyTop - totalsHeight - 3 - holidayHeight;
  const rowHeight = Math.min(5.6, bodyHeight / rowWeights.reduce((sum, count) => sum + count, 0));

  painter.rect(left, 6.5, 12, 0.85, '#ab0d19');
  doc.setFont('helvetica', 'bold').setFontSize(17);
  text(title, left, 13.5, '#25262b');
  doc.setFont('helvetica', 'normal').setFontSize(9);
  text(abbreviate(doc, subtitle, width), left, 18, '#565962');

  painter.rect(left, headerTop, width, bodyTop - headerTop, '#50545a');
  positions.forEach(x => painter.line(x, headerTop, x, bodyTop, '#787c82', 0.2));
  doc.setFont('helvetica', 'bold').setFontSize(8);
  text('DATA', left + dateWidth / 2, 27.5, '#ffffff', true);

  function centered(value: string, index: number, y: number, size: number, color: string) {
    doc.setFontSize(size);
    const textWidth = doc.getTextWidth(value);
    if (textWidth > colWidth - 2 * padding) doc.setFontSize(size * (colWidth - 2 * padding) / textWidth);
    text(value, positions[index] + colWidth / 2, y, color, true);
  }

  columns.forEach((material, index) => {
    if (!material.id) return;
    doc.setFont('helvetica', 'bold');
    centered(headings[index], index, 25.6, 8, '#ffffff');
    doc.setFont('helvetica', 'normal');
    centered('CÓDIGO ' + material.id, index, 29.4, 7, '#f0f1f2');
  });

  let y = bodyTop;
  days.forEach((day, index) => {
    const height = rowHeight * rowWeights[index];
    const holiday = holidays.has(day.iso);
    if (holiday || index % 2 !== 0) {
      painter.rect(left, y, width, height, holiday ? '#fbecef' : '#f4f5f6');
    }
    if (holiday) painter.rect(left, y, 0.9, height, '#ab0d19');
    const color = holiday ? '#861d2a' : '#303238';
    doc.setFont('helvetica', holiday ? 'bold' : 'normal').setFontSize(Math.min(8, rowHeight * 2.15));
    const dateBaseline = y + height / 2 + rowHeight * 0.22;
    text(String(day.day).padStart(2, '0'), left + 2.5, dateBaseline, color);
    text(day.label, left + 8, dateBaseline, color);
    doc.setFont('helvetica', 'normal');
    values[index].forEach((lines, column) => lines.forEach(([supplier, quantity], lineIndex) => {
      const baseline = dateBaseline + (lineIndex - (lines.length - 1) / 2) * rowHeight;
      const line = fmt(quantity) + '  ' + supplier;
      text(abbreviate(doc, line, colWidth - 2 * padding), positions[column] + padding, baseline, color);
    }));
    y += height;
    gridLine(left, y, left + width, y);
  });

  painter.rect(left, y, width, totalsHeight, '#e6e8eb');
  doc.setFont('helvetica', 'bold').setFontSize(8);
  text('TOTAL', left + 2.5, y + 4, '#25262b');
  totalLabels.forEach((label, index) => {
    if (label) centered(label, index, y + 4, 8, '#25262b');
  });
  y += totalsHeight;
  gridLine(left, y, left + width, y);
  [left, ...positions, left + width].forEach(x => gridLine(x, bodyTop, x, y));

  y += 3;
  painter.rect(left, y, width, holidayHeight, '#fbecef', 1.8);
  doc.setFontSize(8);
  text('FERIADOS', left + 2.5, y + 6, '#861d2a');
  doc.setFont('helvetica', 'normal').setFontSize(7.5);
  if (!holidayLabels.length) text('Nenhum feriado no mês', left + dateWidth, y + 6, '#861d2a');
  const badgeWidth = (width - dateWidth - 2) / badgesPerLine;
  holidayLabels.forEach((label, index) => {
    const x = left + dateWidth + (index % badgesPerLine) * badgeWidth;
    const badgeY = y + 2 + Math.floor(index / badgesPerLine) * 6;
    painter.rect(x, badgeY, badgeWidth - 1.5, 5.5, '#ffffff', 1);
    text(label, x + (badgeWidth - 1.5) / 2, badgeY + 3.8, '#861d2a', true);
  });
}

export function createPdf(publication: Publication) {
  const calendar = monthlyCalendar(publication);
  const doc = calendarDocument();
  doc.setProperties({ title: calendar.title });
  drawCalendar(calendar, doc, {
    rect(x, y, width, height, color, radius = 0) {
      doc.setFillColor(color);
      if (radius) doc.roundedRect(x, y, width, height, radius, radius, 'F');
      else doc.rect(x, y, width, height, 'F');
    },
    line(x1, y1, x2, y2, color, width) {
      doc.setDrawColor(color).setLineWidth(width).line(x1, y1, x2, y2);
    },
    text(value, x, y, color, centered) {
      doc.setTextColor(color).text(value, x, y, { align: centered ? 'center' : 'left' });
    }
  });
  return doc.output('arraybuffer');
}

export async function createMonthlyPng(publication: Publication) {
  const doc = calendarDocument();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * 6)}" height="${Math.round(height * 6)}" viewBox="0 0 ${width} ${height}">`,
    '<rect width="100%" height="100%" fill="#ffffff"/>',
    '<g font-family="Arial, Liberation Sans, sans-serif" xml:space="preserve">'
  ];
  drawCalendar(monthlyCalendar(publication), doc, {
    rect(x, y, w, h, color, radius = 0) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" rx="${radius}"/>`);
    },
    line(x1, y1, x2, y2, color, lineWidth) {
      parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${lineWidth}"/>`);
    },
    text(value, x, y, color, centered) {
      const size = doc.getFontSize() / doc.internal.scaleFactor;
      const weight = doc.getFont().fontStyle === 'bold' ? 700 : 400;
      parts.push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${centered ? 'middle' : 'start'}">${xmlText(value)}</text>`);
    }
  });
  parts.push('</g></svg>');
  const png = await sharp(Buffer.from(parts.join(''))).png().toBuffer();
  return Uint8Array.from(png).buffer;
}
