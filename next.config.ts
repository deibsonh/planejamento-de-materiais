import type { NextConfig } from 'next';
const config: NextConfig = {
  agentRules:false,
  devIndicators:false,
  async redirects() {
    return [
      {source:'/visao-geral',destination:'/dashboard',permanent:true},
      {source:'/perfis-de-acesso',destination:'/perfis',permanent:true}
    ];
  }
};
export default config;
