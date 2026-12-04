import type { NextConfig } from 'next';
const config: NextConfig = {
  agentRules:false,
  devIndicators:false,
  async redirects() {
    return [
      {source:'/visao-geral',destination:'/dashboard',permanent:true},
      {source:'/enviar-notificacoes',destination:'/notificacoes',permanent:true},
      {source:'/perfis-de-acesso',destination:'/perfis',permanent:true},
      {source:'/caixa-de-entrada',destination:'/caixadeentrada',permanent:true},
      {source:'/mensagens',destination:'/caixadeentrada',permanent:true}
    ];
  }
};
export default config;
