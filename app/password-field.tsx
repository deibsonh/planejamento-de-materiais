'use client';

import { useId, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export const passwordRulesText = 'A senha deve conter de 8 a 50 caracteres contendo número, letra minúscula e maiúscula';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'id' | 'type'> & {
  label: string;
  wide?: boolean;
  showRules?: boolean;
};

export function PasswordField({ label, wide, showRules, ...inputProps }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const rulesId = id+'-rules';
  const describedBy = showRules ? [inputProps['aria-describedby'],rulesId].filter(Boolean).join(' ') : inputProps['aria-describedby'];
  const Icon = visible ? EyeOff : Eye;

  return <div className={wide ? 'password-field wide' : 'password-field'}>
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input {...inputProps} id={id} aria-describedby={describedBy} type={visible ? 'text' : 'password'}/>
      <button
        className="icon-button"
        type="button"
        aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
        aria-controls={id}
        disabled={inputProps.disabled}
        onClick={() => setVisible(value => !value)}
      >
        <Icon size={17} aria-hidden="true"/>
      </button>
    </div>
    {showRules && <p className="password-rules" id={rulesId}>{passwordRulesText}</p>}
  </div>;
}
