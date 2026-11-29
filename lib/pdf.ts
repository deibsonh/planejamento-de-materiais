import { jsPDF } from 'jspdf';
import { calendarDays, dateLabel, fmt, MAX_MATERIALS_PER_PAGE, monthLabel, type Publication } from './model';
import { REPORTS } from './reports';

function abbreviate(doc:jsPDF,text:string,width:number) {
  if (doc.getTextWidth(text)<=width) return text;
  const characters = Array.from(text);
  while (characters.length && doc.getTextWidth(characters.join('').trimEnd()+'.')>width) characters.pop();
  return characters.join('').trimEnd()+'.';
}

export function createPdf(publication: Publication) {
  const {month, calendar, entries, materials, groupName} = publication;
  const title = REPORTS.mensal.title;
  const subtitle = [monthLabel(month), groupName].filter(Boolean).join(' · ');
  const doc = new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
  doc.setProperties({title});
  const days = calendarDays(month);
  const holidayLabels = calendar.holidays.map(date=>{
    const day = days.find(row=>row.iso===date);
    return dateLabel(date) + ' - ' + (day?.label.slice(0,3) || '');
  });
  const columns = materials.length ? materials : [{id:'',name:'',unit:''}];
  const pageSize = publication.materialsPerPage ?? MAX_MATERIALS_PER_PAGE;
  for (let offset = 0; offset < columns.length; offset += pageSize) {
    if (offset) doc.addPage();
    const group = columns.slice(offset,offset+pageSize);
    const units = group.map(material=>material.unit.toUpperCase().replaceAll('³','3'));
    const width = 281, left = 8, dateWidth = 30, colWidth = (width-dateWidth)/group.length;
    const positions = group.map((_,index)=>left+dateWidth+index*colWidth);
    const values = days.map(day=>group.map(material=>{
      const bySupplier = new Map<string,number>();
      entries.filter(e=>e.material===material.id && e.date===day.iso).forEach(e=>bySupplier.set(e.supplier,(bySupplier.get(e.supplier)||0)+e.quantity));
      return [...bySupplier].map(([supplier,quantity])=>fmt(quantity)+'  '+supplier);
    }));
    const footerHeight = 16 + Math.max(1,Math.ceil(holidayLabels.length/6))*4;
    const rowWeights = values.map(row=>Math.max(1,...row.map(group=>group.length)));
    const rowHeight = Math.min(4.6,(210-27-footerHeight)/rowWeights.reduce((sum,n)=>sum+n,0));
    doc.setFont('helvetica','bold').setFontSize(12).setTextColor('#464645');
    doc.text(title,left,8.5);
    doc.setFont('helvetica','normal').setFontSize(8).text(abbreviate(doc,subtitle,width),left,13);
    doc.setFillColor('#AB0D19').rect(left,16,width,11,'F');
    doc.setDrawColor('#ffffff').setLineWidth(0.35);
    positions.forEach(x=>doc.line(x,16,x,27));
    doc.setFontSize(8).setTextColor('#ffffff').text('DATA',left+dateWidth/2,22.5,{align:'center'});
    group.forEach((material,i)=>{
      const center = positions[i]+colWidth/2;
      if (material.id) {
        const heading = `${material.name.toUpperCase()} - ${units[i]}`;
        const headingSize = Math.min(8,8*(colWidth-2)/doc.getTextWidth(heading));
        doc.setFontSize(headingSize).text(heading,center,20.5,{align:'center'});
        doc.setFontSize(8);
        doc.text('CÓDIGO '+material.id,center,24.5,{align:'center'});
      }
    });
    doc.setLineWidth(0.17).setDrawColor('#dddddd').setTextColor('#464645');
    let y = 27;
    days.forEach((day,i)=>{
      const height = rowHeight*rowWeights[i];
      const holiday = calendar.holidays.includes(day.iso);
      if (holiday || i%2 !== 0) {
        doc.setFillColor(holiday?'#ab0d19':'#f2f2f2').rect(left,y,width,height,'F');
      }
      doc.setTextColor(holiday?'#ffffff':'#464645').setFont('helvetica','normal').setFontSize(Math.min(7.3,rowHeight*2.15));
      const baseline = y+rowHeight*0.72;
      doc.text(String(day.day).padStart(2,'0'),left+2,baseline);
      doc.text(day.label,left+8,baseline);
      values[i].forEach((lines,j)=>lines.forEach((line,k)=>doc.text(abbreviate(doc,line,colWidth-4),positions[j]+2,baseline+k*rowHeight)));
      doc.line(left,y,left+width,y);
      y += height;
    });
    const totals = group.map(m=>entries.filter(e=>e.material===m.id).reduce((sum,e)=>sum+e.quantity,0));
    doc.setFillColor('#e6e6e6').rect(left,y,width,6,'F');
    doc.line(left,y,left+width,y);
    doc.setTextColor('#464645').setFont('helvetica','bold').setFontSize(8);
    doc.text('TOTAL',left+2,y+4);
    group.forEach((m,i)=>{if(m.id) doc.text(fmt(totals[i],m.unit==='kg'?0:3)+' '+units[i],positions[i]+colWidth/2,y+4,{align:'center'});});
    y+=6;
    doc.line(left,y,left+width,y);
    [left,...positions,left+width].forEach(x=>doc.line(x,27,x,y));
    doc.setFontSize(8).text('FERIADOS',left+2,y+6);
    holidayLabels.forEach((label,i)=>doc.text(label,left+dateWidth+(i%6)*40,y+6+Math.floor(i/6)*4));
  }
  return doc.output('arraybuffer');
}
