'use strict';

const assert = require('assert');
const Module = require('module');
const originalLoad = Module._load;

// O teste usa somente o motor puro; banco de dados não participa da simulação.
Module._load = function (request, parent, isMain) {
    if (parent && parent.filename && parent.filename.endsWith('/src/utils/matchSimulator.js')) {
        if (request === '../database/models/team') {
            return { updateTeamStats: async () => {}, getTeamByName: async () => null };
        }
        if (request === '../database/connection') {
            return { query: async () => [] };
        }
    }
    return originalLoad.apply(this, arguments);
};

const { runMatchCore } = require('../src/utils/matchSimulator');
const {
    mapMatchSimulationUpdate,
    mapMatchSimulationResult
} = require('../src/utils/matchSideMapping');

function seededRandom(seed) {
    let state = seed >>> 0;
    return function () {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 0x100000000;
    };
}

function makeCard(role, prefix, level = 80) {
    const stats = {
        defesa: level,
        posicionamento: level,
        saidaDeBola: level,
        drible: level,
        passe: level,
        finalizacao: level
    };
    return {
        id: `${prefix}-${role}`,
        player_name: `${prefix}-${role}`,
        avatar: '⚽',
        overall_rating: level,
        role,
        ...stats,
        def: level,
        pos: level,
        sai: level,
        stats: { ...stats },
        baseStats: { ...stats }
    };
}

function makeTeam(prefix, level = 80) {
    return {
        gk: makeCard('gk', prefix, level),
        vl: makeCard('vl', prefix, level),
        pv: makeCard('pv', prefix, level)
    };
}

function testSideMapping() {
    const live = mapMatchSimulationUpdate({
        event: { type: 'own_goal', team: 'team1', scorerTeam: 'team2', scorerId: 9 },
        score: { team1: 2, team2: 1 }
    }, true);
    assert.deepStrictEqual(live.score, { team1: 1, team2: 2 });
    assert.strictEqual(live.event.team, 'team2');
    assert.strictEqual(live.event.scorerTeam, 'team1');

    const result = mapMatchSimulationResult({
        score: { team1: 3, team2: 4 },
        winner: 'team2',
        events: [{ type: 'goal', team: 'team2' }, { type: 'own_goal', team: 'team1', scorerTeam: 'team2' }],
        scoreAfter: [{ team1: 0, team2: 1 }]
    }, true);
    assert.deepStrictEqual(result.score, { team1: 4, team2: 3 });
    assert.strictEqual(result.winner, 'team1');
    assert.strictEqual(result.events[0].team, 'team1');
    assert.strictEqual(result.events[1].team, 'team2');
    assert.strictEqual(result.events[1].scorerTeam, 'team1');
    assert.deepStrictEqual(result.scoreAfter[0], { team1: 1, team2: 0 });

    const unchanged = { score: { team1: 1, team2: 0 }, winner: 'team1', events: [] };
    assert.strictEqual(mapMatchSimulationResult(unchanged, false), unchanged);
}

function testEngineSymmetry() {
    const originalRandom = Math.random;
    Math.random = seededRandom(0x504c5731);
    try {
        const a = makeTeam('A');
        const b = makeTeam('B');
        const count = 12000;
        let team1Wins = 0;
        let team2Wins = 0;
        for (let i = 0; i < count; i++) {
            const result = runMatchCore(a, b, 'A', 'B');
            if (result.score.team1 > result.score.team2) team1Wins++;
            else if (result.score.team2 > result.score.team1) team2Wins++;
        }
        const team1Rate = team1Wins / count;
        const team2Rate = team2Wins / count;
        assert(Math.abs(team1Rate - 0.5) < 0.035,
            `Viés de team1 detectado: ${(team1Rate * 100).toFixed(2)}%`);
        assert(Math.abs(team2Rate - 0.5) < 0.035,
            `Viés de team2 detectado: ${(team2Rate * 100).toFixed(2)}%`);

        // O mesmo time mais forte vence de forma equivalente quando ocupa cada lado.
        const strong = makeTeam('FORTE', 90);
        const weak = makeTeam('FRACO', 70);
        const mirrorCount = 5000;
        let strongAsTeam1 = 0;
        let strongAsTeam2 = 0;
        for (let i = 0; i < mirrorCount; i++) {
            const strongFirst = runMatchCore(strong, weak, 'FORTE', 'FRACO');
            if (strongFirst.score.team1 > strongFirst.score.team2) strongAsTeam1++;
            const strongSecond = runMatchCore(weak, strong, 'FRACO', 'FORTE');
            if (strongSecond.score.team2 > strongSecond.score.team1) strongAsTeam2++;
        }
        const strongRate1 = strongAsTeam1 / mirrorCount;
        const strongRate2 = strongAsTeam2 / mirrorCount;
        assert(Math.abs(strongRate1 - strongRate2) < 0.035,
            `Vantagem por lado com elencos diferentes: team1=${(strongRate1 * 100).toFixed(2)}%, team2=${(strongRate2 * 100).toFixed(2)}%`);
        return { count, team1Wins, team2Wins, team1Rate, team2Rate, mirrorCount, strongRate1, strongRate2 };
    } finally {
        Math.random = originalRandom;
    }
}

try {
    testSideMapping();
    const metrics = testEngineSymmetry();
    console.log('DESAFIAR_SIDE_MAPPING_OK');
    console.log(`DESAFIAR_ENGINE_SYMMETRY_OK ${metrics.count} | team1=${(metrics.team1Rate * 100).toFixed(2)}% | team2=${(metrics.team2Rate * 100).toFixed(2)}%`);
    console.log(`DESAFIAR_MIRROR_STRENGTH_OK ${metrics.mirrorCount} por lado | forte em team1=${(metrics.strongRate1 * 100).toFixed(2)}% | forte em team2=${(metrics.strongRate2 * 100).toFixed(2)}%`);
} catch (error) {
    console.error('DESAFIAR_FAIRNESS_TESTS_FAILED');
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
} finally {
    Module._load = originalLoad;
}
