export const workspacePages = {
  dashboard:'Dashboard',
  programacao:'Programação',
  entregas:'Entregas',
  recebidos:'Recebidos',
  relatorios:'Relatórios',
  cadastros:'Cadastros',
  perfis:'Perfis',
  historico:'Histórico',
  notificacoes:'Notificações',
  'enviar-notificacoes':'Enviar notificações'
} as const;

type PageSlug = keyof typeof workspacePages;
export type Tab = typeof workspacePages[PageSlug];
export const overviewPath = '/dashboard';

export function getWorkspaceTab(slug:string) {
  return Object.hasOwn(workspacePages,slug) ? workspacePages[slug as PageSlug] : undefined;
}

const paths = new Map(Object.entries(workspacePages).map(([slug,tab])=>[tab,`/${slug}`]));
export const workspacePath = (tab:Tab) => paths.get(tab) ?? overviewPath;
