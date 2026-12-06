# HOTFIX — Segurança, interações e JOJOSCORE CS (03/11/2026)

Base: `haxball-dreamteam-bot-main (9)(1).zip`. Este pacote contém **somente arquivos alterados**, para extrair na raiz do repositório do bot.

## Correções

- **API pública:** `/api` limita por `req.ip`, sem ler o primeiro `X-Forwarded-For` enviado pelo cliente. O servidor Express configura `trust proxy = 1`, pois o deployment previsto está atrás de **um proxy reverso confiável (Render)**. Atenção: não expor o serviço Node diretamente; se mudar de infraestrutura, revisar o número de proxies confiáveis e a política de encaminhamento de cabeçalhos.
- **Admin:** as tentativas inválidas usam o IP calculado pelo Express, com limpeza periódica das entradas expiradas e limite de entradas rastreadas. Uma chave administrativa válida continua exigida em todas as rotas; não expor `ADMIN_API_KEY` no navegador.
- **Token:** removida a impressão parcial de `DISCORD_TOKEN` nos logs. Caso o token já tenha sido exposto em logs acessíveis a terceiros, rotacionar no Discord Developer Portal.
- **Botões:** respostas de erro protegidas contra interações expiradas; paginação `cards_`, torneios V2 `tv2:` e botões antigos `tournament_` não geram rejeição adicional quando o Discord rejeita a resposta de erro.
- **Entrypoint:** `src/index.js` agora apenas encaminha para o ponto de entrada oficial, `src/bot.js`, sem ativar a implementação antiga com MySQL.
- **Imagens:** fallback utiliza `@napi-rs/canvas`, já instalado, eliminando o `require('canvas')` ausente; o módulo vazio `fieldImageGenerator.js` recebe um marcador de compatibilidade, sem alterar os geradores em uso.
- **Build:** `render.yaml`, `nixpacks.toml` e `build.sh` usam `npm ci`, sem `apt-get` ou `npm rebuild canvas`. Os binários de `@napi-rs/canvas` são providos pelo pacote NPM.
- **JOJOSCORE:** clean sheet verdadeiro do GK passa de +0,25 para **+1,0 na nota**, independentemente da duração do jogo. O placar final também precisa mostrar zero gol do adversário. Continua respeitando o teto de nota 10,0, sem alterar o motor de partidas nem notas históricas.

## Conferências sem alteração

- `runMatchCore` **já limitava** a duração a 1.800 segundos. Regra mantida.
- `authFailures` conta apenas **credenciais inválidas**; uma chave de API correta não é bloqueada por falhas anteriores. A individualização de IPs atrás de proxy continua essencial para não misturar usuários.

## Instalação

1. Aplicar os arquivos do ZIP sobre a **mesma base** indicada acima.
2. Confirmar que a aplicação no Render recebe tráfego apenas por seu proxy reverso confiável. Se estiver atrás de mais de um proxy confiável, revisar `trust proxy` antes do deploy.
3. Executar o build e deploy; `npm ci --include=dev` lê o `package-lock.json` já existente.
4. Validar `/api`, `/admin` com chave correta, paginação de cartas e botões de torneio usando interações reais do Discord.

**Nenhuma migração SQL e nenhum registro novo de slash command são necessários.** Notas JOJOSCORE já gravadas não são recalculadas.

## Testes locais

- `node scripts/test-security-hotfix.js` cobre IP falsificado, separação de tentativas do admin por IP, respostas de interação expiradas e verificações das configurações.
- `node scripts/test-jojoscore.js` cobre os novos pesos do GK em 3 e 6 minutos, MVP e persistência de notas oficiais.
- Foram executados ainda testes de Torre, Ascensão, Desafio, patrocínios, venda, Gol de Ouro, torneios e renovação. O teste de exportação Excel de estilos depende de `exceljs`, ausente neste ambiente; a bateria completa `npm test` não foi homologada aqui. A validação integrada Render/Discord/Supabase permanece pendente.
