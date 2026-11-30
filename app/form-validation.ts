import type { FormEvent } from 'react';

export function clearChangedFieldError(event:FormEvent<HTMLFormElement>) {
  if (event.target instanceof HTMLElement) event.target.removeAttribute('aria-invalid');
}

export function clearFormFieldErrors(form:HTMLFormElement) {
  form.querySelectorAll('[aria-invalid="true"]').forEach(field=>field.removeAttribute('aria-invalid'));
}

export function highlightFormField(form:HTMLFormElement,key:string) {
  const escaped = CSS.escape(key);
  const field = form.querySelector<HTMLElement>(`:is(input,select,textarea):enabled:is([name="${escaped}"],[data-validation-field="${escaped}"])`);
  field?.setAttribute('aria-invalid','true');
  field?.focus();
}
