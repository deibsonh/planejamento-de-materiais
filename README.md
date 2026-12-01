# Planejamento de Materiais

A plataforma registra programação mensal, entregas dos parceiros e materiais recebidos. A baixa vincula uma entrega a uma ou mais linhas da programação, com conversão por fornecedor e material.

## Demonstração local

Requer Node.js 24 e npm.

```sh
npm ci
npm run dev
```

Abra http://localhost:3000. Para usar outra porta com `npm run dev` ou `npm start`, adicione `PORT=4000` ao arquivo `.env` na raiz do projeto e reinicie o servidor. Uma variável `PORT` já definida no ambiente tem prioridade sobre o arquivo.

Sem Supabase configurado, o servidor de desenvolvimento apresenta dados ilustrativos de dezembro de 2026. A demonstração abre como administrador. Use o menu de conta para testar os níveis de acesso dos perfis da demonstração. As alterações da demonstração são gravadas em `.data/planejamento-v2.json`.

## Configuração para hospedagem

1. Abra o projeto Supabase e execute [supabase/setup.sql](supabase/setup.sql) no SQL Editor para inicializar o espaço de trabalho, o controle de tentativas de login e a exclusão automática de notificações com mais de 40 dias.
2. Configure as variáveis de [.env.example](.env.example) na hospedagem. Use `ADMIN_EMAIL` e `ADMIN_PASSWORD` para definir a conta administradora. Gere `AUTH_SESSION_SECRET` com `openssl rand -hex 32` e mantenha o segredo e a chave de serviço exclusivamente no servidor. Defina `SITE_URL` com a origem HTTPS e `DEMO_MODE=false`.
3. Na Vercel, importe o projeto como Next.js e publique. Para reproduzir o build localmente, use `npm run build` e `npm start`.
4. Entre com a conta administradora e abra **Perfis** para cadastrar e-mails e senhas temporárias. Entregue as senhas diretamente aos titulares. Cada pessoa define a senha definitiva no primeiro acesso. Quando alguém perder a senha, use **Redefinir senha** no perfil para emitir outra temporária e invalidar as sessões anteriores. O nome, o e-mail e a senha da conta administradora podem ser alterados em **Configurações**.

A base de produção começa vazia. Em **Relatórios**, selecione o mês e exporte a programação mensal, o resumo por material ou o acompanhamento da programação em PDF, imagem PNG ou CSV. Consulte o histórico para identificar inclusões, alterações, cancelamentos e lançamentos.

Em ambientes já instalados, execute novamente [supabase/setup.sql](supabase/setup.sql) para ativar a limpeza de notificações a cada hora, inclusive sem usuários conectados.

## Níveis de acesso

| Nível | Acesso |
| --- | --- |
| Nível 6 - Acesso completo | Todas as áreas, incluindo a gestão de perfis |
| Nível 5 - Gestão administrativa | Áreas operacionais e administrativas, incluindo cadastros e histórico |
| Nível 4 - Gestão do planejamento | Dashboard, programação, entregas, recebimentos e relatórios |
| Nível 3 - Sem relatórios | Dashboard, programação, entregas e recebimentos |
| Nível 2 - Gestão de recebimentos | Registro, aprovação, reprovação e consulta de baixas |
| Nível 2 - Gestão de entregas | Registro, edição, acompanhamento e exclusão de entregas |
| Nível 2 - Gestão da programação | Criação, edição, cancelamento e acompanhamento de saldos |
| Nível 1 - Gestão de terceiros | Entregas para as combinações de fornecedor e material autorizadas |
