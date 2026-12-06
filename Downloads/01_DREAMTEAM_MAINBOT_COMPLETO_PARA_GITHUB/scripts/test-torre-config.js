#!/usr/bin/env node
/**
 * Teste estático das regras de drop e da curva de dificuldade da Torre.
 * Não conecta ao Discord nem ao PostgreSQL.
 * Uso: node scripts/test-torre-config.js
 */
const Module = require('module');
const path = require('path');
const originalLoad = Module._load;

class Builder {
    setName() { return this; }
    setDescription() { return this; }
    addSubcommand(callback) { callback(new Builder()); return this; }
    addStringOption(callback) { callback(new Builder()); return this; }
    addIntegerOption(callback) { callback(new Builder()); return this; }
    setRequired() { return this; }
    setAutocomplete() { return this; }
    addChoices() { return this; }
    setMinValue() { return this; }
    setMaxValue() { return this; }
}

const fakeDiscord = { SlashCommandBuilder: Builder, EmbedBuilder: Builder };
const fakePackages = {
    normal: { nome: 'Pacote Normal', probabilidades: { bagre: 0.70, medio: 0.25, goat: 0.045, prime: 0.005 } },
    super: { nome: 'Pacote Super', preco: 1000, probabilidades: { bagre: 0.35, medio: 0.30, goat: 0.25, prime: 0.10 }, extra: [] },
    purple: { nome: 'Pacote Purple', preco: 2500, probabilidades: { bagre: 0.15, medio: 0.30, goat: 0.40, prime: 0.13, purpleprime: 0.02 }, extra: [] },
    superpurple: { nome: 'Super Purple', preco: 5000, probabilidades: { medio: 0.10, goat: 0.4365, prime: 0.4365, purpleprime: 0.03 }, extra: [] },
    purplesupremo: { nome: 'Purple Supremo', preco: 10000, probabilidades: { goat: 0.465, prime: 0.465, purpleprime: 0.07 }, extra: [] }
};

Module._load = function (request, parent, isMain) {
    if (request === 'discord.js') return fakeDiscord;
    if (request === '../database/connection') return { query: async () => [], pool: { getConnection: async () => ({}) } };
    if (request === '../database/models/team') return { getTeamByOwner: async () => null };
    if (request === '../database/models/card') return { getCardById: async () => null };
    if (request === '../database/models/playerTemplate') return { getAllTemplates: async () => [] };
    if (request === '../utils/matchSimulator') return { simulateMatchRealtime: async () => ({}), calculateTeamOverall: () => 50 };
    if (request === '../utils/cardGenerator') return { generateCard: async () => null, generateUpgradeCard: async () => null };
    if (request === '../utils/amistosoCommentary') return { createCommentator: () => ({}), buildLiveParts: () => [], getAmistosoStepMs: () => 100, progressBar: () => '' };
    if (request === './treinador') return { TREINADORES: {} };
    if (request === './comprarpacote') return { PACOTES: fakePackages };
    if (request === './amistoso') return { __test: {} };
    if (request === '../utils/primeEspecial') return { rolarEAplicar: async () => {} };
    return originalLoad.call(this, request, parent, isMain);
};

const towerPath = path.join(__dirname, '..', 'src', 'commands', 'torre.js');
const tower = require(towerPath).__test;
const failures = [];

const expectedDrops = [
    [1, 0.45], [4, 0.45], [6, 0.45], [9, 0.45],
    [11, 0.45], [14, 0.45], [16, 0.45], [19, 0.45],
    [21, 0.45], [24, 0.45], [26, 0.45], [29, 0.45],
    [31, 0.60], [34, 0.60], [36, 0.60], [39, 0.60],
    [40, 0.60], [44, 0.60], [46, 0.80], [49, 0.80],
    [5, 0], [10, 0], [15, 0], [20, 0], [25, 0],
    [30, 0], [35, 0], [45, 0], [50, 0]
];

for (const [floor, expected] of expectedDrops) {
    const actual = tower.getFloorCardDropRule(floor)?.chance || 0;
    if (Math.abs(actual - expected) > 1e-9) failures.push(`Andar ${floor}: chance esperada ${expected}, recebida ${actual}`);
}

const expectedWeights = new Map([
    [1, { bagre: 75, medio: 25 }],
    [6, { bagre: 45, medio: 50, goat: 5 }],
    [11, { bagre: 35, medio: 55, goat: 5 }],
    [16, { bagre: 30, medio: 55, goat: 15 }],
    [21, { bagre: 30, medio: 55, goat: 15 }],
    [26, { bagre: 30, medio: 55, goat: 15 }],
    [31, { bagre: 25, medio: 50, goat: 23, prime: 2 }],
    [36, { bagre: 25, medio: 50, goat: 20, prime: 5 }],
    [46, { medio: 50, goat: 30, prime: 20 }]
]);
for (const [floor, expected] of expectedWeights) {
    const actual = tower.getFloorCardDropRule(floor)?.probabilities || {};
    if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(`Pesos incorretos no bloco que começa no andar ${floor}`);
}

const floor40 = tower.getFloorRewardRange(40);
if (floor40.extraCardChance !== 0.60) failures.push('Andar 40 precisa ter 60% de chance de carta extra.');
if (floor40.minCoins !== 4100 || floor40.maxCoins !== 24600) failures.push('Recompensa base do andar 40 incorreta após base 4.000 PC e +2,5% bruto.');
if (Math.abs(tower.getSupremeRelicDropChance(10, 2, false) - 0.35) > 1e-9) failures.push('Primeira Suprema na Ascensão 2 precisa ter 35% dentro do evento de relíquia.');
if (Math.abs(tower.getSupremeRelicDropChance(1, 2, true) - 0.05) > 1e-9) failures.push('Supremas seguintes precisam começar em 5%.');
if (Math.abs(tower.getSupremeRelicDropChance(50, 2, true) - 0.10) > 1e-9) failures.push('Chance de Suprema seguinte precisa escalar até 10% no andar 50.');
if (tower.getSupremeRelicDropChance(50, 1, false) !== 0) failures.push('Suprema não pode cair antes da Ascensão 2.');

const difficulties = Array.from({ length: 50 }, (_, index) => tower.getDifficultyMultiplier(index + 1));
for (let i = 1; i < difficulties.length; i++) {
    if (difficulties[i] < difficulties[i - 1]) failures.push(`Dificuldade caiu do andar ${i} para ${i + 1}.`);
}
if (Math.abs(difficulties[0] - 0.78) > 1e-9) failures.push('Dificuldade inicial deve ser 0,78.');
if (Math.abs(difficulties[49] - 1.43) > 1e-9) failures.push('Dificuldade-base do chefe final deve ser 1,43 com +2 p.p. por chefe anterior.');

if (failures.length) {
    console.error('TOWER_CONFIG_TESTS_FAILED');
    failures.forEach(message => console.error(`- ${message}`));
    process.exit(1);
}

console.log('TOWER_CONFIG_TESTS_OK');
console.log(`Faixas de drop verificadas: ${expectedDrops.length}`);
console.log(`Progressão de dificuldade verificada: 1–50 (78% → 143%, +2 p.p. por chefe derrotado)`);
console.log(`Andar 40: ${floor40.minCoins}–${floor40.maxCoins} PC + 60% de carta extra; Suprema Ascensão 2: 35% primeira / 5–10% seguintes`);
