# DOCUMENTO TÉCNICO — PARA INTEGRAR O SITE ADMINISTRATIVO DO DREAMTEAM AOS TORNEIOS V2

**IMPORTANTE PARA O PRÓXIMO DESENVOLVEDOR / ASSISTENTE:** Leia este documento e o código das rotas antes de editar o site administrativo. A etapa atual alterou **somente o bot principal** (`haxball-dreamteam-bot-main`). O código do site `jojosdtadmin` / painel NÃO está neste ZIP. Peça o projeto atual do site antes de qualquer alteração; mantenha a autenticação existente. Não refaça o motor do torneio no frontend.

## Arquitetura
- Supabase PostgreSQL compartilhado: persistência de eventos, entradas e jogos.
- Bot principal (Render): dono do motor de torneios, das simulações, dos botões Discord e das transações financeiras.
- Site admin: interface para CRIAR, PUBLICAR, INICIAR e CONSULTAR um torneio, nunca cliente direto da base para simulação ou pagamento.
- Comunicação: **backend do site** -> API do bot com Bearer `ADMIN_API_KEY`; navegador -> backend do site com sessão de administrador. Não deixe a API key, o token Discord ou credenciais do Supabase no HTML/frontend do navegador.
- Endpoint da API de torneios no bot: `/admin/torneios`. Todas as rotas `/admin` exigem `Authorization: Bearer <ADMIN_API_KEY>`; chave com ao menos 32 caracteres. Respostas JSON.
- O `/api/tournaments` público retorna resumo de torneios; não oferece ações administrativas.

## Campos para criar no painel
- `name`: nome opcional de exibição, texto. Os torneios passam a ser administrados por **ID numérico** criado pelo banco.
- `channel_id`: obrigatório para a publicação do embed, ID Discord de canal textual. Usar string de dígitos, não #nome nem URL.
- `guild_id`: ID Discord do servidor para identificação/auditoria; string de dígitos.
- `format`: `knockout`, `groups` ou `league`.
- `max_teams`: inteiro de 2 a 32.
- `date`, `time`: opcionais e **apenas informativos**; NÃO iniciar automaticamente na data.
- `game_duration_group`, `game_duration_ko`, `game_duration_league`: segundos simulados (mínimo 60, máximo 1800); ex. 180 = 3 minutos, 360 = 6 minutos.
- `double_round`: booleano para liga com turno e returno.
- `games_per_team`: inteiro opcional para liga; se vazio a tabela é completa. Com quantidade ímpar de times o sistema exige um ciclo completo para manter igualdade de jogos.
- `buy_in_pc`: inteiro >=0 em PC; cobrado em inscrição, uma vez por participante.
- `prizes_json`: objeto com prêmios por colocação. Chaves `1`,`2`,`3`, cada uma com `coins`, `fragments` e `orbs` (mapa `refino`, `wock`, `purple`). A API também aceita `prize_1st`, `prize_2nd`, `prize_3rd` para compatibilidade com PC, mas é preferível centralizar tudo no JSON.

### Exemplo de requisição do BACKEND (não do navegador)
```
POST /admin/torneios
Authorization: Bearer <ADMIN_API_KEY>
Content-Type: application/json

{
  "name": "Copa DreamTeam",
  "guild_id": "123456789012345678",
  "channel_id": "123456789012345679",
  "format": "groups",
  "max_teams": 8,
  "date": "2026-11-15",
  "time": "20:00",
  "game_duration_group": 180,
  "game_duration_ko": 360,
  "game_duration_league": 360,
  "double_round": false,
  "buy_in_pc": 500,
  "prizes_json": {
    "1": {"coins": 1500, "fragments": 10, "orbs": {"refino": 1}},
    "2": {"coins": 800, "fragments": 5, "orbs": {}},
    "3": {"coins": 400, "fragments": 2, "orbs": {}}
  }
}
```
*IDs acima são fictícios e devem ser coletados do painel para cada torneio.*

## Rotas disponíveis
| Método | Caminho | Uso |
| --- | --- | --- |
| GET | `/admin/torneios` | Lista eventos com IDs e estados |
| GET | `/admin/torneios/:id` | Detalhes do torneio, inscritos, escalações, partidas e resultados |
| POST | `/admin/torneios` | Cria novo torneio; tenta publicar inscrição no canal automaticamente |
| POST | `/admin/torneios/:id/publicar` | Reenvia/atualiza embed de inscrições |
| POST | `/admin/torneios/:id/iniciar` | Fecha inscrições, congela escalações, sorteia chaves, avisa por DM e publica controle |
| POST | `/admin/torneios/:id/retomar` | Restaura painel de controle depois de reinício |

Todas as ações de iniciar **partida individual** usam botões no Discord com `tv2:play:<torneio-id>:<partida-id>`, protegidos por verificação da permissão de administrador. Não tente chamar esses botões diretamente por HTTP. `POST .../iniciar` inicia o TORNEIO, não todas as partidas.

## Fluxo de interface sugerido para o painel
1. Manter a aba Torneios já existente, adicionando campos de canal ID, tipo de prêmio (PC, fragmentos, Orbs), buy-in, minuto de grupo/mata/ligas, returno e jogos por equipe.
2. Reutilizar validações do bot quando possível, mas permitir falhas JSON amigáveis no frontend.
3. Ao criar, receber `tournament.id`; exibir `#ID` como identificador principal e status de publicação, e abrir ações de publicar/iniciar/consultar.
4. Enquanto inscrições abertas, exibir quantidade, participantes e link do canal do Discord; o bot recebe inscrições por botão.
5. Em andamento, mostrar o jogo atual, a classificação e os próximos confrontos usando GET detalhes; nunca criar placares no frontend.
6. Em evento terminado, mostrar podium e tabela de prêmios, conservando o histórico.
7. Toda chamada de API deve sair do backend do painel após confirmar identidade e permissão administrativa; nunca guardar `ADMIN_API_KEY` em localStorage ou campo oculto do HTML.
8. Tratar resposta `published:false` e `warning` explicitamente; se a publicação falhar, NÃO considerar o evento publicado só porque ele foi salvo no banco.

## Observações para compatibilidade
- `torneioembed` antigo e `iniciartorneio` foram adaptados ao V2, mas usar os novos comandos `/torneio` é preferível.
- O banco legado `tournaments` continua sendo utilizado e recebe colunas novas pela migração SQL.
- Não escrever diretamente em `dt_tournament_awards`, `dt_tournament_buyins` e `dt_tournament_matches` no site: são operados dentro das transações do bot.
- Para uma futura função de cancelar torneio, será necessário desenhar o **estorno dos buy-ins**; ela NÃO foi incluída nesta etapa.
- IDs, nomes dos campos, rotas e regras são os implementados na revisão presente. Se o código mudar, revisar este contrato.

## Regra obrigatória das partidas
A interface do painel não deve mostrar nem permitir configuração de disputa de pênaltis.
- Grupos, liga e triangular: pode empatar ao final do tempo normal.
- Play-in, mata-mata, terceiro lugar e final: ao empatar, continua automaticamente no **Gol de Ouro**, pelo simulador de `/desafiar`, até sair gol.
- Os tempos `game_duration_group`, `game_duration_league` e `game_duration_ko` são tempo regulamentar simulado; o gol de ouro pode ultrapassar a duração do mata-mata.
- Não inclua no payload da API campos de pênaltis ou um vencedor arbitrário em jogos empatados.
