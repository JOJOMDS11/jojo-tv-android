# Simulador local — Patrocínios + estilos

O laboratório usa o `runMatchCore()` real do Mainbot e não precisa de Discord, `.env` nem conexão PostgreSQL. Precisa que as dependências do projeto estejam instaladas (`npm install`), especialmente `exceljs`.

## Rodar pelo VS Code / PowerShell

Na raiz que contém `package.json`:

```powershell
npm install
npm run simular:patrocinios -- --partidas 500 --seed 20261102 --ovr 80
```

Isso executa 21 duelos únicos (cada um dos 7 estilos contra os outros 6), com 500 partidas por duelo: **10.500 partidas**. Os 12 patrocinadores são distribuídos de forma determinística e balanceada pelos lados ao longo da bateria.

## Parâmetros

- `--partidas 500`: partidas por duelo (padrão 500).
- `--seed 20261102`: semente reproduzível; use outro valor para uma nova bateria.
- `--ovr 80`: OVR nominal dos elencos sintéticos GK/VL/PV (padrão 80).
- `--duracao 360`: duração da partida em segundos (padrão 360).

Exemplo de outra bateria:

```powershell
npm run simular:patrocinios -- --partidas 2000 --seed 987654 --ovr 85 --duracao 360
```

## Arquivos gerados

A pasta `relatorios/` recebe um `.xlsx` e um `.json` com timestamp e seed no nome.

O Excel inclui:

- `Resumo estilos`: win rate, gols, chutes e defesas médias por estilo;
- `Matriz estilos`: win rate direto de cada estilo contra cada rival;
- `Resumo patrocínios`: desempenho agregado dos 12 patrocinadores;
- `Confrontos`: vitórias, empates, gols e win rate por duelo;
- `Partidas`: uma linha por partida, com estilo, patrocinador, lado, placar e eventos;
- `Eventos`: ativações especiais de estilos e patrocinadores;
- `Premissas`: seed, OVR, duração, volume e limites da simulação.

## Como interpretar

- A matriz compara estilo contra estilo, não inclui “Sem estilo”.
- A simulação alterna o lado interno; a ordem A/B permanece canônica no relatório.
- Os elencos são sintéticos com dispersão individual de atributos em torno do mesmo OVR-alvo.
- O patrocinador é rotacionado, então o resumo por estilo representa uma combinação de estilos e patrocínios. Para avaliar um patrocinador isolado, compare as abas `Resumo patrocínios` e `Eventos`, e rode várias seeds.
- O laboratório não reproduz matchmaking humano, inventário completo, habilidade aleatória por jogador ou IA adaptativa real. É um teste do motor de partida sob condições controladas.

## Teste de integração do catálogo

```powershell
npm run test:patrocinio
```
