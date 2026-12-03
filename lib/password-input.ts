import { z } from 'zod';

const passwordRules = [
  {pattern:/\p{Ll}/u, message:'A senha deve conter letra minúscula'},
  {pattern:/\p{Lu}/u, message:'A senha deve conter letra maiúscula'},
  {pattern:/\p{Nd}/u, message:'A senha deve conter número'}
] as const;

function requiredPassword(message:string) {
  return passwordRules.reduce(
    (schema,rule)=>schema.regex(rule.pattern,rule.message),
    z.string({error:message}).min(1,message)
      .min(8,'A senha deve conter pelo menos 8 caracteres')
      .max(50,'A senha deve conter no máximo 50 caracteres')
  );
}

export const temporaryPasswordInput = requiredPassword('Informe a senha temporária');
export const newPasswordInput = requiredPassword('Informe a nova senha');
