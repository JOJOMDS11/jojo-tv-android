# 🌟 DreamTeam — JOJOSCORE (novo sistema de notas)

- Notas individuais de 0 a 10 após as partidas, com nota inicial 6,0 e MVP do jogo.
- Gols, assistências, passes/conduções identificados no motor, defesas e bloqueios impactam o resultado.
- Notas aparecem ao final em Desafio, Amistoso, Torre e Torneios V2 (sem alterar o jogo).
- Desafios + Torneios V2 alimentam o histórico oficial, `/mostrarcarta`, `/meutime` e `/mostrartime`.
- `/jojoscore`: Top 5 da média oficial de GK, VL e PV, com partidas disputadas.
- Correção de integração: as partidas do Torneios V2 agora contam para estatísticas oficiais de cartas e times, sem duplicar após replay/restart.
- Gol de Ouro preservado; grupos e ligas continuam permitindo empate.
- Nenhuma alteração em patrocínios, estilos, treinadores, Orbs, drops ou preços.

**Instalação:** `JOJOSCORE_INSTALACAO_SUPABASE.md` e SQL `supabase/migrations/20261103_jojoscore_v1.sql` antes do deploy.
