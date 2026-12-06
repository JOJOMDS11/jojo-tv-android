# 🛠️ HOTFIX — Proteção do time durante partidas

## Correções

- Durante **Amistoso**, **Desafio**, **partida da Torre** ou **partida do Torneio V2**, o time e as cartas ficam protegidos contra alterações até o resultado final.
- No Desafio e no Torneio, a proteção vale para **os dois jogadores**, não apenas quem iniciou.
- Bloqueados: vendas (`/vender`, `/multisell`), escalar/trocar cartas, rolar atributos, trocar posição, usar Orbs, alterar treinador/estilo/patrocínio, equipar/deslocar cosméticos e outros comandos mutáveis.
- **Botões antigos** de confirmação não contornam a proteção: vendas, patrocínio, bordas, Orbs e rerolls são conferidos outra vez ao clicar.
- Leilão automático de **carta** que termina durante a partida do vendedor tem a transferência adiada em 2 minutos, repetindo se necessário.
- Consultar time, cartas, rankings e JOJOSCORE continua permitido durante os jogos.
- Confrontos simultâneos com um mesmo participante são rejeitados.
- O torneio registra a escalação ao começar, mas a restrição de alteração vale durante **cada partida**, não durante toda a competição.
- No Render, a checagem usa estados persistidos de partidas (Torre, Amistoso e Torneio) e travas locais para bloquear também a janela anterior à reserva do jogo, incluindo `/desafiar`.

## Instalação

1. Use este patch **sobre o bot completo JOJOSCORE MVP V2**, mantendo as pastas.
2. Faça deploy/restart no Render.
3. **Não precisa de SQL novo**: utiliza estados e tabelas já presentes no bot.
4. Não precisa registrar comandos slash novamente.
5. Teste com dois usuários: inicie `/desafiar` e tente `/vender`, `/multisell`, `/escalar` e `/patrocinio` durante a narração; eles devem ser recusados. Depois do final devem voltar a funcionar. Faça o mesmo para Torre, Amistoso e Torneio V2.

## Limitações de validação

Os testes foram feitos localmente, com banco simulado. O patch foi projetado para **uma instância ativa do bot** no Render e consulta estados persistidos para recuperação. A proteção contra uma edição disparada exatamente no mesmo milissegundo por outro processo requereria travas transacionais compartilhadas em todas as rotas do banco (não implementadas neste hotfix). O `npm test` completo não foi executado neste ambiente por falta das dependências `pg` e `discord.js`; os testes isolados e a sintaxe do JavaScript foram verificados.
