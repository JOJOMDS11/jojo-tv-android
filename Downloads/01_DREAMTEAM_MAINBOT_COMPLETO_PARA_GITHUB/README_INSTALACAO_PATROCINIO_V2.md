# Instalação — DreamTeam Mainbot + Patrocínio V2

## Antes de começar

1. Faça backup do projeto e do banco Supabase.
2. Use esta versão do Mainbot (`jojodsvideos`) que já contém os sete estilos atualizados.
3. Não substitua seu `.env` por `.env.example`; mantenha suas credenciais atuais fora do ZIP.
4. Não execute o SQL no projeto administrativo (`jojohax.contato`/`padrejojos`) se ele estiver apontando para outro banco. A migração pertence ao banco usado pelo Mainbot.

## 1. Aplicar a migração Supabase

No Supabase correto:

1. Abra **SQL Editor**.
2. Cole o conteúdo de `supabase/migrations/20261102_patrocinio_v2.sql`.
3. Execute uma vez.
4. Confira as consultas de validação no final do arquivo.

A migração é aditiva: preserva IDs e nomes antigos de `patrocinios`, o vínculo `teams.patrocinio_id` e cria `patrocinio_contratos`. Não apague nem recrie a tabela antiga.

O `match_log` já deve estar instalado pelo setup existente do DTAdmin (`api/_matchlog.js`), pois o Mainbot registra métricas de patrocínio dentro de `meta.sponsorMetrics`.

## 2. Substituir o projeto

1. Extraia `dreamteam-mainbot-patrocinio-v2.zip`.
2. Preserve seu `.env` atual e arquivos de credenciais locais.
3. Copie os arquivos do projeto atualizado para a pasta de deploy.
4. Instale dependências com `npm install`.
5. Não copie `node_modules` de outra máquina.

## 3. Testes antes do deploy

Na raiz — a pasta onde existe `package.json`:

```powershell
npm test
npm run test:estilos
```

`npm test` executa configuração/Ascensão da Torre, habilidades, simetria do `/desafiar` e testes do Patrocínio V2. `npm run test:estilos` também roda a bateria de confrontos e exporta a planilha; requer que `npm install` tenha instalado `exceljs`.

Para simular patrocinadores + estilos e gerar Excel/JSON:

```powershell
npm run simular:patrocinios -- --partidas 500 --seed 20261102 --ovr 80
```

Os relatórios são gravados em `relatorios/`.

## 4. Verificação manual no Discord

- `/patrocinio`: aparecem três opções com duas linhas fixas + descrição da habilidade; odds internas não aparecem.
- Assinar: cria contrato de 10 `/desafiar` com recompensa fixa entre 850 e 1.200 PC.
- `/desafiar`: ambos os jogadores usam seus patrocinadores; bônus de PC e progresso do contrato somente para jogadores humanos.
- `/amistoso`: jogador e IA usam patrocinadores; a IA não recebe PC; somente as 10 partidas remuneradas por janela móvel de 60 minutos recebem +5% PC-base e avançam missão.
- `/torre`: jogador e IA usam patrocinadores próprios; apenas o jogador recebe bônus PC; treinador do jogador 1,10× e treinador da IA 1,00×. A IA é construída a partir dos atributos-base e não herda treinador, estilo, buffs ou relíquias do jogador.
- Contrato concluído: paga recompensa uma vez após o décimo desafio.
- Rescisão: cobra 60% da recompensa prometida e remove o efeito ativo.

## 5. Torre e economia

O patch também atualiza:

- contagem informativa de chutes e defesas durante a partida da Torre;
- PC bruto da Torre em +2,5%;
- base dos andares comuns em +5%;
- andar 40 com base de 4.000 PC e jackpot x2–x6, preservando 10% de chance;
- fragmento em vitória comum: chance de 25% para +1;
- relíquia direta comum: 5%;
- Suprema na Ascensão 2: 35% para a primeira; depois 5% no início da ascensão, escalando até 10% no andar 50;
- Kit Médico: tenta após cada combate, falha não consome carga, cura bem-sucedida consome a janela e recarrega às 00h e 18h de Brasília.

## 6. O que não está incluído nesta entrega

Conquistas específicas de Torre/Amistoso, nova conquista de chutes no alvo, reformulação da conquista de clean sheets e três níveis de Magnata ficam documentadas como próxima etapa; não foram alteradas nesta atualização.

## Observação

Os testes locais não substituem um teste conectado ao Discord e ao Supabase de produção. Depois do deploy, monitore logs de `/patrocinio`, liquidação de PC, `match_log` e progressão do contrato.
