import { z } from 'zod';
import { newPasswordInput, temporaryPasswordInput } from './password-input';
import { accountInput } from './account-input';
import { dateLabel, MATERIAL_TYPES, MAX_MATERIALS_PER_PAGE, orderTypes, round, type OrderType } from './model';

const required = (message:string) => z.string({error:message}).trim().min(1,message);
const requiredText = (message:string,lengthMessage:string) => required(message).max(180,lengthMessage);
export const CATALOG_NAME_LIMIT = 12;

function catalogNameInput(label:string,previousName?:string) {
  return required('Informe o nome '+label).refine(
    name=>name===previousName || name.length<=CATALOG_NAME_LIMIT,
    'Informe o nome '+label+' com até '+CATALOG_NAME_LIMIT+' caracteres'
  );
}

const password = (message:string) => z.string({error:message}).min(1,message);
const date = (message:string) => z.iso.date({error:message});
const quantity = (message:string) => z.number({error:message}).positive(message).max(1e10,message);
const optionalText = (max:number,message:string) => z.string().max(max,message).optional();
const movementNumber = (label:string) => {
  const message = `Informe ${label} com até 180 dígitos, usando somente números inteiros`;
  return z.string({error:message}).trim().regex(/^\d{0,180}$/,message).optional();
};
export const movementNumberInputs = {
  nf:movementNumber('uma nota fiscal'),
  freight:movementNumber('um número de frete')
};
const unit = required('Selecione a unidade');
const scope = z.object({
  supplier:required('Selecione um fornecedor'),
  material:required('Selecione um material')
});
export const orderTypeInput = z.enum(Object.keys(orderTypes) as OrderType[],{error:'Selecione o tipo de pedido'}).optional();
export const separateForZeroingInput = z.boolean({error:'Informe a classificação da carga'}).optional();
const materialFirstScope = z.object({material:scope.shape.material,supplier:scope.shape.supplier});
const planningScope = materialFirstScope.extend({orderType:orderTypeInput});
const movement = materialFirstScope.extend({
  quantity:quantity('Informe uma quantidade válida na nota fiscal'),
  unit,
  date:date('Informe uma data de entrega válida'),
  ...movementNumberInputs
});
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
  password:newPasswordInput,
  confirmation:password('Repita a nova senha')
}).refine(input=>input.password===input.confirmation,{path:['confirmation'],message:'As senhas não coincidem'});

export const productionDayExceptionInput = z.object({
  date:date('Informe uma data válida'),
  status:z.enum(['blocked','released'],{error:'Selecione bloqueio ou liberação'}),
  active:z.enum(['true','false'],{error:'Selecione uma situação'}).transform(value=>value==='true').optional(),
  notes:z.string().trim().max(1000,'Informe uma observação com até 1.000 caracteres').optional()
});

export const operationFormInputs:Partial<Record<string,z.ZodType>> = {
  productionDayException:productionDayExceptionInput,
  supplierMaterial:materialFirstScope,
  entry:planningScope.extend({
    date:date('Informe uma data prevista válida'),
    quantity:quantity('Informe uma quantidade programada válida')
      .refine(amount=>round(amount)>=0.001,'Informe uma quantidade programada de pelo menos 0,001')
  }),
  entryMonth:planningScope.extend({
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
    separateForZeroing:separateForZeroingInput,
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
  resetPassword:z.object({password:temporaryPasswordInput})
};

export const supplierFormInput = (previousName?:string) => z.object({
  name:catalogNameInput('do fornecedor',previousName),
  code:requiredText('Informe o código do fornecedor','Informe um código de fornecedor com até 180 caracteres'),
  responsible:optionalText(180,'Informe um nome de responsável com até 180 caracteres'),
  email:z.union([z.literal(''),accountInput.shape.email],{error:'Informe um e-mail válido'}).optional(),
  contact:optionalText(180,'Informe um contato com até 180 caracteres')
});

export const materialFormInput = (previousName?:string) => z.object({
  code:requiredText('Informe o código do material','Informe um código de material com até 180 caracteres'),
  unit,
  name:catalogNameInput('do material',previousName),
  type:materialType
});

export function profileFormInput(requirePassword:boolean) {
  return accountInput.pick({name:true,email:true}).extend({
    name:requiredText('Informe o nome do perfil','Informe um nome de perfil com até 180 caracteres'),
    role:required('Selecione o tipo de acesso'),
    password:requirePassword ? temporaryPasswordInput : temporaryPasswordInput.optional(),
    scopes:z.array(scope)
  });
}
