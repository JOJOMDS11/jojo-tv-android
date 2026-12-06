# 🛠️ DreamTeam — HOTFIX de correções (03/11/2026)

Base: `haxball-dreamteam-bot-main (7)(1).zip`. Não inclui rebalanceamentos adicionais de patrocinadores nem alterações em drops, cosméticos ou comandos slash.

## Correções

- **/vender:** se a confirmação encontra uma carta indisponível ou a venda é recusada, o botão responde por `reply` em vez de `followUp` numa interação ainda não respondida.
- **Venda individual e /multisell:** OVRS inválidos não geram `NaN`; o sistema interrompe a transação em caso de soma inválida; o crédito atualiza **purple_coins** e **purple_coins_earned** na mesma transação atômica.
- **Patrocínio nas partidas:** metadados de patrocínio/ataque/defesa continuam associados às cartas após cópias de escalação por `spread`, `structuredClone` e JSON. Os metadados de equipe continuam não enumeráveis, para não entrarem no cálculo do número de jogadores ou OVR médio.
- **Zina:** o bônus de +4 pontos percentuais no drible também melhora a criação de finalizações quando **VL/PV** conduzem o lance. O especial de 15% após drible bem-sucedido continua com o mesmo valor. Nenhum outro patrocinador foi rebalanceado.
- **Patrocinador da IA:** o argumento `excludeCode` é deliberadamente ignorado, porque o espelhamento é permitido no amistoso e na Torre. Comentário documentado.
- **Partidas com clubes de mesmo nome:** dados de gols/assistências são separados por lado da partida e mapeados corretamente quando o /desafiar inverte os lados; atualização persistente dos times utiliza ID do time (não apenas nome), evitando misturar registros de times homônimos.
- **Duração de simulação:** duração regulamentar recebida por opção limitada a **1.800 segundos**; valores inválidos usam 360 segundos.
- **Testes visuais legados:** expectativas desatualizadas foram alinhadas ao layout presente no ZIP recebido, sem mudar sua apresentação.

## Instalação

Extraia o ZIP de patch na **raiz do bot**, respeitando as pastas `src/` e `scripts/`. Depois faça deploy/restart no Render. **Não há migração SQL nova, nem mudanças nos comandos slash.** A coluna `purple_coins_earned` já faz parte do esquema deste bot.

## Validação local

- `npm test`: passou, incluindo os testes anteriores da Torre, Ascensão, Orbs, patrocínios, missão e exibição, e o novo `test:bugs`.
- Testes novos cobrem erro de venda, fallback de preço, crédito histórico, cópias de escalação, espelhamento, duração, nomes iguais (inclusive IDs persistentes) e o impacto do bônus da Zina.
- Todos os arquivos JS de `src/` e `scripts/` passaram em `node --check`.

**Observação:** testes locais usam mocks para Discord/PostgreSQL. Não houve execução em servidor real; a mudança de efetividade do drible da Zina merece acompanhamento de dados reais após o deploy.
