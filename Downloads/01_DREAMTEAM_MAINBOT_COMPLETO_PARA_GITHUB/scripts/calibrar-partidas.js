// Calibração do motor de partidas (sem banco, sem Discord).
// Uso: node scripts/calibrar-partidas.js [partidas_por_cenario]
// Mostra % de vitória (nunca empata) e média de gols por cenário.
const { runMatchCore, MATCH_TUNING } = require('../src/utils/matchSimulator');

const N = Number(process.argv[2]) || 4000;
const KEYS = ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao'];

function makeCard(role, level, tag) {
    const base = {};
    for (const k of KEYS) base[k] = level;
    const card = {
        id: `${tag}-${role}`, player_name: `${tag}-${role.toUpperCase()}`, avatar: '⚽',
        overall_rating: level, role, ...base,
        pos: level, sai: level, def: level,
        stats: { ...base }, baseStats: { ...base }, habilidade_equipada: null
    };
    return card;
}
function makeTeam(level, tag) {
    return { gk: makeCard('gk', level, tag), vl: makeCard('vl', level, tag), pv: makeCard('pv', level, tag) };
}
function sync(card) {
    card.pos = card.posicionamento; card.sai = card.saidaDeBola; card.def = card.defesa;
    card.stats = { posicionamento: card.posicionamento, saidaDeBola: card.saidaDeBola, defesa: card.defesa, drible: card.drible, passe: card.passe, finalizacao: card.finalizacao };
}
// Mesmos números do jogo: coach = buffs x coachScale (matchBonuses), cap 115 em jogo
const { BONUS_CONFIG } = require('../src/utils/matchBonuses');
const { TREINADORES } = require('../src/commands/treinador');
function coach(team, id) {
    const c = TREINADORES[id];
    for (const card of Object.values(team)) {
        for (const [k, v] of Object.entries(c.buffs)) card[k] = Math.min(BONUS_CONFIG.statCap, card[k] + v * BONUS_CONFIG.coachScale);
        sync(card);
    }
}
const sponsors = { Sprite: { defense: 7.5, attack: 0 }, Fanta: { attack: 6, defense: 1.5 }, Monster: { attack: 7.5, defense: 0 } };
function ability(team, role, name) { team[role].habilidade_equipada = name; }

function run(label, build) {
    let w1 = 0, goals = 0, pv5 = 0, blow = 0;
    for (let i = 0; i < N; i++) {
        const { t1, t2, o1, o2 } = build();
        const r = runMatchCore(t1, t2, 'A', 'B', { team1Bonus: o1, team2Bonus: o2 });
        if (r.score.team1 > r.score.team2) w1++;
        goals += r.score.team1 + r.score.team2;
        if (Math.abs(r.score.team1 - r.score.team2) >= 5) blow++;
    }
    console.log(`${label.padEnd(58)} favorito/1º vence ${(100 * w1 / N).toFixed(1).padStart(5)}% | gols/jogo ${(goals / N).toFixed(1)} | goleada(5+) ${(100 * blow / N).toFixed(0)}%`);
}

const none = { attack: 0, defense: 0 };
console.log(`statCompression=${MATCH_TUNING.statCompression}  partidas/cenário=${N}\n`);
run('99 x 83 (puro)', () => ({ t1: makeTeam(99, 'a'), t2: makeTeam(83, 'b'), o1: none, o2: none }));
run('83 x 70 (puro)', () => ({ t1: makeTeam(83, 'a'), t2: makeTeam(70, 'b'), o1: none, o2: none }));
run('99 x 70 (puro)', () => ({ t1: makeTeam(99, 'a'), t2: makeTeam(70, 'b'), o1: none, o2: none }));
run('83 x 83 (puro, deve ser ~50)', () => ({ t1: makeTeam(83, 'a'), t2: makeTeam(83, 'b'), o1: none, o2: none }));
console.log('');
run('83 com Monster x 83', () => ({ t1: makeTeam(83, 'a'), t2: makeTeam(83, 'b'), o1: sponsors.Monster, o2: none }));
run('83 com Sprite x 83', () => ({ t1: makeTeam(83, 'a'), t2: makeTeam(83, 'b'), o1: sponsors.Sprite, o2: none }));
run('83 com Matador no PV x 83', () => { const t1 = makeTeam(83, 'a'); ability(t1, 'pv', 'Matador'); return { t1, t2: makeTeam(83, 'b'), o1: none, o2: none }; });
run('83 com treinador Silbão x 83', () => { const t1 = makeTeam(83, 'a'); coach(t1, 'silbao'); return { t1, t2: makeTeam(83, 'b'), o1: none, o2: none }; });
run('83 com treinador Rivelindo x 83', () => { const t1 = makeTeam(83, 'a'); coach(t1, 'rivelindo'); return { t1, t2: makeTeam(83, 'b'), o1: none, o2: none }; });
console.log('');
run('83 com treinador+patrocínio x 99 puro', () => { const t1 = makeTeam(83, 'a'); coach(t1, 'silbao'); return { t1, t2: makeTeam(99, 'b'), o1: sponsors.Monster, o2: none }; });
run('83 com treinador+patroc.+habilidade x 99 puro', () => { const t1 = makeTeam(83, 'a'); coach(t1, 'silbao'); ability(t1, 'pv', 'Matador'); return { t1, t2: makeTeam(99, 'b'), o1: sponsors.Monster, o2: none }; });
run('83 com tudo x 83 puro', () => { const t1 = makeTeam(83, 'a'); coach(t1, 'silbao'); ability(t1, 'pv', 'Matador'); return { t1, t2: makeTeam(83, 'b'), o1: sponsors.Monster, o2: none }; });
run('99 puro x 99 com tudo', () => { const t2 = makeTeam(99, 'b'); coach(t2, 'silbao'); ability(t2, 'pv', 'Matador'); return { t1: makeTeam(99, 'a'), t2, o1: none, o2: sponsors.Monster }; });
