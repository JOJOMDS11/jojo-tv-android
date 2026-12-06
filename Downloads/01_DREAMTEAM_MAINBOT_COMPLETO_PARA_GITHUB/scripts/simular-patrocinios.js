'use strict';

/**
 * Laboratório local Patrocínio V2 + estilos.
 * Usa o runMatchCore real do bot, sem Discord, PostgreSQL ou .env.
 * Cada estilo enfrenta todos os outros 6; os 12 patrocinadores são rotacionados
 * de forma determinística e equilibrada entre as partidas.
 */

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { runMatchCore } = require('../src/utils/matchSimulator');
const { ESTILO_IDS, ESTILOS } = require('../src/utils/estilosJogo');
const patrocinio = require('../src/utils/patrocinioV2');

function parseArgs(argv) {
    const options = { matches: 500, seed: Date.now() >>> 0, ovr: 80, durationSeconds: 360 };
    const positional = argv.find(value => /^\d+$/.test(value));
    if (positional) options.matches = Math.max(1, Math.min(100000, Number(positional)));
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--partidas' && argv[i + 1]) options.matches = Math.max(1, Math.min(100000, Number(argv[++i])));
        else if (arg === '--seed' && argv[i + 1]) options.seed = Number(argv[++i]) >>> 0;
        else if (arg === '--ovr' && argv[i + 1]) options.ovr = Math.max(40, Math.min(99, Number(argv[++i])));
        else if (arg === '--duracao' && argv[i + 1]) options.durationSeconds = Math.max(60, Math.min(900, Number(argv[++i])));
    }
    if (!Number.isFinite(options.matches) || options.matches < 1) options.matches = 500;
    if (!Number.isFinite(options.ovr)) options.ovr = 80;
    if (!options.seed) options.seed = 1;
    return options;
}

function makeRng(seed) {
    let state = (Number(seed) >>> 0) || 1;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

function randomBetween(rng, min, max) {
    return min + (max - min) * rng();
}

function makeSyntheticTeam(label, targetOvr, rng) {
    // Atributos individuais têm dispersão por posição, mas a média nominal dos
    // três OVRs permanece no alvo para isolar estilo/patrocínio.
    const overalls = [targetOvr - 1, targetOvr, targetOvr + 1];
    const makeCard = (role, index) => {
        const center = overalls[index];
        const stat = (base, spread = 5) => Math.max(35, Math.min(99, Math.round(randomBetween(rng, base - spread, base + spread))));
        let stats;
        if (role === 'gk') {
            stats = {
                defesa: stat(center + 5, 4), posicionamento: stat(center + 3, 5),
                saidaDeBola: stat(center, 6), drible: stat(center - 5, 7),
                passe: stat(center - 1, 6), finalizacao: stat(center - 10, 8)
            };
        } else if (role === 'vl') {
            stats = {
                defesa: stat(center + 3, 6), posicionamento: stat(center, 6),
                saidaDeBola: stat(center, 6), drible: stat(center + 1, 6),
                passe: stat(center + 2, 5), finalizacao: stat(center - 1, 7)
            };
        } else {
            stats = {
                defesa: stat(center - 9, 7), posicionamento: stat(center + 2, 6),
                saidaDeBola: stat(center - 7, 7), drible: stat(center + 3, 6),
                passe: stat(center, 6), finalizacao: stat(center + 5, 5)
            };
        }
        return {
            id: `${label}-${role}`,
            player_name: `${label.toUpperCase()} ${role.toUpperCase()}`,
            avatar: role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽',
            overall_rating: center,
            rarity: center >= 90 ? 'Prime' : center >= 82 ? 'GOAT' : center >= 74 ? 'Médio' : 'Bagre',
            role,
            position: role.toUpperCase(),
            ...stats,
            pos: stats.posicionamento,
            sai: stats.saidaDeBola,
            def: stats.defesa,
            stats: {
                posicionamento: stats.posicionamento,
                saidaDeBola: stats.saidaDeBola,
                defesa: stats.defesa,
                drible: stats.drible,
                passe: stats.passe,
                finalizacao: stats.finalizacao
            }
        };
    };
    return { gk: makeCard('gk', 0), vl: makeCard('vl', 1), pv: makeCard('pv', 2) };
}

function styleLabel(code) {
    const item = ESTILOS[code];
    return item ? `${item.emoji} ${item.nome}` : code;
}

function sponsorLabel(code) {
    const item = patrocinio.getSponsor(code);
    return item ? item.name : code;
}

function getShotCounts(events, side) {
    const rows = events.filter(event => event.team === side);
    const shots = rows.filter(event => ['shot', 'miss', 'blocked', 'goal', 'own_goal'].includes(event.type)).length;
    const saves = events.filter(event => event.type === 'shot' && event.team !== side).length;
    const goals = rows.filter(event => event.type === 'goal' || event.type === 'own_goal').length;
    return { shots, saves, goals };
}

function addCount(map, key, field, amount = 1) {
    if (!map.has(key)) map.set(key, {});
    const row = map.get(key);
    row[field] = (row[field] || 0) + amount;
}

function styleSummaryTemplate(code) {
    return {
        code, style: styleLabel(code), matches: 0, wins: 0, draws: 0, losses: 0,
        winRate: 0, goalsFor: 0, goalsAgainst: 0, shotsFor: 0, shotsAgainst: 0, saves: 0
    };
}

async function addSheet(workbook, name, headers, rows, options = {}) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = headers.map(header => ({ header: header.title, key: header.key, width: header.width || 18 }));
    rows.forEach(row => sheet.addRow(row));
    sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(headers.length).letter}1` };
    sheet.getRow(1).height = 28;
    sheet.getRow(1).eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: options.headerColor || 'FF39246B' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        row.eachCell(cell => {
            cell.alignment = { vertical: 'middle', wrapText: true };
            if (rowNumber % 2 === 0) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F0FA' } };
        });
    });
    return sheet;
}

async function run() {
    const options = parseArgs(process.argv.slice(2));
    const rng = makeRng(options.seed);
    const styles = [...ESTILO_IDS];
    const sponsors = patrocinio.SPONSORS.map(item => item.code);
    const pairings = [];
    for (let i = 0; i < styles.length; i++) {
        for (let j = i + 1; j < styles.length; j++) pairings.push([styles[i], styles[j]]);
    }

    const styleSummary = new Map(styles.map(code => [code, styleSummaryTemplate(code)]));
    const sponsorSummary = new Map(sponsors.map(code => [code, {
        code, sponsor: sponsorLabel(code), matches: 0, wins: 0, draws: 0, losses: 0,
        winRate: 0, goalsFor: 0, goalsAgainst: 0, stylesUsed: new Set()
    }]));
    const matchupSummary = [];
    const sponsorEvents = new Map();
    const styleEvents = new Map();
    const matchRows = [];
    const totalMatches = pairings.length * options.matches;
    let completed = 0;

    console.log(`\n🏢 DREAMTEAM · SIMULADOR PATROCÍNIO + ESTILOS`);
    console.log(`Seed: ${options.seed} | OVR-alvo: ${options.ovr} | Jogos por duelo: ${options.matches}`);
    console.log(`Confrontos: ${pairings.length} | Partidas totais: ${totalMatches}\n`);

    for (let pairIndex = 0; pairIndex < pairings.length; pairIndex++) {
        const [styleA, styleB] = pairings[pairIndex];
        const duel = {
            styleA, styleB, labelA: styleLabel(styleA), labelB: styleLabel(styleB),
            matches: options.matches, winsA: 0, draws: 0, winsB: 0,
            winRateA: 0, winRateB: 0, goalsA: 0, goalsB: 0
        };

        for (let gameIndex = 0; gameIndex < options.matches; gameIndex++) {
            completed++;
            const localSeed = (options.seed + pairIndex * 1000003 + gameIndex * 7919) >>> 0;
            const gameRng = makeRng(localSeed || completed);
            const sideAIsTeam1 = gameIndex % 2 === 0;
            const sponsorA = sponsors[(gameIndex + pairIndex * 7) % sponsors.length];
            const sponsorB = sponsors[(gameIndex * 5 + pairIndex * 3 + 4) % sponsors.length];
            const labelA = `A${pairIndex}-${gameIndex}`;
            const labelB = `B${pairIndex}-${gameIndex}`;
            const cardsA = makeSyntheticTeam(labelA, options.ovr, gameRng);
            const cardsB = makeSyntheticTeam(labelB, options.ovr, gameRng);
            patrocinio.applySponsorToCards(cardsA, sponsorA);
            patrocinio.applySponsorToCards(cardsB, sponsorB);

            const team1Cards = sideAIsTeam1 ? cardsA : cardsB;
            const team2Cards = sideAIsTeam1 ? cardsB : cardsA;
            const team1Style = sideAIsTeam1 ? styleA : styleB;
            const team2Style = sideAIsTeam1 ? styleB : styleA;
            const team1Sponsor = sideAIsTeam1 ? sponsorA : sponsorB;
            const team2Sponsor = sideAIsTeam1 ? sponsorB : sponsorA;
            const result = runMatchCore(
                team1Cards, team2Cards,
                sideAIsTeam1 ? 'Estilo A' : 'Estilo B',
                sideAIsTeam1 ? 'Estilo B' : 'Estilo A',
                {
                    durationSeconds: options.durationSeconds,
                    team1Style, team2Style, team1Sponsor, team2Sponsor,
                    rng: gameRng
                }
            );

            const score1 = Number(result.score.team1) || 0;
            const score2 = Number(result.score.team2) || 0;
            const scoreA = sideAIsTeam1 ? score1 : score2;
            const scoreB = sideAIsTeam1 ? score2 : score1;
            const winnerSide = scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : 'draw';
            if (winnerSide === 'A') duel.winsA++;
            else if (winnerSide === 'B') duel.winsB++;
            else duel.draws++;
            duel.goalsA += scoreA;
            duel.goalsB += scoreB;

            const actualSideForStyleA = sideAIsTeam1 ? 'team1' : 'team2';
            const actualSideForStyleB = sideAIsTeam1 ? 'team2' : 'team1';
            const aShots = getShotCounts(result.events, actualSideForStyleA);
            const bShots = getShotCounts(result.events, actualSideForStyleB);

            for (const [styleCode, sponsorCode, goalsFor, goalsAgainst, shotsFor, shotsAgainst, saves, won] of [
                [styleA, sponsorA, scoreA, scoreB, aShots.shots, bShots.shots, aShots.saves, winnerSide === 'A'],
                [styleB, sponsorB, scoreB, scoreA, bShots.shots, aShots.shots, bShots.saves, winnerSide === 'B']
            ]) {
                const styleRow = styleSummary.get(styleCode);
                styleRow.matches++;
                styleRow.goalsFor += goalsFor;
                styleRow.goalsAgainst += goalsAgainst;
                styleRow.shotsFor += shotsFor;
                styleRow.shotsAgainst += shotsAgainst;
                styleRow.saves += saves;
                if (won) styleRow.wins++;
                else if (winnerSide === 'draw') styleRow.draws++;
                else styleRow.losses++;

                const sponsorRow = sponsorSummary.get(sponsorCode);
                sponsorRow.matches++;
                sponsorRow.goalsFor += goalsFor;
                sponsorRow.goalsAgainst += goalsAgainst;
                sponsorRow.stylesUsed.add(styleCode);
                if (won) sponsorRow.wins++;
                else if (winnerSide === 'draw') sponsorRow.draws++;
                else sponsorRow.losses++;
            }

            const allEventCodes = [];
            for (const event of result.events) {
                const actualStyle = event.team === actualSideForStyleA ? styleA : styleB;
                const actualSponsor = event.team === actualSideForStyleA ? sponsorA : sponsorB;
                if (event.type === 'sponsor_event' && event.sponsorEvent) {
                    addCount(sponsorEvents, actualSponsor, event.sponsorEvent);
                    allEventCodes.push(`patrocínio:${event.sponsorEvent}`);
                }
                if (event.type === 'style_event' && event.styleEvent) {
                    addCount(styleEvents, actualStyle, event.styleEvent);
                    allEventCodes.push(`estilo:${event.styleEvent}`);
                }
            }

            matchRows.push({
                duel: `${styleLabel(styleA)} × ${styleLabel(styleB)}`,
                styleA: styleLabel(styleA), sponsorA: sponsorLabel(sponsorA),
                styleB: styleLabel(styleB), sponsorB: sponsorLabel(sponsorB),
                firstTeamStyle: sideAIsTeam1 ? styleLabel(styleA) : styleLabel(styleB),
                scoreA, scoreB,
                result: winnerSide === 'A' ? 'Vitória estilo A' : winnerSide === 'B' ? 'Vitória estilo B' : 'Empate',
                shotsA: aShots.shots, shotsB: bShots.shots,
                savesA: aShots.saves, savesB: bShots.saves,
                sponsorEvents: allEventCodes.join(' · '), seed: localSeed
            });
        }
        duel.winRateA = options.matches ? duel.winsA / options.matches : 0;
        duel.winRateB = options.matches ? duel.winsB / options.matches : 0;
        matchupSummary.push(duel);
        console.log(`${String(pairIndex + 1).padStart(2, '0')}/21 ${duel.labelA} × ${duel.labelB}: ${(duel.winRateA * 100).toFixed(1)}% × ${(duel.winRateB * 100).toFixed(1)}%`);
    }

    for (const row of styleSummary.values()) row.winRate = row.matches ? row.wins / row.matches : 0;
    for (const row of sponsorSummary.values()) {
        row.winRate = row.matches ? row.wins / row.matches : 0;
        row.stylesUsed = [...row.stylesUsed].map(styleLabel).join(', ');
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'DreamTeam · Laboratório local';
    workbook.subject = 'Equilíbrio de estilos e Patrocínio V2';
    workbook.title = 'Simulador Patrocínio V2 + Estilos';
    workbook.created = new Date();

    const summaryRows = [...styleSummary.values()].sort((a, b) => b.winRate - a.winRate).map(row => ({
        estilo: row.style, partidas: row.matches, vitorias: row.wins, empates: row.draws, derrotas: row.losses,
        winRate: row.winRate, golsPro: row.goalsFor, golsContra: row.goalsAgainst,
        saldo: row.goalsFor - row.goalsAgainst,
        chutesMedios: row.shotsFor / Math.max(1, row.matches), chutesSofridosMedios: row.shotsAgainst / Math.max(1, row.matches), defesasMedias: row.saves / Math.max(1, row.matches)
    }));
    const summarySheet = await addSheet(workbook, 'Resumo estilos', [
        { title: 'Estilo', key: 'estilo', width: 26 }, { title: 'Partidas', key: 'partidas' },
        { title: 'Vitórias', key: 'vitorias' }, { title: 'Empates', key: 'empates' }, { title: 'Derrotas', key: 'derrotas' },
        { title: 'Win rate', key: 'winRate' }, { title: 'Gols pró', key: 'golsPro' },
        { title: 'Gols contra', key: 'golsContra' }, { title: 'Saldo', key: 'saldo' }, { title: 'Chutes médios', key: 'chutesMedios' },
        { title: 'Chutes sofridos médios', key: 'chutesSofridosMedios' }, { title: 'Defesas médias', key: 'defesasMedias' }
    ], summaryRows);
    summarySheet.getColumn('winRate').numFmt = '0.00%';

    const duelMatrix = styles.map(styleCode => {
        const row = { estilo: styleLabel(styleCode) };
        for (const rival of styles) {
            if (rival === styleCode) row[rival] = '—';
            else {
                const direct = matchupSummary.find(item => item.styleA === styleCode && item.styleB === rival);
                const reverse = matchupSummary.find(item => item.styleA === rival && item.styleB === styleCode);
                row[rival] = direct ? direct.winRateA : reverse ? reverse.winRateB : 0;
            }
        }
        return row;
    });
    const matrixHeaders = [{ title: 'Estilo ↓ / Rival →', key: 'estilo', width: 26 }, ...styles.map(code => ({ title: styleLabel(code), key: code, width: 19 }))];
    const matrixSheet = await addSheet(workbook, 'Matriz estilos', matrixHeaders, duelMatrix, { headerColor: 'FF1D4ED8' });
    for (let c = 2; c <= matrixHeaders.length; c++) {
        matrixSheet.getColumn(c).numFmt = '0.0%';
        for (let r = 2; r <= matrixSheet.rowCount; r++) {
            const cell = matrixSheet.getCell(r, c);
            if (typeof cell.value !== 'number') continue;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cell.value >= 0.53 ? 'FFD1FAE5' : cell.value <= 0.47 ? 'FFFEE2E2' : 'FFFEF3C7' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }
    }

    const sponsorRows = [...sponsorSummary.values()].sort((a, b) => b.winRate - a.winRate).map(row => ({
        patrocinador: row.sponsor, partidas: row.matches, vitorias: row.wins, empates: row.draws,
        derrotas: row.losses, winRate: row.winRate, golsPro: row.goalsFor, golsContra: row.goalsAgainst,
        estilos: row.stylesUsed
    }));
    const sponsorSheet = await addSheet(workbook, 'Resumo patrocínios', [
        { title: 'Patrocinador', key: 'patrocinador', width: 24 }, { title: 'Partidas', key: 'partidas' },
        { title: 'Vitórias', key: 'vitorias' }, { title: 'Empates', key: 'empates' },
        { title: 'Derrotas', key: 'derrotas' }, { title: 'Win rate', key: 'winRate' },
        { title: 'Gols pró', key: 'golsPro' }, { title: 'Gols contra', key: 'golsContra' },
        { title: 'Estilos utilizados', key: 'estilos', width: 60 }
    ], sponsorRows, { headerColor: 'FF6B21A8' });
    sponsorSheet.getColumn('winRate').numFmt = '0.00%';

    const duelRows = matchupSummary.map(row => ({
        estiloA: row.labelA, estiloB: row.labelB, partidas: row.matches,
        vitoriasA: row.winsA, empates: row.draws, vitoriasB: row.winsB,
        winRateA: row.winRateA, winRateB: row.winRateB,
        golsA: row.goalsA, golsB: row.goalsB
    }));
    const duelSheet = await addSheet(workbook, 'Confrontos', [
        { title: 'Estilo A', key: 'estiloA', width: 24 }, { title: 'Estilo B', key: 'estiloB', width: 24 },
        { title: 'Partidas', key: 'partidas' }, { title: 'Vitórias A', key: 'vitoriasA' },
        { title: 'Empates', key: 'empates' }, { title: 'Vitórias B', key: 'vitoriasB' },
        { title: 'Win rate A', key: 'winRateA' }, { title: 'Win rate B', key: 'winRateB' },
        { title: 'Gols A', key: 'golsA' }, { title: 'Gols B', key: 'golsB' }
    ], duelRows, { headerColor: 'FF0F766E' });
    duelSheet.getColumn('winRateA').numFmt = '0.00%';
    duelSheet.getColumn('winRateB').numFmt = '0.00%';

    const matchSheet = await addSheet(workbook, 'Partidas', [
        { title: 'Confronto', key: 'duel', width: 32 }, { title: 'Estilo A', key: 'styleA', width: 22 },
        { title: 'Patrocínio A', key: 'sponsorA', width: 22 }, { title: 'Estilo B', key: 'styleB', width: 22 },
        { title: 'Patrocínio B', key: 'sponsorB', width: 22 }, { title: 'Estilo no lado 1', key: 'firstTeamStyle', width: 22 },
        { title: 'Gols A', key: 'scoreA' }, { title: 'Gols B', key: 'scoreB' },
        { title: 'Resultado', key: 'result', width: 20 }, { title: 'Chutes A', key: 'shotsA' },
        { title: 'Chutes B', key: 'shotsB' }, { title: 'Defesas A', key: 'savesA' },
        { title: 'Defesas B', key: 'savesB' }, { title: 'Eventos especiais', key: 'sponsorEvents', width: 60 },
        { title: 'Seed', key: 'seed', width: 14 }
    ], matchRows);
    matchSheet.autoFilter = { from: 'A1', to: 'O1' };

    const eventRows = [];
    for (const [code, counts] of sponsorEvents) {
        for (const [event, count] of Object.entries(counts)) eventRows.push({ categoria: 'Patrocínio', elemento: sponsorLabel(code), evento: event, ativacoes: count });
    }
    for (const [code, counts] of styleEvents) {
        for (const [event, count] of Object.entries(counts)) eventRows.push({ categoria: 'Estilo', elemento: styleLabel(code), evento: event, ativacoes: count });
    }
    await addSheet(workbook, 'Eventos', [
        { title: 'Categoria', key: 'categoria' }, { title: 'Patrocinador/estilo', key: 'elemento', width: 26 },
        { title: 'Evento', key: 'evento', width: 34 }, { title: 'Ativações', key: 'ativacoes' }
    ], eventRows, { headerColor: 'FF9A3412' });

    const assumptions = [
        ['Modo', '/desafiar simulado localmente (motor runMatchCore)'],
        ['Partidas por confronto', options.matches],
        ['Confrontos únicos entre estilos', pairings.length],
        ['Total de partidas', totalMatches],
        ['OVR nominal', options.ovr],
        ['Duração regulamentar', `${options.durationSeconds}s`],
        ['Seed', options.seed],
        ['Elencos', 'GK, VL e PV sintéticos, com dispersão individual de atributos e OVR equivalente'],
        ['Patrocínios', 'Os 12 são rotacionados de maneira balanceada; cada lado recebe efeitos do catálogo real'],
        ['IA', 'Não há IA nem banco de dados neste laboratório; cada lado é um time de teste'],
        ['Importante', 'A planilha mede efeitos combinados; para comparar um patrocinador isolado, rode várias seeds e compare também os estilos utilizados.']
    ];
    await addSheet(workbook, 'Premissas', [
        { title: 'Item', key: 'item', width: 28 }, { title: 'Descrição', key: 'description', width: 100 }
    ], assumptions.map(([item, description]) => ({ item, description })), { headerColor: 'FF475569' });

    const reportDir = path.join(process.cwd(), 'relatorios');
    fs.mkdirSync(reportDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseName = `patrocinio-estilos-${stamp}-seed${options.seed}`;
    const xlsxPath = path.join(reportDir, `${baseName}.xlsx`);
    const jsonPath = path.join(reportDir, `${baseName}.json`);
    await workbook.xlsx.writeFile(xlsxPath);
    fs.writeFileSync(jsonPath, JSON.stringify({ options, styleSummary: [...styleSummary.values()], sponsorSummary: sponsorRows, matchups: matchupSummary, matches: matchRows, sponsorEvents: Object.fromEntries(sponsorEvents), styleEvents: Object.fromEntries(styleEvents) }, null, 2));

    console.log(`\n✅ ${completed.toLocaleString('pt-BR')} partidas concluídas.`);
    console.log(`📊 Excel: ${xlsxPath}`);
    console.log(`🧾 JSON:  ${jsonPath}`);
}

run().catch(error => {
    console.error('❌ Falha ao executar o simulador Patrocínio V2:', error);
    process.exitCode = 1;
});
