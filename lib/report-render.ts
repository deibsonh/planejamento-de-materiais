import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import { drawHolidayBand, holidayBandHeight } from './calendar-holidays';
import { fmt, round } from './model';
import type { Report } from './reports';

const pageWidth = 841.89;
const pageHeight = 595.28;
const pointsPerMm = 72 / 25.4;
const margin = 8 * pointsPerMm;
const tableWidth = pageWidth - 2 * margin;
const rowPadding = 4;
const cellPadding = 8;
const lineHeight = 14;
const pageBottom = pageHeight - margin - lineHeight;

const colors = {
  accent: '#ab0d19', ink: '#25262b', muted: '#565962', white: '#ffffff',
  header: '#50545a', headerLine: '#787c82', stripe: '#f4f5f6', line: '#dcdde0',
  holiday: '#fbecef', holidayInk: '#861d2a'
};

const statusColors = new Map([
  ['Entregue', { fill: '#e7f3eb', ink: '#24553a' }],
  ['Parcial', { fill: '#eaf0f8', ink: '#294e77' }],
  ['Pendente', { fill: '#f9f0dc', ink: '#674a19' }],
  ['Atrasado', { fill: colors.holiday, ink: colors.holidayInk }],
  ['Cancelado', { fill: '#e6e8eb', ink: '#41454c' }]
]);

type TextStyle = { size: number; color: string; bold?: boolean; align?: 'left' | 'center' | 'right' };
type Painter = {
  rect: (x: number, y: number, width: number, height: number, fill: string, radius?: number) => void;
  text: (value: string, x: number, y: number, style: TextStyle) => void;
};
type TableRow = {cells: string[][]; lineCount: number; stripe: boolean; bold: boolean; subtotal?: boolean; statusSummary?: boolean; gapBefore?: number};

const titleStyle: TextStyle = { size: 17, color: colors.ink, bold: true };
const subtitleStyle: TextStyle = { size: 9, color: colors.muted };
const headerStyle: TextStyle = { size: 10, color: colors.white, bold: true };
const cellStyle: TextStyle = { size: 10, color: colors.ink };
const titleLineHeight = 20;
const headingLineHeight = 11;

function printable(value: string | number) {
  return (typeof value === 'number' ? fmt(value) : value)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '\ufffd');
}

function setFont(doc: jsPDF, style: TextStyle) {
  doc.setFont('helvetica', style.bold ? 'bold' : 'normal').setFontSize(style.size);
}

function tableLayout(table: Report, doc: jsPDF) {
  const data = table.rows.map(row => row.map(printable));
  const isTotal = (row: string[]) => table.columns[0]?.label === 'Entrega' && row[0]?.startsWith('Total de ');
  setFont(doc, headerStyle);
  const labels = table.columns.map(column => column.label.toLocaleUpperCase('pt-BR'));
  const labelWidths = labels.map(label => doc.getTextWidth(label));
  const headingMinimums = labels.map(label =>
    Math.max(...label.split(/\s+/).map(word => doc.getTextWidth(word)))
  );
  setFont(doc, cellStyle);
  const widths = table.columns.map((column, index) => {
    const minimumLimit = column.numeric ? 102 : 94;
    const preferredLimit = column.numeric ? 102 : 218;
    let minimum = Math.max(24, headingMinimums[index]);
    let preferred = labelWidths[index];
    for (const [rowIndex, row] of data.entries()) {
      if (isTotal(row) || table.statusSummaryRows?.has(rowIndex)) continue;
      const value = row[index] ?? '';
      if (minimum < minimumLimit) {
        for (const word of value.split(/\s+/)) minimum = Math.max(minimum, doc.getTextWidth(word));
      }
      if (preferred < preferredLimit) {
        for (const line of value.split('\n')) preferred = Math.max(preferred, doc.getTextWidth(line));
      }
      if (minimum >= minimumLimit && preferred >= preferredLimit) break;
    }
    const min = Math.min(minimum, minimumLimit) + 2;
    return { min, flex: Math.max(0, Math.min(preferred, preferredLimit) - min) + 20 };
  });
  if (table.equalNumericWidths) {
    const numeric = widths.filter((_, index) => table.columns[index].numeric);
    const min = Math.max(...numeric.map(width => width.min));
    const flex = Math.max(...numeric.map(width => width.flex));
    for (const width of numeric) Object.assign(width, {min, flex});
  }
  const contentWidth = tableWidth - 2 * cellPadding * widths.length;
  const minimumWidth = widths.reduce((sum, width) => sum + width.min, 0);
  const flexWidth = widths.reduce((sum, width) => sum + width.flex, 0);
  let x = margin;
  const columns = table.columns.map((column, index) => {
    const {min, flex} = widths[index];
    const width = 2 * cellPadding + (contentWidth < minimumWidth
      ? min * contentWidth / minimumWidth
      : min + (contentWidth - minimumWidth) * flex / flexWidth);
    const position = { ...column, x, width };
    x += width;
    return position;
  });

  setFont(doc, headerStyle);
  const headings: string[][] = columns.map((column, index) => doc.splitTextToSize(labels[index], column.width - 2 * cellPadding));
  const headingLines = Math.max(1, ...headings.map(lines => lines.length));
  const headerHeight = Math.max(11 * pointsPerMm, 2 * rowPadding + headingLines * headingLineHeight);

  const rows = data.map((row, index): TableRow => {
    if (table.statusSummaryRows?.has(index)) {
      return {cells: row.filter(Boolean).map(value => [value]), lineCount: 1, stripe: false, bold: false, statusSummary: true};
    }
    const bold = isTotal(row);
    const subtotal = table.subtotalRows?.has(index);
    setFont(doc, {...cellStyle, bold: bold || subtotal});
    const cells: string[][] = bold ? [doc.splitTextToSize(row[0], tableWidth - 2 * cellPadding)] : columns.map((column, columnIndex) =>
      doc.splitTextToSize(row[columnIndex] ?? '', column.width - 2 * cellPadding)
    );
    return {cells, lineCount: Math.max(1, ...cells.map(lines => lines.length)), stripe: index % 2 === 1,
      bold, subtotal};
  });
  for (const index of table.statusSummaryRows ?? []) {
    rows[index].lineCount = rows[index - 1].lineCount;
  }
  return {columns, headings, headerHeight, rows};
}

type TableLayout = ReturnType<typeof tableLayout>;

function rowHeight(lineCount: number) {
  return lineCount * lineHeight + 2 * rowPadding;
}

function paginateTable(table: TableLayout, headerTop: number, bottomLimit: number, materialPageBreaks?: Set<number>) {
  const bodyTop = headerTop + table.headerHeight;
  const pageCapacity = Math.max(1, Math.floor((bottomLimit - bodyTop - 2 * rowPadding) / lineHeight));
  const pages: TableRow[][] = [[]];
  let tableY = bodyTop;

  table.rows.forEach((row, index) => {
    const {cells, lineCount, bold} = row;
    for (let start = 0; start < lineCount; start += pageCapacity) {
      const count = Math.min(lineCount - start, pageCapacity);
      const height = rowHeight(count);
      const startsMaterialPage = start === 0 && materialPageBreaks?.has(index);
      const nextRow = table.rows[index + 1];
      const statusSummary = table.rows[index + 2];
      const subtotalHeight = nextRow?.subtotal && start + count === lineCount
        ? rowHeight(nextRow.lineCount) + (statusSummary?.statusSummary ? rowHeight(statusSummary.lineCount) : 0)
        : nextRow?.statusSummary && start + count === lineCount ? rowHeight(nextRow.lineCount) : 0;
      const keepWithSubtotal = height + subtotalHeight <= bottomLimit - bodyTop ? subtotalHeight : 0;
      const page = pages[pages.length - 1];
      let gapBefore = start === 0 && !bold && page.at(-1)?.bold ? rowPadding * 2 : 0;
      if ((startsMaterialPage || tableY + gapBefore + height + keepWithSubtotal > bottomLimit) && page.length) {
        pages.push([]);
        tableY = bodyTop;
        gapBefore = 0;
      }
      const pageCells = row.statusSummary ? cells : cells.map(lines => lines.slice(start, start + count));
      pages[pages.length - 1].push({...row, cells: pageCells, lineCount: count, gapBefore});
      tableY += gapBefore + height;
    }
  });

  return {pages, bottom: tableY + (table.rows.length ? 0 : 2 * lineHeight)};
}

function reportLayout(report: Report, doc: jsPDF, format: 'pdf' | 'png') {
  setFont(doc, titleStyle);
  const title: string[] = doc.splitTextToSize(printable(report.title), tableWidth);
  setFont(doc, subtitleStyle);
  const subtitle: string[] = doc.splitTextToSize(printable(report.subtitle), tableWidth);
  const subtitleY = 18 * pointsPerMm + (title.length - 1) * titleLineHeight;
  const headerTop = subtitleY + (subtitle.length - 1) * lineHeight + 3 * pointsPerMm;
  const bottomLimit = format === 'pdf' ? pageBottom : Infinity;

  if (report.calendar) {
    const materialsPerPage = format === 'pdf' ? report.calendar.materialsPerPage : undefined;
    const calendar = layoutDeliveryCalendar(report.calendar, doc, headerTop, bottomLimit, materialsPerPage);
    return {title, subtitle, subtitleY, ...calendar};
  }
  const table = tableLayout(report, doc);
  if (format === 'png' && report.statusSummaryRows?.size && report.materialPageBreaks?.size) {
    const boundaries = [0, ...report.materialPageBreaks, table.rows.length];
    const sectionGap = 12;
    let bottom = headerTop;
    const sections = boundaries.slice(1).map((end, index) => {
      const rows = table.rows.slice(boundaries[index], end);
      const top = bottom + (index > 0 ? sectionGap : 0);
      bottom = top + table.headerHeight + rows.reduce((height, row) => height + rowHeight(row.lineCount), 0);
      return {rows, top};
    });
    const drawBody = (painter: Painter) => {
      sections.forEach(({rows, top}) => {
        drawTable(painter, table, rows, top);
      });
    };
    return {title, subtitle, subtitleY, height: Math.ceil(bottom + margin), pageCount: 1, drawBody};
  }
  const {pages, bottom} = paginateTable(table, headerTop, bottomLimit,
    format === 'pdf' ? report.materialPageBreaks : undefined);
  const height = pages.length > 1 ? pageHeight : Math.ceil(bottom + margin);
  const drawBody = (painter: Painter, pageIndex: number) => drawTable(painter, table, pages[pageIndex], headerTop);
  return {title, subtitle, subtitleY, height, pageCount: pages.length, drawBody};
}

function layoutDeliveryCalendar(calendar: NonNullable<Report['calendar']>, doc: jsPDF, top: number,
  bottomLimit: number, materialsPerPage = Infinity) {
  const widths = [0.2, 0.27, 0.26, 0.27].map(fraction => tableWidth * fraction);
  const columnStarts = [margin, ...widths.slice(0, -1).map((_, index) => margin + widths.slice(0, index + 1).reduce((sum, width) => sum + width, 0))];
  const primary = {...cellStyle, bold: true};
  const secondary = {...subtitleStyle, size: 8};
  const materialHeader = {...primary, color: colors.white, align: 'center'} as const;
  const situationColumn = 2;
  const deliveryGap = 16;
  const deliveryWidth = widths[situationColumn] - 2 * cellPadding;
  setFont(doc, primary);
  const timingWidth = Math.max(...['Adiantado', 'Em dia', 'Atrasado'].map(label => doc.getTextWidth(label)));
  setFont(doc, secondary);
  const deliveryBlockWidth = Math.max(timingWidth, doc.getTextWidth('00/00/0000'));
  const deliveriesPerLine = Math.max(1, Math.floor((deliveryWidth + deliveryGap) / (deliveryBlockWidth + deliveryGap)));
  const deliverySlotWidth = (deliveryWidth + deliveryGap) / deliveriesPerLine;
  const pages: ((painter: Painter) => void)[][] = [[]];
  const gap = 9;
  let y = top;
  let materialsOnPage = 0;

  function wrap(value: string, width: number, style: TextStyle): string[] {
    if (!value) return [];
    setFont(doc, style);
    return doc.splitTextToSize(printable(value), width - 2 * cellPadding);
  }

  function nextPage() {
    pages.push([]);
    y = top;
    materialsOnPage = 0;
  }

  function place(height: number, draw: (painter: Painter, y: number) => void) {
    const position = y;
    pages[pages.length - 1].push(painter => draw(painter, position));
    y += height;
  }

  function deliveryRow(values: [string, string][][], fill: string) {
    const cells = values.map((pairs, index) => {
      const isSituation = index === situationColumn;
      const perLine = isSituation ? deliveriesPerLine : 1;
      const slot = isSituation ? deliverySlotWidth : widths[index];
      const textWidth = isSituation ? slot - deliveryGap + 2 * cellPadding : slot;
      const lines = [];
      for (let start = 0; start < pairs.length; start += perLine) {
        const blocks = pairs.slice(start, start + perLine).map(([first, second]) => {
          const primaryLines = wrap(first, textWidth, primary);
          const secondaryLines = wrap(second, textWidth, secondary);
          return {primaryLines, secondaryLines, height: primaryLines.length * 12 + secondaryLines.length * 10};
        });
        lines.push({blocks, height: Math.max(...blocks.map(block => block.height))});
      }
      return {lines, slot, height: lines.reduce((sum, line) => sum + line.height, 0)};
    });
    const height = Math.max(...cells.map(cell => cell.height)) + 8;
    return {height, draw(painter: Painter, position: number) {
      painter.rect(margin, position, tableWidth, height, fill);
      cells.forEach(({lines, slot, height: textHeight}, index) => {
        let textTop = position + (height - textHeight) / 2;
        for (const {blocks, height: lineHeight} of lines) {
          blocks.forEach(({primaryLines, secondaryLines}, blockIndex) => {
            const x = columnStarts[index] + cellPadding + blockIndex * slot;
            primaryLines.forEach((line, lineIndex) => painter.text(line, x, textTop + 9 + lineIndex * 12, primary));
            secondaryLines.forEach((line, lineIndex) => painter.text(line, x,
              textTop + 7 + primaryLines.length * 12 + lineIndex * 10, secondary));
          });
          textTop += lineHeight;
        }
        painter.rect(columnStarts[index], position, 0.5, height, colors.line);
      });
      painter.rect(margin + tableWidth - 0.5, position, 0.5, height, colors.line);
      painter.rect(margin, position + height - 0.5, tableWidth, 0.5, colors.line);
    }};
  }

  function difference(planned: number, received: number) {
    const delta = round(received - planned);
    return delta === 0 ? 'Sem diferença' : `${fmt(Math.abs(delta))} ${delta > 0 ? 'excedente' : 'faltante'}`;
  }

  for (const material of calendar.materials) {
    const heading = wrap(`${material.heading.toLocaleUpperCase('pt-BR')} - ${material.code}`, tableWidth, materialHeader);
    const bandHeight = 12 + heading.length * 12;
    const headingsHeight = bandHeight + 22;
    const total = deliveryRow([
      [['Total', '']], [[fmt(round(material.planned)), '']], [],
      [[fmt(round(material.received)), difference(material.planned, material.received)]]
    ], '#e6e8eb');
    const deliveriesPerRow = 10 * deliveriesPerLine;
    const detail = material.orders.flatMap((order, index) => {
      const rows = [];
      for (let start = 0; start < order.deliveries.length; start += deliveriesPerRow) {
        const deliveries = order.deliveries.slice(start, start + deliveriesPerRow);
        rows.push(deliveryRow([
          [[order.dayLabel, '']],
          start === 0 ? [[fmt(order.planned), order.supplier]] : [],
          deliveries.map(delivery => [delivery.timing, delivery.date]),
          start === 0 ? [[fmt(order.received), difference(order.planned, order.received)]] : []
        ], index % 2 ? colors.stripe : colors.white));
      }
      return rows;
    });

    function startMaterial() {
      place(headingsHeight, (painter, position) => {
        painter.rect(margin, position, tableWidth, headingsHeight, colors.header);
        const center = margin + tableWidth / 2;
        heading.forEach((line, index) => painter.text(line, center, position + 15 + index * 12, materialHeader));
        painter.rect(margin, position + bandHeight, tableWidth, 0.5, colors.headerLine);
        ['DATA', 'PROGRAMADO', 'SITUAÇÃO', 'RECEBIDO'].forEach((label, index) => {
          painter.text(label, columnStarts[index] + widths[index] / 2, position + bandHeight + 14, materialHeader);
          if (index > 0) painter.rect(columnStarts[index], position + bandHeight, 0.5, 22, colors.headerLine);
        });
      });
      materialsOnPage += 1;
    }

    const firstHeight = headingsHeight + detail[0].height + (detail.length === 1 ? total.height : 0);
    if (materialsOnPage && (y + gap + firstHeight > bottomLimit || materialsOnPage >= materialsPerPage)) nextPage();
    if (materialsOnPage) y += gap;
    startMaterial();
    detail.forEach((row, index) => {
      if (y + row.height + (index === detail.length - 1 ? total.height : 0) > bottomLimit) {
        nextPage();
        startMaterial();
      }
      place(row.height, row.draw);
    });
    place(total.height, total.draw);
  }

  if (!calendar.materials.length) place(25, (painter, position) => {
    painter.text('Nenhum pedido concluído no mês selecionado', margin, position + 14, subtitleStyle);
  });

  if (calendar.holidays.length) {
    const labels = calendar.holidays.map(holiday => holiday.label);
    const height = holidayBandHeight(labels.length) * pointsPerMm;
    if (y + gap + height > bottomLimit) nextPage();
    if (y > top) y += gap;
    place(height, (painter, position) => drawHolidayBand(painter, labels, margin, position, tableWidth, pointsPerMm,
      {heading: primary.size, badge: primary.size}));
  }

  const height = pages.length > 1 ? pageHeight : Math.ceil(y + margin);
  const drawBody = (painter: Painter, pageIndex: number) => pages[pageIndex].forEach(draw => draw(painter));
  return {height, pageCount: pages.length, drawBody};
}

function drawTable(painter: Painter, table: TableLayout, rows: TableRow[], headerTop: number) {
  const {columns, headings, headerHeight} = table;
  const bodyTop = headerTop + headerHeight;

  function drawCells(cells: string[][], y: number, lineCount: number, subtotal: boolean) {
    cells.forEach((lines, columnIndex) => {
      const column = columns[columnIndex];
      const numeric = column.numeric || (subtotal && column.label === 'Situação');
      const x = numeric ? column.x + column.width - cellPadding : column.x + cellPadding;
      const align = numeric ? 'right' : 'left';
      const offset = (lineCount - lines.length) * lineHeight / 2;
      const status = column.label === 'Situação' && statusColors.get(lines.join(''));
      if (status) painter.rect(column.x + 4, y + offset + 3, column.width - 8, lineHeight + 2, status.fill);
      const cellText = status ? { ...cellStyle, color: status.ink, bold: true } : {...cellStyle, bold: subtotal};
      lines.forEach((line, index) => painter.text(line, x, y + offset + rowPadding + cellText.size + index * lineHeight, {...cellText, align}));
    });
  }

  painter.rect(margin, headerTop, tableWidth, headerHeight, colors.header);
  headings.forEach((lines, index) => {
    const column = columns[index];
    const x = column.x + column.width / 2;
    const baseline = headerTop + headerHeight / 2 + pointsPerMm - (lines.length - 1) * headingLineHeight / 2;
    lines.forEach((line, lineIndex) => painter.text(line, x, baseline + lineIndex * headingLineHeight,
      { ...headerStyle, align: 'center' }));
  });
  columns.slice(1).forEach(column => painter.rect(column.x, headerTop, 0.5, headerHeight, colors.headerLine));

  let y = bodyTop;
  let blockTop = bodyTop;
  const borders = [...columns.map(column => column.x), margin + tableWidth - 0.5];
  function drawSideBorders() {
    for (const x of [borders[0], borders[borders.length - 1]]) painter.rect(x, blockTop, 0.5, y - blockTop, colors.line);
  }
  if (!rows.length) {
    painter.rect(margin, y, tableWidth, 2 * lineHeight, colors.stripe);
    painter.text('Nenhum registro no período selecionado', margin + cellPadding, y + 18, subtitleStyle);
    y += 2 * lineHeight;
  }
  for (const row of rows) {
    if (row.gapBefore) {
      drawSideBorders();
      y += row.gapBefore;
      blockTop = y;
      painter.rect(margin, y - 0.5, tableWidth, 0.5, colors.line);
    }
    const height = rowHeight(row.lineCount);
    if (row.stripe || row.subtotal || row.statusSummary) painter.rect(margin, y, tableWidth, height, colors.stripe);
    if (row.statusSummary) {
      const baseline = y + rowPadding + cellStyle.size + (row.lineCount - 1) * lineHeight / 2;
      const width = tableWidth / row.cells.length;
      row.cells.forEach(([value], index) => {
        const x = margin + index * width;
        const status = statusColors.get(value.split(':')[0]);
        painter.rect(x, y, width, height, status?.fill ?? colors.stripe);
        painter.text(value, x + width / 2, baseline,
          {...cellStyle, color: status?.ink ?? colors.ink, bold: true, align: 'center'});
      });
      painter.rect(margin, y, tableWidth, 0.5, colors.line);
    } else if (row.bold) {
      row.cells[0].forEach((line, index) => painter.text(line, margin + cellPadding,
        y + rowPadding + cellStyle.size + index * lineHeight, {...cellStyle, bold: true, align: 'left'}));
    } else {
      drawCells(row.cells, y, row.lineCount, !!row.subtotal);
      for (const x of borders.slice(1, -1)) painter.rect(x, y, 0.5, height, colors.line);
    }
    y += height;
    painter.rect(margin, y - 0.5, tableWidth, 0.5, colors.line);
  }
  drawSideBorders();
  painter.rect(margin, y - 0.5, tableWidth, 0.5, colors.line);
}

function drawPage(painter: Painter, layout: ReturnType<typeof reportLayout>, pageIndex: number) {
  painter.rect(margin, 6.5 * pointsPerMm, 12 * pointsPerMm, 0.85 * pointsPerMm, colors.accent);
  layout.title.forEach((line, index) => painter.text(line, margin, 13.5 * pointsPerMm + index * titleLineHeight, titleStyle));
  layout.subtitle.forEach((line, index) =>
    painter.text(line, margin, layout.subtitleY + index * lineHeight, subtitleStyle)
  );
  layout.drawBody(painter, pageIndex);

  if (layout.pageCount > 1) {
    painter.text(`Página ${pageIndex + 1} de ${layout.pageCount}`, pageWidth - margin, layout.height - margin,
      {...subtitleStyle, align: 'right'});
  }
}

function reportDocument() {
  return new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
}

export function createReportPdf(report: Report): ArrayBuffer {
  const doc = reportDocument();
  const layout = reportLayout(report, doc, 'pdf');
  doc.setProperties({title: report.title});
  const painter: Painter = {
    rect(x, y, width, height, fill, radius = 0) {
      doc.setFillColor(fill);
      if (radius) doc.roundedRect(x, y, width, height, radius, radius, 'F');
      else doc.rect(x, y, width, height, 'F');
    },
    text: (value, x, y, style) => {
      setFont(doc, style);
      doc.setTextColor(style.color).text(value, x, y, {align: style.align});
    }
  };
  for (let pageIndex = 0; pageIndex < layout.pageCount; pageIndex++) {
    if (pageIndex) doc.addPage();
    drawPage(painter, layout, pageIndex);
  }
  return doc.output('arraybuffer');
}

export function xmlText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export async function createReportPng(report: Report): Promise<ArrayBuffer> {
  const layout = reportLayout(report, reportDocument(), 'png');
  const width = pageWidth;
  const height = layout.height;
  const scale = Math.min(2, 16000 / width, 16000 / height, Math.sqrt(64_000_000 / (width * height)));
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.ceil(width * scale))}" height="${Math.ceil(height * scale)}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="${colors.white}"/>`,
    '<g font-family="Arial, Liberation Sans, sans-serif" xml:space="preserve">'
  ];
  const painter: Painter = {
    rect(x, y, w, h, fill, radius = 0) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" rx="${radius}"/>`);
    },
    text: (value, x, y, style) => {
      const anchor = style.align === 'center' ? 'middle' : style.align === 'right' ? 'end' : 'start';
      parts.push(`<text x="${x}" y="${y}" fill="${style.color}" font-size="${style.size}" font-weight="${style.bold ? 700 : 400}" text-anchor="${anchor}">${xmlText(value)}</text>`);
    }
  };
  drawPage(painter, layout, 0);
  parts.push('</g></svg>');
  const png = await sharp(Buffer.from(parts.join(''))).png().toBuffer();
  return Uint8Array.from(png).buffer;
}
