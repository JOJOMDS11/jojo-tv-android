'use strict';

/**
 * npm run test:estilos
 * 1) valida as mecânicas e a simetria do motor;
 * 2) executa um round-robin de /desafiar entre os 7 estilos;
 * 3) gera automaticamente XLSX + JSON em ./relatorios.
 *
 * Padrão: 500 partidas por duelo = 10.500 partidas (21 duelos).
 * Personalização: npm run test:estilos -- --partidas 1000 --ovr 80 --treinador jojo
 */
const assert = require('assert');
const { ESTILOS, ESTILO_IDS } = require('../src/utils/estilosJogo');
const {
    simulate, mulberry32, makeTeam, getPairAssignment,
    parseArgs, main: runSimulation
} = require('./simular-estilos');
const { COACH_MULTIPLIERS } = require('../src/utils/coachMultipliers');
const { hasReachedMatchMidpoint, getStyleAttributeMultiplier } = require('../src/utils/matchSimulator');

function validateEngine() {
    assert.strictEqual(ESTILO_IDS.length, 7, 'Devem existir exatamente 7 estilos.');
    assert.deepStrictEqual([
        ESTILOS.park_the_bus.mods.defense,
        ESTILOS.park_the_bus.mods.attack,
        ESTILOS.park_the_bus.mods.counterChance,
        ESTILOS.park_the_bus.mods.counterBoost
    ], [3, -2, 0.06, 0.10]);
    assert.strictEqual(ESTILOS.dinizismo.mods.comboChance, 0.15);
    assert.strictEqual(ESTILOS.dinizismo.mods.quickTableChance, 0.07, 'Tabela rápida do Dinizismo deve ter 7% de chance.');
    assert.strictEqual(ESTILOS.tiki_taka.mods.drawControlChance, 0.02);
    assert.strictEqual(ESTILOS.tiki_taka.mods.losingStealChance, 0.02);
    assert.strictEqual(ESTILOS.gegenpressing.mods.oppAttempts, 0.94);
    assert.strictEqual(ESTILOS.gegenpressing.mods.coordinatedPressChance, 0.025);
    assert.strictEqual(ESTILOS.gegenpressing.mods.foulChance, 0.08);
    assert.strictEqual(ESTILOS.catenaccio.mods.compactChance, 0.05);
    assert.strictEqual(ESTILOS.catenaccio.mods.stealChance, 0.015);
    assert.strictEqual(ESTILOS.jogo_vertical.mods.verticalPassChance, 0.025);
    assert.strictEqual(ESTILOS.futebol_total.mods.midMatchStats, 0.0075, 'Futebol Total deve conceder +0,75% nos atributos a partir da metade da partida.');
    assert.strictEqual(ESTILOS.futebol_total.mods.secondHalfStats, undefined, 'A propriedade antiga de segundo tempo não deve continuar ativa.');
    assert.strictEqual(hasReachedMatchMidpoint(179, 360), false, 'Bônus não pode começar antes da metade dos 360 segundos.');
    assert.strictEqual(hasReachedMatchMidpoint(180, 360), true, 'Bônus deve começar exatamente na metade dos 360 segundos.');
    assert.strictEqual(hasReachedMatchMidpoint(120, 240), true, 'O ponto médio deve acompanhar a duração configurada.');
    assert.strictEqual(hasReachedMatchMidpoint(119, 240), false, 'O bônus não pode antecipar o ponto médio.');
    assert.strictEqual(getStyleAttributeMultiplier(ESTILOS.futebol_total.mods, 179, 360), 1, 'Futebol Total não recebe bônus antes da metade.');
    assert.strictEqual(getStyleAttributeMultiplier(ESTILOS.futebol_total.mods, 180, 360), 1.0075, 'Futebol Total recebe +0,75% exatamente na metade.');
    assert.deepStrictEqual([
        COACH_MULTIPLIERS.desafiar,
        COACH_MULTIPLIERS.amistoso,
        COACH_MULTIPLIERS.torrePlayer,
        COACH_MULTIPLIERS.torreAI
    ], [1, 1, 1.1, 1]);

    // Mantém o construtor determinístico para testes e valida que o modo com RNG
    // realmente cria jogadores/atributos diferentes sem sair da faixa 1–99.
    assert.strictEqual(makeTeam(85, 'T').pv.finalizacao - makeTeam(75, 'T').pv.finalizacao, 10);
    const rosterA = makeTeam(75, 'A', mulberry32(11));
    const rosterB = makeTeam(75, 'B', mulberry32(22));
    assert.notStrictEqual(rosterA.gk.player_name, rosterB.gk.player_name);
    for (const team of [rosterA, rosterB]) {
        for (const card of Object.values(team)) {
            assert(card.overall_rating >= 1 && card.overall_rating <= 99);
            for (const value of Object.values(card.stats)) assert(value >= 1 && value <= 99);
        }
    }

    // Smoke test curto, sem planilha, para validar reconciliação e eventos do motor.
    const smoke = simulate({ matches: 20, ovr: 75, mode: 'desafiar', coach: 'nenhum', seed: 20261102 });
    assert.strictEqual(smoke.meta.totalConfrontos, 21);
    assert.strictEqual(smoke.meta.totalPartidas, 420);
    assert.strictEqual(smoke.matchups.length, 21);
    assert.strictEqual(smoke.summary.length, 7);
    assert.strictEqual(smoke.meta.modo, 'desafiar');
    assert(!smoke.summary.some(x => x.id === 'sem_estilo'));
    for (const p of smoke.matchups) {
        assert.strictEqual(p.matches, 20);
        assert.strictEqual(p.winsA + p.draws + p.winsB, 20);
        assert(Math.abs(p.winRateA + p.drawRate + p.winRateB - 1) < 1e-9);
    }
    for (const s of smoke.summary) assert.strictEqual(s.matches, 120);
    const byId = Object.fromEntries(smoke.summary.map(x => [x.id, x]));
    assert(byId.park_the_bus.events.contra_ataque > 0);
    assert(byId.dinizismo.events.jogada_combinada > 0 && byId.dinizismo.events.tabela_rapida > 0);
    assert(byId.tiki_taka.events.segunda_oportunidade > 0 && byId.tiki_taka.events.controle_posse > 0 && byId.tiki_taka.events.roubo_reacao > 0);
    assert(byId.gegenpressing.events.pressao_controle + byId.gegenpressing.events.pressao_aceleracao > 0 && byId.gegenpressing.events.bote_perdido > 0);
    assert(byId.catenaccio.events.compactacao > 0 && byId.catenaccio.events.roubo_bola > 0);
    assert(byId.jogo_vertical.events.passe_vertical > 0);
    assert(byId.futebol_total.events.jogada_combinada > 0 && byId.futebol_total.events.roubo_bola > 0);

    const towerAssignments = [0, 1, 2, 3].map(i => getPairAssignment(i, 'torre'));
    assert.deepStrictEqual(towerAssignments.map(x => x.playerStyle), ['A', 'B', 'A', 'B']);
    assert.deepStrictEqual(towerAssignments.map(x => x.styleASide), ['team1', 'team2', 'team2', 'team1']);
    const tower = simulate({ matches: 4, ovr: 75, mode: 'torre', coach: 'nenhum', seed: 123 });
    assert.strictEqual(tower.meta.multiplicadorTreinadorJogador, 1.1);
    assert.strictEqual(tower.meta.multiplicadorTreinadorAdversario, 1.0);
    const r1 = mulberry32(123), r2 = mulberry32(123);
    for (let i = 0; i < 100; i++) assert.strictEqual(r1(), r2());

    console.log('STYLE_HEAD_TO_HEAD_TESTS_OK');
    console.log('21 duelos, motor /desafiar, elencos sintéticos GK/VL/PV, eventos, win rates e simetria validados.');
}

async function main() {
    try {
        validateEngine();
        // O comando test:estilos agora também é o comando de simulação e exportação.
        // O padrão é /desafiar; os parâmetros opcionais podem ser passados após --.
        const args = parseArgs(process.argv.slice(2));
        if (args.mode !== 'desafiar') {
            throw new Error('O relatório de test:estilos representa /desafiar. Não use --modo torre/amistoso neste comando.');
        }
        if (!args.jsonOnly) {
            try {
                require.resolve('exceljs');
            } catch (_) {
                throw new Error('A dependência ExcelJS ainda não está instalada. Na raiz do projeto (onde fica package.json), execute "npm install" e depois "npm run test:estilos".');
            }
        }
        console.log('\n✅ Validação do motor concluída. Iniciando simulação real de /desafiar...');
        await runSimulation(process.argv.slice(2));
    } catch (error) {
        console.error('STYLE_HEAD_TO_HEAD_TESTS_FAILED');
        console.error(error.stack || error);
        process.exitCode = 1;
    }
}

if (require.main === module) main();
module.exports = { validateEngine };
