import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import { drawHolidayBand, holidayBadge, holidayBandHeight } from './calendar-holidays';
import { REPORTS, reportDays, serializeReportCsv } from './reports';
import { xmlText } from './report-render';
import { dateLabel, fmt, formatCode, monthLabel, type MonthlySchedule } from './model';

function abbreviate(doc: jsPDF, text: string, width: number) {
  if (doc.getTextWidth(text) <= width) return text;
  const characters = Array.from(text);
  while (characters.length && doc.getTextWidth(characters.join('').trimEnd() + '.') > width) characters.pop();
  return characters.join('').trimEnd() + '.';
}

function monthlyCalendar({month, holidays: holidayDates, entries, materials, groupName}: MonthlySchedule) {
  const title = REPORTS.mensal.title;
  const subtitle = [monthLabel(month), groupName].filter(Boolean).join(' · ');
  const days = reportDays(month);
  const holidays = new Set(holidayDates);
  const columns = materials.length ? materials : [{ id: '', name: '', unit: '' }];
  const units = columns.map(material => material.unit.toUpperCase().replaceAll('³', '3'));
  const quantities = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.date, entry.material]);
    const suppliers = quantities.get(key) ?? new Map<string, number>();
    suppliers.set(entry.supplier, (suppliers.get(entry.supplier) ?? 0) + entry.quantity);
    quantities.set(key, suppliers);
  }
  const values = days.map(day => columns.map(material => [
    ...(quantities.get(JSON.stringify([day.iso, material.id])) ?? [])
  ]));
  const headings = columns.map((material, index) => material.id ? material.name.toUpperCase() + ' - ' + units[index] : '');
  return { title, subtitle, days, holidays, columns, headings, units, values };
}

function calendarWithTotals(schedule: MonthlySchedule) {
  const calendar = monthlyCalendar(schedule);
  const totalLabels = calendar.columns.map((material, index) => {
    if (!material.id) return '';
    const quantity = calendar.values.reduce((sum, day) =>
      day[index].reduce((subtotal, [, amount]) => subtotal + amount, sum), 0);
    return fmt(quantity, material.unit === 'kg' ? 0 : 3) + ' ' + calendar.units[index];
  });
  const holidayLabels = calendar.days.filter(day => calendar.holidays.has(day.iso)).map(day => holidayBadge(day.iso, day.label));
  return {...calendar, totalLabels, holidayLabels};
}

function calendarPages(schedule: MonthlySchedule) {
  const calendar = calendarWithTotals(schedule);
  return [calendar.days.slice(0, 15), calendar.days.slice(15)].map((days, index) => {
    const values = index === 0 ? calendar.values.slice(0, 15) : calendar.values.slice(15);
    return {
      ...calendar,
      subtitle: `${calendar.subtitle} · ${index + 1}ª quinzena`,
      days,
      values,
      totalLabels: index === 1 ? calendar.totalLabels : undefined,
      holidayLabels: index === 1 ? calendar.holidayLabels : undefined
    };
  });
}

export function createMonthlyCsv(schedule: MonthlySchedule) {
  const { title, subtitle, days, holidays, columns, values } = monthlyCalendar(schedule);
  const scheduled = days.flatMap((day, dayIndex) => columns.flatMap((material, columnIndex) =>
    values[dayIndex][columnIndex].map(([supplier, quantity]) => [
      dateLabel(day.iso), day.label, formatCode(material.id), material.name.toUpperCase(), quantity,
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

function drawCalendar(calendar: ReturnType<typeof calendarPages>[number], doc: jsPDF, painter: CalendarPainter, pageHeight = Infinity) {
  const { title, subtitle, days, holidays, holidayLabels, columns, headings, totalLabels, values } = calendar;
  const left = 8;
  const width = doc.internal.pageSize.getWidth() - 2 * left;
  const dateWidth = 30;
  const headerTop = 21;
  const bodyTop = 32;
  const totalRowHeight = totalLabels ? 7 : 0;
  const holidaySpace = holidayLabels ? 3 + holidayBandHeight(holidayLabels.length) : 0;
  const colWidth = (width - dateWidth) / columns.length;
  const padding = Math.min(2, colWidth / 8);
  const positions = columns.map((_, index) => left + dateWidth + index * colWidth);
  const gridLine = (x1: number, y1: number, x2: number, y2: number) =>
    painter.line(x1, y1, x2, y2, '#dcdde0', 0.2);
  const text = (value: string, x: number, y: number, color: string, centered = false) =>
    painter.text(value, x, y, color, centered);
  const rowWeights = values.map(row => Math.max(1, ...row.map(lines => lines.length)));
  const bodyHeight = pageHeight - 8 - bodyTop - totalRowHeight - holidaySpace;
  const rowHeight = Math.min(8.5, bodyHeight / rowWeights.reduce((sum, count) => sum + count, 0));
  const bodyFontSize = Math.min(10, rowHeight * 2.15);

  painter.rect(left, 6.5, 12, 0.85, '#ab0d19');
  doc.setFont('helvetica', 'bold').setFontSize(17);
  text(title, left, 13.5, '#25262b');
  doc.setFont('helvetica', 'normal').setFontSize(9);
  text(abbreviate(doc, subtitle, width), left, 18, '#565962');

  painter.rect(left, headerTop, width, bodyTop - headerTop, '#50545a');
  positions.forEach(x => painter.line(x, headerTop, x, bodyTop, '#787c82', 0.2));
  doc.setFont('helvetica', 'bold').setFontSize(10);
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
    centered(headings[index], index, 25.6, 10, '#ffffff');
    doc.setFont('helvetica', 'normal');
    centered(formatCode(material.id), index, 29.4, 8, '#f0f1f2');
  });

  const rowEdges = [bodyTop];
  let y = bodyTop;
  days.forEach((day, index) => {
    const height = rowHeight * rowWeights[index];
    const holiday = holidayLabels !== undefined && holidays.has(day.iso);
    if (holiday || index % 2 !== 0) {
      painter.rect(left, y, width, height, holiday ? '#fbecef' : '#f4f5f6');
    }
    if (holiday) painter.rect(left, y, 0.9, height, '#ab0d19');
    const color = holiday ? '#861d2a' : '#303238';
    doc.setFont('helvetica', holiday ? 'bold' : 'normal').setFontSize(bodyFontSize);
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
    rowEdges.push(y);
  });

  if (totalLabels) {
    painter.rect(left, y, width, totalRowHeight, '#e6e8eb');
    doc.setFont('helvetica', 'bold').setFontSize(9);
    text('TOTAL DO MÊS', left + 2.5, y + 4.6, '#25262b');
    totalLabels.forEach((quantity, index) => {
      if (quantity) centered(quantity, index, y + 4.6, 9, '#25262b');
    });
    y += totalRowHeight;
    rowEdges.push(y);
  }
  rowEdges.forEach(edge => gridLine(left, edge, left + width, edge));
  [left, ...positions, left + width].forEach(x => gridLine(x, bodyTop, x, y));

  if (holidayLabels) {
    drawHolidayBand({
      rect: painter.rect,
      text(value, x, baseline, {color, size, bold, align}) {
        doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
        text(value, x, baseline, color, align === 'center');
      }
    }, holidayLabels, left, y + 3, width, 1, {heading: bodyFontSize, badge: bodyFontSize});
  }
  return y + holidaySpace + 8;
}

export function createMonthlyPdf(schedule: MonthlySchedule) {
  const pages = calendarPages(schedule);
  const doc = calendarDocument();
  doc.setProperties({ title: pages[0].title });
  const painter: CalendarPainter = {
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
  };
  pages.forEach((page, index) => {
    if (index > 0) doc.addPage();
    drawCalendar(page, doc, painter, doc.internal.pageSize.getHeight());
  });
  return doc.output('arraybuffer');
}

export async function createMonthlyPng(schedule: MonthlySchedule) {
  const calendar = calendarWithTotals(schedule);
  const doc = calendarDocument();
  const width = doc.internal.pageSize.getWidth();
  const parts = [
    '<rect width="100%" height="100%" fill="#ffffff"/>',
    '<g font-family="Arial, Liberation Sans, sans-serif" xml:space="preserve">'
  ];
  const painter: CalendarPainter = {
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
  };
  const height = drawCalendar(calendar, doc, painter);
  const scale = Math.min(6, 16000 / height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.round(width * scale))}" height="${Math.round(height * scale)}" viewBox="0 0 ${width} ${height}">${parts.join('')}</g></svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return Uint8Array.from(png).buffer;
}
