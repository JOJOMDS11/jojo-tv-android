# DreamTeam — Simulador estilo contra estilo

O simulador usa diretamente `runMatchCore()` de `src/utils/matchSimulator.js`. Não precisa de Discord nem de PostgreSQL.

## O que ele roda

- Round-robin dos 7 estilos: **21 confrontos únicos** (`7 × 6 / 2`).
- Padrão: **500 partidas por confronto**, total de **10.500 partidas**.
- Não existe adversário neutro nem cenário **Sem estilo**.
- Alterna `team1` e `team2` para evitar viés de lado.
- Excel gerado em `relatorios/` com as abas `Resumo`, `Confrontos`, `Partidas`, `Eventos` e `Premissas`.
- A matriz na aba `Resumo` mostra o win rate do estilo da linha contra o estilo da coluna.
- A aba `Confrontos` mostra vitórias A, empates, vitórias B e win rate dos dois estilos em cada duelo.

## Como executar no VS Code (Windows)

1. Extraia o ZIP e abra a pasta `haxball-dreamteam-bot-main` no VS Code (**File > Open Folder**).
2. Abra **Terminal > New Terminal** (`Ctrl + ``).
3. Na pasta onde está o `package.json`, instale as dependências:

   ```powershell
   npm install
   ```

4. Rode a bateria padrão:

   ```powershell
   node scripts/simular-estilos.js 500
   ```

5. Abra a pasta `relatorios`. O arquivo `confrontos-estilos-....xlsx` é o Excel gerado. Abra primeiro `Resumo`, depois `Confrontos`.

## Comandos úteis

```powershell
# 500 partidas por duelo = 10.500 no total
node scripts/simular-estilos.js 500

# 2.000 partidas por duelo = 42.000 no total
node scripts/simular-estilos.js 2000

# Elencos sintéticos OVR 85
node scripts/simular-estilos.js 500 --ovr 85

# Treinador Jojo, 1,00x nos dois lados
node scripts/simular-estilos.js 500 --modo amistoso --treinador jojo

# Torre: cada estilo ocupa metade das partidas como jogador (1,10x)
# e metade como IA (1,00x); os lados team1/team2 também ficam equilibrados.
node scripts/simular-estilos.js 500 --modo torre --treinador jojo

# Trocar seed
node scripts/simular-estilos.js 500 --seed 12345

# Salvar apenas JSON, sem Excel
node scripts/simular-estilos.js 500 --json-only

# Testar a bateria
npm run test:estilos
```

Treinadores: `jojo`, `silbao`, `esquece`, `rivelindo`, `steca` ou `nenhum`.

## Como interpretar

- **Win rate A:** vitórias do estilo A / total de partidas do duelo.
- **Empate %:** empates / total de partidas.
- **Win rate B:** vitórias do estilo B / total de partidas.
- As três taxas somam 100%.
- **Pontos %:** `(3 × vitórias + empates) / (3 × partidas)`, métrica auxiliar para o desempenho agregado de cada estilo contra os outros seis.

## Limitações

Os elencos são sintéticos e espelhados. O OVR desloca os seis atributos usados pelo motor a partir de perfis posicionais de referência 75, limitado entre 1 e 99. Por padrão, não há habilidades, patrocínios, cartas reais, relíquias ou buffs temporários.

No modo `--modo torre`, cada estilo assume o papel de jogador com treinador 1,10x e de IA com treinador 1,00x em metade dos jogos, com os dois lados internos equilibrados. O simulador não reproduz curva de dificuldade dos andares, Ascensão, chefes, contratos ou relíquias. É uma comparação de estilos sob as regras do treinador, não uma previsão direta da taxa de vitória real da Torre.
