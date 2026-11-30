import { z } from 'zod';
import { accountInput } from './account-input';
import { dateLabel, MATERIAL_TYPES, MAX_MATERIALS_PER_PAGE, round } from './model';

const required = (message:string) => z.string({error:message}).trim().min(1,message);
const requiredText = (message:string,lengthMessage:string) => required(message).max(180,lengthMessage);
const password = (message:string) => z.string({error:message}).min(1,message);
const date = (message:string) => z.iso.date({error:message});
const quantity = (message:string) => z.number({error:message}).positive(message).max(1e10,message);
const integer = (min:number,max:number,message:string) =>
  required(message).transform(Number).pipe(z.number({error:message}).int(message).min(min,message).max(max,message));
const optionalText = (max:number,message:string) => z.string().max(max,message).optional();
const unit = required('Selecione a unidade');
const scope = z.object({
  supplier:required('Selecione um fornecedor'),
  material:required('Selecione um material')
});
const movement = scope.extend({
  quantity:quantity('Informe uma quantidade válida na nota fiscal'),
  unit,
  date:date('Informe uma data de entrega válida'),
  nf:optionalText(180,'Informe uma nota fiscal com até 180 caracteres'),
  freight:optionalText(180,'Informe um número de frete com até 180 caracteres')
});
const temporaryPassword = password('Informe a senha temporária');
const materialType = z.enum(MATERIAL_TYPES,{error:'Selecione o tipo de material'});
const materialsPerPageMessage = `Informe de 1 a ${MAX_MATERIALS_PER_PAGE} materiais por página`;

export function validPlannedQuantity(amount:unknown):boolean {
  return typeof amount==='number' && Number.isFinite(amount) && round(amount)>=0.001 && amount<=1e10;
}

export const loginFormInput = z.object({
  email:accountInput.shape.email,
  password:password('Informe sua senha')
});
export const changePasswordFormInput = z.object({
  password:password('Informe a nova senha'),
  confirmation:password('Repita a nova senha')
}).refine(input=>input.password===input.confirmation,{path:['confirmation'],message:'As senhas não coincidem'});

export const operationFormInputs:Partial<Record<string,z.ZodType>> = {
  entry:scope.extend({
    date:date('Informe uma data prevista válida'),
    quantity:quantity('Informe uma quantidade programada válida')
      .refine(amount=>round(amount)>=0.001,'Informe uma quantidade programada de pelo menos 0,001')
  }),
  entryMonth:scope.extend({
    days:z.array(z.object({date:z.iso.date(),quantity:z.unknown()}))
      .nonempty('Informe a quantidade de pelo menos um dia')
      .superRefine((days,ctx)=>{
        const index = days.findIndex(day=>!validPlannedQuantity(day.quantity));
        if (index>=0) ctx.addIssue({code:'custom',path:[index,'quantity'],
          message:'Informe uma quantidade válida para '+dateLabel(days[index].date)});
      })
  }),
  shipment:movement.extend({
    entry:required('Selecione um pedido programado'),
    notes:optionalText(1000,'Informe observações com até 1.000 caracteres')
  }),
  receipt:movement.extend({
    allocations:z.array(z.object({
      entry:required('Selecione um pedido para a baixa'),
      quantity:quantity('Informe uma quantidade válida para a baixa')
        .refine(amount=>round(amount)>=0.001,'Informe uma baixa de pelo menos 0,001'),
      close:z.boolean()
    })).nonempty('Escolha pelo menos um pedido para a baixa')
  }),
  conversion:scope.extend({
    unit,
    operation:z.enum(['divide','multiply'],{error:'Selecione a operação'}),
    factor:quantity('Informe um fator de conversão válido')
  }),
  supplier:z.object({
    name:requiredText('Informe o nome do fornecedor','Informe um nome de fornecedor com até 180 caracteres'),
    code:optionalText(180,'Informe um código com até 180 caracteres'),
    responsible:optionalText(180,'Informe um nome de responsável com até 180 caracteres'),
    email:z.union([z.literal(''),accountInput.shape.email],{error:'Informe um e-mail válido'}).optional(),
    contact:optionalText(180,'Informe um contato com até 180 caracteres')
  }),
  calendar:z.object({
    shifts:integer(1,24,'Informe um número inteiro de turnos entre 1 e 24'),
    weekdays:z.union([z.literal(''),integer(0,23,'Informe de 0 a 23 dias de segunda a sexta')],
      {error:'Informe de 0 a 23 dias de segunda a sexta'}).optional(),
    saturdays:z.union([z.literal(''),integer(0,5,'Informe de 0 a 5 sábados')],
      {error:'Informe de 0 a 5 sábados'}).optional()
  }),
  holiday:z.object({
    annual:z.enum(['true','false'],{error:'Selecione a recorrência'}),
    date:date('Informe uma data válida para o feriado'),
    description:requiredText('Informe o nome do feriado','Informe um nome de feriado com até 180 caracteres')
  }),
  pdfMaterialGroup:z.object({
    name:requiredText('Informe o nome do grupo','Informe um nome de grupo com até 180 caracteres'),
    materialsPerPage:z.number({error:materialsPerPageMessage}).int(materialsPerPageMessage)
      .min(1,materialsPerPageMessage).max(MAX_MATERIALS_PER_PAGE,materialsPerPageMessage),
    materialIds:z.array(z.string()).nonempty('Selecione pelo menos um material cadastrado')
  }),
  resetPassword:z.object({password:temporaryPassword})
};

export function materialFormInput(allowMissingType:boolean) {
  return z.object({
    code:requiredText('Informe o código do material','Informe um código de material com até 180 caracteres'),
    unit,
    name:requiredText('Informe o nome do material','Informe um nome de material com até 180 caracteres'),
    type:allowMissingType ? z.union([z.literal(''),materialType]) : materialType
  });
}

export function profileFormInput(requirePassword:boolean) {
  return accountInput.pick({name:true,email:true}).extend({
    name:requiredText('Informe o nome do perfil','Informe um nome de perfil com até 180 caracteres'),
    role:required('Selecione o tipo de acesso'),
    password:requirePassword ? temporaryPassword : temporaryPassword.optional(),
    scopes:z.array(scope)
  });
}
