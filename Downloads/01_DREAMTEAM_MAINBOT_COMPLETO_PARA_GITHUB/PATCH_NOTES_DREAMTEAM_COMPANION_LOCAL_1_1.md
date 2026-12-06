# Patch Notes — DreamTeam Web 1.1 / Companion local seguro

**Base:** DREAMTEAM_WEB_V1_MAINBOT_COMPLETO.zip, montado a partir do Mainbot haxball-dreamteam-bot-main (4)(1).zip (versão informada pelo usuário como atualizada).

- Nova bridge `GET /api/dt-bridge/v1/me` no Render, somente leitura.
- Assinatura HMAC-SHA256, nonce único antirreplay, validade 60 segundos e allowlist de IDs Discord em ambos os lados.
- Servidor local `local-web/server.js` com Node puro, sem imports do Discord bot, PostgreSQL, ou comandos de partida. OAuth2 Discord com sessão HTTP-only, cookie CSRF e validação de origem.
- Reaproveitamento da interface Web 1.0 com faixa e avisos de modo PRÉVIA. Torre, Amistoso e Desafiar funcionam como fluxos visuais locais **sem resultados oficiais** nem mutação de dados.
- Por padrão `DREAMTEAM_WEB_ALLOW_LIVE_ACTIONS=false`: desativa POSTs oficiais de partidas/desafios/ações na interface Web antiga hospedada no Render. Não altera os comandos slash do Discord.
- Nenhuma mudança em lógica do simulador, JOJOSCORE, raridades, PC, recompensas, drops, vidas, cooldowns, META ou schema SQL.

**Fora do escopo:** validar jogos oficiais sem ambiente de homologação separado, sincronizar convites reais no navegador, simulação dos resultados oficiais no browser, pagamentos ou monetização. A bridge só consulta perfil/equipe/Torre/amistoso mais recente; não concede nem remove nada.

**Instalação:** siga `local-web/README_TESTE_LOCAL.md`.
