import { getWorkspaceTab, workspacePages } from '../../workspace-routes';

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(workspacePages).map(section=>({section}));
}

export async function generateMetadata({params}:{params:Promise<{section:string}>}) {
  return {title:`${getWorkspaceTab((await params).section)} | Planejamento de Materiais`};
}

export default function WorkspacePage() { return null; }
