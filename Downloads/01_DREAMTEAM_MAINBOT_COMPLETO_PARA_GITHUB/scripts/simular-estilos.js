#!/usr/bin/env node
'use strict';

/** Simulador round-robin: os 7 estilos se enfrentam entre si (21 duelos). */
const fs = require('fs');
const path = require('path');
const { runMatchCore } = require('../src/utils/matchSimulator');
const { ESTILOS, ESTILO_IDS } = require('../src/utils/estilosJogo');
const { COACH_MULTIPLIERS } = require('../src/utils/coachMultipliers');

const EVENT_LABELS = {
    jogada_combinada: 'Jogada combinada', tabela_rapida: 'Tabela rápida',
    controle_posse: 'Tiki-Taka: controle de posse', roubo_reacao: 'Tiki-Taka: roubo em desvantagem',
    segunda_oportunidade: 'Segunda oportunidade', pressao_controle: 'Gegenpressing: recuperação e controle',
    pressao_aceleracao: 'Gegenpressing: recuperação e aceleração', contra_ataque: 'Contra-ataque',
    bote_perdido: 'Gegenpressing: bote perdido', compactacao: 'Catenaccio: compactação',
    roubo_bola: 'Roubo de bola', passe_vertical: 'Passe direto ao PV'
};

function parseArgs(argv) {
    const args = { matches: 500, ovr: 75, mode: 'desafiar', coach: 'nenhum', seed: 20261102, jsonOnly: false };
    const positional = argv.find(a => /^\d+$/.test(a));
    if (positional) args.matches = Math.max(1, Math.min(100000, Number(positional)));
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--ovr' && argv[i + 1]) args.ovr = Number(argv[++i]);
        else if (arg === '--modo' && argv[i + 1]) args.mode = String(argv[++i]).toLowerCase();
        else if (arg === '--treinador' && argv[i + 1]) args.coach = String(argv[++i]).toLowerCase();
        else if (arg === '--seed' && argv[i + 1]) args.seed = Number(argv[++i]);
        else if (arg === '--json-only') args.jsonOnly = true;
        else if (arg === '--partidas' && argv[i + 1]) args.matches = Math.max(1, Math.min(100000, Number(argv[++i])));
    }
    if (!Number.isFinite(args.ovr)) args.ovr = 75;
    args.ovr = Math.max(1, Math.min(99, Math.round(args.ovr)));
    if (!['desafiar', 'amistoso', 'torre'].includes(args.mode)) throw new Error('Modo inválido: use desafiar, amistoso ou torre.');
    if (!Number.isFinite(args.seed)) args.seed = 20261102;
    return args;
}

function mulberry32(seed) {
    let a = Number(seed) >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ROLE_STATS = {
    gk: { posicionamento: 78, saidaDeBola: 79, defesa: 82, drible: 65, passe: 70, finalizacao: 42 },
    vl: { posicionamento: 76, saidaDeBola: 66, defesa: 80, drible: 75, passe: 76, finalizacao: 67 },
    pv: { posicionamento: 77, saidaDeBola: 55, defesa: 58, drible: 79, passe: 72, finalizacao: 83 }
};
function makeCard(role, ovr, label) {
    const delta = Number(ovr) - 75;
    const stats = Object.fromEntries(Object.entries(ROLE_STATS[role]).map(([k, v]) => [k, Math.max(1, Math.min(99, v + delta))]));
    return { id: `${label}-${role}`, player_name: `${label} ${role.toUpperCase()}`, avatar: role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽',
        overall_rating: ovr, rarity: 'Médio', role, ...stats, pos: stats.posicionamento, sai: stats.saidaDeBola,
        def: stats.defesa, stats: { ...stats }, baseStats: { ...stats }, habilidade_equipada: null };
}
function makeTeam(ovr, label) { return { gk: makeCard('gk', ovr, label), vl: makeCard('vl', ovr, label), pv: makeCard('pv', ovr, label) }; }
function getCoachConfig(id) {
    if (!id || ['nenhum', 'none'].includes(id)) return null;
    const { TREINADORES } = require('../src/commands/treinador');
    if (!TREINADORES[id]) throw new Error(`Treinador "${id}" não encontrado. Opções: ${Object.keys(TREINADORES).join(', ')}`);
    return TREINADORES[id];
}
function applyCoach(team, coach, scale) {
    if (!coach) return;
    for (const card of Object.values(team)) {
        for (const [stat, bonus] of Object.entries(coach.buffs || {})) card[stat] = Math.min(99, Number(card[stat] || 0) + Number(bonus || 0) * scale);
        card.pos = card.posicionamento; card.sai = card.saidaDeBola; card.def = card.defesa;
        card.stats = { posicionamento: card.posicionamento, saidaDeBola: card.saidaDeBola, defesa: card.defesa,
            drible: card.drible, passe: card.passe, finalizacao: card.finalizacao };
    }
}
function countShots(events, side) { return events.filter(e => e.team === side && ['goal', 'shot', 'miss', 'blocked'].includes(e.type)).length; }
function countOnTarget(events, side) { return events.filter(e => e.team === side && ['goal', 'shot'].includes(e.type)).length; }
function countStyleEvents(events, side) {
    const out = {};
    for (const e of events) if (e.type === 'style_event' && e.team === side && e.styleEvent) out[e.styleEvent] = (out[e.styleEvent] || 0) + 1;
    return out;
}
function createAcc(id, name) { return { id, name, matches: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, shotsFor: 0, shotsAgainst: 0, onTargetFor: 0, onTargetAgainst: 0, duration: 0, events: {} }; }
function addAcc(acc, gf, ga, sf, sa, otf, ota, duration, events) {
    acc.matches++; acc.goalsFor += gf; acc.goalsAgainst += ga; acc.shotsFor += sf; acc.shotsAgainst += sa;
    acc.onTargetFor += otf; acc.onTargetAgainst += ota; acc.duration += duration;
    for (const [k, v] of Object.entries(events)) acc.events[k] = (acc.events[k] || 0) + v;
}
function finishAcc(a) {
    const n = a.matches || 1;
    return { ...a, winRate: a.wins / n, drawRate: a.draws / n, lossRate: a.losses / n,
        pointsRate: (3 * a.wins + a.draws) / (3 * n), avgGoalsFor: a.goalsFor / n, avgGoalsAgainst: a.goalsAgainst / n,
        avgGoalDiff: (a.goalsFor - a.goalsAgainst) / n, avgShotsFor: a.shotsFor / n, avgShotsAgainst: a.shotsAgainst / n,
        avgOnTargetFor: a.onTargetFor / n, avgDurationSeconds: a.duration / n,
        activationsPerMatch: Object.values(a.events).reduce((s, v) => s + v, 0) / n };
}

// No modo Torre, cada estilo ocupa jogador/IA e team1/team2 o mesmo número de vezes.
function getPairAssignment(index, mode) {
    if (mode !== 'torre') {
        const aSide = index % 2 === 0 ? 'team1' : 'team2';
        return { styleASide: aSide, styleBSide: aSide === 'team1' ? 'team2' : 'team1', playerStyle: null, playerSide: null };
    }
    const cycle = [
        { styleASide: 'team1', playerStyle: 'A', playerSide: 'team1' },
        { styleASide: 'team2', playerStyle: 'B', playerSide: 'team1' },
        { styleASide: 'team2', playerStyle: 'A', playerSide: 'team2' },
        { styleASide: 'team1', playerStyle: 'B', playerSide: 'team2' }
    ];
    const a = cycle[index % 4];
    return { ...a, styleBSide: a.styleASide === 'team1' ? 'team2' : 'team1' };
}

function simulate(args) {
    const coach = getCoachConfig(args.coach);
    const styles = ESTILO_IDS.map(id => ({ id, name: `${ESTILOS[id].emoji} ${ESTILOS[id].nome}` }));
    const accs = Object.fromEntries(styles.map(s => [s.id, createAcc(s.id, s.name)]));
    const pairings = [], matches = [], eventRows = [], byPair = new Map();
    for (let ai = 0; ai < styles.length; ai++) for (let bi = ai + 1; bi < styles.length; bi++) {
        const A = styles[ai], B = styles[bi], key = `${A.id}|${B.id}`;
        const pair = { styleA: A.id, styleAName: A.name, styleB: B.id, styleBName: B.name, matches: 0, winsA: 0, draws: 0, winsB: 0,
            goalsA: 0, goalsB: 0, shotsA: 0, shotsB: 0, onTargetA: 0, onTargetB: 0, eventsA: {}, eventsB: {} };
        const accA = createAcc(A.id, A.name), accB = createAcc(B.id, B.name);
        for (let game = 0; game < args.matches; game++) {
            const map = getPairAssignment(game, args.mode);
            const teamA = makeTeam(args.ovr, `A-${A.id}`), teamB = makeTeam(args.ovr, `B-${B.id}`);
            const team1 = map.styleASide === 'team1' ? teamA : teamB;
            const team2 = map.styleASide === 'team1' ? teamB : teamA;
            const style1 = map.styleASide === 'team1' ? A.id : B.id;
            const style2 = map.styleASide === 'team1' ? B.id : A.id;
            if (args.mode === 'torre') {
                applyCoach(teamA, coach, map.playerStyle === 'A' ? COACH_MULTIPLIERS.torrePlayer : COACH_MULTIPLIERS.torreAI);
                applyCoach(teamB, coach, map.playerStyle === 'B' ? COACH_MULTIPLIERS.torrePlayer : COACH_MULTIPLIERS.torreAI);
            } else {
                const scale = COACH_MULTIPLIERS[args.mode] ?? 1;
                applyCoach(teamA, coach, scale); applyCoach(teamB, coach, scale);
            }
            const seed = (args.seed + (ai * styles.length + bi) * 1000003 + game * 7919) >>> 0;
            const result = runMatchCore(team1, team2,
                style1 === A.id ? A.name : B.name, style2 === B.id ? B.name : A.name,
                { durationSeconds: 360, team1Style: style1, team2Style: style2, rng: mulberry32(seed) });
            const sideA = map.styleASide, sideB = map.styleBSide, ev = result.events || [];
            const ga = Number(result.score[sideA]) || 0, gb = Number(result.score[sideB]) || 0;
            const eventA = countStyleEvents(ev, sideA), eventB = countStyleEvents(ev, sideB);
            const sa = countShots(ev, sideA), sb = countShots(ev, sideB), ota = countOnTarget(ev, sideA), otb = countOnTarget(ev, sideB);
            const duration = ev.reduce((m, e) => Math.max(m, Number(e.time) || 0), 360);
            const outcome = ga > gb ? 'VITÓRIA A' : ga < gb ? 'VITÓRIA B' : 'EMPATE';
            pair.matches++; pair.goalsA += ga; pair.goalsB += gb; pair.shotsA += sa; pair.shotsB += sb; pair.onTargetA += ota; pair.onTargetB += otb;
            if (outcome === 'VITÓRIA A') { pair.winsA++; accA.wins++; accB.losses++; accs[A.id].wins++; accs[B.id].losses++; }
            else if (outcome === 'VITÓRIA B') { pair.winsB++; accB.wins++; accA.losses++; accs[B.id].wins++; accs[A.id].losses++; }
            else { pair.draws++; accA.draws++; accB.draws++; accs[A.id].draws++; accs[B.id].draws++; }
            addAcc(accA, ga, gb, sa, sb, ota, otb, duration, eventA); addAcc(accB, gb, ga, sb, sa, otb, ota, duration, eventB);
            addAcc(accs[A.id], ga, gb, sa, sb, ota, otb, duration, eventA); addAcc(accs[B.id], gb, ga, sb, sa, otb, ota, duration, eventB);
            for (const [k,v] of Object.entries(eventA)) pair.eventsA[k] = (pair.eventsA[k] || 0) + v;
            for (const [k,v] of Object.entries(eventB)) pair.eventsB[k] = (pair.eventsB[k] || 0) + v;
            matches.push({ confronto: `${A.name} × ${B.name}`, partidaNoConfronto: game + 1, estiloA: A.name, estiloB: B.name,
                ladoEstiloA: sideA, ladoEstiloB: sideB, estiloJogadorNaTorre: map.playerStyle || '', golsA: ga, golsB: gb,
                resultado: outcome, diferencaGolsA: ga - gb, finalizacoesA: sa, finalizacoesB: sb, noAlvoA: ota, noAlvoB: otb,
                ativacoesA: Object.values(eventA).reduce((x,y)=>x+y,0), ativacoesB: Object.values(eventB).reduce((x,y)=>x+y,0),
                eventosA: JSON.stringify(eventA), eventosB: JSON.stringify(eventB), duracaoSegundos: duration, seed });
        }
        const row = { ...pair, winRateA: pair.winsA / pair.matches, drawRate: pair.draws / pair.matches, winRateB: pair.winsB / pair.matches,
            avgGoalsA: pair.goalsA / pair.matches, avgGoalsB: pair.goalsB / pair.matches, avgGoalDiffA: (pair.goalsA - pair.goalsB) / pair.matches,
            avgShotsA: pair.shotsA / pair.matches, avgShotsB: pair.shotsB / pair.matches, avgOnTargetA: pair.onTargetA / pair.matches,
            avgOnTargetB: pair.onTargetB / pair.matches,
            eventsPerMatchA: Object.values(pair.eventsA).reduce((s,v)=>s+v,0) / pair.matches,
            eventsPerMatchB: Object.values(pair.eventsB).reduce((s,v)=>s+v,0) / pair.matches };
        pairings.push(row); byPair.set(key, row);
        for (const [side, totals] of [['A', pair.eventsA], ['B', pair.eventsB]]) {
            const style = side === 'A' ? A : B;
            for (const [code,label] of Object.entries(EVENT_LABELS)) {
                const n = totals[code] || 0;
                eventRows.push({ confronto: `${A.name} × ${B.name}`, estilo: style.name, evento: label, codigo: code, ativacoes: n, porPartida: n / pair.matches });
            }
        }
    }
    const summary = styles.map(s => finishAcc(accs[s.id]));
    const matrix = styles.map(r => ({ id: r.id, name: r.name, values: styles.map(c => {
        if (r.id === c.id) return null;
        const direct = byPair.get(`${r.id}|${c.id}`); if (direct) return direct.winRateA;
        const reverse = byPair.get(`${c.id}|${r.id}`); return reverse ? reverse.winRateB : null;
    }) }));
    return { meta: { partidasPorConfronto: args.matches, totalConfrontos: pairings.length, totalPartidas: matches.length,
        ovrSintetico: args.ovr, modo: args.mode, treinador: args.coach,
        multiplicadorTreinadorJogador: args.mode === 'torre' ? COACH_MULTIPLIERS.torrePlayer : (COACH_MULTIPLIERS[args.mode] ?? 1),
        multiplicadorTreinadorAdversario: args.mode === 'torre' ? COACH_MULTIPLIERS.torreAI : (COACH_MULTIPLIERS[args.mode] ?? 1), seed: args.seed,
        observacao: args.mode === 'torre'
            ? 'Cada estilo assume o papel de jogador e de IA metade das vezes, em ambos os lados. O jogador recebe treinador 1,10x; a IA 1,00x. Não simula a curva de dificuldade, Ascensão, chefes, relíquias ou contratos da Torre.'
            : 'Os sete estilos se enfrentam em 21 duelos com elencos sintéticos espelhados e lados alternados. Treinador 1,00x nos dois lados. Não existe cenário Sem estilo.' },
        styles, summary, matchups: pairings, matrix, matches, eventRows };
}

function makeWorkbook(data, outPath) {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook(); wb.creator = 'DreamTeam - Laboratório de Estilos'; wb.title = 'DreamTeam · Estilo contra Estilo';
    const navy='FF111827', purple='FF6D28D9', lp='FFF3E8FF', white='FFFFFFFF', gray='FF64748B', light='FFF8FAFC', green='FFDCFCE7', red='FFFEE2E2', yellow='FFFEF3C7';
    const border={style:'thin',color:{argb:'FFE2E8F0'}};
    const header = row => row.eachCell(c=>{c.font={bold:true,color:white,size:10};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:purple}};c.alignment={horizontal:'center',vertical:'middle',wrapText:true};c.border={bottom:border};});
    const body = ws => { for(let r=2;r<=ws.rowCount;r++){ws.getRow(r).height=22;ws.getRow(r).eachCell(c=>{c.border={bottom:border};c.alignment={vertical:'middle',horizontal:'center'};if(r%2===0)c.fill={type:'pattern',pattern:'solid',fgColor:{argb:light}};});} };

    const dash=wb.addWorksheet('Resumo',{views:[{state:'frozen',ySplit:9,xSplit:1}]});
    dash.mergeCells('A1:H1'); dash.getCell('A1').value='DREAMTEAM · CONFRONTOS DIRETOS ENTRE ESTILOS'; dash.getCell('A1').font={bold:true,size:20,color:white};dash.getCell('A1').fill={type:'pattern',pattern:'solid',fgColor:{argb:navy}};dash.getRow(1).height=38;
    dash.mergeCells('A2:H2');dash.getCell('A2').value=`${data.meta.totalPartidas.toLocaleString('pt-BR')} partidas · ${data.meta.totalConfrontos} confrontos · ${data.meta.partidasPorConfronto} por confronto · OVR ${data.meta.ovrSintetico} · ${data.meta.modo}`;dash.getCell('A2').font={color:gray,italic:true};
    const k=[['Partidas',data.meta.totalPartidas],['Confrontos',data.meta.totalConfrontos],['Partidas por duelo',data.meta.partidasPorConfronto],['Modo / treinador',`${data.meta.modo} / ${data.meta.treinador}`]];
    const ranges=[['A4:B4','A5:B6'],['C4:D4','C5:D6'],['E4:F4','E5:F6'],['G4:H4','G5:H6']];
    k.forEach((x,i)=>{const [hr,vr]=ranges[i];dash.mergeCells(hr);dash.mergeCells(vr);let h=dash.getCell(hr.split(':')[0]),v=dash.getCell(vr.split(':')[0]);h.value=x[0];h.font={bold:true,color:white};h.fill={type:'pattern',pattern:'solid',fgColor:{argb:purple}};h.alignment={horizontal:'center'};v.value=x[1];v.font={bold:true,color:navy,size:16};v.fill={type:'pattern',pattern:'solid',fgColor:{argb:lp}};v.alignment={horizontal:'center',vertical:'middle',wrapText:true};});
    dash.mergeCells('A8:H8');dash.getCell('A8').value='MATRIZ DE WIN RATE · o estilo da linha contra o estilo da coluna';dash.getCell('A8').font={bold:true,color:white};dash.getCell('A8').fill={type:'pattern',pattern:'solid',fgColor:{argb:navy}};
    dash.getRow(9).values=['Estilo ↓ / Rival →',...data.styles.map(s=>s.name)];header(dash.getRow(9));dash.getRow(9).height=46;
    data.matrix.forEach((r,i)=>{const n=10+i;dash.getCell(n,1).value=r.name;dash.getCell(n,1).font={bold:true,color:navy};r.values.forEach((v,j)=>{const c=dash.getCell(n,j+2);c.value=v;c.numFmt='0.0%';c.alignment={horizontal:'center',vertical:'middle'};if(v===null){c.value='—';c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE2E8F0'}};}else c.fill={type:'pattern',pattern:'solid',fgColor:{argb:v>=.55?green:v<=.45?red:yellow}};});dash.getRow(n).height=30;});
    dash.mergeCells('A19:H19');dash.getCell('A19').value='DESEMPENHO AGREGADO · cada estilo enfrenta os outros seis';dash.getCell('A19').font={bold:true,color:white};dash.getCell('A19').fill={type:'pattern',pattern:'solid',fgColor:{argb:navy}};
    dash.getRow(20).values=['Estilo','Partidas','Vitórias','Empates','Derrotas','Win rate','Pontos %','Saldo médio'];header(dash.getRow(20));
    data.summary.slice().sort((a,b)=>b.pointsRate-a.pointsRate).forEach(r=>dash.addRow([r.name,r.matches,r.wins,r.draws,r.losses,r.winRate,r.pointsRate,r.avgGoalDiff]));
    for(let r=21;r<=27;r++){dash.getCell(r,6).numFmt='0.0%';dash.getCell(r,7).numFmt='0.0%';dash.getCell(r,8).numFmt='+0.00;-0.00;0.00';}
    dash.getColumn(1).width=29;for(let c=2;c<=8;c++)dash.getColumn(c).width=20;

    const duel=wb.addWorksheet('Confrontos',{views:[{state:'frozen',ySplit:1}]});
    duel.addRow(['Confronto','Partidas','Vitórias A','Empates','Vitórias B','Win rate A','Empate %','Win rate B','Gols A/jogo','Gols B/jogo','Saldo A/jogo','Finalizações A/jogo','Finalizações B/jogo','Ativações A/jogo','Ativações B/jogo']);header(duel.getRow(1));duel.getRow(1).height=38;
    for(const r of data.matchups)duel.addRow([`${r.styleAName} × ${r.styleBName}`,r.matches,r.winsA,r.draws,r.winsB,r.winRateA,r.drawRate,r.winRateB,r.avgGoalsA,r.avgGoalsB,r.avgGoalDiffA,r.avgShotsA,r.avgShotsB,r.eventsPerMatchA,r.eventsPerMatchB]);
    [42,12,12,12,12,13,12,13,14,14,13,18,18,17,17].forEach((w,i)=>duel.getColumn(i+1).width=w);for(const c of ['F','G','H'])duel.getColumn(c).numFmt='0.0%';duel.autoFilter={from:'A1',to:`O${duel.rowCount}`};body(duel);

    const games=wb.addWorksheet('Partidas',{views:[{state:'frozen',ySplit:1}]});
    games.addRow(['Confronto','Jogo nº','Estilo A','Estilo B','Lado A','Lado B','Estilo jogador (Torre)','Gols A','Gols B','Resultado','Saldo A','Finalizações A','Finalizações B','No alvo A','No alvo B','Ativações A','Ativações B','Eventos A (JSON)','Eventos B (JSON)','Duração (s)','Seed']);header(games.getRow(1));games.getRow(1).height=40;
    for(const r of data.matches)games.addRow([r.confronto,r.partidaNoConfronto,r.estiloA,r.estiloB,r.ladoEstiloA,r.ladoEstiloB,r.estiloJogadorNaTorre,r.golsA,r.golsB,r.resultado,r.diferencaGolsA,r.finalizacoesA,r.finalizacoesB,r.noAlvoA,r.noAlvoB,r.ativacoesA,r.ativacoesB,r.eventosA,r.eventosB,r.duracaoSegundos,r.seed]);
    [42,10,24,24,12,12,22,9,9,15,10,14,14,12,12,12,12,42,42,13,15].forEach((w,i)=>games.getColumn(i+1).width=w);games.autoFilter={from:'A1',to:`U${games.rowCount}`};

    const events=wb.addWorksheet('Eventos',{views:[{state:'frozen',ySplit:1}]});events.addRow(['Confronto','Estilo','Evento','Código','Ativações','Por partida']);header(events.getRow(1));
    for(const r of data.eventRows)events.addRow([r.confronto,r.estilo,r.evento,r.codigo,r.ativacoes,r.porPartida]);[42,26,42,28,15,17].forEach((w,i)=>events.getColumn(i+1).width=w);events.getColumn(6).numFmt='0.000';events.autoFilter={from:'A1',to:`F${events.rowCount}`};body(events);

    const notes=wb.addWorksheet('Premissas');notes.columns=[{width:30},{width:112}];notes.addRows([['Premissa','Valor / explicação'],['Motor','Usa diretamente runMatchCore() de src/utils/matchSimulator.js; não duplica fórmulas.'],['Formato','Round-robin: 7 estilos geram 21 confrontos únicos. Não existe cenário Sem estilo.'],['Amostragem',`${data.meta.partidasPorConfronto} partidas por duelo; ${data.meta.totalPartidas} no total.`],['Elencos',`OVR sintético ${data.meta.ovrSintetico}, seis atributos ajustados sobre perfis posicionais espelhados.`],['Lados','team1 e team2 alternados em cada confronto.'],['Treinador',`${data.meta.treinador}; modo ${data.meta.modo}.`],['Multiplicadores',`Jogador: ${data.meta.multiplicadorTreinadorJogador.toFixed(2)}x; adversário: ${data.meta.multiplicadorTreinadorAdversario.toFixed(2)}x.`],['Win rate','Vitórias / partidas do duelo; empates ficam separados. As três taxas somam 100%.'],['Pontos %','(3 × vitórias + empates) / (3 × partidas), métrica auxiliar do ranking.'],['Seed',`${data.meta.seed}; os mesmos parâmetros reproduzem a mesma sequência.`],['Limitações',data.meta.observacao],['Eventos','Ativações registradas pelo motor, não gols automáticos.'],['Leitura','A matriz Resumo mostra a vitória da linha contra a coluna; Confrontos detalha os 21 duelos.']]);header(notes.getRow(1));for(let i=2;i<=notes.rowCount;i++){notes.getRow(i).height=34;notes.getCell(i,2).alignment={wrapText:true,vertical:'middle'};}
    return wb.xlsx.writeFile(outPath);
}

async function main(){
    const args=parseArgs(process.argv.slice(2)), data=simulate(args), dir=path.join(process.cwd(),'relatorios');fs.mkdirSync(dir,{recursive:true});
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');const jsonPath=path.join(dir,`confrontos-estilos-${stamp}.json`);fs.writeFileSync(jsonPath,JSON.stringify(data,null,2),'utf8');
    console.log(`\nDreamTeam · Estilo contra estilo\n${args.matches} partidas por duelo × ${data.meta.totalConfrontos} duelos = ${data.meta.totalPartidas.toLocaleString('pt-BR')} partidas`);
    console.table(data.matchups.map(r=>({Confronto:`${r.styleAName} × ${r.styleBName}`,'Win rate A':`${(r.winRateA*100).toFixed(1)}%`,Empates:`${(r.drawRate*100).toFixed(1)}%`,'Win rate B':`${(r.winRateB*100).toFixed(1)}%`,'Vitórias A/B':`${r.winsA}/${r.winsB}`})));
    if(args.jsonOnly){console.log(`JSON salvo: ${jsonPath}`);return;}
    const xlsx=path.join(dir,`confrontos-estilos-${stamp}.xlsx`);await makeWorkbook(data,xlsx);console.log(`\n✅ Planilha pronta: ${xlsx}\nAbas: Resumo, Confrontos, Partidas, Eventos e Premissas.`);
}
if(require.main===module)main().catch(e=>{console.error(`\n❌ Falha na simulação: ${e.message}`);process.exitCode=1;});
module.exports={parseArgs,mulberry32,makeTeam,simulate,EVENT_LABELS,getPairAssignment,main};
