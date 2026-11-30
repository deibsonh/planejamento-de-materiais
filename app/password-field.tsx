'use client';

import { useId, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'id' | 'type'> & {
  label: string;
  wide?: boolean;
};

export function PasswordField({ label, wide, ...inputProps }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return <div className={wide ? 'password-field wide' : 'password-field'}>
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input {...inputProps} id={id} type={visible ? 'text' : 'password'}/>
      <button
        className="icon-button"
        type="button"
        aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
        aria-controls={id}
        onClick={() => setVisible(value => !value)}
      >
        <Icon size={17} aria-hidden="true"/>
      </button>
    </div>
  </div>;
}
