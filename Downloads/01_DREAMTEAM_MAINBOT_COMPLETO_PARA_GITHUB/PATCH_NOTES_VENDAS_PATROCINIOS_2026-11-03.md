# DreamTeam — Patch de vendas e patrocínios · 03/11/2026

Base: último ZIP do usuário `haxball-dreamteam-bot-main (6)(1).zip` **com o patch visual mais recente já aplicado**.

## Vendas
- `/vender`, `/multisell` e `/mostrarcarta` usam o mesmo cálculo, com preço-base pela raridade/OVR/atributos próprios da posição.
- Cada uso da Orbe do Refino reduz 4% do preço; Wock 10%; Purple Orbe 4%; e consumir a tentativa compartilhada de `/rolarstats` ou `/trocarposicao` reduz 6%.
- Aplicação sequencial/multiplicativa; desconto acumulado limitado a **18%**, mesmo com todos os usos consumidos.
- Uma Orb simplesmente indisponível pela raridade **não** gera desconto. Uma Purple Prime despertada conta o uso da Purple Orbe. Reroll e troca de posição nunca descontam duas vezes.
- O desconto pode reduzir o preço da carta usada para baixo do valor mínimo da raridade; nenhuma moeda é descontada fora da transação de venda.

## Patrocínios — configurações definidas pelo usuário
| Patrocinador | Bônus fixos | Habilidade especial |
|---|---|---|
| Spraite | +2,5 p.p. de criação e +6 p.p. de assistência | 10% de repetir finalização defendida, +3 p.p. de precisão |
| Monstro | +1,5 ataque, +1 defesa, +2 p.p. de criação | 4% de contra-ataque, com +3,5 p.p. de criação |
| Panax | +1,5 defesa, +1,5 p.p. de defesa GK | 2% de recuperação/contra-ataque após bloqueio/defesa |
| Naik | +1 ataque, +5 p.p. precisão, +3 FIN PV, +1,5 FIN VL; GK +1,5 p.p. criação nas tentativas em que ele finaliza ou passa | 5% de repetir chute bloqueado **ou defendido** |
| Zina | +3 drible VL/PV, +4 p.p. de sucesso no drible, +2,5 p.p. criação, +2,5 p.p. precisão | 15% após drible ganho para chute imediato com +5 p.p. precisão |

Nota: Spraite mudou de +4,5 para +2,5 p.p. de criação; portanto **essa parte é um nerf** apesar do aumento de assistência de +5 para +6. Os resultados da nova simulação poderão orientar ajustes futuros.

## Instalação
Extrair arquivos do ZIP na raiz do repositório do bot, preservando caminhos `src/`, `scripts/`, `package.json`. Fazer deploy no Render.
Não requer SQL ou registro de comandos slash.

## Testes
`npm test` completo aprovado no ambiente local, inclusive teste de cobrança atômica, descontos por uso e motores de partida.
Nenhum arquivo do painel administrativo foi alterado.
