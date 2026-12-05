import { redirect } from 'next/navigation';
import { getWorkspaceTab, workspacePages, workspacePath } from '../../workspace-routes';

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(workspacePages).map(section=>({section}));
}

export async function generateMetadata({params}:{params:Promise<{section:string}>}) {
  return {title:`${getWorkspaceTab((await params).section)} | Planejamento de Materiais`};
}

export default async function WorkspacePage({params}:{params:Promise<{section:string}>}) {
  if ((await params).section==='cadastros') redirect(workspacePath('Cadastros'));
  return null;
}
