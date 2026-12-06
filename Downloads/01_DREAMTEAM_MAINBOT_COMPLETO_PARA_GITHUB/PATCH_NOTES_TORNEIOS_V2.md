# 🏆 DREAMTEAM — TORNEIOS V2

## Novo fluxo no Discord
- Torneios por ID numérico; criação por ADM com canal definido.
- Inscrição por botão e cobrança opcional de buy-in PC (uma vez, transacional).
- Sorteio animado dos confrontos com identificadores e avisos aos participantes por DM.
- Partidas iniciadas manualmente, uma por vez, com botões restritos à administração.
- Simulação pelo mesmo motor de `/desafiar`, com treinador, estilo de jogo, patrocinador, escalações e narração em embed editado ao vivo.
- Resumo curto ao final, botão da próxima partida e atualização da classificação.

## Formatos
- Mata-mata, inclusive para números ímpares com play-in (OVR usado somente para definir quem disputa a preliminar).
- Com três times, triangular antes da final.
- Grupos + mata-mata com classificação.
- Liga com turno único ou returno, número configurável de jogos por time e descanso sem pontuar quando há quantidade ímpar.
- Mata-mata e play-in com **Gol de Ouro** usando o motor do `/desafiar`, sem pênaltis. Grupos e ligas permitem empate no tempo regulamentar.

## Supabase e proteção
- Migração PostgreSQL obrigatória antes do deploy.
- Tabelas de participantes, partidas, snapshots, logs de buy-in e prêmios.
- Resultado registrado antes do replay; retomada após reiniciar o Render, sem recalcular vencedor.
- Proteção por transação e IDs únicos contra dupla inscrição, partida simultânea e premiação em duplicidade.
- Premiações configuráveis em PC, fragmentos e Orbs.
- API do bot para o futuro painel, atrás de autenticação administrativa.

## Instalação e pendências
- Leia `TORNEIOS_V2_INSTALACAO_SUPABASE.md` e `INSTRUCOES_PARA_INTEGRAR_PAINEL_ADMIN_TORNEIOS_V2.md`.
- O SITE ADMINISTRATIVO ainda não foi alterado: a integração da interface será a etapa seguinte.
- Não há reembolso/cancelamento automático de buy-in nesta versão.
- Testes isolados de regras e de serviço com banco simulado passaram. `npm test` completo passou no ambiente local após a alteração para Gol de Ouro; sem validação no Supabase/Discord de produção.
