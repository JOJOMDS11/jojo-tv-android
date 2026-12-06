# 🛠️ HOTFIX — TORNEIOS V2: GOL DE OURO

- Removida a disputa de pênaltis do motor dos torneios. O arquivo antigo `src/utils/tournamentPenaltiesV2.js` foi excluído.
- Mata-mata, play-in, disputa de terceiro lugar e final: quando há empate no tempo regulamentar, o simulador continua até o **primeiro gol**, usando a mesma lógica de Gol de Ouro do `/desafiar`.
- Grupos, ligas e triangular: empate permitido, sem prorrogação.
- Embed ao vivo e resultado final passam a indicar **Gol de Ouro** quando aplicável; regras do botão também corrigidas.
- Retomada protegida: resultados eliminatórios empatados salvos pela versão antiga não são tratados como vitória por pênaltis.
- SQL **opcional**, apenas para limpar partidas eliminatórias antigas ainda não concluídas que tenham snapshot legado empatado; confira e faça backup antes.
- Testes de 100 confrontos eliminatórios e 100 jogos de grupos, além da bateria completa `npm test` local: aprovados.

Nenhum ajuste nos bônus de patrocinadores, vendas, Orbs, economia ou premiações.
