type HolidayPainter = {
  rect: (x: number, y: number, width: number, height: number, color: string, radius?: number) => void;
  text: (value: string, x: number, y: number, style: {size: number; color: string; bold?: boolean; align?: 'center'}) => void;
};

const badgesPerLine = 9;

export function holidayBadge(date: string, weekday: string) {
  return `${date.slice(8)}/${date.slice(5, 7)} - ${weekday.slice(0, 3)}`;
}

export function holidayBandHeight(count: number) {
  return 4 + Math.max(1, Math.ceil(count / badgesPerLine)) * 6;
}

export function drawHolidayBand(painter: HolidayPainter, labels: string[], left: number, top: number, width: number,
  scale = 1, fontSizes = {heading: 8, badge: 7.5}) {
  const labelWidth = 30 * scale;
  const ink = '#861d2a';
  painter.rect(left, top, width, holidayBandHeight(labels.length) * scale, '#fbecef', 1.8 * scale);
  painter.text('FERIADOS', left + 2.5 * scale, top + 6 * scale, {size: fontSizes.heading, color: ink, bold: true});
  if (!labels.length) {
    painter.text('Nenhum feriado no mês', left + labelWidth, top + 6 * scale, {size: fontSizes.badge, color: ink});
  }
  const slot = (width - labelWidth - 2 * scale) / badgesPerLine;
  const badgeWidth = slot - 1.5 * scale;
  labels.forEach((label, index) => {
    const x = left + labelWidth + (index % badgesPerLine) * slot;
    const y = top + (2 + Math.floor(index / badgesPerLine) * 6) * scale;
    painter.rect(x, y, badgeWidth, 5.5 * scale, '#ffffff', scale);
    painter.text(label, x + badgeWidth / 2, y + 3.8 * scale, {size: fontSizes.badge, color: ink, align: 'center'});
  });
}
