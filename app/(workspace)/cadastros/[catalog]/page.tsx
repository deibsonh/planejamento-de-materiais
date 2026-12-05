import { catalogPages, getCatalogPage } from '../../../workspace-routes';

export const dynamicParams = false;

export function generateStaticParams() {
  return catalogPages.map(({slug})=>({catalog:slug}));
}

export async function generateMetadata({params}:{params:Promise<{catalog:string}>}) {
  const page = getCatalogPage((await params).catalog);
  return {title:`${page?.label ?? 'Cadastros'} | Planejamento de Materiais`};
}

export default function CatalogPage() { return null; }
