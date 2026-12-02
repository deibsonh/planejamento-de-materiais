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

1. Execute [supabase/setup.sql](supabase/setup.sql) no SQL Editor do Supabase. Em uma base nova, o script inicializa o espaço de trabalho e configura o controle de tentativas de login.
2. Configure as variáveis de [.env.example](.env.example) na hospedagem. Use `ADMIN_EMAIL` e `ADMIN_PASSWORD` para definir a conta administradora. Gere `AUTH_SESSION_SECRET` com `openssl rand -hex 32` e mantenha o segredo e a chave de serviço exclusivamente no servidor. Defina `SITE_URL` com a origem HTTPS e `DEMO_MODE=false`.
3. Na Vercel, importe o projeto como Next.js e publique. Para reproduzir o build localmente, use `npm run build` e `npm start`.
4. Entre com a conta administradora e abra **Perfis** para cadastrar e-mails e senhas temporárias. Entregue as senhas diretamente aos titulares. Cada pessoa define a senha definitiva no primeiro acesso. Quando alguém perder a senha, use **Redefinir senha** no perfil para emitir outra temporária e invalidar as sessões anteriores. O nome, o e-mail e a senha da conta administradora podem ser alterados em **Configurações**.

A base de produção começa vazia. Em **Relatórios**, selecione o mês e exporte a programação mensal, o resumo por material ou o acompanhamento da programação em PDF, imagem PNG ou CSV. Consulte o histórico para identificar inclusões, alterações, cancelamentos e lançamentos.

Reexecutar o script preserva o conteúdo do espaço de trabalho existente.

### Limpeza automática de notificações

1. No Supabase, abra **Integrations → Cron** e ative a integração se estiver desativada.
2. No SQL Editor, como `postgres`, execute [supabase/notification-cron.sql](supabase/notification-cron.sql). A tarefa `planning-expire-notifications` exclui notificações com mais de 40 dias no início de cada hora. Reexecutar o script com o mesmo papel atualiza a tarefa existente.
3. Confira se a tarefa aparece ativa em **Integrations → Cron → Jobs** com a expressão `0 * * * *`.

Se a ativação do Cron retornar `2BP01: dependent privileges exist`, encaminhe a mensagem completa ao suporte do Supabase. A configuração do espaço de trabalho e do controle de login pode ser concluída com `setup.sql` enquanto a ativação estiver pendente.

## Níveis de acesso

| Nível | Acesso |
| --- | --- |
| Nível 5 - Acesso completo | Todas as páginas e operações, com permissão exclusiva para excluir programações |
| Nível 4 - Administração | Todas as páginas e operações de Planejamento e Cadastros e envio de notificações manuais. A exclusão de programações requer nível 5 |
| Nível 3 - Planejamento | Todas as páginas e operações de Planejamento. A exclusão de programações requer nível 5 |
| Nível 2 - Recebidos | Operações em Recebidos e consulta às demais páginas de Planejamento |
| Nível 2 - Entregas | Operações em Entregas e consulta às demais páginas de Planejamento |
| Nível 2 - Programação | Operações em Programação e consulta às demais páginas de Planejamento. A exclusão requer nível 5 |
| Nível 1 - Terceiros | Operações em Entregas e consulta às demais páginas de Planejamento, com dados limitados aos pares de fornecedor e material autorizados |

O acesso a Perfis e Histórico é exclusivo do nível 5.

Todos os níveis podem gerar relatórios. Para Terceiros, os arquivos incluem somente os pares de material e fornecedor autorizados no perfil. Nível 2 - Recebidos e níveis 3 a 5 podem cadastrar e selecionar grupos de materiais. Os demais perfis exportam todos os materiais disponíveis no seu perfil.
O relatório Cargas separadas para o zeramento está disponível para Nível 2 - Recebidos e níveis 3 a 5.

## Notificações

No menu **Administração → Notificações**, perfis dos níveis 4 e 5 podem enviar notificações manuais.

O sistema gera avisos ao criar uma programação pelo calendário ou pela API, cancelar uma programação, aprovar uma entrega ou reprovar uma entrega. Perfis ativos, incluindo o administrador, recebem avisos conforme os destinatários de cada envio. A caixa de entrada fica no sino do portal.
