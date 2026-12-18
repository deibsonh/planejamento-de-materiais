import { withSupplierMaterials, type Data, type Entry } from './model';
export const demoMonth = '2026-12';
export function demoData(): Data {
  const data: Omit<Data,'supplierMaterials'> = {
    materials:[{id:'52.301',name:'Cimento granel',type:'Cimento',unit:'kg'},{id:'22.829',name:'Brita 0',type:'Pedra',unit:'kg'},
      {id:'21.275',name:'Brita 1',type:'Pedra',unit:'kg'},{id:'56.157',name:'Areia fina',type:'Areia',unit:'m³'},
      {id:'20.014',name:'Areia média',type:'Areia',unit:'m³'},{id:'99.012',name:'Carvão coque',type:'Coque',unit:'kg'}],
    suppliers:['CSN','Said','Carrascoza','CRS','Itaporanga','Belluno'],
    entries:[], shipments:[], receipts:[], conversions:[], profiles:[], holidays:[],
    pdfMaterialGroups:[], supplierDetails:{}, history:[], notifications:[]
  };
  data.suppliers.forEach((name, index) => {
    data.supplierDetails[name] = {code: String(10001 + index), responsible: "", email: "", contact: ""};
  });
  const rows: [string, string, number, number][] = [
    ['20.014','Itaporanga',1,30], ['22.829','Said',1,45000], ['56.157','CRS',2,60], ['52.301','CSN',2,50000],
    ['21.275','Carrascoza',7,90000], ['20.014','Itaporanga',7,30], ['99.012','Belluno',8,30000], ['22.829','Said',9,45000],
    ['52.301','CSN',10,50000], ['56.157','CRS',11,90], ['20.014','Itaporanga',14,24], ['21.275','Carrascoza',15,90000],
    ['22.829','Said',16,90000], ['52.301','CSN',17,50000], ['99.012','Belluno',18,30000], ['20.014','Itaporanga',21,24],
    ['56.157','CRS',22,60], ['21.275','Carrascoza',29,135000]
  ];
  data.entries = rows.map(([material,supplier,day,quantity], i): Entry => ({id:'sample-' + i, material,supplier,date:demoMonth+'-'+String(day).padStart(2,'0'),quantity,orderType:'normal'}));
  data.conversions = [{material:'20.014',supplier:'Itaporanga',unit:'t',factor:1.56,operation:'divide'}];
  data.shipments = [
    {id:'sample-shipment',entry:'sample-0',material:'20.014',supplier:'Itaporanga',quantity:45.79,unit:'t',date:'2026-12-01',
      nf:'18457',freight:'FR-1024',notes:'',author:'Itaporanga',creatorId:'demo-itaporanga',registeredAt:'2026-12-01T11:00:00Z'},
    {id:'sample-shipment-2',entry:'sample-2',material:'56.157',supplier:'CRS',quantity:60,unit:'m³',date:'2026-12-02',
      nf:'18609',freight:'',notes:'',author:'CRS',creatorId:'demo-crs',registeredAt:'2026-12-02T11:00:00Z'},
    {id:'sample-shipment-3',entry:'sample-1',material:'22.829',supplier:'Said',quantity:45000,unit:'kg',date:'2026-12-01',
      nf:'18321',freight:'',notes:'',author:'Equipe de Planejamento',creatorId:'demo-equipe',registeredAt:'2026-12-01T15:00:00Z'}
  ];
  data.receipts = [
    {id:'sample-receipt',material:'20.014',supplier:'Itaporanga',date:'2026-12-01',quantity:45.79,unit:'t',converted:29.353,factor:1.56,
      operation:'divide',nf:'18457',freight:'FR-1024',shipment:'sample-shipment',author:'Equipe de Planejamento',
      allocations:[{entry:'sample-0',quantity:29.353,close:false,balanceBefore:30}]},
    {id:'sample-receipt-2',material:'22.829',supplier:'Said',date:'2026-12-01',quantity:45000,unit:'kg',converted:45000,factor:1,
      operation:'identity',nf:'18321',freight:'',shipment:'sample-shipment-3',author:'Equipe de Planejamento',
      allocations:[{entry:'sample-1',quantity:45000,close:false,balanceBefore:45000}]}
  ];
  data.holidays = [4,5,6,24,25,31].map(day=>({
    date:demoMonth+'-'+String(day).padStart(2,'0'),description:'Feriado',active:true,annual:false
  }));
  data.profiles = [
    {email:'gestao@materiais.demo',name:'Gestão de Operações',role:'manager',scopes:[],active:true,notificationId:'demo-gestao'},
    {email:'equipe@materiais.demo',name:'Equipe de Planejamento',role:'internal',scopes:[],active:true,notificationId:'demo-equipe'},
    {email:'operacao@materiais.demo',name:'Equipe de Operação',role:'receiving',scopes:[],active:true,notificationId:'demo-operacao'},
    ...[['Said','22.829'],['Itaporanga','20.014'],['CRS','56.157']].map(([name,material]) => ({email:name.toLowerCase()+'@parceiro.demo',name,role:'partner' as const,scopes:[{material,supplier:name}],active:true,notificationId:'demo-'+name.toLowerCase()})),
    {email:'baldacim@parceiro.demo',name:'Baldacim',role:'partner',scopes:[{material:'22.829',supplier:'Said'},{material:'20.014',supplier:'Itaporanga'}],active:true,notificationId:'demo-baldacim'}
  ];
  return withSupplierMaterials(data);
}
