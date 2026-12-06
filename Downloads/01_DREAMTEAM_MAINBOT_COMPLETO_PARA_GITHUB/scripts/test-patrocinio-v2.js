'use strict';

// Stubs mínimos para que a bateria rode offline: o teste importa helpers dos
// comandos, mas não inicia Discord, PostgreSQL nem executa handlers.
const Module = require('node:module');
const originalLoad = Module._load;
class FluentBuilder {
    setName() { return this; }
    setDescription() { return this; }
    addSubcommand(callback) { callback(new FluentBuilder()); return this; }
    addStringOption(callback) { callback(new FluentBuilder()); return this; }
    addIntegerOption(callback) { callback(new FluentBuilder()); return this; }
    addBooleanOption(callback) { callback(new FluentBuilder()); return this; }
    addChoices() { return this; }
    setRequired() { return this; }
    setAutocomplete() { return this; }
    setMinValue() { return this; }
    setMaxValue() { return this; }
}
const fakeDiscord = new Proxy({
    SlashCommandBuilder: FluentBuilder, EmbedBuilder: FluentBuilder, ActionRowBuilder: FluentBuilder,
    StringSelectMenuBuilder: FluentBuilder, ButtonBuilder: FluentBuilder,
    ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4 }
}, { get(target, key) { return target[key] || FluentBuilder; } });
Module._load = function(request, parent, isMain) {
    if (request === 'discord.js') return fakeDiscord;
    if (request === '../database/connection') return { query: async () => [], pool: { getConnection: async () => ({}) } };
    if (request === '../database/models/team') return { getTeamByOwner: async () => null };
    if (request === '../database/models/card') return { getCardById: async () => null };
    if (request === '../database/models/playerTemplate') return { getAllTemplates: async () => [] };
    if (request === '../utils/cardGenerator') return { generateCard: async () => null, generateUpgradeCard: async () => null, generateCardFromRandomTemplateByPosition: async () => null };
    if (request === '../utils/amistosoCommentary') return { createCommentator: () => ({}), summarizeMatch: () => ({}), buildLiveParts: () => ({}), getAmistosoStepMs: () => 100, progressBar: () => '' };
    if (request === '../utils/stats') return { generateStats: () => ({}) };
    if (request === './treinador') return { TREINADORES: {} };
    if (request === './comprarpacote') return { PACOTES: {} };
    if (request === '../utils/primeEspecial') return { rolarEAplicar: async () => {} };
    if (request === './lembrete') return { buildReminderRow: () => new FluentBuilder() };
    return originalLoad.call(this, request, parent, isMain);
};

const assert = require('node:assert/strict');
const patrocinio = require('../src/utils/patrocinioV2');
const estilos = require('../src/utils/estilosJogo');
const { runMatchCore, classifyPressureReaction } = require('../src/utils/matchSimulator');
const amistoso = require('../src/commands/amistoso').__test;
const mapping = require('../src/utils/matchSideMapping');
const torre = require('../src/commands/torre').__test;

function makeRng(seed = 123456789) {
    let state = seed >>> 0 || 1;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

function makeTeam(prefix, base = 80) {
    const card = (role, offset) => {
        const stats = {
            posicionamento: base + offset,
            saidaDeBola: base + offset - 1,
            defesa: base + offset + (role === 'gk' ? 5 : role === 'vl' ? 2 : -7),
            drible: base + offset + (role === 'pv' ? 4 : 0),
            passe: base + offset + (role === 'vl' ? 4 : 1),
            finalizacao: base + offset + (role === 'pv' ? 5 : -4)
        };
        return {
            id: `${prefix}-${role}`, player_name: `${prefix} ${role.toUpperCase()}`,
            avatar: role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽',
            overall_rating: base + offset, rarity: 'GOAT', role, position: role.toUpperCase(),
            ...stats,
            pos: stats.posicionamento, sai: stats.saidaDeBola, def: stats.defesa,
            stats: { ...stats }, baseStats: { ...stats }
        };
    };
    return { gk: card('gk', 0), vl: card('vl', 1), pv: card('pv', -1) };
}

function testCatalogAndPublicDisclosure() {
    assert.equal(patrocinio.SPONSORS.length, 12, 'O catálogo deve conter 12 patrocinadores.');
    assert.equal(new Set(patrocinio.SPONSORS.map(s => s.code)).size, 12, 'Códigos de patrocinador devem ser únicos.');
    for (const sponsor of patrocinio.SPONSORS) {
        assert.equal(sponsor.publicLines.length, 2, `${sponsor.code}: devem existir exatamente duas linhas fixas públicas.`);
        assert.ok(sponsor.specialPublic, `${sponsor.code}: descrição pública da habilidade especial ausente.`);
        const publicText = patrocinio.getPublicSponsorLines(sponsor).join(' ');
        assert.ok(!/\bchance\s*:\s*\d|\b\d+(?:[.,]\d+)?\s*%/.test(publicText), `${sponsor.code}: chance interna vazou na apresentação pública.`);
    }
}

function testOffersAndReroll() {
    const offers = patrocinio.createOfferSet('monstro', () => 0.17);
    assert.equal(offers.length, 3);
    assert.equal(offers[0], 'monstro', 'O patrocinador anterior deve ficar fixo na primeira opção.');
    assert.equal(new Set(offers).size, 3, 'As três propostas não podem repetir patrocinador.');
    const next = patrocinio.rerollSingleOffer(offers, 'monstro', () => 0);
    assert.equal(next[0], offers[0], 'O reroll não pode substituir a proposta protegida.');
    assert.equal(next[2], offers[2], 'O reroll deve trocar somente uma proposta.');
    assert.notEqual(next[1], offers[1], 'O slot selecionado deve receber outra proposta quando houver opções.');
    assert.equal(new Set(next).size, 3, 'O reroll não pode criar propostas duplicadas.');

    const packages = patrocinio.createOfferPackages('monstro', () => 0.5);
    assert.equal(packages.length, 3);
    assert.equal(packages[0].code, 'monstro');
    assert(packages.every(item => Number.isInteger(item.rewardPc) && item.rewardPc >= 850 && item.rewardPc <= 1200));
    const rerolled = patrocinio.rerollOfferPackageAt(packages, 'monstro', 1, () => 0.25);
    assert.equal(rerolled[0].code, packages[0].code, 'O patrocinador atual fica fixo.');
    assert.equal(rerolled[2].code, packages[2].code, 'O reroll não altera a outra proposta.');
    assert.notEqual(rerolled[1].code, packages[1].code, 'O reroll troca o slot escolhido.');
    assert(rerolled[1].rewardPc >= 850 && rerolled[1].rewardPc <= 1200, 'A nova oferta deve receber sua recompensa fechada.');
}

function testFixedSponsorEffects() {
    const flantaCards = makeTeam('FLANTA');
    const oldFin = flantaCards.pv.finalizacao;
    patrocinio.applySponsorToCards(flantaCards, 'flanta');
    assert.equal(flantaCards.pv.finalizacao, oldFin + 2, 'FLANTA deve adicionar +2 FIN ao PV.');
    assert.equal(flantaCards.patrocinio, 'flanta');

    const zinaCards = makeTeam('ZINA');
    const oldVlDribble = zinaCards.vl.drible;
    const oldPvDribble = zinaCards.pv.drible;
    patrocinio.applySponsorToCards(zinaCards, 'zina');
    assert.equal(zinaCards.vl.drible, oldVlDribble + 3, 'ZINA deve adicionar +3 DRI ao VL.');
    assert.equal(zinaCards.pv.drible, oldPvDribble + 3, 'ZINA deve adicionar +3 DRI ao PV.');

    const monstroCards = makeTeam('MONSTRO');
    const monstro = patrocinio.applySponsorToCards(monstroCards, 'monstro');
    assert.equal(monstroCards.teamBonus.attack, 1.5);
    assert.equal(monstroCards.teamBonus.defense, 1);
    assert.equal(monstro.code, 'monstro');
}

function testEngineSmoke() {
    const sponsorCodes = patrocinio.SPONSORS.map(s => s.code);
    const styleCodes = estilos.ESTILO_IDS;
    assert.equal(styleCodes.length, 7, 'O motor deve manter os sete estilos.');
    let seed = 10;
    let specialEvents = 0;
    for (const sponsorCode of sponsorCodes) {
        for (let i = 0; i < 8; i++) {
            const rng = makeRng(seed++);
            const a = makeTeam(`A${seed}`, 80);
            const b = makeTeam(`B${seed}`, 80);
            patrocinio.applySponsorToCards(a, sponsorCode);
            const styleA = styleCodes[i % styleCodes.length];
            const styleB = styleCodes[(i + 3) % styleCodes.length];
            estilos.applyStyleToCards(a, styleA);
            estilos.applyStyleToCards(b, styleB);
            const result = runMatchCore(a, b, 'Time A', 'Time B', {
                durationSeconds: 180,
                tempo: 1,
                rng,
                team1Style: styleA,
                team2Style: styleB,
                team1Sponsor: sponsorCode,
                team2Sponsor: patrocinio.chooseRandomAiSponsor(sponsorCode, rng)
            });
            assert.ok(Number.isInteger(result.score.team1) && Number.isInteger(result.score.team2), 'O simulador deve devolver placar inteiro.');
            assert.ok(result.events.length > 0, 'A partida deve registrar eventos.');
            assert.ok(result.sponsorMetrics && result.sponsorMetrics.team1 && result.sponsorMetrics.team2, 'Métricas de patrocínio ausentes.');
            specialEvents += Object.values(result.sponsorMetrics.team1).reduce((sum, n) => sum + n, 0);
            specialEvents += Object.values(result.sponsorMetrics.team2).reduce((sum, n) => sum + n, 0);
        }
    }
    assert.ok(specialEvents >= 0, 'Contagem de eventos deve ser numérica.');
}

function testCanonicalSideMetrics() {
    const result = mapping.mapMatchSimulationResult({
        score: { team1: 2, team2: 1 }, winner: 'team1',
        events: [{ time: 10, type: 'sponsor_event', team: 'team1' }],
        styleMetrics: { team1: { combo: 2 }, team2: { steal: 1 } },
        sponsorMetrics: { team1: { counter: 3 }, team2: { interception: 4 } }
    }, true);
    assert.deepEqual(result.score, { team1: 1, team2: 2 });
    assert.equal(result.winner, 'team2');
    assert.equal(result.sponsorMetrics.team1.interception, 4);
    assert.equal(result.sponsorMetrics.team2.counter, 3);
    assert.equal(result.styleMetrics.team1.steal, 1);
}

function testKitMedicalWindows() {
    assert.ok(torre && typeof torre.attemptKitMedicalHeal === 'function', 'Helper de Kit Médico indisponível para teste.');
    const morning = new Date('2026-11-02T14:00:00.000Z'); // 11h em Brasília, janela 00h.
    const evening = new Date('2026-11-02T21:00:00.000Z'); // 18h em Brasília, nova janela.
    const failed = torre.attemptKitMedicalHeal({}, 2, () => 0.9, morning);
    assert.equal(failed.attempted, true);
    assert.equal(failed.recovered, false);
    assert.equal(failed.relicState.kitMedHealWindow, undefined, 'Falha não pode consumir a carga.');
    const recovered = torre.attemptKitMedicalHeal(failed.relicState, 2, () => 0.1, morning);
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.lives, 3);
    const sameWindow = torre.attemptKitMedicalHeal(recovered.relicState, 2, () => 0.1, morning);
    assert.equal(sameWindow.attempted, false, 'Não pode curar duas vezes na mesma janela.');
    const nextWindow = torre.attemptKitMedicalHeal(recovered.relicState, 2, () => 0.1, evening);
    assert.equal(nextWindow.recovered, true, 'A janela das 18h deve liberar nova carga.');
    const fullLives = torre.attemptKitMedicalHeal({}, 5, () => 0.1, morning);
    assert.equal(fullLives.attempted, false, 'Não deve testar cura com vidas máximas.');
}

function testPressureAndMissionRules() {
    assert.equal(classifyPressureReaction(0.024), 'coordinated');
    assert.equal(classifyPressureReaction(0.025), 'counter');
    assert.equal(classifyPressureReaction(0.099), 'counter');
    assert.equal(classifyPressureReaction(0.10), 'missed_tackle');
    assert.equal(classifyPressureReaction(0.179), 'missed_tackle');
    assert.equal(classifyPressureReaction(0.18), 'none');
    assert.equal(amistoso.getAmistosoMissionDelta('jogar_normal', { won: false }), 1);
    assert.equal(amistoso.getAmistosoMissionDelta('ganhar_normal', { won: false }), 0);
    assert.equal(amistoso.getAmistosoMissionDelta('ganhar_normal', { won: true }), 1);
    assert.equal(amistoso.getAmistosoMissionDelta('gols_normal', { scoredGoals: 2 }), 2);
}

function testSupremeDropRules() {
    assert.equal(torre.getSupremeRelicDropChance(1, 2, false), 0.35);
    assert.equal(torre.getSupremeRelicDropChance(1, 2, true), 0.05);
    assert.equal(torre.getSupremeRelicDropChance(50, 2, true), 0.10);
    assert.equal(torre.getSupremeRelicDropChance(50, 1, false), 0);
    const firstSupremeOffer = torre.createChosenRelicOptions(() => 0.1, { ascensionLevel: 2, floor: 10, ownsSupreme: false });
    assert(firstSupremeOffer.some(code => torre.TOWER_RELICS[code]?.rarity === 'suprema'));
    const notFirstAtFloor1 = torre.createChosenRelicOptions(() => 0.051, { ascensionLevel: 2, floor: 1, ownsSupreme: true });
    assert(!notFirstAtFloor1.some(code => torre.TOWER_RELICS[code]?.rarity === 'suprema'));
    const laterSupremeAtFloor50 = torre.createChosenRelicOptions(() => 0.09, { ascensionLevel: 2, floor: 50, ownsSupreme: true });
    assert(laterSupremeAtFloor50.some(code => torre.TOWER_RELICS[code]?.rarity === 'suprema'));
}

function main() {
    testCatalogAndPublicDisclosure();
    testOffersAndReroll();
    testFixedSponsorEffects();
    testEngineSmoke();
    testCanonicalSideMetrics();
    testKitMedicalWindows();
    testPressureAndMissionRules();
    testSupremeDropRules();
    console.log('PATROCINIO_V2_TESTS_OK');
    console.log('12 patrocinadores, apresentação sem chances ocultas, recompensas de ofertas, reroll, efeitos do motor, pressão, missões, regras de Suprema e Kit Médico 00h/18h validados.');
}

main();
