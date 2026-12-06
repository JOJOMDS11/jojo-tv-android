# DreamTeam Web 1.0 — patch notes

**Origem:** `haxball-dreamteam-bot-main (4)(1).zip` fornecido pelo usuário.

## Adicionado
- Site de jogadores em `/dreamteam/` (HTML, CSS e JS leves), com layout Companion/PWA.
- Login OAuth2 Discord com state, sessão armazenada por hash no PostgreSQL e CSRF.
- Perfil, PC, escalação, Torre, Amistoso, Desafiar, convite DM e histórico Web.
- Reaproveitamento dos comandos oficiais do Mainbot, inclusive menus de Torre com ações de uso único e seleção múltipla de relíquias.
- Banco auxiliar para sessões Web, ações e convites (`dreamteam_web_*`).
- Testes de adaptador e de segurança de capacidades (`npm run test:web`).

## Alterações pontuais
- `src/bot.js`: montagem da API web, cabeçalhos básicos e suporte a DM para botões de desafios.
- `src/commands/desafiar.js`: seleção via Web aguarda o runner existente para o navegador receber os lances e placar; redução da geração de GIF/campo apenas na apresentação Web; marcação informativa de convite resolvido.
- `package.json`: novo comando de testes, sem novas dependências.
- `.env.example`: novas variáveis OAuth2, **sem segredos**.

## Garantias de escopo
- Nenhuma mudança nas fórmulas de partidas, atributos, OVR, JOJOSCORE, recompensas, chance de drops, moeda, Mercador, custos ou Ascensões.
- O navegador não envia saldo, resultado, stats ou PC a creditar.
- O histórico financeiro e as checagens de dupla partida continuam sob autoridade do Mainbot.

## Limitações / validação obrigatória
- Exige uma instância única do Mainbot e configuração de domínio HTTPS/OAuth2.
- Testes unitários locais passaram; ainda NÃO foi validado contra banco PostgreSQL/Discord reais.
- Desafios aceitos pelo Discord são narrados no Discord; o espelhamento completo para ambos os painéis web será uma melhoria posterior.
- Notificações no navegador dependem de a página estar aberta; push com site fechado não foi implementado.
- Nenhum anúncio foi ativado e nenhuma monetização foi configurada.

Ver [README_DREAMTEAM_WEB_1_0.md](README_DREAMTEAM_WEB_1_0.md) para implantação e checklist de homologação.
