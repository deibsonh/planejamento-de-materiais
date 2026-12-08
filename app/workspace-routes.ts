export const workspacePages = {
  dashboard:'Dashboard',
  programacao:'Programação',
  entregas:'Entregas',
  recebidos:'Recebidos',
  relatorios:'Relatórios',
  acompanhamento:'Acompanhamento',
  cadastros:'Cadastros',
  perfis:'Perfis',
  historico:'Histórico',
  notificacoes:'Notificações',
  caixadeentrada:'Caixa de entrada'
} as const;

type PageSlug = keyof typeof workspacePages;
export type Tab = typeof workspacePages[PageSlug];
export const workspaceTabLabel = (tab:Tab) => tab==='Programação' ? 'Programações' : tab;
export const overviewPath = '/dashboard';

export const catalogPages = [
  {slug:'materiais-e-fornecedores',label:'Catálogo'},
  {slug:'vinculos-e-conversoes',label:'Relações'},
  {slug:'feriados-e-calendario',label:'Calendário'}
] as const;

export const catalogPath = (slug:typeof catalogPages[number]['slug']) => `/cadastros/${slug}`;
export const getCatalogPage = (slug:string|undefined) => catalogPages.find(page=>page.slug===slug);

export function getWorkspaceTab(slug:string) {
  return Object.hasOwn(workspacePages,slug) ? workspacePages[slug as PageSlug] : undefined;
}

const paths = new Map(Object.entries(workspacePages).map(([slug,tab])=>[tab,`/${slug}`]));
export const workspacePath = (tab:Tab) => tab==='Cadastros' ? catalogPath(catalogPages[0].slug) : paths.get(tab) ?? overviewPath;
