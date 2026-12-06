# TORNEIOS V2 — INSTALAÇÃO NO SUPABASE E RENDER

Este documento acompanha o ZIP COMPLETO do JojosTeamLegends. A instalação não foi realizada no seu banco ou servidor; siga esta ordem.

## 0. Antes de qualquer mudança
- Faça um backup do Supabase e do repositório que está atualmente publicado no Render.
- Faça o primeiro teste em um torneio **gratuito** com times de teste antes de habilitar buy-in ou prêmios.
- Não entregue a senha do PostgreSQL, service-role key, `ADMIN_API_KEY` ou token do Discord a ninguém. Não é necessário enviar segredos para o assistente.
- Torneios antigos podem continuar registrados, mas os novos comandos `/torneio` usam a versão 2; não tente retomar torneios antigos com botões da versão anterior sem migração específica.

## 1. Supabase: SQL OBRIGATÓRIO ANTES DO DEPLOY
1. Acesse **Supabase > SQL Editor > New query** no projeto PostgreSQL do DreamTeam.
2. Abra `supabase/migrations/20261103_torneios_v2.sql` incluído neste pacote.
3. Cole o SQL inteiro, confira se está no projeto correto e clique em **Run**. Ele usa `BEGIN/COMMIT` e evita apagar registros existentes.
4. Verifique se existem as tabelas `tournaments`, `tournament_registrations`, `dt_tournament_entries`, `dt_tournament_matches`, `dt_tournament_awards` e `dt_tournament_buyins`.
5. Se houver falha, **não faça o deploy**. Copie a mensagem do Supabase e confira colunas preexistentes, permissões e possível duplicidade de inscrições legadas. Não apague registros antigos para forçar a execução.

### Consulta opcional de verificação (somente leitura)
```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema='public' AND table_name IN (
  'tournaments','tournament_registrations','dt_tournament_entries',
  'dt_tournament_matches','dt_tournament_awards','dt_tournament_buyins'
)
ORDER BY table_name;
```

## 2. Variáveis do Render
O bot já usa as credenciais PostgreSQL existentes: `DATABASE_URL` **ou** `SUPABASE_DB_URL`, ou a configuração alternativa `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` e `DB_PORT`. Mantenha as atuais.

Para a API do painel, configure ou confirme `ADMIN_API_KEY`: uma chave **aleatória de no mínimo 32 caracteres**, exclusivamente no backend do Render e no backend autenticado do painel. **Nunca** a exponha no JavaScript do navegador. O Discord usa as variáveis de token já existentes no bot.

Se o painel ainda não estiver preparado, o bot e os comandos do Discord funcionam independentemente da API do site. O endpoint protegido retorna 503 se `ADMIN_API_KEY` não foi definido.

## 3. Substitua e faça deploy do BOT PRINCIPAL
- Este ZIP contém o bot completo, não apenas um patch. Mantenha os arquivos na estrutura original, instalando dependências com os comandos normais de deploy do projeto.
- Faça o redeploy dos comandos slash: foram alterados `/torneio`, `/iniciartorneio` e `/torneioembed`. A rotina de registro já existente do bot também realiza o registro em sua inicialização.
- O bot necessita no canal selecionado das permissões Ver Canal, Enviar Mensagens, Inserir Links/Embeds, Anexar Arquivos e Ler Histórico de Mensagens. Gerenciar Mensagens é desejável para fixar o painel de controle, mas sua ausência não bloqueia jogos.
- Garanta que o bot esteja em apenas uma instância ativa durante a primeira instalação para evitar eventos duplicados. A maioria das operações financeiras é idempotente, porém a animação ao vivo precisa de um único executor.

## 4. Teste manual recomendado
1. No Discord, crie um torneio gratuito: `/torneio criar`, escolhendo nome, canal, formato e 2–4 vagas.
2. Confira se o embed de inscrição aparece no canal escolhido e se os botões funcionam.
3. Inscreva 2+ times reais com GK, VL e PV escalados, e teste inscrição duplicada.
4. ADM executa `/torneio iniciar id:<ID>`, verifica sorteio e DMs, pressiona `Iniciar partida #1`, acompanha o embed ao vivo e o resumo.
5. Confirme que o botão `Próxima partida` é recusado com mensagem privada para quem não é ADM.
6. Teste grupos e ligas com empates no tempo normal, mata-mata decidido por Gol de Ouro e um torneio de 5 participantes para verificar o play-in.
7. Só depois habilite buy-in e prêmios em um evento pequeno, conferindo tabelas de auditoria, saldo e registros. A inscrição com buy-in é cobrada no ato e **não há fluxo automático de cancelamento/estorno implementado**.
8. Reinicie o Render em uma partida de teste: o resultado salvo antes da narração deve poder ser retomado pelo ADM via `/torneio retomar id:<ID>`.

## 5. O que preciso do Supabase?
**Somente que você execute a migração SQL no projeto existente e confirme que passou.** Não preciso de credenciais. Se algum SQL falhar, envie a mensagem de erro (sem segredos) e a estrutura das tabelas, não os dados de jogadores.

## 6. Limitações e cuidados
- A data/hora é **informativa**. O ADM inicia manualmente a competição e as partidas.
- Durações são **minutos simulados dentro do motor**; a duração real da narração depende dos lances e das edições do Discord.
- Inscrições e confrontos novos são persistidos. O sistema não migra automaticamente torneios legados em andamento.
- O botão de iniciar/avançar é visível publicamente, mas validado por permissão de Administrador.
- Resultados salvos são persistentes antes da narração. Em caso de erro na edição de um embed, a operação pode exigir a ação `Retomar`.
- Testes locais de agenda, premiação e idempotência foram executados com mocks. **Não foi testado contra seu Supabase/Discord real; `npm test` completo depende da instalação das dependências.**
- A segunda etapa (editar o site administrativo) é descrita em `INSTRUCOES_PARA_INTEGRAR_PAINEL_ADMIN_TORNEIOS_V2.md`. O site ainda não foi modificado.

## 7. Regra de desempate (Gol de Ouro)
- Grupos, liga e triangular: o placar pode terminar empatado; não há prorrogação.
- Mata-mata, play-in, terceiro lugar e final: se o tempo regulamentar terminar empatado, a simulação do `/desafiar` continua até o **Gol de Ouro**. Não há cobranças de pênalti.
- **Atenção para torneios iniciados com a versão antiga:** se houver uma partida eliminatória em andamento com snapshot empatado e `pens_winner_id`, ela **não será concluída** com os pênaltis antigos. Use o SQL opcional `supabase/migrations/20261103_torneios_v2_limpar_penaltis_pendentes.sql` **somente depois de conferir os registros**, para resetar essas partidas não finalizadas e iniciar uma nova simulação com Gol de Ouro. O comando não reverte partidas já concluídas nem premiações. Faça backup primeiro.
- Para novos torneios, **nenhum SQL adicional é necessário** além da migração original de Torneios V2.
