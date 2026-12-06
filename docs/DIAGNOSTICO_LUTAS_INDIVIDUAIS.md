# Diagnóstico: por que as lutas individuais não aparecem na JOJO TV

## Onde os registros se perdem
1. **Catálogo público (`fast-home.json`, `<empresa>.json`, `updates.json`)**: não tem `fight_card`/`matches`
   (verificado nos arquivos publicados). O `parseFightCard` do app funciona, mas nunca recebe lutas daqui.
2. **PPVs da loja (`/api/ppv/catalog`)**: trazem `fight_card` (com `sources` por luta) só dos PPVs à venda.
   É a única fonte de card de lutas que o app já lia.
3. **`GET /api/tv/legendary`** (JOJOVendas → Oracle): o servidor chama só as ações Oracle
   `community_critic_list` e `community_notes1929_ratings`, ou seja, só lutas com nota. O app ainda filtrava
   WON ≥ 4,5 / CAGEMATCH ≥ 8,0, então uma luta individual sem nota era descartada duas vezes.
4. **Lutas individuais da Library** (candidatas do coletor, autorização do administrador, vínculos/“parciais”):
   ficam nas ações Oracle `historical_candidate_list/mark` e `community_critic_partial_list`, que o site só
   consulta como administrador. **Não existe rota `/api/tv/*` que entregue isso à TV.** Aqui está a perda real.
5. `historical_candidates.json` (público) tem `individualCandidates` (72 itens), mas são **candidatas do coletor,
   ainda sem autorização do administrador**. O app não as publica: respeitar a aprovação é regra da Library.

## O que o app passou a ter (sem mexer em backend/site)
- Entidade própria `Match` (`data/Match.kt`): id estável, eventId opcional, participantes, estipulação, vencedor,
  ordem, fontes e `startSec`. Não depende de `LibraryEvent`.
- Leitura de `GET /api/tv/matches` (opcional): se a rota não existir, a lista vem vazia, sem erro.
- Lutas individuais aparecem em Lendárias, Acervo (LUTAS INDIVIDUAIS) e Novidades, mesmo sem nota
  (`LegendaryMatch.individual`) e sem evento completo.
- Vínculo por `eventId`: a luta aparece também em “VER LUTAS” dentro dos detalhes do evento.
- Cenário A (vídeo próprio) abre a fonte da luta; cenário B (trecho de evento) abre o vídeo do evento a partir de
  `startSec` (seek do Media3; páginas web/iframe não aceitam ponto de início).

## Contrato que o backend precisa entregar (para ligar tudo)
`GET /api/tv/matches` (Authorization: Bearer <token da TV>, mesmo rate limit da `/api/tv/legendary`):
```json
{ "matches": [{
  "id": "estável (ou o app gera um hash)",
  "event_id": "id do evento no catálogo, opcional",
  "title": "John Cena vs Randy Orton",
  "company": "wwe", "date": "2009-04-05", "year": 2009,
  "participants": ["John Cena", "Randy Orton"],
  "match_order": 3, "stipulation": "Singles", "status": "added", "winner": "John Cena",
  "thumbnail": "https://…",
  "sources": [{ "type": "archive|okru|youtube|dailymotion|bilibili", "url": "https://…",
                "duration": 1234, "image": "https://…", "start_sec": 0, "scope": "match|event" }],
  "added_at": "2026-12-06T12:00:00Z"
}] }
```
Só devolver lutas **autorizadas pelo administrador**. Participantes em equipe podem vir como `["A","B"]` aninhados.
