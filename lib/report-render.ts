import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import { fmt } from './model';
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
  rect: (x: number, y: number, width: number, height: number, fill: string) => void;
  text: (value: string, x: number, y: number, style: TextStyle) => void;
};
type TableRow = {cells: string[][]; lineCount: number; stripe: boolean; bold: boolean; gapBefore?: number};

const titleStyle: TextStyle = { size: 17, color: colors.ink, bold: true };
const subtitleStyle: TextStyle = { size: 9, color: colors.muted };
const headerStyle: TextStyle = { size: 8, color: colors.white, bold: true };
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
    for (const row of data) {
      if (isTotal(row)) continue;
      const value = row[index] ?? '';
      if (minimum < minimumLimit) {
        for (const word of value.split(/\s+/)) minimum = Math.max(minimum, doc.getTextWidth(word));
      }
      if (preferred < preferredLimit) preferred = Math.max(preferred, doc.getTextWidth(value));
      if (minimum >= minimumLimit && preferred >= preferredLimit) break;
    }
    const min = Math.min(minimum, minimumLimit) + 2;
    return { min, flex: Math.max(0, Math.min(preferred, preferredLimit) - min) + 20 };
  });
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
    const bold = isTotal(row);
    setFont(doc, {...cellStyle, bold});
    const cells: string[][] = bold ? [doc.splitTextToSize(row[0], tableWidth - 2 * cellPadding)] : columns.map((column, columnIndex) =>
      doc.splitTextToSize(row[columnIndex] ?? '', column.width - 2 * cellPadding)
    );
    return {cells, lineCount: Math.max(1, ...cells.map(lines => lines.length)), stripe: index % 2 === 1,
      bold};
  });
  return {columns, headings, headerHeight, rows};
}

type TableLayout = ReturnType<typeof tableLayout>;

function rowHeight(lineCount: number) {
  return lineCount * lineHeight + 2 * rowPadding;
}

function paginateTable(table: TableLayout, headerTop: number, materialPageBreaks?: Set<number>) {
  const bodyTop = headerTop + table.headerHeight;
  const pageCapacity = Math.max(1, Math.floor((pageBottom - bodyTop - 2 * rowPadding) / lineHeight));
  const pages: TableRow[][] = [[]];
  let tableY = bodyTop;

  table.rows.forEach(({cells, lineCount, stripe, bold}, index) => {
    for (let start = 0; start < lineCount; start += pageCapacity) {
      const count = Math.min(lineCount - start, pageCapacity);
      const height = rowHeight(count);
      const startsMaterialPage = start === 0 && materialPageBreaks?.has(index);
      const page = pages[pages.length - 1];
      let gapBefore = start === 0 && !bold && page.at(-1)?.bold ? rowPadding * 2 : 0;
      if ((startsMaterialPage || tableY + gapBefore + height > pageBottom) && page.length) {
        pages.push([]);
        tableY = bodyTop;
        gapBefore = 0;
      }
      pages[pages.length - 1].push({cells: cells.map(lines => lines.slice(start, start + count)), lineCount: count, stripe, bold, gapBefore});
      tableY += gapBefore + height;
    }
  });

  return {pages, bottom: tableY + (table.rows.length ? 0 : 2 * lineHeight)};
}

function reportLayout(report: Report, doc: jsPDF) {
  setFont(doc, titleStyle);
  const title: string[] = doc.splitTextToSize(printable(report.title), tableWidth);
  setFont(doc, subtitleStyle);
  const subtitle: string[] = doc.splitTextToSize(printable(report.subtitle), tableWidth);
  const subtitleY = 18 * pointsPerMm + (title.length - 1) * titleLineHeight;
  const headerTop = subtitleY + (subtitle.length - 1) * lineHeight + 3 * pointsPerMm;

  const table = tableLayout(report, doc);
  const {pages, bottom} = paginateTable(table, headerTop, report.materialPageBreaks);
  const height = pages.length > 1 ? pageHeight : Math.ceil(bottom + margin);
  return {title, subtitle, subtitleY, table, headerTop, pages, height};
}

function drawTable(painter: Painter, table: TableLayout, rows: TableRow[], headerTop: number) {
  const {columns, headings, headerHeight} = table;
  const bodyTop = headerTop + headerHeight;

  function drawCells(cells: string[][], y: number, lineCount: number, bold: boolean) {
    cells.forEach((lines, columnIndex) => {
      const column = columns[columnIndex];
      const x = column.numeric ? column.x + column.width - cellPadding : column.x + cellPadding;
      const align = column.numeric ? 'right' : 'left';
      const offset = (lineCount - lines.length) * lineHeight / 2;
      const status = column.label === 'Situação' && statusColors.get(lines.join(''));
      if (status) painter.rect(column.x + 4, y + offset + 3, column.width - 8, lineHeight + 2, status.fill);
      const cellText = status ? { ...cellStyle, color: status.ink, bold: true } : {...cellStyle, bold};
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
    painter.text('Nenhum registro no período selecionado.', margin + cellPadding, y + 18, subtitleStyle);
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
    if (row.stripe) painter.rect(margin, y, tableWidth, height, colors.stripe);
    if (row.bold) {
      row.cells[0].forEach((line, index) => painter.text(line, margin + cellPadding,
        y + rowPadding + cellStyle.size + index * lineHeight, {...cellStyle, bold: true, align: 'left'}));
    } else {
      drawCells(row.cells, y, row.lineCount, false);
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
  drawTable(painter, layout.table, layout.pages[pageIndex], layout.headerTop);

  if (layout.pages.length > 1) {
    painter.text(`Página ${pageIndex + 1} de ${layout.pages.length}`, pageWidth - margin, layout.height - margin,
      {...subtitleStyle, align: 'right'});
  }
}

function reportDocument() {
  return new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4', compress: true });
}

export function createReportPdf(report: Report): ArrayBuffer {
  const doc = reportDocument();
  const layout = reportLayout(report, doc);
  doc.setProperties({title: report.title});
  const painter: Painter = {
    rect: (x, y, width, height, fill) => { doc.setFillColor(fill).rect(x, y, width, height, 'F'); },
    text: (value, x, y, style) => {
      setFont(doc, style);
      doc.setTextColor(style.color).text(value, x, y, {align: style.align});
    }
  };
  layout.pages.forEach((_, pageIndex) => {
    if (pageIndex) doc.addPage();
    drawPage(painter, layout, pageIndex);
  });
  return doc.output('arraybuffer');
}

export function xmlText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export async function createReportPng(report: Report): Promise<ArrayBuffer> {
  const layout = reportLayout(report, reportDocument());
  const across = Math.ceil(Math.sqrt(layout.pages.length / 3));
  const width = across * pageWidth;
  const height = Math.ceil(layout.pages.length / across) * layout.height;
  const scale = Math.min(2, 16000 / width, 16000 / height, Math.sqrt(64_000_000 / (width * height)));
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width * scale)}" height="${Math.ceil(height * scale)}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="${colors.white}"/>`,
    '<g font-family="Arial, Liberation Sans, sans-serif" xml:space="preserve">'
  ];
  const painter: Painter = {
    rect: (x, y, w, h, fill) => { parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`); },
    text: (value, x, y, style) => {
      const anchor = style.align === 'center' ? 'middle' : style.align === 'right' ? 'end' : 'start';
      parts.push(`<text x="${x}" y="${y}" fill="${style.color}" font-size="${style.size}" font-weight="${style.bold ? 700 : 400}" text-anchor="${anchor}">${xmlText(value)}</text>`);
    }
  };
  layout.pages.forEach((_, pageIndex) => {
    parts.push(`<g transform="translate(${pageIndex % across * pageWidth} ${Math.floor(pageIndex / across) * layout.height})">`);
    drawPage(painter, layout, pageIndex);
    parts.push('</g>');
  });
  parts.push('</g></svg>');
  const png = await sharp(Buffer.from(parts.join(''))).png().toBuffer();
  return Uint8Array.from(png).buffer;
}
