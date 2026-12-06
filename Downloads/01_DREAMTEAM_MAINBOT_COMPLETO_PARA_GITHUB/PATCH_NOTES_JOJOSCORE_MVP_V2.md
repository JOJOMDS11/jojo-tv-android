# 🛠️ JOJOSCORE — HOTFIX MVP V2

- MVP em vitórias: escolhido **somente entre as cartas do time vencedor**, pela maior nota final.
- MVP em empates de grupos ou ligas: maior nota dos dois times.
- Persistência de **um MVP oficial por partida**, sem duplicar em retomadas do Render.
- Ficha `/mostrarcarta`: nota média, partidas oficiais, quantidade de MVPs e melhor nota.
- `/meutime`, `/mostrartime` e `/jojoscore`: contagem de MVPs.
- Amistoso e Torre continuam exibindo MVP, sem entrar nas estatísticas oficiais.
- Necessária migração `supabase/migrations/20261103_jojoscore_mvp_v2.sql` ANTES do deploy.
- Sem alteração de atributos, RNG, balanceamento, prêmios, nem backfill de MVPs antigos.
