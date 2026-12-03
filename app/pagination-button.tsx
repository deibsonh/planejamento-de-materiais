import { ChevronLeft, ChevronRight } from 'lucide-react';

export function PaginationButton({direction,disabled,onClick}:{
  direction:'previous'|'next'; disabled:boolean; onClick:()=>void;
}) {
  const previous = direction==='previous';
  const Icon = previous ? ChevronLeft : ChevronRight;
  return <button type="button" className="button pagination-button"
    aria-label={previous?'Página anterior':'Próxima página'} disabled={disabled} onClick={onClick}>
    <span>{previous?'Anterior':'Próxima'}</span>
    <Icon size={18} aria-hidden="true"/>
  </button>;
}
