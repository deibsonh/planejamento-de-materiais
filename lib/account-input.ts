import { z } from 'zod';
import { newPasswordInput } from './password-input';

export const accountInput = z.object({
  name:z.string().trim().min(1,'Informe seu nome').max(180,'O nome deve ter até 180 caracteres'),
  email:z.string().trim().toLowerCase().max(180,'O e-mail deve ter até 180 caracteres')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/,'Informe um e-mail válido'),
  currentPassword:z.string().optional(),
  password:z.string().optional(),
  confirmation:z.string().optional()
});

export const accountWithPasswordInput = accountInput.extend({
  currentPassword:z.string({error:'Informe a senha atual'}).min(1,'Informe a senha atual'),
  password:z.union([z.literal(''),newPasswordInput]).optional()
}).refine(input=>!input.password || input.password===input.confirmation,{
  path:['confirmation'],message:'As senhas não coincidem'
});
