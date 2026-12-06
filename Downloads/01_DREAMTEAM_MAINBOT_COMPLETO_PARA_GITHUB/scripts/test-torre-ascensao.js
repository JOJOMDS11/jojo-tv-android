#!/usr/bin/env node
/**
 * Testes estáticos das novas regras de ascensão, quebra de buffs e aparição de relíquias.
 * Não conecta ao Discord nem ao PostgreSQL.
 * Uso: node scripts/test-torre-ascensao.js
 */
const Module = require('module');
const path = require('path');
const originalLoad = Module._load;
let teamLookupCount = 0;

class Builder {
    setName() { return this; }
    setDescription() { return this; }
    setColor() { return this; }
    setTitle() { return this; }
    setDescription() { return this; }
    setFooter() { return this; }
    setTimestamp() { return this; }
    addFields() { return this; }
    addSubcommand(callback) { callback(new Builder()); return this; }
    addStringOption(callback) { callback(new Builder()); return this; }
    addIntegerOption(callback) { callback(new Builder()); return this; }
    setRequired() { return this; }
    setMinValue() { return this; }
    setMaxValue() { return this; }
    addChoices() { return this; }
    addOptions() { return this; }
    setPlaceholder() { return this; }
    setCustomId() { return this; }
    setMinValues() { return this; }
    setMaxValues() { return this; }
}

const fakeDiscord = {
    SlashCommandBuilder: Builder,
    EmbedBuilder: Builder,
    ActionRowBuilder: Builder,
    StringSelectMenuBuilder: Builder
};
const fakePool = {
    progressState: null,
    lastProgressUpdate: null,
    getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql, params = []) => {
            if (/SELECT \* FROM tower_progress/i.test(sql)) {
                const state = fakePool.progressState || { discord_id: 'test-user', current_floor: 5, lives: 3, match_active: false };
                return [[state], undefined];
            }
            if (/SELECT floor FROM tower_floor_history/i.test(sql)) return [[], undefined];
            if (/SELECT purple_coins FROM players/i.test(sql)) return [[{ purple_coins: 500 }], undefined];
            if (/UPDATE tower_progress/i.test(sql) && /bosses_since_relic_event/i.test(sql)) {
                fakePool.lastProgressUpdate = { sql, params };
            }
            return [{ affectedRows: 1, insertId: 1, rowCount: 1 }, undefined];
        }
    })
};
const fakePackages = {
    normal: { nome: 'Pacote Normal', probabilidades: {} },
    super: { nome: 'Pacote Super', probabilidades: {} },
    purple: { nome: 'Pacote Purple', probabilidades: {} },
    superpurple: { nome: 'Pacote Super Purple', probabilidades: {} }
};

Module._load = function (request, parent, isMain) {
    if (request === 'discord.js') return fakeDiscord;
    if (request === '../database/connection') return { query: async () => [], pool: fakePool };
    if (request === '../database/models/team') return { getTeamByOwner: async () => { teamLookupCount += 1; return null; } };
    if (request === '../database/models/card') return { getCardById: async () => null };
    if (request === '../database/models/playerTemplate') return { getAllTemplates: async () => [] };
    if (request === '../utils/matchSimulator') return { simulateMatchRealtime: async () => ({}), calculateTeamOverall: () => 50 };
    if (request === '../utils/cardGenerator') return { generateCard: async () => null, generateUpgradeCard: async () => null };
    if (request === '../utils/amistosoCommentary') return { createCommentator: () => ({}), buildLiveParts: () => ({}), getAmistosoStepMs: () => 100, progressBar: () => '' };
    if (request === './treinador') return { TREINADORES: {} };
    if (request === './comprarpacote') return { PACOTES: fakePackages };
    if (request === './amistoso') return { __test: {} };
    if (request === '../utils/primeEspecial') return { rolarEAplicar: async () => {} };
    return originalLoad.call(this, request, parent, isMain);
};

const towerPath = path.join(__dirname, '..', 'src', 'commands', 'torre.js');
const towerCommand = require(towerPath);
const tower = towerCommand.__test;
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

const expectedRewards = [1, 1.5, 2, 2.5, 3];
assert(JSON.stringify(tower.ASCENSION_REWARD_MULTIPLIERS) === JSON.stringify(expectedRewards), 'Multiplicadores das ascensões devem ser 1x, 1,5x, 2x, 2,5x e 3x.');
for (let level = 0; level <= tower.ASCENSION_MAX; level++) {
    assert(tower.getAscensionRewardMultiplier(level) === expectedRewards[level], `Multiplicador errado na ascensão ${level}.`);
}
assert(tower.getAscensionRewardMultiplier(999) === 3, 'Ascensão deve respeitar o teto 3x.');

const baseDifficulty = Array.from({ length: 50 }, (_, index) => tower.getDifficultyMultiplier(index + 1, 0));
for (let i = 1; i < baseDifficulty.length; i++) {
    assert(baseDifficulty[i] >= baseDifficulty[i - 1], `A dificuldade base caiu entre os andares ${i} e ${i + 1}.`);
}
assert(Math.abs(baseDifficulty[0] - 0.78) < 1e-9, 'Dificuldade base do primeiro andar deve continuar em 0,78.');
assert(Math.abs(baseDifficulty[49] - 1.43) < 1e-9, 'A dificuldade-base do chefe final deve incluir 2 p.p. por cada chefe anterior.');
assert(tower.getBossProgressionBonus(5) === 0, 'O primeiro chefe não deve receber bônus por chefes anteriores.');
assert(Math.abs(tower.getBossProgressionBonus(10) - 0.02) < 1e-9, 'O segundo chefe deve receber +2 p.p. pela vitória no primeiro.');
assert(Math.abs(tower.getBossProgressionBonus(50) - 0.18) < 1e-9, 'O chefe final deve receber +18 p.p. pelos nove chefes anteriores.');
for (let floor = 1; floor <= 50; floor++) {
    let previous = 0;
    for (let level = 0; level <= tower.ASCENSION_MAX; level++) {
        const current = tower.getDifficultyMultiplier(floor, level);
        assert(current >= previous, `A IA não ficou mais forte no andar ${floor}, ascensão ${level}.`);
        previous = current;
    }
}
assert(Math.abs(tower.getDifficultyMultiplier(50, 4) - 1.75) < 1e-9, 'A dificuldade máxima deve ser 1,75 no chefe final após os bônus de progressão e ascensão.');

const activeBuff = { code: 'tiki_taka', startFloor: 5, untilFloor: 9 };
assert(tower.getBuffUntilFloor(5) === 9, 'Buff escolhido no chefe 5 deve terminar antes do chefe 10.');
assert(tower.getBuffUntilFloor(6) === 9, 'Buff recebido em evento no andar 6 também deve terminar antes do chefe 10.');
assert(tower.getBuffUntilFloor(10) === 14, 'Buff do chefe 10 deve terminar antes do chefe 15.');
assert(tower.getBuffScalingBonus(5) === 0, 'O buff do primeiro chefe deve usar o valor-base.');
assert(tower.getBuffScalingBonus(10) === 0.5, 'Após um chefe derrotado, o próximo bloco deve receber +0,5 por atributo.');
assert(tower.getBuffScalingBonus(15) === 1, 'Após dois chefes derrotados, o próximo bloco deve receber +1 por atributo.');
assert(tower.getBuffScalingBonus(30) === 2.5, 'Após cinco chefes derrotados, o buff temporário deve escalar +2,5 por atributo.');
assert(tower.getBuffDisplayDescription(tower.TOWER_BUFFS.find(buff => buff.code === 'muralha'), 5).includes('+7 DEF'), 'A descrição do primeiro bloco deve manter o valor-base.');
assert(tower.getBuffDisplayDescription(tower.TOWER_BUFFS.find(buff => buff.code === 'muralha'), 10).includes('+7,5 DEF'), 'A descrição do segundo bloco deve mostrar +0,5.');
assert(!tower.isBuffExpiredAtFloor(activeBuff, 9), 'Buff do chefe 5 deve continuar ativo no andar 9.');
assert(tower.isBuffExpiredAtFloor(activeBuff, 10), 'Buff do chefe 5 deve expirar ao chegar no chefe 10.');
assert(!tower.shouldBuffBreak(activeBuff, 5, () => 0), 'O buff não deve quebrar no próprio chefe em que foi escolhido.');
assert(tower.shouldBuffBreak(activeBuff, 6, () => 0.149), 'O buff deveria quebrar com um sorteio abaixo de 15%.');
assert(!tower.shouldBuffBreak(activeBuff, 6, () => 0.15), '15% exatos não devem ultrapassar a chance configurada.');
assert(!tower.shouldBuffBreak(activeBuff, 10, () => 0), 'O buff não deve quebrar durante o próximo chefe.');
assert(!tower.shouldBuffBreak(activeBuff, 11, () => 0), 'O buff expirado não deve quebrar novamente.');
assert(Math.abs(tower.BUFF_BREAK_CHANCE - 0.15) < 1e-9, 'Chance de quebra do buff deve ser 15%.');

const makeCard = () => ({
    posicionamento: 50, saidaDeBola: 50, defesa: 50,
    drible: 50, passe: 50, finalizacao: 50,
    pos: 50, sai: 50, def: 50, stats: {}
});
const cardsForBuff = { gk: makeCard(), vl: makeCard(), pv: makeCard() };
const effectResult = tower.applyTowerRoguelikeEffects(cardsForBuff, {
    active_buff: { code: 'muralha', name: 'Muralha', startFloor: 5, untilFloor: 9, effects: { gk: { defesa: 7 }, vl: { defesa: 7 } } },
    // Histórico legado com três escolhas: não pode mais gerar bônus permanentes.
    buff_history: [
        { category: 'defesa' }, { category: 'defesa' }, { category: 'ataque' }
    ],
    equipped_relics: []
}, 6, null);
assert(cardsForBuff.gk.defesa === 57 && cardsForBuff.vl.defesa === 57, 'Somente o buff atual deve aplicar +7 DEF a GK e VL no primeiro chefe.');
const cardsScaledBuff = { gk: makeCard(), vl: makeCard(), pv: makeCard() };
tower.applyTowerRoguelikeEffects(cardsScaledBuff, {
    active_buff: { code: 'muralha', name: 'Muralha', startFloor: 10, untilFloor: 14, effects: { gk: { defesa: 7 }, vl: { defesa: 7 } } },
    equipped_relics: []
}, 10, null);
assert(cardsScaledBuff.gk.defesa === 57.5 && cardsScaledBuff.vl.defesa === 57.5, 'No chefe 10, o buff temporário deve aplicar +7,5 DEF, sem arredondar o meio ponto.');
assert(cardsForBuff.pv.defesa === 50, 'O histórico antigo não pode adicionar sinergias ou bônus a um terceiro jogador.');
assert(effectResult.applied.length === 1, 'A lista de efeitos não deve indicar buffs/sinergias acumulados.');
const cardsAtNextBoss = { gk: makeCard(), vl: makeCard(), pv: makeCard() };
tower.applyTowerRoguelikeEffects(cardsAtNextBoss, {
    active_buff: activeBuff,
    buff_history: [{ category: 'defesa' }, { category: 'defesa' }],
    equipped_relics: []
}, 10, null);
assert(cardsAtNextBoss.gk.passe === 50 && cardsAtNextBoss.gk.defesa === 50, 'O buff anterior não pode afetar o próximo chefe.');

const originalReference = {
    gk: { id: 1, defesa: 80, posicionamento: 75, saidaDeBola: 70, drible: 40, passe: 50, finalizacao: 20, overall_rating: 80, stats: { defesa: 80 } },
    vl: { id: 2, defesa: 75, posicionamento: 75, saidaDeBola: 70, drible: 70, passe: 75, finalizacao: 60, overall_rating: 80, stats: { defesa: 75 } },
    pv: { id: 3, defesa: 40, posicionamento: 75, saidaDeBola: 45, drible: 80, passe: 70, finalizacao: 85, overall_rating: 80, stats: { defesa: 40 } }
};
const cleanBotReference = tower.cloneTowerReferenceCards(originalReference);
originalReference.gk.defesa += 10; // simula treinador/buffs aplicados depois ao jogador
assert(cleanBotReference.gk.defesa === 80, 'A referência limpa da IA não pode herdar treinador ou buffs aplicados posteriormente ao jogador.');
const botFromCleanReference = tower.buildTowerBotTeam(cleanBotReference, 1, null, null, [], null, 0, [], {});
assert(botFromCleanReference.botCards.gk.defesa === Math.round(50 + (80 - 50) * 0.78), 'A IA da Torre deve ser escalada a partir dos atributos-base, sem herdar o bônus do treinador do jogador.');

const cardsWithPhysicalRelics = { gk: makeCard(), vl: makeCard(), pv: makeCard() };
tower.applyTowerRoguelikeEffects(cardsWithPhysicalRelics, {
    active_buff: {}, equipped_relics: ['luvas_tita', 'chuteira_fantasma']
}, 6, null);
assert(cardsWithPhysicalRelics.gk.defesa === 53, 'Luvas do Titã devem permanecer fixas em +3 DEF ao goleiro, independentemente do chefe.');
assert(cardsWithPhysicalRelics.pv.drible === 54, 'Chuteira Fantasma deve permanecer fixa em +4 DRI ao PV, independentemente do chefe.');

const cardsWithTacticalBrain = { gk: makeCard(), vl: makeCard(), pv: makeCard() };
tower.applyTowerRoguelikeEffects(cardsWithTacticalBrain, {
    active_buff: { code: 'muralha', name: 'Muralha', startFloor: 5, untilFloor: 9, effects: { gk: { defesa: 7 }, vl: { defesa: 7 } } },
    equipped_relics: ['cerebro_tatico']
}, 6, null);
assert(cardsWithTacticalBrain.gk.defesa === 59 && cardsWithTacticalBrain.vl.defesa === 59, 'Cérebro Tático deve aumentar o bônus do buff ativo de +7 para +9.');

const planWithoutCore = tower.buildRewardPlan(1, null, [], 0, 0);
const planWithCore = tower.buildRewardPlan(1, null, ['nucleo_purple'], 0, 0, { nucleusCharge: 1 });
assert(Math.abs(planWithoutCore.extraCardChance - 0.45) < 1e-9, 'A chance base da carta extra deve continuar em 45% neste andar.');
assert(Math.abs(planWithCore.extraCardChance - 0.53) < 1e-9, 'Núcleo Purple deve acrescentar 8 pontos percentuais por carga armazenada à chance de carta extra.');
assert(tower.shouldSaveLifeWithSecondChance(['segunda_chance'], false), 'Segunda Chance equipada e não usada deve impedir uma perda de vida.');
assert(!tower.shouldSaveLifeWithSecondChance(['segunda_chance'], true), 'Segunda Chance não pode ser consumida duas vezes na mesma temporada.');
assert(!tower.shouldSaveLifeWithSecondChance(['luvas_tita'], false), 'Outras relíquias não devem acionar Segunda Chance.');

const eventWeightTotal = tower.TOWER_EVENT_WEIGHTS.reduce((sum, event) => sum + event.weight, 0);
const chosenTreasureWeight = tower.TOWER_EVENT_WEIGHTS.find(event => event.type === 'tesouro_escolhido')?.weight;
const surpriseTreasureWeight = tower.TOWER_EVENT_WEIGHTS.find(event => event.type === 'tesouro_surpresa')?.weight;
assert(eventWeightTotal === 100, 'Os pesos dos eventos devem somar 100%.');
assert(chosenTreasureWeight === 35, 'O Baú Escolhido deve representar 35% dos eventos de chefe.');
assert(surpriseTreasureWeight === 20, 'O Baú Surpresa deve representar 20% dos eventos de chefe.');
assert(tower.RELIC_EVENT_PITY_BOSSES === 1, 'A proteção de azar deve garantir um baú no chefe seguinte após um chefe sem relíquia.');
assert(tower.getRelicPityAfterBoss(0, true) === 1, 'Uma vitória de chefe sem receber relíquia deve marcar o contador de garantia.');
assert(tower.getRelicPityAfterBoss(1, true) === 1, 'O contador deve ficar no teto até a relíquia ser recebida.');
assert(tower.getRelicPityAfterBoss(1, false) === 1, 'Andares comuns não devem alterar o contador de relíquias.');
assert(tower.getRelicPityAfterBoss(1, false, true) === 0, 'Receber a relíquia deve zerar a proteção de azar.');
assert(tower.makeRandomTowerEvent(5, () => 0).type === 'tesouro_escolhido', 'O início do sorteio deve selecionar o Baú Escolhido.');
assert(tower.makeRandomTowerEvent(5, () => 0.35).type === 'tesouro_surpresa', 'O sorteio ponderado deve selecionar o Baú Surpresa após a faixa do Baú Escolhido.');
const guaranteedChest = tower.makeRandomTowerEvent(10, () => 0.99, { forceTreasure: true });
assert(guaranteedChest.type === 'tesouro_escolhido' && guaranteedChest.pityGuaranteed === true, 'O Baú Escolhido deve ser garantido após um chefe sem relíquia recebida.');
assert(tower.buildRewardPlan(10, null, [], 0, 1).pendingEvent?.pityGuaranteed === true, 'O plano do segundo chefe deve acionar a proteção de azar.');

const scaled = tower.applyAscensionRewardMultiplier({ coins: 100, ascensionLevel: 1, ascensionMultiplier: 1.5 }, 15);
assert(scaled.coins === 150, 'A ascensão 1 deve multiplicar PC do andar por 1,5.');
assert(scaled.normalPackBonus === 22, 'O bônus de PC do pacote também deve receber o multiplicador (arredondado para baixo).');
assert(scaled.baseCoinsBeforeAscension === 100 && scaled.baseNormalPackBonus === 15, 'O plano deve preservar os valores originais para auditoria.');

const sampleNow = new Date('2026-10-31T15:00:00-03:00');
const nextMidnight = tower.getNextSaoPauloMidnight(sampleNow);
const midnightParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).formatToParts(nextMidnight);
const midnightValues = Object.fromEntries(midnightParts.map(part => [part.type, part.value]));
assert(midnightValues.year === '2026' && midnightValues.month === '11' && midnightValues.day === '01', 'A renovação das compras deve apontar para o próximo dia em Brasília.');
assert(midnightValues.hour === '00' && midnightValues.minute === '00', 'A compra de vida deve liberar exatamente à meia-noite de Brasília.');
assert(tower.getLifePurchaseResetMessage(sampleNow).includes('01/11/2026 às 00:00 (Brasília)'), 'A mensagem deve exibir a data e hora exatas da próxima compra.');
const nextPurchaseAt = tower.getNextLifeWindowAt(sampleNow);
const nextPurchaseClock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(nextPurchaseAt);
assert(nextPurchaseClock === '18:00', 'Às 15h de Brasília, a próxima janela de compra deve ser 18h.');
assert(tower.getLifePurchaseStatus({ lives: 3, lives_purchased_today: 2 }, sampleNow).includes(`<t:${Math.floor(nextPurchaseAt.getTime() / 1000)}:t>`), 'O status deve informar a próxima janela real de compra com timestamp do Discord.');

async function testContractChoiceStartsTheFightImmediately() {
    const scenarios = [
        { code: 'none', label: 'sem contrato' },
        { code: 'sem_misericordia', label: 'com contrato' }
    ];
    for (const scenario of scenarios) {
        const edits = [];
        const interaction = {
            customId: 'tower_contract|test-user|5',
            values: [scenario.code],
            user: { id: 'test-user', username: 'tester' },
            deferred: false,
            replied: false,
            async deferReply(options) { this.deferred = true; this.deferOptions = options; },
            async editReply(payload) { edits.push(payload); return payload; },
            async reply(payload) { this.replied = true; edits.push(payload); return payload; }
        };
        const lookupBefore = teamLookupCount;
        await towerCommand.handleContractSelection(interaction);
        assert(teamLookupCount === lookupBefore + 1, `A escolha ${scenario.label} deve chamar imediatamente o fluxo de iniciar a partida.`);
        assert(interaction.deferOptions?.ephemeral === false, 'A resposta criada pela escolha deve ser pública para exibir a partida ao vivo.');
        assert(!edits.some(item => typeof item === 'string' && item.includes('Use /torre entrar para iniciar')), `A escolha ${scenario.label} não deve exigir um segundo /torre entrar.`);
        assert(edits.some(item => typeof item === 'string' && item.includes('/registrartime')), 'O fluxo deve continuar com as validações normais do time antes do combate.');
    }
}

async function testRelicPityUpdateUsesCorrectDatabaseBindings() {
    fakePool.progressState = {
        discord_id: 'test-user', season_key: '2026-10', current_floor: 5,
        ascension_level: 0, lives: 3, match_active: true, match_token: 'tower-test-token',
        active_buff: {}, equipped_relics: [], second_chance_used: false,
        best_floor: 5, all_time_best_floor: 5
    };
    fakePool.lastProgressUpdate = null;
    await tower.finalizeTowerMatch({
        discordId: 'test-user', token: 'tower-test-token', floor: 5,
        won: true,
        rewardPlan: { coins: 0, normalPackBonus: 0, pendingEvent: { type: 'tesouro_escolhido' }, ascensionMultiplier: 1 },
        packCards: []
    });
    const update = fakePool.lastProgressUpdate;
    assert(Boolean(update), 'A vitória do chefe deve atualizar o contador de proteção de azar das relíquias.');
    const placeholderCount = (update?.sql.match(/\?/g) || []).length;
    assert(update?.params.length === placeholderCount, `O UPDATE de progresso deve receber ${placeholderCount} parâmetros, recebeu ${update?.params.length}.`);
    assert(update?.params[15] === 1, 'A vitória do chefe deve incrementar o contador até 1; a aparição do baú não deve zerá-lo antes de ser aberto.');
    assert(update?.params[18] && JSON.parse(update.params[18]).type === 'tesouro_escolhido', 'O evento de baú deve ser persistido junto com o contador de garantia.');
    fakePool.progressState = null;
}

(async () => {
    await testContractChoiceStartsTheFightImmediately();
    await testRelicPityUpdateUsesCorrectDatabaseBindings();
    if (failures.length) {
        console.error('TOWER_ASCENSION_TESTS_FAILED');
        failures.forEach(message => console.error(`- ${message}`));
        process.exit(1);
    }

    console.log('TOWER_ASCENSION_TESTS_OK');
    console.log('Ascensões: Base, ×1,5, ×2, ×2,5 e ×3');
    console.log('Dificuldade: +2 p.p. por chefe derrotado, mais bônus de ascensão');
    console.log('Buff: somente 1 ativo, expira no próximo chefe e tem 15% de chance de quebrar por andar comum');
    console.log('Baús: 35% escolhido + 20% surpresa; garantia no chefe seguinte se não receber uma relíquia');
    console.log('Contratos: escolha inicia a luta imediatamente; contrato vale uma tentativa');
    console.log('Compra de vida: próxima liberação calculada para 00:00 de Brasília');
})().catch(error => {
    console.error('TOWER_ASCENSION_TESTS_FAILED');
    console.error(error);
    process.exit(1);
});
