import { redirect } from 'next/navigation';
import { getWorkspaceTab, workspacePages, workspacePath, workspaceTabLabel } from '../../workspace-routes';

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(workspacePages).map(section=>({section}));
}

export async function generateMetadata({params}:{params:Promise<{section:string}>}) {
  const tab = getWorkspaceTab((await params).section);
  return {title:tab ? `${workspaceTabLabel(tab)} | Planejamento de Materiais` : 'Planejamento de Materiais'};
}

export default async function WorkspacePage({params}:{params:Promise<{section:string}>}) {
  if ((await params).section==='cadastros') redirect(workspacePath('Cadastros'));
  return null;
}
