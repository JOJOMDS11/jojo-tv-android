const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const crypto = require('crypto');

const { query, pool } = require('../database/connection');
const liveMatchGuard = require('../utils/liveMatchGuard');
const sponsorRenewal = require('../utils/patrocinioV2');
const { getTeamByOwner } = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { getAllTemplates } = require('../database/models/playerTemplate');
const { simulateMatchRealtime, calculateTeamOverall } = require('../utils/matchSimulator');
const ORB_SYSTEM = require('../utils/orbs');
const { generateCard, generateUpgradeCard, generateCardFromRandomTemplateByPosition } = require('../utils/cardGenerator');
const { createCommentator, buildLiveParts, getAmistosoStepMs, progressBar } = require('../utils/amistosoCommentary');
const { TREINADORES } = require('./treinador');
const { PACOTES } = require('./comprarpacote');
const amistosoHelpers = require('./amistoso').__test || {};
const { rolarEAplicar } = require('../utils/primeEspecial');
const { buildReminderRow } = require('./lembrete');
const { COACH_MULTIPLIERS } = require('../utils/coachMultipliers');

// Auditoria opcional de fragmentos: nenhum erro de telemetria bloqueia recompensas ou compras.
// Execute antes a migração 20261103_fragmentos_torre_auditoria.sql no Supabase do Mainbot.
async function auditTowerFragments(conn, data) {
    const delta = Number(data.delta);
    if (!Number.isSafeInteger(delta) || delta === 0) return;
    let savepointCreated = false;
    try {
        await conn.query('SAVEPOINT tower_fragments_audit');
        savepointCreated = true;
        await conn.query(`INSERT INTO tower_fragment_events
            (event_key, discord_id, source, delta, season_key, ascension_level, floor, details)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
            ON CONFLICT (event_key) DO NOTHING RETURNING id`, [
            String(data.eventKey || crypto.randomUUID()), String(data.discordId),
            String(data.source), delta, data.seasonKey || null,
            data.ascensionLevel ?? null, data.floor ?? null,
            JSON.stringify(data.details || {})
        ]);
        await conn.query('RELEASE SAVEPOINT tower_fragments_audit');
    } catch (error) {
        if (savepointCreated) {
            try {
                await conn.query('ROLLBACK TO SAVEPOINT tower_fragments_audit');
                await conn.query('RELEASE SAVEPOINT tower_fragments_audit');
            } catch (rollbackError) {
                console.warn('[tower-fragments-audit] Falha ao recuperar o savepoint:', rollbackError.message);
            }
        }
        console.warn('[tower-fragments-audit] Movimento não registrado:', error.message);
    }
}

const TOTAL_FLOORS = 50;
const DAILY_LIVES = 2;
const MAX_LIVES = 5;
const LIFE_DROP_CHANCE = 0.05;
const COMMON_FLOOR_BASE_REWARD_MULTIPLIER = 1.05; // +5% na base dos andares comuns.
const TOWER_GROSS_PC_MULTIPLIER = 1.025; // +2,5% no PC bruto de todas as recompensas da Torre.
const LIFE_PURCHASE_COSTS = [1000, 1800]; // preço da 1ª e 2ª compra em cada janela
const ASCENSION_MAX = 4;
const ASCENSION_REWARD_MULTIPLIERS = [1, 1.5, 2, 2.5, 3];
const ASCENSION_DIFFICULTY_STEP = 0.08;
const ASCENSION_PRESSURE_STEP = 0.02;
const BOSS_DIFFICULTY_STEP = 0.02; // cada chefe derrotado aumenta em 2 p.p. a força da IA nos blocos seguintes.
const BUFF_BREAK_CHANCE = 0.15;
const TREASURE_HUNTER_EVENT_CHANCE = 0.10;
const BUFF_SCALING_PER_BOSS = 0.5; // +0,5 em cada atributo dos buffs temporários por chefe já derrotado.
const RELIC_EVENT_PITY_BOSSES = 1; // se um chefe passar sem relíquia recebida, o próximo garante um baú.
const TOWER_EVENT_WEIGHTS = [
    { type: 'tesouro_escolhido', weight: 35 },
    { type: 'tesouro_surpresa', weight: 20 },
    { type: 'medico', weight: 10 },
    { type: 'mercador', weight: 25 },
    { type: 'arena', weight: 10 }
];

const TOWER_BUFFS = [
    { code: 'muralha', name: '🛡️ Muralha Inquebrável', category: 'defesa', description: '+7 DEF para GK e VL.', effects: { gk: { defesa: 7 }, vl: { defesa: 7 } } },
    { code: 'artilheiros', name: '🎯 Artilheiros Implacáveis', category: 'ataque', description: '+7 FIN para VL e PV.', effects: { vl: { finalizacao: 7 }, pv: { finalizacao: 7 } } },
    { code: 'tiki_taka', name: '⚡ Tiki-Taka', category: 'passe', description: '+7 PAS para todos os jogadores.', effects: { all: { passe: 7 } } },
    { code: 'drible_letal', name: '🌀 Drible Letal', category: 'drible', description: '+7 DRI para VL e PV.', effects: { vl: { drible: 7 }, pv: { drible: 7 } } },
    { code: 'olho_falcao', name: '👁️ Olho de Falcão', category: 'posicionamento', description: '+7 POS para GK e PV.', effects: { gk: { posicionamento: 7 }, pv: { posicionamento: 7 } } },
    { code: 'saida_limpa', name: '🧠 Saída Limpa', category: 'construcao', description: '+7 SAI para GK e +5 PAS para VL.', effects: { gk: { saidaDeBola: 7 }, vl: { passe: 5 } } }
];

const TOWER_RELICS = {
    // Legado: mantidas para não invalidar inventários já existentes.
    luvas_tita: { code: 'luvas_tita', name: '🧤 Luvas do Titã', rarity: 'legado', description: '+3 DEF para o goleiro nas partidas da Torre.' },
    chuteira_fantasma: { code: 'chuteira_fantasma', name: '👟 Chuteira Fantasma', rarity: 'legado', description: '+4 DRIBLE para o ponta nas partidas da Torre.' },
    cerebro_tatico: { code: 'cerebro_tatico', name: '🧠 Cérebro Tático', rarity: 'legado', description: '+2 aos atributos concedidos pelos buffs da Torre.' },
    segunda_chance: { code: 'segunda_chance', name: '❤️ Segunda Chance', rarity: 'legado', description: 'Compatibilidade com inventários antigos: evita uma perda de vida por ciclo.' },
    ima_cartas: { code: 'ima_cartas', name: '🧲 Ímã de Cartas', rarity: 'rara', description: '+5 p.p. na chance de carta extra; posição escolhida recebe peso dobrado.' },
    sangue_campeao: { code: 'sangue_campeao', name: '🩸 Sangue de Campeão', rarity: 'rara', description: '+2% de PC por vitória consecutiva, até +20%; derrota zera a sequência.' },
    fita_isolante: { code: 'fita_isolante', name: '🔎 Caçador de Tesouros', rarity: 'rara', description: 'Após vencer um andar comum, tem 10% de chance de encontrar um evento extra. Pode encontrar no máximo um evento entre cada dois chefes.' },
    kit_medico: { code: 'kit_medico', name: '🎁 Kit Médico', rarity: 'rara', description: 'Após cada combate, tenta recuperar 1 vida (15% de chance) se você estiver abaixo do máximo. A falha não consome carga: ele tenta novamente nos próximos combates. Só consome quando cura, com uma carga por janela; recarrega às 00h e 18h de Brasília. Em derrotas, também concede 20% da recompensa-base do andar em PC.' },
    investimento_inicial: { code: 'investimento_inicial', name: '🪙 Investimento Inicial', rarity: 'rara', description: 'Cada vitória tem 10% de chance de dobrar todos os PC recebidos naquele andar. Funciona em andares comuns e chefes; não multiplica cartas, pacotes ou fragmentos e não afeta o jackpot do andar 40.' },
    cacador_raridades: { code: 'cacador_raridades', name: '🎯 Caçador de Raridades', rarity: 'epica', description: 'Cada carta extra tem 20% de chance de subir uma raridade, até Prime.' },
    espolio_guerra: { code: 'espolio_guerra', name: '⚔️ Espólio de Guerra', rarity: 'epica', description: 'Chefes concedem uma carta garantida de raridade Médio ou superior.' },
    bussola_explorador: { code: 'bussola_explorador', name: '🧭 Bússola do Explorador', rarity: 'epica', description: 'Permite uma nova rolagem de evento por evento de chefe.' },
    mochila_emergencia: { code: 'mochila_emergencia', name: '🎒 Mochila de Emergência', rarity: 'epica', description: 'Em derrota contra chefe, tem 35% de chance de evitar a perda de vida. Só consome carga quando salva; começa com 1, máximo 2, e recupera 1 ao derrotar um chefe.' },
    aposta_ascendente: { code: 'aposta_ascendente', name: '🎰 Desafio do Ascendente', rarity: 'epica', description: 'Após derrotar um chefe, aposte 300, 400 ou 500 PC. Vença a revanche e a próxima luta para receber a aposta de volta, 5/8/12 fragmentos e uma carta Médio+ com chance crescente de GOAT/Prime.' },
    fenix: { code: 'fenix', name: '🔥 Fênix', rarity: 'lendaria', description: 'Evita uma perda de vida e recarrega ao derrotar um novo chefe.' },
    nucleo_purple: { code: 'nucleo_purple', name: '💜 Núcleo Purple', rarity: 'lendaria', description: 'Cada vitória sem carta extra adiciona +8 p.p. à chance seguinte (máx. 95%); ao sair carta, 20% de chance de uma segunda.' },
    coroa_espinhos: { code: 'coroa_espinhos', name: '👑 Coroa de Espinhos', rarity: 'lendaria', description: 'IA +4% mais forte; +25% PC na vitória, +10 p.p. carta extra e 20% de carta extra Médio+ por chefe.' },
    maestro_posicao: { code: 'maestro_posicao', name: '⚽ Maestro da Posição', rarity: 'lendaria', description: 'Escolha GK, VL ou PV: todos os atributos da posição recebem +5% nas partidas da Torre.' },
    espelho_destino: { code: 'espelho_destino', name: '🪞 Espelho do Destino', rarity: 'lendaria', description: 'Cada chefe derrotado concede 1 carga (máximo 1). Na próxima carta extra, escolha manter, refletir pela mesma raridade ou replicar.' },
    trono_ascendente: { code: 'trono_ascendente', name: '👑 Trono do Ascendente', rarity: 'suprema', description: 'Libera 1 slot adicional exclusivo para uma relíquia Lendária. Os dois slots normais continuam aceitando qualquer raridade.' },
    coracao_tita: { code: 'coracao_tita', name: '🐉 Coração do Titã', rarity: 'suprema', description: 'Na Ascensão 2+: cada chefe derrotado aumenta em 5% o PC das próximas vitórias, até +25%; a cada 5 combates comuns vencidos, +1 p.p. na chance de carta extra. Os bônus acumulam durante a run.' },
    ruptura_regras: { code: 'ruptura_regras', name: '🌀 Ruptura da Raridade', rarity: 'suprema', description: 'Cada carta recebida tem 10% de chance de subir uma raridade; +10 p.p. na chance de carta extra e +2% em todos os atributos do time nas partidas da Torre.' }
};
const RELIC_RARITY_ORDER = ['bagre', 'medio', 'goat', 'prime'];
const RELIC_RARITY_LABELS = { bagre: 'Bagre', medio: 'Médio', goat: 'GOAT', prime: 'Prime' };
const LEGENDARY_RELICS = new Set(['fenix', 'nucleo_purple', 'coroa_espinhos', 'maestro_posicao', 'espelho_destino']);
const SUPREME_RELICS = new Set(['trono_ascendente', 'coracao_tita', 'ruptura_regras']);
const RELIC_CRAFT_COSTS = {
 rara:{fragments:10,coins:2500,randomFragments:7,randomCoins:2000,reactivate:80},
 epica:{fragments:25,coins:4000,randomFragments:18,randomCoins:3000,reactivate:180},
 lendaria:{fragments:60,coins:10000,randomFragments:45,randomCoins:7000,reactivate:520},
 legado:{reactivate:80},
 suprema:{reactivate:800}
};
const DUPLICATE_RELIC_FRAGMENT_RATES = { rara: 0.25, epica: 0.40, lendaria: 0.20, suprema: 0.80, legado: 0.10 };
function getDuplicateRelicFragmentReward(relicCode) {
    const relic = TOWER_RELICS[relicCode];
    if (!relic) return 1;
    const base = RELIC_CRAFT_COSTS[relic.rarity]?.fragments || 10;
    return Math.max(1, Math.floor(base * (DUPLICATE_RELIC_FRAGMENT_RATES[relic.rarity] || 0.25)));
}
const RELIC_WEAR_MIN_ATTEMPTS = 7;
const RELIC_WEAR_MAX_ATTEMPTS = 14;
const ASCENDANT_CHALLENGE_STAKES = [300, 400, 500];
const ASCENDANT_CHALLENGE_RUN_LIMIT = 2;
const ASCENDANT_CHALLENGE_24H_LIMIT = 2;
// Recompensa progressiva: apostar mais aumenta fragmentos e melhora a rolagem da carta.
const ASCENDANT_CHALLENGE_REWARDS = {
    300: { fragments: 5, cardWeights: { medio: 80, goat: 18, prime: 2 } },
    400: { fragments: 8, cardWeights: { medio: 65, goat: 28, prime: 7 } },
    500: { fragments: 12, cardWeights: { medio: 50, goat: 38, prime: 12 } }
};
const MERCHANT_OFFERS = [
 {code:'orb_refino', name:'🟡 Orbe do Refino',description:'Usa em Bagre, Médio, GOAT ou Prime. Tenta evoluir a raridade da carta.',price:10000,kind:'orb',orbCode:'refino'},
 {code:'orb_wock', name:'🔴 Orbe do Wock',description:'Usa em Prime comum. Tenta virar Prime Purple, mas pode reduzir atributos.',price:25000,kind:'orb',orbCode:'wock'},
 {code:'orb_purple',name:'🟣 Purple Orbe',description:'Usa em Prime Purple sem poder. Desperta um poder Purple exclusivo.',price:50000,kind:'orb',orbCode:'purple'},
 {code:'prep_ofensiva',name:'⚔️ Preparação Ofensiva',description:'+3% ataque até derrotar o próximo chefe.',price:500,kind:'attack',value:.03,duration:'boss'},
 {code:'blindagem',name:'🛡️ Blindagem',description:'+3% defesa até derrotar o próximo chefe.',price:500,kind:'defense',value:.03,duration:'boss'},
 {code:'sorte_grande',name:'🍀 Sorte Grande',description:'+5 p.p. de chance de carta extra e raridade melhorada por 3 andares elegíveis.',price:500,kind:'luck',value:.05,duration:'floors',count:3},
 {code:'investimento',name:'💰 Investimento',description:'+20% PC nas próximas 5 vitórias comuns (até 700 PC extras); chefes não contam.',price:350,kind:'coins',value:.20,duration:'wins',count:5,bonusCap:700},
 {code:'recuperacao',name:'🩹 Recuperação',description:'Recupera imediatamente 1 vida (máximo 5).',price:1200,kind:'heal',value:1,duration:'instant'},
 {code:'leitura_adversario',name:'👁️ Leitura do Adversário',description:'IA 3% mais fraca nos próximos 3 combates comuns; chefes não contam.',price:800,kind:'weaken',value:.03,duration:'fights',count:3},
 {code:'fragmentos',name:'🧩 Pacote de Fragmentos',description:'Receba 5 fragmentos permanentes da Torre.',price:5000,kind:'fragments',value:5}
];


const TOWER_CONTRACTS = {
    sem_misericordia: { code: 'sem_misericordia', name: '☠️ Sem Misericórdia', description: 'IA recebe +5% de pressão. Recompensa em PC +30%.', pressure: 0.05, rewardMultiplier: 1.30 },
    canhao_vidro: { code: 'canhao_vidro', name: '💥 Canhão de Vidro', description: 'GK perde 5 DEF e PV ganha 8 FIN. Recompensa em PC +35%.', pressure: 0, rewardMultiplier: 1.35, userEffects: { gk: { defesa: -5 }, pv: { finalizacao: 8 } } },
    ultima_vida: { code: 'ultima_vida', name: '❤️ Última Vida', description: 'Só pode ser aceito com 1 vida. IA recebe +3% de pressão e recompensa em PC dobra.', pressure: 0.03, rewardMultiplier: 2, requiresOneLife: true }
};

const TIME_ZONE = 'America/Sao_Paulo';
const COMMON_DURATION_SECONDS = 180; // andar comum = 3 min (chefe continua 6 min)
const BOSS_DURATION_SECONDS = 360;
const POSITIONS = ['gk', 'vl', 'pv'];
const FLOOR_REWARDS = {
    normalBands: [
        { min: 2, max: 6 },
        { min: 4, max: 8 },
        { min: 10, max: 13 },
        { min: 15, max: 18 },
        { min: 20, max: 23 },
        { min: 25, max: 28 },
        { min: 30, max: 33 },
        { min: 35, max: 38 },
        { min: 40, max: 43 },
        { min: 45, max: 48 }
    ],
    bosses: {
        5:  { min: 120, max: 150, pack: 'normal' },
        10: { min: 130, max: 180, pack: 'normal' },
        15: { min: 140, max: 180, pack: 'normal' },
        20: { min: 150, max: 200, pack: 'super' },
        25: { min: 160, max: 210, pack: null },
        30: { min: 170, max: 220, pack: 'purple' },
        35: { min: 180, max: 230, pack: null },
        45: { min: 200, max: 250, pack: null }
    }
};

// Chance independente de receber UMA carta extra ao vencer andares comuns.
// No bloco 11–14, as proporções enviadas somam 95%; pickRarity normaliza os
// pesos proporcionalmente para fechar 100% sem inventar uma raridade nova.
const FLOOR_CARD_DROPS = [
    { minFloor: 1, maxFloor: 4, chance: 0.45, probabilities: { bagre: 75, medio: 25 } },
    { minFloor: 6, maxFloor: 9, chance: 0.45, probabilities: { bagre: 45, medio: 50, goat: 5 } },
    { minFloor: 11, maxFloor: 14, chance: 0.45, probabilities: { bagre: 35, medio: 55, goat: 5 } },
    { minFloor: 16, maxFloor: 19, chance: 0.45, probabilities: { bagre: 30, medio: 55, goat: 15 } },
    { minFloor: 21, maxFloor: 24, chance: 0.45, probabilities: { bagre: 30, medio: 55, goat: 15 } },
    { minFloor: 26, maxFloor: 29, chance: 0.45, probabilities: { bagre: 30, medio: 55, goat: 15 } },
    { minFloor: 31, maxFloor: 34, chance: 0.60, probabilities: { bagre: 25, medio: 50, goat: 23, prime: 2 } },
    { minFloor: 36, maxFloor: 44, chance: 0.60, probabilities: { bagre: 25, medio: 50, goat: 20, prime: 5 } },
    { minFloor: 46, maxFloor: 49, chance: 0.80, probabilities: { medio: 50, goat: 30, prime: 20 } }
];

let tablesReady = null;
const localLocks = new Set();
// Menus privados de reparo: confirmação única, validade de 10 minutos.
const relicRepairSessions = new Map();
const RELIC_REPAIR_MENU_MS = 10 * 60 * 1000;

function randomInt(min, max, rng = Math.random) {
    return Math.floor(rng() * (max - min + 1)) + min;
}

function getAscendantChallengeReward(stake) {
    const normalizedStake = ASCENDANT_CHALLENGE_STAKES.includes(Number(stake)) ? Number(stake) : 300;
    const reward = ASCENDANT_CHALLENGE_REWARDS[normalizedStake];
    return { stake: normalizedStake, fragments: reward.fragments, cardWeights: { ...reward.cardWeights } };
}

async function generateAscendantChallengeBonusCard(stake, cardGenerator = generateCard, rng = Math.random) {
    const reward = getAscendantChallengeReward(stake);
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        const rarity = pickRarity(reward.cardWeights, rng);
        try {
            const card = await cardGenerator(rarity, 'free');
            if (card) return { card, source: 'tower_ascendant_challenge' };
        } catch (error) {
            lastError = error;
        }
    }
    const suffix = lastError?.message ? ` (${lastError.message})` : '';
    throw new Error(`Não foi possível gerar a carta Médio+ do Desafio do Ascendente${suffix}. A aposta e o desafio foram preservados; tente novamente em instantes.`);
}

function shouldDoubleInvestmentReward(floor, relicCodes = [], rng = Math.random) {
    const safeFloor = Number(floor);
    if (!relicCodes.includes('investimento_inicial') || safeFloor === 40 || safeFloor === 50) return false;
    return rng() < 0.10;
}

function applyInvestmentDoubleReward(plan = {}, shouldDouble = false, floor = null) {
    const active = Boolean(shouldDouble) && Number(floor) !== 40 && Number(floor) !== 50;
    const coinsBefore = Math.max(0, Number(plan.coins) || 0);
    const packBonusBefore = Math.max(0, Number(plan.normalPackBonus) || 0);
    const bonusCoins = active ? coinsBefore + packBonusBefore : 0;
    const multiplier = active ? 2 : 1;
    return {
        ...plan,
        coins: Math.floor(coinsBefore * multiplier),
        normalPackBonus: Math.floor(packBonusBefore * multiplier),
        investmentDoubleApplied: active,
        investmentDoubleBonusCoins: bonusCoins
    };
}

function getKitMedicalWindowKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', hourCycle: 'h23'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const slot = Number(values.hour) >= 18 ? '18' : '00';
    return `${values.year}-${values.month}-${values.day}T${slot}`;
}

function attemptKitMedicalHeal(relicState = {}, livesAfterMatch, rng = Math.random, now = new Date()) {
    const nextState = { ...relicState };
    const lives = Math.max(0, Number(livesAfterMatch) || 0);
    const windowKey = getKitMedicalWindowKey(now);
    if (lives >= MAX_LIVES || nextState.kitMedHealWindow === windowKey) {
        return { relicState: nextState, lives, attempted: false, recovered: false, windowKey };
    }
    // O Kit tenta novamente após cada combate até conseguir curar.
    // Só a cura bem-sucedida consome a carga da janela atual (00h ou 18h de Brasília).
    const recovered = rng() < 0.15;
    if (recovered) {
        nextState.kitMedHealWindow = windowKey;
        nextState.kitMedHealUsed = true; // compatibilidade com estados antigos.
    }
    return {
        relicState: nextState,
        lives: recovered ? Math.min(MAX_LIVES, lives + 1) : lives,
        attempted: true,
        recovered,
        windowKey
    };
}

function isAscendantChallengeFailure({ challenge, won }) {
    // A luta perdida continua sendo derrota mesmo quando Fênix, Mochila ou Segunda Chance preservam a vida.
    return Boolean(challenge && ['rematch', 'next'].includes(challenge.stage) && !won);
}

function pickWeightedRarity(rng = Math.random, weights = { rara: 60, epica: 30, lendaria: 10 }) {
    const entries = Object.entries(weights).filter(([, weight]) => Number(weight) > 0);
    const total = entries.reduce((sum, [, weight]) => sum + Number(weight), 0);
    let roll = rng() * total;
    for (const [rarity, weight] of entries) {
        roll -= Number(weight);
        if (roll < 0) return rarity;
    }
    return entries[entries.length - 1]?.[0] || 'rara';
}

function createRelicDurabilityEntry(rng = Math.random) {
    return { attempts: 0, limit: randomInt(RELIC_WEAR_MIN_ATTEMPTS, RELIC_WEAR_MAX_ATTEMPTS, rng) };
}

function advanceRelicDurability(relicState = {}, activeRelics = [], rng = Math.random) {
    const nextState = { ...relicState };
    const durability = { ...(nextState.relicDurability || {}) };
    const worn = [];
    for (const code of activeRelics) {
        const current = durability[code] || createRelicDurabilityEntry(rng);
        const attempts = Number(current.attempts || 0) + 1;
        const limit = Number(current.limit) || randomInt(RELIC_WEAR_MIN_ATTEMPTS, RELIC_WEAR_MAX_ATTEMPTS, rng);
        durability[code] = { attempts, limit };
        if (attempts >= limit) worn.push(code);
    }
    nextState.relicDurability = durability;
    return { relicState: nextState, worn };
}

function resetRelicDurability(relicState = {}, relicCodes = [], rng = Math.random) {
    const nextState = { ...relicState };
    const durability = { ...(nextState.relicDurability || {}) };
    for (const code of relicCodes) durability[code] = createRelicDurabilityEntry(rng);
    nextState.relicDurability = durability;
    return nextState;
}

function consumeMochilaCharge(relicState = {}, rng = Math.random) {
    const nextState = { ...relicState };
    const current = Number.isFinite(Number(nextState.mochilaCharges)) ? Number(nextState.mochilaCharges) : 1;
    if (current <= 0) {
        nextState.mochilaCharges = 0;
        return { relicState: nextState, used: false, saved: false };
    }
    // A carga só é consumida quando efetivamente evita a perda de vida.
    const saved = rng() < 0.35;
    if (!saved) return { relicState: nextState, used: false, saved: false };
    nextState.mochilaCharges = Math.max(0, current - 1);
    return { relicState: nextState, used: true, saved: true };
}

function advanceMerchantBuffs(relicState = {}, floor, won) {
    const buffs = Array.isArray(relicState.merchantBuffs) ? relicState.merchantBuffs : [];
    relicState.merchantBuffs = buffs.filter(buff => {
        // Buffs de ataque/defesa duram até derrotar um chefe, não apenas chegar nele.
        if (won && isBossFloor(floor) && buff.duration === 'boss') return false;
        if (!isBossFloor(floor)) {
            if (buff.kind === 'weaken' || buff.kind === 'luck' || (buff.kind === 'coins' && won)) {
                buff.remaining = Math.max(0, Number(buff.remaining || 0) - 1);
            }
        }
        return Number(buff.remaining || 1) > 0;
    });
    return relicState;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function getSaoPauloDateParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return {
        dateKey: `${values.year}-${values.month}-${values.day}`,
        seasonKey: `${values.year}-${values.month}`
    };
}

function getSaoPauloClockParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date);
    return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

// Janelas de vida (Brasília): 00h = +2 vidas · 12h = +1 vida · 18h = +2 vidas
const LIFE_WINDOW_REGEN = { '00': 2, '12': 1, '18': 2 };
// Compras de vida extra liberadas por janela (a de 18h libera só 1)
const LIFE_WINDOW_PURCHASE_LIMIT = { '00': 2, '12': 2, '18': 1 };

function getLifeWindowSlot(key) {
    return String(key || '').split('T')[1] || '00';
}

function getLifeRegenAmount(key) {
    return LIFE_WINDOW_REGEN[getLifeWindowSlot(key)] ?? 0;
}

function getLifePurchaseLimit(key) {
    return LIFE_WINDOW_PURCHASE_LIMIT[getLifeWindowSlot(key)] ?? 2;
}

function getLifeWindowKey(date = new Date()) {
    const p = getSaoPauloClockParts(date);
    const hour = Number(p.hour);
    const slot = hour >= 18 ? '18' : hour >= 12 ? '12' : '00';
    return `${p.year}-${p.month}-${p.day}T${slot}`;
}

function nextLifeWindowKey(key) {
    const [datePart, slotPart] = String(key).split('T');
    if (slotPart === '00') return `${datePart}T12`;
    if (slotPart === '12') return `${datePart}T18`;
    const d = new Date(`${datePart}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return `${d.toISOString().slice(0, 10)}T00`;
}

function getNextLifeWindowAt(now = new Date()) {
    // Avança em minutos no relógio real; o Intl aplica America/Sao_Paulo sem depender do servidor.
    const candidate = new Date(now.getTime());
    candidate.setSeconds(0, 0);
    candidate.setTime(candidate.getTime() + 60_000);
    for (let i = 0; i < 24 * 60; i++, candidate.setTime(candidate.getTime() + 60_000)) {
        const p = getSaoPauloClockParts(candidate);
        if (p.minute === '00' && (p.hour === '00' || p.hour === '12' || p.hour === '18')) return new Date(candidate);
    }
    return new Date(now.getTime() + 12 * 60 * 60 * 1000);
}

async function applyPendingLifeRegenerations(conn, state, now = new Date()) {
    const currentKey = getLifeWindowKey(now);
    let lastKey = state.lives_regen_last_window;
    if (!lastKey) {
        // Jogadores existentes começam a contar a partir da janela atual; não recebem recargas retroativas.
        await conn.query('UPDATE tower_progress SET lives_regen_last_window = ? WHERE discord_id = ?', [currentKey, state.discord_id]);
        state.lives_regen_last_window = currentKey;
        return state;
    }
    let nextKey = nextLifeWindowKey(lastKey);
    let lives = Number(state.lives || 0);
    let processed = false;
    while (nextKey <= currentKey) {
        lives = Math.min(MAX_LIVES, lives + getLifeRegenAmount(nextKey));
        lastKey = nextKey;
        nextKey = nextLifeWindowKey(nextKey);
        processed = true;
    }
    if (processed) {
        await conn.query('UPDATE tower_progress SET lives = ?, lives_regen_last_window = ?, updated_at = NOW() WHERE discord_id = ?', [lives, lastKey, state.discord_id]);
        state.lives = lives;
        state.lives_regen_last_window = lastKey;
    }
    return state;
}

function normalizeName(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

function parseStats(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return { ...raw };
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function numberOr(value, fallback = 50) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function normalizeCard(card, role) {
    if (!card) return null;
    const raw = parseStats(card.stats);
    const stats = {
        posicionamento: numberOr(raw.posicionamento ?? card.posicionamento ?? card.pos, 50),
        saidaDeBola: numberOr(raw.saidaDeBola ?? card.saidaDeBola ?? card.sai, 50),
        defesa: numberOr(raw.defesa ?? card.defesa ?? card.def, 50),
        drible: numberOr(raw.drible ?? card.drible, 50),
        passe: numberOr(raw.passe ?? card.passe, 50),
        finalizacao: numberOr(raw.finalizacao ?? card.finalizacao, 50)
    };

    return {
        id: Number(card.id),
        player_name: card.player_name || card.template_name || `Jogador ${role.toUpperCase()}`,
        avatar: card.avatar || card.template_avatar || (role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽'),
        overall_rating: numberOr(card.overall_rating ?? card.overall, 50),
        rarity: card.rarity || card.tier || 'Médio',
        purple_power: card.purple_power || null,
        role,
        position: role.toUpperCase(),
        ...stats,
        pos: stats.posicionamento,
        sai: stats.saidaDeBola,
        def: stats.defesa,
        stats,
        habilidade_equipada: card.habilidade_equipada || null,
        custom_border: card.custom_border || null,
        custom_background: card.custom_background || null,
        borda_cor1: card.borda_cor1 || null,
        borda_cor2: card.borda_cor2 || null,
        fundo_cor1: card.fundo_cor1 || null,
        fundo_cor2: card.fundo_cor2 || null
    };
}

function syncCardStats(card) {
    card.pos = numberOr(card.posicionamento, 50);
    card.sai = numberOr(card.saidaDeBola, 50);
    card.def = numberOr(card.defesa, 50);
    card.stats = {
        posicionamento: numberOr(card.posicionamento, 50),
        saidaDeBola: numberOr(card.saidaDeBola, 50),
        defesa: numberOr(card.defesa, 50),
        drible: numberOr(card.drible, 50),
        passe: numberOr(card.passe, 50),
        finalizacao: numberOr(card.finalizacao, 50)
    };
}

// Cópia da escalação SEM bônus do jogador. A IA recebe seu próprio treinador
// em 1,00x e seu próprio patrocinador; não herda treinador, estilo, buffs ou
// relíquias do jogador. O auxílio 1,10x é exclusivo do time humano.
function cloneTowerReferenceCards(cards) {
    const clone = {};
    for (const role of POSITIONS) {
        const card = cards && cards[role];
        if (!card) continue;
        clone[role] = {
            ...card,
            stats: card.stats && typeof card.stats === 'object' ? { ...card.stats } : card.stats,
            baseStats: card.baseStats && typeof card.baseStats === 'object' ? { ...card.baseStats } : card.baseStats
        };
    }
    return clone;
}

async function ensureTowerTables() {
    if (!tablesReady) {
        tablesReady = (async () => {
            await query(`
                CREATE TABLE IF NOT EXISTS tower_progress (
                    discord_id VARCHAR(32) PRIMARY KEY,
                    season_key VARCHAR(7) NOT NULL,
                    current_floor INTEGER NOT NULL DEFAULT 1,
                    best_floor INTEGER NOT NULL DEFAULT 0,
                    all_time_best_floor INTEGER NOT NULL DEFAULT 0,
                    lives INTEGER NOT NULL DEFAULT 3,
                    lives_reset_date DATE NOT NULL,
                    match_active BOOLEAN NOT NULL DEFAULT FALSE,
                    match_token VARCHAR(64),
                    match_started_at TIMESTAMPTZ,
                    completed_at TIMESTAMPTZ,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
            await query(`
                CREATE TABLE IF NOT EXISTS tower_floor_history (
                    discord_id VARCHAR(32) NOT NULL,
                    season_key VARCHAR(7) NOT NULL,
                    floor INTEGER NOT NULL,
                    ascension_level SMALLINT NOT NULL DEFAULT 0,
                    reward_coins INTEGER NOT NULL DEFAULT 0,
                    pack_type VARCHAR(32),
                    reward_cards JSONB NOT NULL DEFAULT '[]'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (discord_id, season_key, ascension_level, floor)
                )
            `);
            await query(`ALTER TABLE tower_floor_history ADD COLUMN IF NOT EXISTS ascension_level SMALLINT NOT NULL DEFAULT 0`);
            // A chave antiga não separava os andares de runs de ascensões diferentes.
            // Recria a PK incluindo a ascensão, sem apagar o histórico já existente.
            await query(`ALTER TABLE tower_floor_history DROP CONSTRAINT IF EXISTS tower_floor_history_pkey`);
            await query(`ALTER TABLE tower_floor_history ADD CONSTRAINT tower_floor_history_pkey PRIMARY KEY (discord_id, season_key, ascension_level, floor)`);
            await query(`ALTER TABLE tower_floor_history ADD COLUMN IF NOT EXISTS repeat_wins INTEGER NOT NULL DEFAULT 0`);
            // Campos extras do modo roguelike, ascensão e compra de vidas (migração idempotente).
            const towerColumns = [
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS lives_purchased_today SMALLINT NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS lives_purchase_date DATE`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS lives_regen_last_window VARCHAR(16)`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS lives_purchase_window VARCHAR(16)`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS active_buff JSONB NOT NULL DEFAULT '{}'::jsonb`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS active_buff_until_floor INTEGER NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS buff_history JSONB NOT NULL DEFAULT '[]'::jsonb`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS pending_buff_options JSONB NOT NULL DEFAULT '[]'::jsonb`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS pending_buff_floor INTEGER`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS equipped_relics JSONB NOT NULL DEFAULT '[]'::jsonb`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS pending_event JSONB`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS active_contract JSONB`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS second_chance_used BOOLEAN NOT NULL DEFAULT FALSE`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS ascension_level SMALLINT NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS bosses_since_relic_event SMALLINT NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS relic_state JSONB NOT NULL DEFAULT '{}'::jsonb`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS relic_position VARCHAR(2)`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS relic_bet INTEGER NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS relic_fragments INTEGER NOT NULL DEFAULT 0`,
                `ALTER TABLE tower_progress ADD COLUMN IF NOT EXISTS highest_ascension_unlocked SMALLINT NOT NULL DEFAULT 0`
            ];
            for (const statement of towerColumns) await query(statement);
            await query(`UPDATE tower_progress SET highest_ascension_unlocked=GREATEST(highest_ascension_unlocked,ascension_level)`);
            await ORB_SYSTEM.ensureOrbSchema();
            // Quem já havia concluído a Torre antes da atualização recebe a primeira ascensão.
            await query(`UPDATE tower_progress SET ascension_level = 1, highest_ascension_unlocked = GREATEST(highest_ascension_unlocked, 1), current_floor = 1, best_floor = 0, completed_at = NULL WHERE current_floor > 50 AND ascension_level = 0`);
            await query(`
                CREATE TABLE IF NOT EXISTS tower_relic_inventory (
                    relic_id BIGSERIAL PRIMARY KEY,
                    discord_id VARCHAR(32) NOT NULL,
                    relic_code VARCHAR(50) NOT NULL,
                    acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    source VARCHAR(50) NOT NULL DEFAULT 'tower_event',
                    is_damaged BOOLEAN NOT NULL DEFAULT FALSE,
                    UNIQUE (discord_id, relic_code)
                )
            `);
            await query(`ALTER TABLE tower_relic_inventory ADD COLUMN IF NOT EXISTS is_damaged BOOLEAN NOT NULL DEFAULT FALSE`);
            await query(`CREATE INDEX IF NOT EXISTS idx_tower_relic_inventory_user ON tower_relic_inventory (discord_id, acquired_at DESC)`);

            await query(`
                CREATE INDEX IF NOT EXISTS idx_tower_progress_season_rank
                ON tower_progress (season_key, best_floor DESC, updated_at ASC)
            `);
            await query(`
                CREATE INDEX IF NOT EXISTS idx_tower_history_user_season
                ON tower_floor_history (discord_id, season_key, floor)
            `);
            await query(`
                CREATE INDEX IF NOT EXISTS idx_tower_history_user_season_ascension
                ON tower_floor_history (discord_id, season_key, ascension_level, floor)
            `);
            // Persistência das recompensas do Desafio: não é apagada ao desistir da Ascensão.
            await query(`CREATE TABLE IF NOT EXISTS tower_challenge_rewards (
                id BIGSERIAL PRIMARY KEY,
                discord_id VARCHAR(32) NOT NULL,
                season_key VARCHAR(7) NOT NULL,
                ascension_level SMALLINT NOT NULL,
                boss_floor INTEGER NOT NULL,
                fragments_granted INTEGER NOT NULL CHECK (fragments_granted >= 0),
                rewarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
            await query(`CREATE INDEX IF NOT EXISTS idx_tower_challenge_rewards_user_time ON tower_challenge_rewards(discord_id,rewarded_at DESC)`);
            await query(`CREATE INDEX IF NOT EXISTS idx_tower_challenge_rewards_repeat ON tower_challenge_rewards(discord_id,season_key,ascension_level,boss_floor)`);
            await query(`CREATE TABLE IF NOT EXISTS tower_orb_purchases (
                purchase_token UUID PRIMARY KEY,
                discord_id VARCHAR(32) NOT NULL,
                orb_code VARCHAR(16) NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`);
            // O mesmo ledger utilizado pelo restante da economia do bot.
            await query(`
                CREATE TABLE IF NOT EXISTS player_transactions (
                    id SERIAL PRIMARY KEY,
                    discord_user_id VARCHAR(64) NOT NULL,
                    discord_username VARCHAR(255),
                    transaction_type VARCHAR(50) NOT NULL,
                    item_type VARCHAR(50),
                    item_name VARCHAR(255),
                    amount INTEGER NOT NULL DEFAULT 0,
                    balance_before INTEGER,
                    balance_after INTEGER,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
        })();
    }

    try {
        await tablesReady;
    } catch (error) {
        tablesReady = null;
        throw error;
    }
}

async function ensureProgressRow(discordId) {
    await ensureTowerTables();
    const now = new Date();
    const { dateKey, seasonKey } = getSaoPauloDateParts(now);
    const currentWindow = getLifeWindowKey(now);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(`
            INSERT INTO tower_progress (discord_id, season_key, current_floor, best_floor, lives, lives_reset_date, lives_purchased_today, lives_purchase_date, lives_regen_last_window)
            VALUES (?, ?, 1, 0, ?, ?, 0, ?, ?)
            ON CONFLICT (discord_id) DO NOTHING
            RETURNING discord_id
        `, [discordId, seasonKey, DAILY_LIVES, dateKey, dateKey, currentWindow]);
        const [rows] = await conn.query(`
            SELECT *, TO_CHAR(lives_reset_date, 'YYYY-MM-DD') AS lives_reset_key
            FROM tower_progress WHERE discord_id = ? FOR UPDATE
        `, [discordId]);
        let state = rows?.[0];
        if (!state) throw new Error('Não foi possível carregar seu progresso da Torre.');

        if (state.season_key !== seasonKey) {
            await conn.query(`
                UPDATE tower_progress
                SET season_key = ?, current_floor = 1, best_floor = 0,
                    lives_reset_date = ?, match_active = FALSE, match_token = NULL,
                    match_started_at = NULL, completed_at = NULL,
                    lives_purchased_today = 0, lives_purchase_date = ?, lives_purchase_window = NULL,
                    active_buff = '{}'::jsonb, active_buff_until_floor = 0,
                    buff_history = '[]'::jsonb, pending_buff_options = '[]'::jsonb,
                    pending_buff_floor = NULL, pending_event = NULL, active_contract = NULL,
                    second_chance_used = FALSE, bosses_since_relic_event = 0,
                    relic_state = COALESCE(relic_state, '{}'::jsonb) ||
                        '{"kitMedHealUsed":false,"mochilaCharges":1,"mirrorCharge":0,"phoenixReady":false,"titanStacks":0,"titanNormalWins":0,"nucleusCharge":0,"winStreak":0,"ruptureUsed":false,"compassUsedFloor":0,"challengeBossesUsed":[],"challengeRewardCountRun":0,"ascendantChallenge":null}'::jsonb,
                    updated_at = NOW()
                WHERE discord_id = ?
            `, [seasonKey, dateKey, dateKey, discordId]);
            state.season_key = seasonKey;
            state.lives_purchase_window = null;
        }
        if (state.lives_reset_key !== dateKey) {
            await conn.query(`UPDATE tower_progress SET lives_reset_date = ?, lives_purchased_today = 0, lives_purchase_date = ?, relic_state = COALESCE(relic_state, '{}'::jsonb) || '{"kitMedHealUsed":false}'::jsonb, updated_at = NOW() WHERE discord_id = ?`, [dateKey, dateKey, discordId]);
            state.lives_reset_key = dateKey;
            state.lives_purchased_today = 0;
        }
        await applyPendingLifeRegenerations(conn, state, now);
        const [freshRows] = await conn.query(`SELECT *, TO_CHAR(lives_reset_date, 'YYYY-MM-DD') AS lives_reset_key FROM tower_progress WHERE discord_id = ?`, [discordId]);
        await conn.commit();
        return freshRows[0];
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

async function reserveTowerMatch(discordId) {
    await ensureTowerTables();
    const now = new Date();
    const { dateKey, seasonKey } = getSaoPauloDateParts(now);
    const currentWindow = getLifeWindowKey(now);
    const conn = await pool.getConnection();
    const token = crypto.randomUUID();

    try {
        await conn.beginTransaction();
        await conn.query(`
            INSERT INTO tower_progress (discord_id, season_key, current_floor, best_floor, lives, lives_reset_date, lives_purchased_today, lives_purchase_date, lives_regen_last_window)
            VALUES (?, ?, 1, 0, ?, ?, 0, ?, ?)
            ON CONFLICT (discord_id) DO NOTHING
            RETURNING discord_id
        `, [discordId, seasonKey, DAILY_LIVES, dateKey, dateKey, currentWindow]);

        let [rows] = await conn.query(`
            SELECT *, TO_CHAR(lives_reset_date, 'YYYY-MM-DD') AS lives_reset_key
            FROM tower_progress WHERE discord_id = ? FOR UPDATE
        `, [discordId]);
        let state = rows[0];
        if (!state) throw new Error('Não foi possível reservar sua tentativa na Torre.');
        await applyPendingLifeRegenerations(conn, state, now);

        if (state.season_key !== seasonKey) {
            await conn.query(`
                UPDATE tower_progress SET season_key = ?, current_floor = 1, best_floor = 0,
                    lives_reset_date = ?, match_active = FALSE, match_token = NULL,
                    match_started_at = NULL, completed_at = NULL,
                    lives_purchased_today = 0, lives_purchase_date = ?, lives_purchase_window = NULL,
                    active_buff = '{}'::jsonb, active_buff_until_floor = 0,
                    buff_history = '[]'::jsonb, pending_buff_options = '[]'::jsonb,
                    pending_buff_floor = NULL, pending_event = NULL, active_contract = NULL,
                    second_chance_used = FALSE, bosses_since_relic_event = 0,
                    relic_state = COALESCE(relic_state, '{}'::jsonb) || '{"kitMedHealUsed":false}'::jsonb,
                    updated_at = NOW()
                WHERE discord_id = ?
            `, [seasonKey, dateKey, dateKey, discordId]);
            state = { ...state, season_key: seasonKey, current_floor: 1, best_floor: 0, match_active: false, lives_purchased_today: 0, lives_purchase_date: dateKey, lives_purchase_window: null };
        }
        if (state.lives_reset_key !== dateKey) {
            await conn.query(`UPDATE tower_progress SET lives_reset_date = ?, lives_purchased_today = 0, lives_purchase_date = ?, relic_state = COALESCE(relic_state, '{}'::jsonb) || '{"kitMedHealUsed":false}'::jsonb, updated_at = NOW() WHERE discord_id = ?`, [dateKey, dateKey, discordId]);
            state.lives_purchased_today = 0;
        }

        if (state.match_active) {
            const startedAt = state.match_started_at ? new Date(state.match_started_at).getTime() : Date.now();
            const stale = !Number.isFinite(startedAt) || Date.now() - startedAt > 20 * 60 * 1000;
            if (!stale) {
                await conn.commit();
                return { allowed: false, reason: 'active', state };
            }
            await conn.query(`UPDATE tower_progress SET match_active = FALSE, match_token = NULL, match_started_at = NULL WHERE discord_id = ?`, [discordId]);
            state.match_active = false;
        }

        if (Number(state.current_floor) > TOTAL_FLOORS) {
            await conn.commit();
            return { allowed: false, reason: 'completed', state };
        }
        if (Number(state.lives) <= 0) {
            await conn.commit();
            return { allowed: false, reason: 'no_lives', state };
        }

        const floor = Number(state.current_floor);
        await conn.query(`
            UPDATE tower_progress
            SET match_active = TRUE, match_token = ?, match_started_at = NOW(), updated_at = NOW()
            WHERE discord_id = ?
        `, [token, discordId]);

        await conn.commit();
        return {
            allowed: true,
            token,
            floor,
            lives: Number(state.lives),
            seasonKey,
            state
        };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

function isBossFloor(floor) {
    return floor % 5 === 0;
}

function getLifeDropChance(floor, ascensionLevel = 0) {
    const chance = LIFE_DROP_CHANCE + (0.005 * clampAscensionLevel(ascensionLevel)) + (0.001 * Math.max(0, Number(floor || 1) - 1));
    return Math.min(0.12, chance);
}

function rollLifeBonus(floor, ascensionLevel = 0, rng = Math.random) {
    // Compatibilidade com chamadas/testes antigos: rollLifeBonus(floor, rng).
    if (typeof ascensionLevel === 'function') { rng = ascensionLevel; ascensionLevel = 0; }
    if (floor >= TOTAL_FLOORS) return { won: false, source: null, chance: 0 };
    if (isBossFloor(floor)) return { won: true, source: 'boss', chance: 1 };
    const chance = getLifeDropChance(floor, ascensionLevel);
    if (rng() < chance) return { won: true, source: 'sorte', chance };
    return { won: false, source: null, chance };
}

function clampAscensionLevel(level) {
    return clamp(Math.floor(Number(level) || 0), 0, ASCENSION_MAX);
}

function getAscensionRewardMultiplier(level) {
    return ASCENSION_REWARD_MULTIPLIERS[clampAscensionLevel(level)];
}

function getAscensionLabel(level) {
    const safeLevel = clampAscensionLevel(level);
    return safeLevel === 0 ? 'Base' : `Ascensão ${safeLevel}/${ASCENSION_MAX}`;
}

function formatRewardMultiplier(value) {
    return Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

function getBossProgressionBonus(floor) {
    const safeFloor = clamp(Number(floor) || 1, 1, TOTAL_FLOORS);
    // O primeiro chefe mantém a dificuldade-base. Cada chefe já derrotado
    // acrescenta +2 pontos percentuais aos andares do bloco seguinte.
    const defeatedBosses = Math.floor((safeFloor - 1) / 5);
    return defeatedBosses * BOSS_DIFFICULTY_STEP;
}

function getMaxDifficultyMultiplier(ascensionLevel = 0) {
    const bossProgressionCap = Math.floor((TOTAL_FLOORS - 1) / 5) * BOSS_DIFFICULTY_STEP;
    return 1.25 + bossProgressionCap + clampAscensionLevel(ascensionLevel) * ASCENSION_DIFFICULTY_STEP;
}

function getDifficultyMultiplier(floor, ascensionLevel = 0) {
    const safeFloor = clamp(Number(floor) || 1, 1, TOTAL_FLOORS);
    const ascensionBonus = clampAscensionLevel(ascensionLevel) * ASCENSION_DIFFICULTY_STEP;
    const bossProgressionBonus = getBossProgressionBonus(safeFloor);
    const curveAt = value => {
        const t = (value - 1) / (TOTAL_FLOORS - 1);
        return 0.78 + 0.42 * Math.pow(t, 1.25);
    };

    const currentBase = curveAt(safeFloor);
    const currentDifficulty = currentBase + (isBossFloor(safeFloor) ? 0.05 : 0);

    // O bônus do chefe anterior mantém uma rampa mínima entre blocos.
    const previousBoss = Math.floor((safeFloor - 1) / 5) * 5;
    let baseDifficulty = currentDifficulty;
    if (previousBoss >= 5 && !isBossFloor(safeFloor)) {
        const previousBossDifficulty = curveAt(previousBoss) + 0.05;
        const afterBossRamp = previousBossDifficulty + (safeFloor - previousBoss) * 0.002;
        baseDifficulty = Math.max(currentDifficulty, afterBossRamp);
    }

    // Além da curva contínua, cada chefe derrotado fortalece a IA em 2 p.p.
    return clamp(baseDifficulty + bossProgressionBonus + ascensionBonus, 0.78, getMaxDifficultyMultiplier(ascensionLevel));
}

function getBuffScalingBonus(floor) {
    const safeFloor = clamp(Number(floor) || 1, 1, TOTAL_FLOORS);
    // O buff do chefe 5 é o valor-base; depois de cada chefe derrotado,
    // o próximo bloco recebe +0,5 em cada atributo positivo do buff temporário.
    const defeatedBosses = Math.floor((safeFloor - 1) / 5);
    return defeatedBosses * BUFF_SCALING_PER_BOSS;
}

function formatBuffAmount(value) {
    const amount = Number(value) || 0;
    return Number.isInteger(amount) ? String(amount) : amount.toFixed(1).replace('.', ',');
}

function getBuffDisplayDescription(buff, floor) {
    if (!buff) return '';
    const bonus = getBuffScalingBonus(floor);
    if (!bonus) return buff.description;
    return buff.description.replace(/\+(\d+(?:[.,]\d+)?)/g, (_, raw) => {
        const base = Number(String(raw).replace(',', '.'));
        return `+${formatBuffAmount(base + bonus)}`;
    }) + ` (escala do bloco: +${formatBuffAmount(bonus)} por atributo)`;
}

function getBuffUntilFloor(startFloor) {
    const safeFloor = clamp(Number(startFloor) || 1, 1, TOTAL_FLOORS);
    const nextBossFloor = (Math.floor(safeFloor / 5) + 1) * 5;
    return Math.min(TOTAL_FLOORS, Math.max(safeFloor, nextBossFloor - 1));
}

function isBuffExpiredAtFloor(activeBuff, floor) {
    if (!activeBuff || !activeBuff.code) return false;
    const startFloor = Number(activeBuff.startFloor || 0);
    const untilFloor = Number(activeBuff.untilFloor || 0);
    return Number(floor) > untilFloor || (isBossFloor(floor) && Number(floor) > startFloor);
}

function getRelicPityAfterBoss(currentCount, bossDefeated, relicClaimed = false) {
    if (relicClaimed) return 0;
    const current = clamp(Number(currentCount) || 0, 0, RELIC_EVENT_PITY_BOSSES);
    return bossDefeated ? Math.min(RELIC_EVENT_PITY_BOSSES, current + 1) : current;
}

function shouldSaveLifeWithSecondChance(relicCodes, alreadyUsed) {
    return Array.isArray(relicCodes) && relicCodes.includes('segunda_chance') && !Boolean(alreadyUsed);
}

function shouldBuffBreak(activeBuff, floor, rng = Math.random) {
    if (!activeBuff || !activeBuff.code) return false;
    const startFloor = Number(activeBuff.startFloor || 0);
    const untilFloor = Number(activeBuff.untilFloor || 0);
    if (floor <= startFloor || floor > untilFloor || isBossFloor(floor)) return false;
    return rng() < BUFF_BREAK_CHANCE;
}

function getNormalFloorBaseRange(floor) {
    const bandIndex = clamp(Math.floor((floor - 1) / 5), 0, FLOOR_REWARDS.normalBands.length - 1);
    return FLOOR_REWARDS.normalBands[bandIndex];
}

function getFloorCardDropRule(floor) {
    return FLOOR_CARD_DROPS.find(rule => floor >= rule.minFloor && floor <= rule.maxFloor) || null;
}

function getFloorRewardRange(floor) {
    if (floor === 50) {
        return { minCoins: 0, maxCoins: 0, packType: 'superpurple', packName: PACOTES?.superpurple?.nome || 'Pacote Super Purple', multiplier: null, extraCardChance: 0 };
    }
    if (floor === 40) {
        const dropRule = getFloorCardDropRule(floor);
        const minCoins = Math.round(4000 * TOWER_GROSS_PC_MULTIPLIER);
        const maxCoins = Math.round(4000 * 6 * TOWER_GROSS_PC_MULTIPLIER);
        return { minCoins, maxCoins, packType: null, packName: null, multiplier: null, jackpot: '10% de chance de multiplicar por ×2 a ×6 (base 4.000 PC)', extraCardChance: dropRule ? dropRule.chance : 0, extraCardProbabilities: dropRule ? dropRule.probabilities : null };
    }

    const common = !isBossFloor(floor);
    const range = common ? getNormalFloorBaseRange(floor) : FLOOR_REWARDS.bosses[floor];
    if (!range) throw new Error(`Faixa de recompensa do andar ${floor} não encontrada.`);
    const multiplier = floor / 2;
    const baseMultiplier = common ? COMMON_FLOOR_BASE_REWARD_MULTIPLIER : 1;
    const packType = isBossFloor(floor) ? (FLOOR_REWARDS.bosses[floor]?.pack || null) : null;
    const dropRule = getFloorCardDropRule(floor);
    return {
        minCoins: Math.round(range.min * baseMultiplier * multiplier * TOWER_GROSS_PC_MULTIPLIER),
        maxCoins: Math.round(range.max * baseMultiplier * multiplier * TOWER_GROSS_PC_MULTIPLIER),
        packType,
        packName: packType === 'normal' ? 'Pacote Normal (3 cartas)' : packType ? (PACOTES?.[packType]?.nome || packType) : null,
        multiplier,
        extraCardChance: dropRule ? dropRule.chance : 0,
        extraCardProbabilities: dropRule ? dropRule.probabilities : null
    };
}

function calculateFloorReward(floor, rng = Math.random) {
    if (floor === 50) {
        return { coins: 0, packType: 'superpurple', packName: PACOTES?.superpurple?.nome || 'Super Purple', multiplier: null, baseCoins: 0 };
    }

    if (floor === 40) {
        const baseCoins = 4000;
        const multiplied = rng() < 0.10;
        const jackpotMultiplier = multiplied ? Math.floor(rng() * 5) + 2 : 1;
        const coins = Math.round(baseCoins * jackpotMultiplier * TOWER_GROSS_PC_MULTIPLIER);
        return {
            coins,
            packType: null,
            packName: null,
            multiplier: multiplied ? jackpotMultiplier : null,
            baseCoins
        };
    }

    const common = !isBossFloor(floor);
    const range = common ? getNormalFloorBaseRange(floor) : FLOOR_REWARDS.bosses[floor];
    if (!range) throw new Error(`Configuração de recompensa do andar ${floor} não encontrada.`);
    const rawBaseCoins = randomInt(range.min, range.max, rng);
    const baseCoins = common ? Math.floor(rawBaseCoins * COMMON_FLOOR_BASE_REWARD_MULTIPLIER) : rawBaseCoins;
    const grossCoins = Math.floor(baseCoins * (floor / 2));
    const coins = Math.round(grossCoins * TOWER_GROSS_PC_MULTIPLIER);
    const packType = isBossFloor(floor) ? (FLOOR_REWARDS.bosses[floor]?.pack || null) : null;
    return {
        coins,
        baseCoins,
        multiplier: floor / 2,
        grossPcMultiplier: TOWER_GROSS_PC_MULTIPLIER,
        packType,
        packName: packType === 'normal' ? 'Pacote Normal (3 cartas)' : packType ? (PACOTES?.[packType]?.nome || packType) : null
    };
}

function calculateKitMedicalBaseReward(floor, rng = Math.random) {
    // O andar 40 tem jackpot próprio (×2 a ×6); o Kit Médico calcula 20% da base, antes desse sorteio.
    if (Number(floor) === 40) return 4000;
    return Number(calculateFloorReward(Number(floor), rng).coins) || 0;
}

function mapRarityKey(key) {
    const value = String(key || '').toLowerCase();
    if (value === 'purpleprime') return 'Prime Purple';
    if (value === 'prime') return 'Prime';
    if (value === 'goat') return 'GOAT';
    if (value === 'medio' || value === 'médio') return 'Médio';
    return 'Bagre';
}

function pickRarity(probabilities, rng = Math.random) {
    const entries = Object.entries(probabilities || {})
        .map(([key, value]) => [key, Math.max(0, Number(value) || 0)])
        .filter(([, weight]) => weight > 0);
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    if (!entries.length || total <= 0) return 'Bagre';
    const roll = rng() * total;
    let accumulated = 0;
    for (const [key, weight] of entries) {
        accumulated += weight;
        if (roll < accumulated) return mapRarityKey(key);
    }
    return mapRarityKey(entries[entries.length - 1][0]);
}

function getRelicExtraCardChance(floor, relicCodes = [], relicState = {}) {
    const rule = getFloorCardDropRule(floor);
    if (!rule) return 0;
    let chance = rule.chance;
    if (relicCodes.includes('ima_cartas')) chance += 0.05;
    if (relicCodes.includes('nucleo_purple')) chance += Math.min(0.95, Number(relicState.nucleusCharge || 0) * 0.08);
    if (relicCodes.includes('coroa_espinhos')) chance += 0.10;
    if (relicCodes.includes('ruptura_regras')) chance += 0.10;
    chance += getTitanNormalDropBonus(relicCodes, relicState);
    if ((relicState.merchantBuffs || []).some(b => b.kind === 'luck' && Number(b.remaining || 0) > 0)) chance += 0.05;
    return Math.min(0.95, chance);
}

function normalizeTowerRarityKey(rarity) {
    const key = String(rarity || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (key.includes('prime')) return 'prime';
    if (key.includes('goat')) return 'goat';
    if (key.includes('medio')) return 'medio';
    if (key.includes('bagre')) return 'bagre';
    return null;
}

function upgradeRarityBand(rarity) {
    const key = normalizeTowerRarityKey(rarity);
    const index = RELIC_RARITY_ORDER.indexOf(key);
    if (index < 0) return null;
    return RELIC_RARITY_LABELS[RELIC_RARITY_ORDER[Math.min(RELIC_RARITY_ORDER.length - 1, index + 1)]];
}

function getTitanBossPcBonus(relicCodes = [], ascensionLevel = 0, relicState = {}) {
    if (!relicCodes.includes('coracao_tita') || Number(ascensionLevel) < 2) return 0;
    const bossStacks = clamp(Number(relicState.titanStacks) || 0, 0, 5);
    return bossStacks * 0.05;
}

function applyTitanPcBonus(plan = {}) {
    const multiplier = Math.max(1, Number(plan.titanPcBonusMultiplier) || 1);
    return {
        ...plan,
        coins: Math.floor(Math.max(0, Number(plan.coins) || 0) * multiplier),
        normalPackBonus: Math.floor(Math.max(0, Number(plan.normalPackBonus) || 0) * multiplier)
    };
}

function getTitanNormalDropBonus(relicCodes = [], relicState = {}) {
    if (!relicCodes.includes('coracao_tita')) return 0;
    const normalWins = Math.max(0, Math.floor(Number(relicState.titanNormalWins) || 0));
    return Math.floor(normalWins / 5) * 0.01;
}

async function applyRupturaRarityUpgrades(rewardCards = [], relicCodes = [], rng = Math.random, cardGenerator = generateCard) {
    const cards = Array.isArray(rewardCards) ? [...rewardCards] : [];
    if (!relicCodes.includes('ruptura_regras')) return { cards, upgradedCount: 0 };
    let upgradedCount = 0;
    for (let index = 0; index < cards.length; index++) {
        const entry = cards[index];
        const originalCard = entry?.card;
        if (!originalCard || normalizeTowerRarityKey(originalCard.rarity) === 'prime') continue;
        const nextRarity = upgradeRarityBand(originalCard.rarity);
        if (!nextRarity || rng() >= 0.10) continue;
        try {
            const upgradedCard = await cardGenerator(nextRarity, 'free');
            if (upgradedCard) {
                cards[index] = { ...entry, card: upgradedCard, rarityUpgradedFrom: originalCard.rarity };
                upgradedCount++;
            }
        } catch (error) {
            // Um upgrade opcional que falha não pode invalidar a recompensa original.
            console.warn('[torre] Não foi possível melhorar a raridade pela Ruptura:', error.message);
        }
    }
    return { cards, upgradedCount };
}

function validateRelicLoadout(selected = [], ascensionLevel = 0) {
    if (!Array.isArray(selected)) throw new Error('Seleção de relíquias inválida.');
    if (new Set(selected).size !== selected.length) throw new Error('Você não pode equipar duas cópias da mesma relíquia.');
    if (selected.some(code => !TOWER_RELICS[code])) throw new Error('Uma das relíquias selecionadas é inválida.');
    const supremeCount = selected.filter(code => SUPREME_RELICS.has(code)).length;
    if (supremeCount > 1) throw new Error('Você só pode equipar uma relíquia Suprema por vez.');
    if (supremeCount > 0 && Number(ascensionLevel) < 2) throw new Error('Relíquias Supremas só podem ser equipadas a partir da Ascensão 2.');
    const hasThrone = selected.includes('trono_ascendente');
    const normalRelics = selected.filter(code => !SUPREME_RELICS.has(code));
    if (!hasThrone && normalRelics.length > 2) throw new Error('Você pode equipar até 2 relíquias normais. O slot Supremo é separado.');
    if (hasThrone && normalRelics.length > 3) throw new Error('Com o Trono, você pode equipar até 3 relíquias normais: 2 livres e 1 Lendária adicional.');
    if (hasThrone && normalRelics.length === 3 && !normalRelics.some(code => LEGENDARY_RELICS.has(code))) {
        throw new Error('O terceiro slot liberado pelo Trono aceita somente uma relíquia Lendária.');
    }
    return { hasThrone, normalCount: normalRelics.length, supremeCount };
}

function findLastLegendaryRelicIndex(codes = []) {
    for (let index = codes.length - 1; index >= 0; index--) {
        if (LEGENDARY_RELICS.has(codes[index])) return index;
    }
    return -1;
}

function normalizeRelicLoadout(selected = []) {
    const codes = Array.isArray(selected) ? selected : [];
    const supremes = codes.filter(code => SUPREME_RELICS.has(code)).slice(0, 1);
    const normals = codes.filter(code => !SUPREME_RELICS.has(code));

    // Com Trono e três relíquias não-Supremas, o slot adicional fica sempre
    // serializado por último e reservado a uma Lendária. Assim, se o Trono
    // desgastar, esse último slot pode ser desativado sem remover os dois normais.
    if (supremes.includes('trono_ascendente') && normals.length === 3) {
        const extraIndex = findLastLegendaryRelicIndex(normals);
        if (extraIndex >= 0) {
            const [extraLegendary] = normals.splice(extraIndex, 1);
            return [...normals.slice(0, 2), extraLegendary, ...supremes];
        }
    }
    return [...normals.slice(0, 3), ...supremes];
}

function applyOperationalRelicSlots(equippedCodes = []) {
    const codes = Array.isArray(equippedCodes) ? equippedCodes : [];
    const activeSupremes = codes.filter(code => SUPREME_RELICS.has(code)).slice(0, 1);
    const normalCodes = codes.filter(code => !SUPREME_RELICS.has(code));
    let activeNormals = normalCodes.slice(0, 2);

    if (activeSupremes.includes('trono_ascendente') && normalCodes.length > 2) {
        // O terceiro slot só pode ser Lendário. Reordena também seleções antigas.
        const extraIndex = findLastLegendaryRelicIndex(normalCodes);
        if (extraIndex >= 0) {
            const extraLegendary = normalCodes[extraIndex];
            const regularSlots = normalCodes.filter((_, index) => index !== extraIndex).slice(0, 2);
            activeNormals = [...regularSlots, extraLegendary];
        }
    } else if (!activeSupremes.includes('trono_ascendente') && normalCodes.length > 2) {
        // Sem Trono (inclusive quando ele está desgastado), desativa a Lendária
        // que ocupava a vaga adicional e mantém os dois slots normais.
        const extraIndex = findLastLegendaryRelicIndex(normalCodes);
        const regularSlots = extraIndex >= 0
            ? normalCodes.filter((_, index) => index !== extraIndex)
            : normalCodes;
        activeNormals = regularSlots.slice(0, 2);
    }

    const allowedNormals = new Set(activeNormals);
    return codes.filter(code => SUPREME_RELICS.has(code)
        ? activeSupremes.includes(code)
        : allowedNormals.has(code));
}

async function generateTowerExtraCard(floor, rng = Math.random, relicCodes = [], relicState = {}) {
    const rule = getFloorCardDropRule(floor);
    const effectiveChance = getRelicExtraCardChance(floor, relicCodes, relicState);
    if (!rule || rng() >= effectiveChance) return null;
    let rarity = pickRarity(rule.probabilities, rng);
    const luckActive = (relicState.merchantBuffs || []).some(b => b.kind === 'luck' && Number(b.remaining || 0) > 0);
    if ((relicCodes.includes('cacador_raridades') || luckActive) && rng() < (0.20 + (luckActive ? 0.05 : 0))) rarity = upgradeRarityBand(rarity);
    try {
        let card;
        const position = relicCodes.includes('ima_cartas') ? (relicState.imaPosition || 'gk') : null;
        if (position && POSITIONS.includes(position)) {
            // Distribuição 2:1:1: escolhida = 50%; cada uma das outras = 25%.
            const target = rng() < 0.5 ? position : POSITIONS.filter(role => role !== position)[Math.floor(rng() * 2)];
            card = await generateCardFromRandomTemplateByPosition(target.toUpperCase(), rarity, 'free');
        } else {
            card = await generateCard(rarity, 'free');
        }
        if (!card) return null;
        return { card, source: 'tower_extra_card' };
    } catch (error) {
        // Falha de uma carta bônus não deve apagar a recompensa principal do andar.
        console.warn(`[torre] Não foi possível gerar carta extra no andar ${floor}:`, error.message);
        return null;
    }
}

async function generateTowerPack(packType) {
    const cards = [];
    if (packType === 'normal') {
        for (let i = 0; i < 3; i++) {
            const card = await generateCard();
            if (!card) throw new Error('Não foi possível gerar uma das cartas do pacote normal.');
            cards.push({ card, source: 'tower_normal_pack' });
        }
        return { cards, label: 'Pacote Normal (3 cartas)', normalPackBonus: cards.length * 5 };
    }

    const pack = PACOTES && PACOTES[packType];
    if (!pack) throw new Error(`Tipo de pacote de recompensa desconhecido: ${packType}`);

    const packGeneratorType = packType === 'superpurple'
        ? 'super_purple'
        : packType === 'purplesupremo'
            ? 'supremo'
            : 'free';
    const mainRarity = pickRarity(pack.probabilidades);
    const mainCard = await generateCard(mainRarity, packGeneratorType);
    if (!mainCard) throw new Error(`Não foi possível gerar o pacote ${pack.nome}.`);
    cards.push({ card: mainCard, source: `tower_${packType}` });

    // Reproduz a chance de pacote extra usada por /comprarpacote, sem cobrar PC.
    if (Array.isArray(pack.extra) && pack.extra.length > 0) {
        const templates = await getAllTemplates();
        if (templates.length > 1) {
            const roll = Math.random();
            let acc = 0;
            let extraType = null;
            for (const option of pack.extra) {
                acc += Number(option.chance) || 0;
                if (roll < acc) {
                    extraType = option.tipo;
                    break;
                }
            }
            const extraPack = extraType && PACOTES[extraType];
            if (extraPack) {
                const extraRarity = pickRarity(extraPack.probabilidades || PACOTES.normal.probabilidades);
                const extraCard = await generateUpgradeCard(extraRarity);
                if (extraCard) cards.push({ card: extraCard, source: `tower_extra_${extraType}` });
            }
        }
    }

    return { cards, label: pack.nome, normalPackBonus: 0 };
}

async function insertTowerCard(conn, discordId, card, source) {
    const stats = card.stats || {};
    const rarity = String(card.rarity || 'Bagre');
    const values = [
        discordId,
        card.template_id || null,
        card.player_name || 'Jogador',
        String(card.position || 'VL').toUpperCase(),
        card.avatar || '⚽',
        rarity,
        Number(card.overall) || 50,
        source,
        JSON.stringify(stats),
        Number(stats.posicionamento) || 0,
        Number(stats.saidaDeBola) || 0,
        Number(stats.defesa) || 0,
        Number(stats.drible) || 0,
        Number(stats.passe) || 0,
        Number(stats.finalizacao) || 0,
        0,
        0,
        0,
        true,
        card.colecao_id || null,
        false
    ];
    const [insert] = await conn.query(`
        INSERT INTO user_cards (
            discord_id, template_id, player_name, position, avatar, rarity, overall_rating,
            source, stats, posicionamento, saidaDeBola, defesa, drible, passe, finalizacao,
            goals_conceded, clean_sheets, own_goals, negociavel, colecao_id, position_changed
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id
    `, values);
    if (!insert || !insert.insertId) throw new Error('Falha ao salvar carta de recompensa da Torre.');
    if (rarity === 'Prime Purple') {
        await require('../utils/purplePrimeVisual').applyPurplePrimeVisual(Number(insert.insertId),discordId,{conn});
    }
    try { require('../utils/cardEvents').notifyCardsChanged(discordId); } catch (_) { }
    return Number(insert.insertId);
}

async function releaseTowerMatch(discordId, token) {
    try {
        await query(`
            UPDATE tower_progress
            SET match_active = FALSE, match_token = NULL, match_started_at = NULL, updated_at = NOW()
            WHERE discord_id = ? AND match_token = ? AND match_active = TRUE
        `, [discordId, token]);
    } catch (error) {
        console.warn('[torre] Não foi possível liberar a tentativa:', error.message);
    }
}

function getSupremeRelicDropChance(floor, ascensionLevel, ownsSupreme) {
    if (Number(ascensionLevel) < 2) return 0;
    // Primeira Suprema na Ascensão 2+: 35% dentro do evento de relíquia direta.
    // Depois da primeira: começa em 5% e escala linearmente até 10% no andar 50.
    if (!ownsSupreme) return 0.35;
    const progress = clamp((Number(floor || 1) - 1) / (TOTAL_FLOORS - 1), 0, 1);
    return 0.05 + (0.05 * progress);
}

async function rollNormalRelicReward(conn, discordId, floor, ascensionLevel = 0, repeated = false, seasonKey = null) {
    if (isBossFloor(floor)) return null;
    const roll = Math.random();
    // 25% base, +15% relativos por Ascensão. Repetições: -25% relativo.
    const repeatMultiplier = repeated ? .75 : 1;
    const fragChance = .25 * (1 + .15*Math.max(0,Math.min(4,Number(ascensionLevel)||0))) * repeatMultiplier;
    if (roll < fragChance) {
        await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + 1 WHERE discord_id = ?', [discordId]);
        await auditTowerFragments(conn, {discordId, source:'andar_comum', delta:1, seasonKey, ascensionLevel, floor, details:{repeated}});
        return {text:'🧩 Recompensa extra: +1 Fragmento de Relíquia.'};
    }
    if (roll >= fragChance + .05*repeatMultiplier) return null;
    const [rows] = await conn.query('SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ?', [discordId]);
    const owned = new Set((rows || []).map(r => r.relic_code));
    const ownsSupreme = [...owned].some(code => TOWER_RELICS[code]?.rarity === 'suprema');
    const supremeChance = getSupremeRelicDropChance(floor, ascensionLevel, ownsSupreme);
    let rarity;
    if (supremeChance > 0 && Math.random() < supremeChance) {
        rarity = 'suprema';
    } else {
        const rollTier = Math.random();
        rarity = rollTier < 0.75 ? 'rara' : rollTier < 0.97 ? 'epica' : 'lendaria';
    }
    let pool = Object.values(TOWER_RELICS).filter(r => r.rarity === rarity && !owned.has(r.code));
    if (!pool.length) pool = Object.values(TOWER_RELICS).filter(r => ['rara','epica','lendaria'].includes(r.rarity) && !owned.has(r.code));
    if (pool.length) {
        const relic = pool[randomInt(0,pool.length-1)];
        await conn.query('INSERT INTO tower_relic_inventory (discord_id,relic_code,source,is_damaged) VALUES (?,?,?,FALSE) ON CONFLICT (discord_id,relic_code) DO NOTHING RETURNING relic_id', [discordId,relic.code,'tower_normal_drop']);
        const details = getRelicChoiceDetails(relic.code);
        return {text:`🧿 **RELÍQUIA ENCONTRADA!**\n**${relic.name}**\n**Raridade:** ${details?.rarityBadge || '⚪ RARIDADE DESCONHECIDA'}\n**Efeito:** ${details?.description || 'Descrição indisponível.'}\n\nAdicionada à sua coleção. Use /torre reliquias para equipá-la.`};
    }
    const [pr] = await conn.query('SELECT purple_coins,purple_coins_earned,username,name FROM players WHERE discord_id = ? FOR UPDATE',[discordId]);
    if (!pr?.[0]) return null;
    const player=pr[0], before=Number(player.purple_coins)||0, after=before+250;
    await conn.query('UPDATE players SET purple_coins=?, purple_coins_earned=COALESCE(purple_coins_earned,0)+250, updated_at=NOW() WHERE discord_id=?',[after,discordId]);
    await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'GAIN','tower_relic_duplicate','Relíquia duplicada de combate normal',250,?,?,?) RETURNING id`,[discordId,player.username||player.name||null,before,after,JSON.stringify({source:'tower_normal_relic_drop',floor})]);
    return {text:'🎁 A relíquia duplicada foi convertida em +250 PC.'};
}

async function finalizeTowerMatch({ discordId, token, floor, won, rewardPlan, packCards, challengeMode = false }) {
    const conn = await pool.getConnection();
    const primeCardIds = [];
    let balance = null;
    let cardIds = [];
    let newLives = null;
    let nextFloor = floor;
    let lifeGained = false;
    let lifeSavedByRelic = false;
    let lifeSavedByMochila = false;
    let lifeRecoveredByKit = false;
    let kitMedicalHealAttempted = false;
    let kitMedicalCoins = 0;
    // Mantém a recompensa-base no escopo da transação para registrar corretamente o histórico do Kit Médico.
    let baseReward = 0;
    let buffBroken = false;
    let buffExpired = false;
    let pendingEvent = null;
    let resultAscensionLevel = 0;
    let resultAscensionUnlockedLevel = null;
    let resultTowerCompleted = false;
    let normalRelicReward = null;
    let orbReward = null;
    let repeatedFloor = false;
    let newlyWornRelics = [];
    let ascendantChallengeWon = false;
    let ascendantChallengeFailed = false;
    let ascendantChallengeStake = 0;
    let ascendantChallengeFragments = 0;
    let ascendantChallengeRepeated = false;
    let relicStateForResult = {};
    let equippedRelicsForResult = [];

    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query(
            'SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE',
            [discordId]
        );
        const state = progressRows && progressRows[0];
        const relicStateBefore = parseTowerJson(state?.relic_state, {});
        relicStateForResult = relicStateBefore;
        const challenge = relicStateBefore.ascendantChallenge || null;
        const expectedCurrentFloor = challengeMode && challenge?.stage === 'rematch'
            ? Number(challenge.bossFloor) + 1
            : floor;
        if (!state || !state.match_active || state.match_token !== token || Number(state.current_floor) !== expectedCurrentFloor) {
            throw new Error('Esta tentativa da Torre não está mais ativa. Nenhuma recompensa foi processada.');
        }

        const selectedRelics = parseTowerJson(state.equipped_relics, []);
        let relicInventoryRows = [];
        if (selectedRelics.length) {
            const marks = selectedRelics.map(() => '?').join(',');
            const [rows] = await conn.query(
                `SELECT relic_code, is_damaged FROM tower_relic_inventory WHERE discord_id = ? AND relic_code IN (${marks}) FOR UPDATE`,
                [discordId, ...selectedRelics]
            );
            relicInventoryRows = rows || [];
        }
        const inventoryByCode = new Map(relicInventoryRows.map(row => [row.relic_code, row]));
        const equippedRelics = applyOperationalRelicSlots(
            selectedRelics.filter(code => !inventoryByCode.get(code)?.is_damaged)
        );
        equippedRelicsForResult = equippedRelics;
        const wearResult = advanceRelicDurability(relicStateBefore, equippedRelics);
        const relicState = wearResult.relicState;
        newlyWornRelics = wearResult.worn;
        if (newlyWornRelics.length) {
            const marks = newlyWornRelics.map(() => '?').join(',');
            await conn.query(
                `UPDATE tower_relic_inventory SET is_damaged = TRUE WHERE discord_id = ? AND relic_code IN (${marks})`,
                [discordId, ...newlyWornRelics]
            );
        }

        if (challengeMode && won) {
            if (!challenge || challenge.stage !== 'rematch') throw new Error('A revanche do Desafio do Ascendente não está ativa.');
            relicState.ascendantChallenge = { ...challenge, stage: 'next', rematchWon: true, rematchWonAt: new Date().toISOString() };
            await conn.query(`
                UPDATE tower_progress
                SET relic_state = ?::jsonb, active_contract = NULL,
                    match_active = FALSE, match_token = NULL, match_started_at = NULL,
                    updated_at = NOW()
                WHERE discord_id = ? AND match_token = ? AND match_active = TRUE
            `, [JSON.stringify(relicState), discordId, token]);
            newLives = Number(state.lives);
            nextFloor = Number(state.current_floor);
            resultAscensionLevel = clampAscensionLevel(state.ascension_level);
            const [playerRows] = await conn.query('SELECT purple_coins FROM players WHERE discord_id = ?', [discordId]);
            balance = Number(playerRows?.[0]?.purple_coins || 0);
        } else if (won) {
            const ascensionLevel = clampAscensionLevel(state.ascension_level);
            const [duplicateRows] = await conn.query(
                'SELECT floor FROM tower_floor_history WHERE discord_id = ? AND season_key = ? AND ascension_level = ? AND floor = ?',
                [discordId, state.season_key, ascensionLevel, floor]
            );
            repeatedFloor = Boolean(duplicateRows && duplicateRows.length);
            const repeatFactor = repeatedFloor ? .75 : 1;
            // A redução de 25% é única, inclusive em chefes. Itens de marco são únicos.
            const totalCoinReward = Math.floor((Number(rewardPlan.coins || 0) + Number(rewardPlan.normalPackBonus || 0)) * repeatFactor);
            let balanceBefore = 0;
            let username = null;
            if (totalCoinReward > 0) {
                const [playerRows] = await conn.query(
                    'SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE',
                    [discordId]
                );
                const player = playerRows && playerRows[0];
                if (!player) throw new Error('Jogador não encontrado para receber a recompensa.');
                balanceBefore = Number(player.purple_coins) || 0;
                username = player.username || player.name || null;
                await conn.query(`
                    UPDATE players
                    SET purple_coins = COALESCE(purple_coins, 0) + ?,
                        purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?,
                        updated_at = NOW()
                    WHERE discord_id = ?
                `, [totalCoinReward, totalCoinReward, discordId]);
                balance = balanceBefore + totalCoinReward;
                await conn.query(`
                    INSERT INTO player_transactions (
                        discord_user_id, discord_username, transaction_type, item_type, item_name,
                        amount, balance_before, balance_after, metadata
                    ) VALUES (?, ?, 'GAIN', 'torre', ?, ?, ?, ?, ?)
                    RETURNING id
                `, [
                    discordId, username, `Recompensa Torre - Andar ${floor}`,
                    totalCoinReward, balanceBefore, balance,
                    JSON.stringify({
                        source: 'tower_reward', floor, season: state.season_key,
                        ascensionLevel: Number(state.ascension_level || 0),
                        ascensionMultiplier: Number(rewardPlan.ascensionMultiplier || 1),
                        baseCoins: rewardPlan.baseCoinsBeforeAscension ?? rewardPlan.coins,
                        paidCoins: rewardPlan.coins,
                        normalPackBonus: rewardPlan.normalPackBonus || 0,
                        baseNormalPackBonus: rewardPlan.baseNormalPackBonus || 0,
                        investmentDoubleApplied: Boolean(rewardPlan.investmentDoubleApplied),
                        investmentDoubleBonusCoins: Number(rewardPlan.investmentDoubleBonusCoins || 0),
                        multiplier: rewardPlan.multiplier || null
                    })
                ]);
            } else {
                const [playerRows] = await conn.query('SELECT purple_coins FROM players WHERE discord_id = ?', [discordId]);
                balance = Number(playerRows && playerRows[0] ? playerRows[0].purple_coins : 0);
            }

            for (const item of (packCards || []).filter(() => !repeatedFloor || Math.random() < .75)) {
                const id = await insertTowerCard(conn, discordId, item.card, item.source);
                cardIds.push({ id, name: item.card.player_name, rarity: item.card.rarity, position: item.card.position, overall: item.card.overall });
                if (String(item.card.rarity).toLowerCase() === 'prime') primeCardIds.push(id);
            }
            if (cardIds.length) {
                await conn.query('UPDATE players SET cartas_obtidas = COALESCE(cartas_obtidas, 0) + ? WHERE discord_id = ?', [cardIds.length, discordId]);
            }
            if (repeatedFloor) {
                await conn.query(`UPDATE tower_floor_history SET repeat_wins=repeat_wins+1 WHERE discord_id=? AND season_key=? AND ascension_level=? AND floor=?`,[discordId,state.season_key,ascensionLevel,floor]);
            } else {
                await conn.query(`INSERT INTO tower_floor_history (discord_id,season_key,floor,ascension_level,reward_coins,pack_type,reward_cards) VALUES(?,?,?,?,?,?,?::jsonb) RETURNING discord_id`,[discordId,state.season_key,floor,ascensionLevel,totalCoinReward,rewardPlan.packType,JSON.stringify(cardIds)]);
            }
            normalRelicReward = await rollNormalRelicReward(conn,discordId,floor,ascensionLevel,repeatedFloor,state.season_key);
            orbReward=ORB_SYSTEM.rollDrop(floor,ascensionLevel,repeatedFloor);
            if (orbReward) await ORB_SYSTEM.grantOrb(conn,discordId,orbReward);
            const livesBefore = Number(state.lives);
            relicState.winStreak = equippedRelics.includes('sangue_campeao') ? Math.min(10, Number(relicState.winStreak || 0) + 1) : 0;
            if (isBossFloor(floor)) relicState.treasureHunterEventUsedSinceBoss = false;
            else if (rewardPlan.treasureHunterEventTriggered) relicState.treasureHunterEventUsedSinceBoss = true;
            if (!isBossFloor(floor)) {
                const investment=(relicState.merchantBuffs||[]).find(b=>b.kind==='coins' && Number(b.remaining||0)>0);
                if (investment) investment.bonusEarned=Math.min(Number(investment.bonusCap??700),Number(investment.bonusEarned||0)+Math.floor(Number(rewardPlan.investmentBonus||0)*repeatFactor));
            }
            advanceMerchantBuffs(relicState, floor, true);
            if (rewardPlan.extraCardWon) relicState.nucleusCharge = 0;
            else if (equippedRelics.includes('nucleo_purple')) relicState.nucleusCharge = Math.min(11, Number(relicState.nucleusCharge || 0) + 1);
            if (rewardPlan.mirrorChargeUsed) relicState.mirrorCharge = 0;
            if (isBossFloor(floor) && equippedRelics.includes('espelho_destino')) relicState.mirrorCharge = 1;
            if (isBossFloor(floor) && equippedRelics.includes('fenix')) relicState.phoenixReady = true;
            if (equippedRelics.includes('mochila_emergencia')) {
                const charges = Number.isFinite(Number(relicState.mochilaCharges)) ? Number(relicState.mochilaCharges) : 1;
                if (isBossFloor(floor)) relicState.mochilaCharges = Math.min(2, charges + 1);
                else relicState.mochilaCharges = Math.min(2, charges);
            }
            if (Number(state.ascension_level || 0) >= 2 && equippedRelics.includes('coracao_tita')) {
                if (isBossFloor(floor)) relicState.titanStacks = Math.min(5, Number(relicState.titanStacks || 0) + 1);
                else relicState.titanNormalWins = Math.max(0, Number(relicState.titanNormalWins || 0)) + 1;
            }

            // O Desafio do Ascendente termina somente após a revanche e esta próxima luta.
            if (relicState.ascendantChallenge?.stage === 'next') {
                ascendantChallengeStake = Number(relicState.ascendantChallenge.stake || 0);
                const challengePrize = getAscendantChallengeReward(ascendantChallengeStake);
                const challengeBossFloor = Number(relicState.ascendantChallenge.bossFloor);
                // Todas as recompensas da temporada/Ascensão/chefe ficam registradas permanentemente.
                const [pastChallenge] = await conn.query('SELECT id FROM tower_challenge_rewards WHERE discord_id=? AND season_key=? AND ascension_level=? AND boss_floor=? LIMIT 1', [discordId,state.season_key,ascensionLevel,challengeBossFloor]);
                ascendantChallengeRepeated = pastChallenge.length > 0;
                ascendantChallengeFragments = ascendantChallengeRepeated ? Math.floor(challengePrize.fragments * .75) : challengePrize.fragments;
                const [recentRewardRows] = await conn.query("SELECT COUNT(*)::int AS total FROM tower_challenge_rewards WHERE discord_id=? AND rewarded_at > NOW() - INTERVAL '24 hours'",[discordId]);
                if(Number(relicState.challengeRewardCountRun || 0)>=ASCENDANT_CHALLENGE_RUN_LIMIT || Number(recentRewardRows[0]?.total || 0)>=ASCENDANT_CHALLENGE_24H_LIMIT) {
                    // Esta situação não ocorre no fluxo normal: o limite é validado antes da aposta.
                    throw Error('Limite de recompensas do Desafio atingido durante a partida. Entre em contato com a administração.');
                }
                const [playerRows] = await conn.query('SELECT purple_coins, purple_coins_earned, username, name FROM players WHERE discord_id = ? FOR UPDATE', [discordId]);
                const player = playerRows?.[0];
                if (!player) throw new Error('Jogador não encontrado para devolver a aposta do Desafio do Ascendente.');
                const before = Number(player.purple_coins) || 0;
                const after = before + ascendantChallengeStake;
                await conn.query('UPDATE players SET purple_coins = ?, purple_coins_earned = COALESCE(purple_coins_earned,0) + ?, updated_at = NOW() WHERE discord_id = ?', [after, ascendantChallengeStake, discordId]);
                await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'GAIN','tower_ascendant_challenge','Desafio do Ascendente concluído',?,?,?,?) RETURNING id`, [discordId, player.username || player.name || null, ascendantChallengeStake, before, after, JSON.stringify({ bossFloor: challengeBossFloor, stake: ascendantChallengeStake, rewardFragments: ascendantChallengeFragments, repeated: ascendantChallengeRepeated, rewardCardWeights: challengePrize.cardWeights })]);
                await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + ? WHERE discord_id = ?', [ascendantChallengeFragments, discordId]);
                await conn.query('INSERT INTO tower_challenge_rewards(discord_id,season_key,ascension_level,boss_floor,fragments_granted) VALUES(?,?,?,?,?) RETURNING id', [discordId,state.season_key,ascensionLevel,challengeBossFloor,ascendantChallengeFragments]);
                await auditTowerFragments(conn, {discordId, source:'desafio_ascendente', delta:ascendantChallengeFragments, seasonKey:state.season_key, ascensionLevel, floor, details:{bossFloor:challengeBossFloor, stake:ascendantChallengeStake, repeated:ascendantChallengeRepeated}});
                relicState.challengeRewardCountRun = Number(relicState.challengeRewardCountRun || 0) + 1;
                balance = after;
                relicState.ascendantChallenge = null;
                ascendantChallengeWon = true;
            }

            if (floor === TOTAL_FLOORS) {
                relicState.titanStacks = 0;
                relicState.titanNormalWins = 0;
                relicState.nucleusCharge = 0;
                relicState.winStreak = 0;
                relicState.phoenixReady = false;
                relicState.mochilaCharges = 1;
                relicState.mirrorCharge = 0;
                relicState.ruptureUsed = false;
                relicState.compassUsedFloor = 0;
                relicState.challengeBossesUsed = [];
                relicState.challengeRewardCountRun = 0;
                relicState.ascendantChallenge = null;
            }
            lifeGained = Boolean(rewardPlan.lifeBonus) && (!repeatedFloor || Math.random() < .75) && livesBefore < MAX_LIVES;
            const ascensionUnlockedLevel = floor === TOTAL_FLOORS && ascensionLevel < ASCENSION_MAX ? ascensionLevel + 1 : null;
            const advancingAscension = ascensionUnlockedLevel !== null;
            const towerCompleted = floor === TOTAL_FLOORS && !advancingAscension;
            const nextAscensionLevel = advancingAscension ? ascensionUnlockedLevel : ascensionLevel;
            nextFloor = advancingAscension ? 1 : floor + 1;
            const activeBuff = parseTowerJson(state.active_buff, {});
            buffBroken = shouldBuffBreak(activeBuff, floor, Math.random, equippedRelics);
            buffExpired = !buffBroken && isBuffExpiredAtFloor(activeBuff, nextFloor);
            const clearBuffCycle = buffBroken || buffExpired || isBossFloor(nextFloor) || advancingAscension;
            const relicPityAfterBoss = getRelicPityAfterBoss(state.bosses_since_relic_event, isBossFloor(floor) && floor < TOTAL_FLOORS, false);
            const storedPendingEvent = (!repeatedFloor || Math.random() < .75) && rewardPlan.pendingEvent
                ? {
                    ...rewardPlan.pendingEvent,
                    // A relíquia pode desgastar nesta própria luta; nesse caso, não libera o botão do evento.
                }
                : null;

            await conn.query(`
                UPDATE tower_progress
                SET current_floor = ?,
                    ascension_level = ?,
                    highest_ascension_unlocked=GREATEST(highest_ascension_unlocked, ?),
                    lives = LEAST(lives + ?, ?),
                    best_floor = CASE WHEN ? THEN 0 ELSE GREATEST(best_floor, ?) END,
                    all_time_best_floor = GREATEST(all_time_best_floor, ?),
                    completed_at = CASE WHEN ? THEN NOW() WHEN ? THEN NULL ELSE completed_at END,
                    active_buff = CASE WHEN ? THEN '{}'::jsonb ELSE active_buff END,
                    active_buff_until_floor = CASE WHEN ? THEN 0 ELSE active_buff_until_floor END,
                    buff_history = CASE WHEN ? THEN '[]'::jsonb ELSE buff_history END,
                    pending_buff_options = CASE WHEN ? THEN '[]'::jsonb ELSE pending_buff_options END,
                    pending_buff_floor = CASE WHEN ? THEN NULL ELSE pending_buff_floor END,
                    bosses_since_relic_event = ?,
                    relic_state = ?::jsonb,
                    second_chance_used = CASE WHEN ? THEN FALSE ELSE second_chance_used END,
                    pending_event = ?::jsonb,
                    active_contract = NULL,
                    match_active = FALSE, match_token = NULL, match_started_at = NULL,
                    updated_at = NOW()
                WHERE discord_id = ? AND match_token = ? AND match_active = TRUE
            `, [
                nextFloor, nextAscensionLevel, nextAscensionLevel, lifeGained ? 1 : 0, MAX_LIVES,
                advancingAscension, floor, floor,
                towerCompleted, advancingAscension,
                clearBuffCycle, clearBuffCycle, clearBuffCycle, clearBuffCycle, clearBuffCycle,
                relicPityAfterBoss,
                JSON.stringify(relicState),
                isBossFloor(floor) && equippedRelics.includes('fenix'),
                storedPendingEvent ? JSON.stringify(storedPendingEvent) : null,
                discordId, token
            ]);
            newLives = Math.min(MAX_LIVES, livesBefore + (lifeGained ? 1 : 0));
            if (equippedRelics.includes('kit_medico')) {
                const kitHeal = attemptKitMedicalHeal(relicState, newLives, Math.random);
                Object.assign(relicState, kitHeal.relicState);
                newLives = kitHeal.lives;
                lifeRecoveredByKit = kitHeal.recovered;
                kitMedicalHealAttempted = kitHeal.attempted;
            }
            pendingEvent = storedPendingEvent;
            resultAscensionLevel = nextAscensionLevel;
            resultAscensionUnlockedLevel = ascensionUnlockedLevel;
            resultTowerCompleted = towerCompleted;
        } else {
            resultAscensionLevel = clampAscensionLevel(state.ascension_level);
            relicState.winStreak = 0;
            const phoenixSaved = equippedRelics.includes('fenix') && Boolean(relicState.phoenixReady);
            const secondChanceSaved = shouldSaveLifeWithSecondChance(equippedRelics, state.second_chance_used);
            lifeSavedByRelic = phoenixSaved || secondChanceSaved;
            if (phoenixSaved) relicState.phoenixReady = false;
            if (!lifeSavedByRelic && isBossFloor(floor) && equippedRelics.includes('mochila_emergencia')) {
                const mochilaAttempt = consumeMochilaCharge(relicState);
                Object.assign(relicState, mochilaAttempt.relicState);
                if (mochilaAttempt.saved) {
                    lifeSavedByRelic = true;
                    lifeSavedByMochila = true;
                }
            }
            newLives = lifeSavedByRelic ? Number(state.lives) : Math.max(0, Number(state.lives) - 1);

            if (equippedRelics.includes('kit_medico')) {
                baseReward = calculateKitMedicalBaseReward(floor);
                kitMedicalCoins = Math.floor(baseReward * 0.20);
                const kitHeal = attemptKitMedicalHeal(relicState, newLives, Math.random);
                Object.assign(relicState, kitHeal.relicState);
                newLives = kitHeal.lives;
                lifeRecoveredByKit = kitHeal.recovered;
                kitMedicalHealAttempted = kitHeal.attempted;
            }
            advanceMerchantBuffs(relicState, floor, false);

            if (kitMedicalCoins > 0) {
                const [playerRows] = await conn.query('SELECT purple_coins, purple_coins_earned, username, name FROM players WHERE discord_id = ? FOR UPDATE', [discordId]);
                const player = playerRows?.[0];
                if (player) {
                    const before = Number(player.purple_coins) || 0;
                    balance = before + kitMedicalCoins;
                    await conn.query('UPDATE players SET purple_coins = ?, purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?, updated_at = NOW() WHERE discord_id = ?', [balance, kitMedicalCoins, discordId]);
                    await conn.query(`INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata) VALUES (?, ?, 'GAIN', 'torre_relic', 'Kit Médico - derrota', ?, ?, ?, ?) RETURNING id`, [discordId, player.username || player.name || null, kitMedicalCoins, before, balance, JSON.stringify({ source: 'tower_relic_kit_medico', floor, baseReward, percent: 0.20 })]);
                }
            }

            if (isAscendantChallengeFailure({ challenge, won, lifeSavedByRelic, lifeSavedByMochila })) {
                ascendantChallengeFailed = true;
                ascendantChallengeStake = Number(challenge.stake || 0);
                relicState.ascendantChallenge = null;
            }
            await conn.query(`
                UPDATE tower_progress
                SET lives = ?, second_chance_used = CASE WHEN ? AND ? THEN TRUE ELSE second_chance_used END,
                    relic_state = ?::jsonb, active_contract = NULL,
                    match_active = FALSE, match_token = NULL, match_started_at = NULL,
                    updated_at = NOW()
                WHERE discord_id = ? AND match_token = ? AND match_active = TRUE
            `, [newLives, lifeSavedByRelic, equippedRelics.includes('segunda_chance'), JSON.stringify(relicState), discordId, token]);
            if (balance === null) {
                const [playerRows] = await conn.query('SELECT purple_coins FROM players WHERE discord_id = ?', [discordId]);
                balance = Number(playerRows && playerRows[0] ? playerRows[0].purple_coins : 0);
            }
            nextFloor = Number(state.current_floor);
        }

        await conn.commit();
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }

    for (const cardId of primeCardIds) {
        try { await rolarEAplicar(cardId, discordId); }
        catch (error) { console.warn('[torre] Falha ao aplicar cosmético Prime especial:', error.message); }
    }

    const usedChallengeBosses = Array.isArray(relicStateForResult.challengeBossesUsed)
        ? relicStateForResult.challengeBossesUsed.map(Number)
        : [];
    const challengeOfferAvailable = Boolean(
        won && !challengeMode && isBossFloor(floor) && floor < TOTAL_FLOORS &&
        equippedRelicsForResult.includes('aposta_ascendente') &&
        !newlyWornRelics.includes('aposta_ascendente') &&
        !usedChallengeBosses.includes(Number(floor)) &&
        Number(relicStateForResult.challengeRewardCountRun || 0) < ASCENDANT_CHALLENGE_RUN_LIMIT &&
        !relicStateForResult.ascendantChallenge
    );

    return {
        balance, cardIds, lives: newLives, nextFloor, primeCardIds,
        lifeGained, lifeSavedByRelic, lifeSavedByMochila, lifeRecoveredByKit, kitMedicalCoins, kitMedicalHealAttempted,
        buffBroken, buffExpired, pendingEvent, normalRelicReward, orbReward, repeatedFloor, newlyWornRelics,
        treasureHunterEventTriggered: Boolean(rewardPlan?.treasureHunterEventTriggered),
        ascendantChallengeWon, ascendantChallengeFailed, ascendantChallengeStake, ascendantChallengeFragments, ascendantChallengeRepeated,
        challengeOfferAvailable,
        ascensionLevel: resultAscensionLevel,
        ascensionUnlockedLevel: resultAscensionUnlockedLevel,
        towerCompleted: resultTowerCompleted
    };
}

async function getUserTeamCards(team) {
    const cards = {};
    for (const role of POSITIONS) {
        const cardId = team[`${role}_card_id`];
        if (!cardId) return null;
        const dbCard = await getCardById(cardId, team.owner_discord_id);
        if (!dbCard) return null;
        cards[role] = normalizeCard(dbCard, role);
    }
    return cards;
}

async function getUserCoachId(discordId) {
    const rows = await query('SELECT treinador_id FROM players WHERE discord_id = ?', [discordId]);
    return rows && rows[0] ? rows[0].treinador_id || null : null;
}

async function getUserSponsor(team) {
    return require('../utils/patrocinioV2').getTeamSponsor(team);
}

async function getBotSponsor(excludeSponsorCode = null) {
    return require('../utils/patrocinioV2').chooseRandomAiSponsor(excludeSponsorCode);
}

const SPONSOR_ALIASES = {
    def: 'defesa', pas: 'passe', fin: 'finalizacao', dri: 'drible', pos: 'posicionamento', sai: 'saidaDeBola',
    defesa: 'defesa',
    posicionamento: 'posicionamento',
    drible: 'drible',
    passe: 'passe',
    finalizacao: 'finalizacao',
    saidadebola: 'saidaDeBola',
    saida_de_bola: 'saidaDeBola'
};

function applySponsorBuffs(cards, sponsor) {
    if (!sponsor) return null;
    return require('../utils/patrocinioV2').applySponsorToCards(cards, sponsor);
}

const BOT_ROLE_ABILITIES = {
    gk: ['Muralha', 'GK Libero', 'GK Skill'],
    vl: ['Maestro', 'Pitbull', 'Box to Box'],
    pv: ['Matador', 'Falso 9', 'Ponta']
};

function pickRandomBotAbility(role) {
    const options = BOT_ROLE_ABILITIES[role] || [];
    return options.length ? options[Math.floor(Math.random() * options.length)] : null;
}

function buildTowerBotTeam(userCards, floor, userCoachId, userSponsorId, templates, botSponsor = null, ascensionLevel = 0, relicCodes = [], relicState = {}) {
    const weaken = (relicState.merchantBuffs || []).some(b => b.kind === 'weaken' && Number(b.remaining || 0) > 0 && !isBossFloor(floor));
    const multiplier = getDifficultyMultiplier(floor, ascensionLevel) * (relicCodes.includes('coroa_espinhos') ? 1.04 : 1) * (weaken ? 0.97 : 1);
    const roster = typeof amistosoHelpers.selectBotRoster === 'function'
        ? amistosoHelpers.selectBotRoster(userCards)
        : {
            gk: { name: 'RIVELINDO' },
            vl: { name: 'ESQUECE' },
            pv: { name: 'ENZOESPANCAUTERO' }
        };
    const templateMap = new Map((templates || []).map(item => [normalizeName(item.name), item]));
    const botCards = {};
    const rawStatsByRole = {};

    POSITIONS.forEach((role, index) => {
        const userCard = userCards[role];
        const rawStats = {};
        const stats = {};
        for (const key of ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao']) {
            const base = numberOr(userCard[key], 50);
            const raw = 50 + (base - 50) * multiplier;
            rawStats[key] = raw;
            stats[key] = Math.round(clamp(raw, 1, 99));
        }
        rawStatsByRole[role] = rawStats;

        const template = templateMap.get(normalizeName(roster[role].name));
        const avatar = template && template.avatar
            ? template.avatar
            : (role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽');
        const overallRaw = 50 + (numberOr(userCard.overall_rating, 50) - 50) * multiplier;
        const card = {
            id: -(Date.now() * 10 + index + 1),
            player_name: roster[role].name,
            avatar,
            overall_rating: Math.round(clamp(overallRaw, 1, 99)),
            rarity: overallRaw >= 90 ? 'Prime' : overallRaw >= 82 ? 'GOAT' : overallRaw >= 74 ? 'Médio' : 'Bagre',
            role,
            position: role.toUpperCase(),
            ...stats,
            pos: stats.posicionamento,
            sai: stats.saidaDeBola,
            def: stats.defesa,
            stats,
            baseStats: { ...stats },
            habilidade_equipada: pickRandomBotAbility(role)
        };
        syncCardStats(card);
        botCards[role] = card;
    });

    const botCoach = typeof amistosoHelpers.chooseBotCoach === 'function'
        ? amistosoHelpers.chooseBotCoach(userCoachId)
        : null;
    if (botCoach && typeof amistosoHelpers.applyCoachBuffs === 'function') {
        amistosoHelpers.applyCoachBuffs(botCards, botCoach, COACH_MULTIPLIERS.torreAI);
    }
    applySponsorBuffs(botCards, botSponsor);

    const sponsorKey = String(botSponsor?.bonus_atributo || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z_]/g, '');
    const sponsorStat = SPONSOR_ALIASES[sponsorKey];
    const sponsorBonus = Number(botSponsor?.bonus_valor) || 0;
    const coachBuffs = botCoach?.buffs || {};
    let maxOverflow = 0;
    for (const role of POSITIONS) {
        for (const key of ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao']) {
            const rawWithBuffs = numberOr(rawStatsByRole[role][key], 50)
                + Number(coachBuffs[key] || 0)
                + (sponsorStat === key ? sponsorBonus : 0);
            maxOverflow = Math.max(maxOverflow, rawWithBuffs - 99);
        }
    }
    // Atributos acima de 99 não aparecem no card, mas também não devem deixar
    // os últimos andares fáceis. A pressão cresce ao longo da Torre e é aplicada
    // somente aos cálculos do time 2 nesta modalidade (ataque e defesas do GK).
    const overflowPressure = clamp(maxOverflow * 0.003, 0, 0.04);
    const progress = clamp((multiplier - 0.78) / (getMaxDifficultyMultiplier(ascensionLevel) - 0.78), 0, 1);
    const stagePressure = 0.07 * Math.pow(progress, 1.1);
    const ascensionPressure = clampAscensionLevel(ascensionLevel) * ASCENSION_PRESSURE_STEP;
    const pressure = clamp(stagePressure + overflowPressure * 0.75 + ascensionPressure, 0, 0.18);
    return { botCards, multiplier, pressure, botCoach, botSponsor };
}

function getDifficultyText(multiplier) {
    return `${(multiplier * 100).toFixed(1).replace('.', ',')}%`;
}

function formatLives(lives) {
    return '❤️'.repeat(Math.max(0, Math.min(MAX_LIVES, Number(lives) || 0))) + '🖤'.repeat(Math.max(0, MAX_LIVES - Math.min(MAX_LIVES, Number(lives) || 0)));
}

function formatLivesCount(lives) {
    const count = Number(lives) || 0;
    return `**${count}/${MAX_LIVES}**`;
}

function buildLifeRewardLine(rewardPlan, result) {
    if (!rewardPlan || !rewardPlan.lifeBonus) return '';
    const origem = rewardPlan.lifeBonusSource === 'boss' ? 'Chefe derrotado' : 'Bônus de sorte';
    if (result && result.lifeGained) return `\n❤️ **+1 vida!** ${origem}`;
    return `\n❤️ ${origem}, mas você já está com o máximo de vidas (${MAX_LIVES}).`;
}

function buildTowerLiveEmbed({ floor, lives, teamName, botName, teamOverall, botOverall, botCards, userCoach, botCoach, userSponsor, botSponsor, userEstiloId = null, buffs = [], contract = null, ascensionLevel = 0, difficultyMultiplier = 1, score, lines, stats, duration }) {
    const currentScore = score || { team1: 0, team2: 0 };
    const parts = buildLiveParts({ lines: lines || [], stats: stats || null, duration, previousCount: 4 });
    const boss = isBossFloor(floor);
    const embed = new EmbedBuilder()
        .setColor(parts.goalNow ? 0xF1C40F : boss ? 0xF59E0B : 0x8B5CF6)
        .setTitle(`${boss ? '👑 CHEFE' : '🏰 TORRE'} · ANDAR ${floor}/${TOTAL_FLOORS} · AO VIVO`)
        .setDescription(
            `🔴 **${teamName}**  **${Number(currentScore.team1) || 0} × ${Number(currentScore.team2) || 0}**  **${botName}** 🔵\n` +
            `${parts.timeLine}${parts.statsLine ? `\n${parts.statsLine}` : ''}\n` +
            `❤️ **Vidas:** ${formatLives(lives)}  ·  **IA:** ${botOverall} OVR\n` +
            `⚔️ **${getAscensionLabel(ascensionLevel)}** · Dificuldade da IA: **${getDifficultyText(difficultyMultiplier)}**`
        )
        .addFields(
            { name: '🎙️ Lance atual', value: (parts.narrationText || 'A bola vai rolar...').slice(0, 1024), inline: false },
            { name: '📣 Lances anteriores', value: (parts.previousText || 'Nenhum lance ainda.').slice(0, 1024), inline: false },
            { name: '⚖️ Força dos times', value: `🔴 Seu time: **${teamOverall} OVR**\n🔵 IA: **${botOverall} OVR**`, inline: true },
            { name: '🎓 Treinadores', value: `🔴 ${userCoach ? `**${userCoach.nome}**` : 'Sem treinador'}\n🔵 ${botCoach ? `**${botCoach.nome}**` : 'Sem treinador'}`, inline: true },
            { name: '🏢 Patrocínios', value: `🔴 ${userSponsor ? `**${userSponsor.name || userSponsor.nome}**` : 'Sem patrocínio'}\n🔵 ${botSponsor ? `**${botSponsor.name || botSponsor.nome}**` : 'Sem patrocínio'}`, inline: true },
            { name: '🎭 Estilos de jogo', value: `🔴 ${require('../utils/estilosJogo').formatarEstilo(userEstiloId)}\n🔵 ${require('../utils/estilosJogo').formatarEstilo(botCards && botCards.estilo)}`, inline: false },
            ...(buffs.length ? [{ name: '🧪 Buff ativo / relíquias', value: buffs.join('\n').slice(0, 1024), inline: false }] : []),
            ...(contract ? [{ name: '📜 Contrato ativo', value: `${contract.name}\n${contract.description}`.slice(0, 1024), inline: false }] : []),
            { name: '🤖 Escalação da IA', value: POSITIONS.map(role => `**${role.toUpperCase()}** ${botCards[role].player_name} · ${botCards[role].overall_rating} OVR · ${botCards[role].habilidade_equipada || 'sem habilidade'}`).join('\n').slice(0, 1024), inline: false }
        )
        .setFooter({ text: 'Sem estatísticas de partidas oficiais; cartas dos pacotes entram normalmente na coleção.' })
        .setTimestamp();
    return embed;
}

function calculateRewardDisplay(plan) {
    const lines = [];
    if (plan.coins > 0) {
        lines.push(`💜 **+${plan.coins.toLocaleString('pt-BR')} PC**`);
        if (plan.multiplier) lines.push(`🎲 Multiplicador de sorte: **×${plan.multiplier}**`);
    }
    if (plan.ascensionMultiplier > 1 && (Number(plan.coins || 0) > 0 || Number(plan.normalPackBonus || 0) > 0)) {
        lines.push(`⚔️ Bônus da ${getAscensionLabel(plan.ascensionLevel)}: **×${formatRewardMultiplier(plan.ascensionMultiplier)} em todos os PC deste andar**`);
    }
    if (plan.investmentDoubleApplied) lines.push(`🪙 **Investimento Inicial ativado: recompensa em PC dobrada! (+${Number(plan.investmentDoubleBonusCoins || 0).toLocaleString('pt-BR')} PC adicionais)**`);
    if (Number(plan.titanPcBonusPercent || 0) > 0) lines.push(`🐉 **Coração do Titã: +${Number(plan.titanPcBonusPercent)}% PC** pelas vitórias de chefes anteriores.`);
    if (Number(plan.ruptureUpgradedCardsCount || 0) > 0) lines.push(`🌀 **Ruptura da Raridade:** ${Number(plan.ruptureUpgradedCardsCount)} carta(s) tiveram a raridade melhorada.`);
    if (plan.normalPackBonus > 0) lines.push(`📦 Bônus do pacote normal: **+${plan.normalPackBonus} PC**`);
    if (plan.packLabel) lines.push(`🎁 **${plan.packLabel}**`);
    if (plan.extraCardWon) lines.push(`✨ **Carta extra da Torre:** ${plan.extraCardRarity || 'Carta surpresa'}`);
    else if (plan.extraCardChance > 0) lines.push(`🎴 Chance de carta extra neste andar: **${Math.round(plan.extraCardChance * 100)}%** (não veio desta vez)`);
    return lines.join('\n') || 'Sem moedas adicionais.';
}

function applyAscensionRewardMultiplier(basePlan, normalPackBonus = 0) {
    const ascensionMultiplier = Number(basePlan?.ascensionMultiplier) || 1;
    return {
        ...basePlan,
        baseCoinsBeforeAscension: Number(basePlan?.coins || 0),
        coins: Math.floor(Number(basePlan?.coins || 0) * ascensionMultiplier),
        normalPackBonus: Math.floor(Number(normalPackBonus || 0) * ascensionMultiplier),
        baseNormalPackBonus: Number(normalPackBonus || 0)
    };
}

function buildRewardPlan(floor, contract = null, relicCodes = [], ascensionLevel = 0, bossesSinceRelicEvent = 0, relicState = {}, rng = Math.random, eventOptions = {}) {
    const coins = calculateFloorReward(floor, rng);
    const dropRule = getFloorCardDropRule(floor);
    const extraCardChance = getRelicExtraCardChance(floor, relicCodes, relicState);
    if (relicCodes.includes('sangue_campeao')) coins.coins = Math.floor(Number(coins.coins || 0) * (1 + Math.min(10, Number(relicState.winStreak || 0)) * 0.02));
    if (relicCodes.includes('coroa_espinhos')) coins.coins = Math.floor(Number(coins.coins || 0) * 1.25);
    const titanPcBonus = getTitanBossPcBonus(relicCodes, ascensionLevel, relicState);
    const investment=(relicState.merchantBuffs || []).find(b=>b.kind==='coins' && Number(b.remaining||0)>0);
    if (investment && !isBossFloor(floor)) {
        const base=Math.max(0,Number(coins.coins)||0);
        const available=Math.max(0,Number(investment.bonusCap??700)-Number(investment.bonusEarned||0));
        coins.investmentBonus=Math.min(available,Math.floor(base*Number(investment.value||.20)));
        coins.coins=base+coins.investmentBonus;
    }
    if (contract && Number(contract.rewardMultiplier) > 1) {
        coins.coins = Math.floor(Number(coins.coins || 0) * Number(contract.rewardMultiplier));
    }

    let pendingEvent = null;
    let treasureHunterEventTriggered = false;
    const activeMerchantCodes = (relicState.merchantBuffs || []).filter(buff => Number(buff.remaining || 0) > 0).map(buff => buff.code);
    if (isBossFloor(floor) && floor < TOTAL_FLOORS) {
        const compensationPending = Boolean(relicState.relicCompensationPending);
        pendingEvent = makeRandomTowerEvent(floor, rng, {
            forceTreasure: compensationPending || Number(bossesSinceRelicEvent || 0) >= RELIC_EVENT_PITY_BOSSES,
            ascensionLevel,
            ownsSupreme: Boolean(eventOptions.ownsSupreme),
            activeMerchantCodes
        });
        if (compensationPending) {
            pendingEvent.compensationRelic = true;
            pendingEvent.title = '🎁 Baú de Compensação';
            pendingEvent.description = 'A Torre preparou uma relíquia nova como compensação pela atualização. Abra o baú para recebê-la.';
        }
    } else if (!isBossFloor(floor) && floor < TOTAL_FLOORS && relicCodes.includes('fita_isolante')) {
        const hunterResult = rollTreasureHunterEvent(floor, relicCodes, relicState, rng, {
            ascensionLevel,
            ownsSupreme: Boolean(eventOptions.ownsSupreme),
            activeMerchantCodes
        });
        pendingEvent = hunterResult.event;
        treasureHunterEventTriggered = hunterResult.triggered;
    }

    return {
        ...coins,
        extraCardChance,
        titanPcBonusPercent: Math.round(titanPcBonus * 100),
        titanPcBonusMultiplier: 1 + titanPcBonus,
        extraCardWon: false,
        extraCardRarity: null,
        normalPackBonus: 0,
        packLabel: null,
        equippedRelics: relicCodes,
        relicState,
        contractCode: contract?.code || null,
        ascensionLevel: clampAscensionLevel(ascensionLevel),
        ascensionMultiplier: getAscensionRewardMultiplier(ascensionLevel),
        pendingEvent,
        treasureHunterEventTriggered,
        investmentDouble: shouldDoubleInvestmentReward(floor, relicCodes, rng)
    };
}

async function promptMirrorChoice(interaction, discordId, card) {
    const description = `Carta extra recebida: **${card.player_name || 'Jogador'}** · ${card.position || '—'} · ${card.rarity || '—'} · ${card.overall || '—'} OVR.\n\nVocê tem uma carga do Espelho do Destino. Escolha uma única vez:`;
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`tower_mirror|${discordId}|keep`).setLabel('Manter').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`tower_mirror|${discordId}|reflect`).setLabel('Refletir').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`tower_mirror|${discordId}|replicate`).setLabel('Replicar').setStyle(ButtonStyle.Success)
    );
    const message = await interaction.followUp({ content: description, components: [row], ephemeral: true });
    try {
        const choice = await message.awaitMessageComponent({
            filter: component => component.user?.id === discordId && component.customId.startsWith(`tower_mirror|${discordId}|`),
            time: 60_000
        });
        const action = choice.customId.split('|')[2];
        if (action === 'reflect') {
            try {
                const reflected = await generateCard(card.rarity, 'free');
                if (reflected) {
                    await choice.update({ content: `🪞 O Espelho refletiu **${card.player_name || 'a carta original'}** em **${reflected.player_name || 'uma nova carta'}**, mantendo a raridade **${card.rarity}**.`, components: [] });
                    return { card: reflected, replica: null, chargeUsed: true, action };
                }
                await choice.update({ content: '🪞 Não foi possível gerar a reflexão. A carta original foi mantida e a carga não foi consumida.', components: [] });
                return { card, replica: null, chargeUsed: false, action: 'keep' };
            } catch (error) {
                console.warn('[torre] Falha ao refletir carta pelo Espelho:', error.message);
                await choice.update({ content: '🪞 A reflexão falhou. A carta original foi mantida e a carga não foi consumida.', components: [] });
                return { card, replica: null, chargeUsed: false, action: 'keep' };
            }
        }
        if (action === 'replicate') {
            const duplicate = { ...card };
            delete duplicate.id;
            delete duplicate.card_id;
            delete duplicate.owner_discord_id;
            await choice.update({ content: `🪞 **${card.player_name || 'A carta'}** foi replicada. Você receberá duas cópias idênticas.`, components: [] });
            return { card, replica: duplicate, chargeUsed: true, action };
        }
        await choice.update({ content: `✅ Você manteve **${card.player_name || 'a carta extra'}**. A carga do Espelho foi consumida.`, components: [] });
        return { card, replica: null, chargeUsed: true, action: 'keep' };
    } catch (_) {
        try { await message.edit({ content: `${description}\n\nTempo esgotado: a carta original foi mantida e a carga permanece disponível.`, components: [] }); } catch (_) {}
        return { card, replica: null, chargeUsed: false, action: 'timeout' };
    }
}

async function commitWinnerReward(discordId, token, floor, basePlan, interaction = null) {
    const pack = basePlan.packType ? await generateTowerPack(basePlan.packType) : { cards: [], label: null, normalPackBonus: 0 };
    let extraCard = await generateTowerExtraCard(floor, Math.random, basePlan.equippedRelics || [], basePlan.relicState || {});
    const rewardCards = [...pack.cards];
    const relicCodes = basePlan.equippedRelics || [];
    const relicState = basePlan.relicState || {};
    let mirrorChargeUsed = false;
    let mirrorReplica = null;

    if (extraCard && relicCodes.includes('espelho_destino') && Number(relicState.mirrorCharge || 0) > 0 && interaction) {
        const mirror = await promptMirrorChoice(interaction, discordId, extraCard.card);
        extraCard = { card: mirror.card, source: 'tower_extra_card' };
        mirrorReplica = mirror.replica ? { card: mirror.replica, source: 'tower_mirror_replica' } : null;
        mirrorChargeUsed = Boolean(mirror.chargeUsed);
    }
    if (extraCard) rewardCards.push(extraCard);
    if (mirrorReplica) rewardCards.push(mirrorReplica);

    // Prêmio do Desafio: carta extra garantida de Médio+; a raridade melhora conforme a aposta.
    let challengeBonusCardWon = false;
    let challengePrize = null;
    if (basePlan.ascendantChallengeReward) {
        challengePrize = getAscendantChallengeReward(basePlan.ascendantChallengeStake);
        const challengeCard = await generateAscendantChallengeBonusCard(challengePrize.stake);
        rewardCards.push(challengeCard);
        challengeBonusCardWon = true;
    }

    const bossBonusCard = isBossFloor(floor) && relicCodes.includes('espolio_guerra');
    const crownBossCard = isBossFloor(floor) && relicCodes.includes('coroa_espinhos') && Math.random() < 0.20;
    if (bossBonusCard || crownBossCard) {
        try { rewardCards.push({ card: await generateCard(pickRarity({ medio: 70, goat: 25, prime: 5 }), 'free'), source: 'tower_relic_boss_card' }); }
        catch (error) { console.warn('[torre] Falha ao gerar carta bônus de chefe:', error.message); }
    }
    if (extraCard && relicCodes.includes('nucleo_purple') && Math.random() < 0.20) {
        try { rewardCards.push({ card: await generateCard(pickRarity(getFloorCardDropRule(floor)?.probabilities || { medio: 70, goat: 25, prime: 5 }), 'free'), source: 'tower_nucleus_second_card' }); }
        catch (error) { console.warn('[torre] Falha ao gerar segunda carta do Núcleo Purple:', error.message); }
    }
    const ruptureUpgrade = await applyRupturaRarityUpgrades(rewardCards, relicCodes, Math.random, generateCard);
    const finalRewardCards = ruptureUpgrade.cards;
    const finalExtraCard = finalRewardCards.find(item => item.source === 'tower_extra_card') || extraCard;
    const ascensionAdjustedPlan = applyAscensionRewardMultiplier(basePlan, pack.normalPackBonus || 0);
    const titanAdjustedPlan = applyTitanPcBonus(ascensionAdjustedPlan);
    const investmentAdjustedPlan = applyInvestmentDoubleReward(titanAdjustedPlan, Boolean(basePlan.investmentDouble), floor);
    const rewardPlan = {
        ...investmentAdjustedPlan,
        packLabel: pack.label || null,
        extraCardWon: Boolean(extraCard),
        extraCardRarity: finalExtraCard?.card?.rarity || null,
        ruptureUpgradedCardsCount: ruptureUpgrade.upgradedCount,
        mirrorChargeUsed,
        challengeBonusCardWon,
        challengeBonusFragments: challengePrize?.fragments || 0,
        challengeBonusStake: challengePrize?.stake || 0,
        lifeBonus: rollLifeBonus(floor, Number(basePlan.ascensionLevel || 0)).won,
        pendingEvent: basePlan.pendingEvent || null
    };
    const result = await finalizeTowerMatch({ discordId, token, floor, won: true, rewardPlan, packCards: finalRewardCards });
    try {
        const { checkAndMarkConquistas } = require('./conquistas');
        await checkAndMarkConquistas(discordId);
    } catch (error) {
        console.warn('[torre] Não foi possível atualizar conquistas após recompensa:', error.message);
    }
    return { ...result, rewardPlan, packCards: finalRewardCards };
}

function buildDefeatRewardDisplay(result = {}) {
    const kitCoins = Math.max(0, Number(result.kitMedicalCoins) || 0);
    if (kitCoins > 0) return `💜 **+${kitCoins.toLocaleString('pt-BR')} PC** recebidos pelo Kit Médico (20% da recompensa-base).`;
    return 'Nenhuma recompensa por esta tentativa.';
}

function formatLineupWithAbilities(cards) {
    if (!cards) return '—';
    return POSITIONS.filter(role => cards[role]).map(role => {
        const card = cards[role];
        return `**${role.toUpperCase()}** ${card.player_name} · ${card.overall_rating} OVR · ${card.habilidade_equipada || 'sem habilidade'}`;
    }).join('\n').slice(0, 1024) || '—';
}

function buildFinalMatchupFields({ userCoach, botCoach, userSponsor, botSponsor, userEstiloId, userCards, botCards, matchSummary }) {
    const estilos = require('../utils/estilosJogo');
    const fields = [
        { name: '🎓 Treinadores', value: `🔴 ${userCoach && userCoach.nome ? `**${userCoach.nome}**` : 'Sem treinador'}\n🔵 ${botCoach && botCoach.nome ? `**${botCoach.nome}**` : 'Sem treinador'}`, inline: true },
        { name: '🏢 Patrocínios', value: `🔴 ${userSponsor ? `**${userSponsor.name || userSponsor.nome}**` : 'Sem patrocínio'}\n🔵 ${botSponsor ? `**${botSponsor.name || botSponsor.nome}**` : 'Sem patrocínio'}`.slice(0, 1024), inline: true },
        { name: '🎭 Estilos de jogo', value: `🔴 ${estilos.formatarEstilo(userEstiloId)}\n🔵 ${estilos.formatarEstilo(botCards && botCards.estilo)}`, inline: false },
        { name: '🔴 Seu time (habilidades)', value: formatLineupWithAbilities(userCards), inline: false },
        { name: '🔵 Escalação da IA (habilidades)', value: formatLineupWithAbilities(botCards), inline: false }
    ];
    if (matchSummary) {
        const dash = (value) => value || '—';
        const block = (side) => `**Gols:** ${dash(matchSummary.goals(side))}\n**Ass:** ${dash(matchSummary.assists(side))}\n**Gols contra:** ${dash(matchSummary.ownGoals(side))}`;
        fields.push(
            { name: '🔴 Resumo do seu time', value: block('team1').slice(0, 1024), inline: true },
            { name: '🔵 Resumo da IA', value: block('team2').slice(0, 1024), inline: true }
        );
    }
    return fields;
}

function buildFinalEmbed({ floor, won, scoreUser, scoreBot, rewardPlan, result, lives, teamName, botName, seasonKey, userCoach = null, botCoach = null, userSponsor = null, botSponsor = null, userEstiloId = null, userCards = null, botCards = null, matchSummary = null }) {
    const boss = isBossFloor(floor);
    const embed = new EmbedBuilder()
        .setColor(won ? 0x16A34A : 0xDC2626)
        .setTitle(won ? `${boss ? '👑 CHEFE DERROTADO!' : '✅ ANDAR CONCLUÍDO!'}` : '💔 VOCÊ PERDEU UMA VIDA!')
        .setDescription(
            `🏰 **Andar ${floor}/${TOTAL_FLOORS}**\n` +
            `🔴 **${teamName}** ${scoreUser} × ${scoreBot} **${botName}** 🔵\n` +
            (won ? (floor === TOTAL_FLOORS
                ? (result.ascensionUnlockedLevel !== null && result.ascensionUnlockedLevel !== undefined
                    ? `🏆 **Torre concluída!** Você desbloqueou **${getAscensionLabel(result.ascensionUnlockedLevel)}**. A próxima run começa no andar 1 com recompensas ×${formatRewardMultiplier(getAscensionRewardMultiplier(result.ascensionUnlockedLevel))}. Use /torre entrar para continuar.`
                    : `🏆 **Torre concluída na dificuldade máxima!** Você chegou à Ascensão ${ASCENSION_MAX}/4 e conquistou recompensas de PC ×3. A próxima tentativa começa na próxima temporada.`)
                : `➡️ Próximo andar: **${result.nextFloor || floor + 1}**`)
                : `O progresso permanece no andar **${floor}**.${boss ? '\n\n📜 O contrato valeu apenas para esta tentativa e foi consumido. Na próxima tentativa deste chefe, você poderá escolher outro contrato ou seguir sem.' : ''}`)
        )
        .addFields(
            { name: '💜 Recompensa', value: won ? `${calculateRewardDisplay(rewardPlan)}${buildLifeRewardLine(rewardPlan, result)}`.slice(0, 1024) : buildDefeatRewardDisplay(result), inline: false },
            { name: '🎴 Cartas recebidas', value: won && result.cardIds.length ? result.cardIds.map(card => `• **${card.name}** (${card.position}) · ${card.rarity} · ${card.overall} OVR · ID #${card.id}`).join('\n').slice(0, 1024) : 'Nenhuma carta nesta partida.', inline: false },
            { name: '❤️ Vidas restantes', value: `${formatLives(result.lives)}  ${formatLivesCount(result.lives)}`, inline: true },
            { name: '💼 Saldo', value: `**${Number(result.balance || 0).toLocaleString('pt-BR')} PC**`, inline: true },
            { name: '⚔️ Ascensão da run', value: `**${getAscensionLabel(rewardPlan?.ascensionLevel ?? result.ascensionLevel)}** · PC ×${formatRewardMultiplier(getAscensionRewardMultiplier(rewardPlan?.ascensionLevel ?? result.ascensionLevel))}`, inline: true },
            ...buildFinalMatchupFields({ userCoach, botCoach, userSponsor, botSponsor, userEstiloId, userCards, botCards, matchSummary }),
            ...(result.buffBroken ? [{ name: '🧨 Buff quebrado', value: 'O buff ativo quebrou depois deste andar. Você perdeu os bônus dele.', inline: false }] : []),
            ...(result.buffExpired ? [{ name: '🧪 Buff encerrado', value: 'O buff anterior expirou automaticamente ao chegar no próximo chefe. Escolha uma nova melhoria para este bloco.', inline: false }] : []),
            ...(result.ascensionUnlockedLevel !== null && result.ascensionUnlockedLevel !== undefined ? [{ name: '⚔️ Nova ascensão desbloqueada', value: `**${getAscensionLabel(result.ascensionUnlockedLevel)}** · Recompensas em PC ×${formatRewardMultiplier(getAscensionRewardMultiplier(result.ascensionUnlockedLevel))} · IA mais forte.`, inline: false }] : [])
        )
        .setFooter({ text: `Temporada ${seasonKey} · Vidas renovam às 00h (+2), 12h (+1) e 18h (+2) de Brasília · Sem estatísticas oficiais` })
        .setTimestamp();
    if (embed.length > 5800) {
        embed.data.fields = (embed.data.fields || []).filter(field => !/Resumo/.test(field.name));
    }
    if (embed.length > 5800) {
        embed.data.fields = (embed.data.fields || []).filter(field => !/habilidades\)/.test(field.name));
    }
    if (result?.orbReward) embed.addFields({name:'🧪 Orb encontrada!',value:`${ORB_SYSTEM.ORBS[result.orbReward].name} · guardada no inventário.`,inline:false});
    if (result?.repeatedFloor) embed.addFields({name:'🔁 Recompensa repetida',value:'75% dos PC e das chances normais de drops. Prêmios únicos não repetem.',inline:false});
    return embed;
}

function parseTowerJson(value, fallback) {
    if (value === null || typeof value === 'undefined') return fallback;
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch (_) { return fallback; }
}

function sampleUnique(items, count = 3) {
    const copy = [...items];
    const selected = [];
    while (copy.length && selected.length < count) {
        const index = randomInt(0, copy.length - 1);
        selected.push(copy.splice(index, 1)[0]);
    }
    return selected;
}

function getNextSaoPauloMidnight(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const year = Number(values.year);
    const month = Number(values.month);
    const day = Number(values.day);
    const hour = Number(values.hour);
    const minute = Number(values.minute);
    const second = Number(values.second);
    const roundedNow = Math.floor(now.getTime() / 1000) * 1000;
    const localClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const localOffset = localClockAsUtc - roundedNow;
    const nextLocalMidnightAsUtc = Date.UTC(year, month - 1, day + 1, 0, 0, 0);
    return new Date(nextLocalMidnightAsUtc - localOffset);
}

function getLifePurchaseResetMessage(now = new Date()) {
    const resetAt = getNextSaoPauloMidnight(now);
    const remainingMs = Math.max(0, resetAt.getTime() - now.getTime());
    const totalMinutes = Math.ceil(remainingMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const date = new Intl.DateTimeFormat('pt-BR', {
        timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'
    }).format(resetAt);
    return `${date} às 00:00 (Brasília) · faltam ${hours}h ${String(minutes).padStart(2, '0')}min`;
}

function getLifePurchaseStatus(state, now = new Date()) {
    const windowKey = getLifeWindowKey(now);
    const purchasesInWindow = state?.lives_purchase_window === windowKey ? Number(state?.lives_purchased_today || 0) : 0;
    const purchaseLimit = getLifePurchaseLimit(windowKey);
    const used = purchasesInWindow >= purchaseLimit;
    const purchaseNumber = purchasesInWindow + 1;
    const cost = LIFE_PURCHASE_COSTS[Math.min(purchaseNumber - 1, LIFE_PURCHASE_COSTS.length - 1)];
    const nextAt = getNextLifeWindowAt(now);
    const nextUnix = Math.floor(nextAt.getTime() / 1000);
    if (used) return `Limite de ${purchaseLimit} compra${purchaseLimit > 1 ? 's' : ''} desta janela atingido. Próxima oportunidade às <t:${nextUnix}:t> (Brasília), começando em **${LIFE_PURCHASE_COSTS[0].toLocaleString('pt-BR')} PC**.`;
    if (Number(state?.lives || 0) >= MAX_LIVES) return `Disponível nesta janela por **${cost.toLocaleString('pt-BR')} PC**, quando estiver abaixo de ${MAX_LIVES} vidas. A janela fecha <t:${nextUnix}:R>.`;
    const priceInfo = purchaseLimit === 1
        ? `1 compra por **${LIFE_PURCHASE_COSTS[0].toLocaleString('pt-BR')} PC**`
        : purchasesInWindow === 0 ? `1ª por **${LIFE_PURCHASE_COSTS[0].toLocaleString('pt-BR')} PC** e 2ª por **${LIFE_PURCHASE_COSTS[1].toLocaleString('pt-BR')} PC**` : `2ª compra por **${cost.toLocaleString('pt-BR')} PC**`;
    return `Disponível: ${purchaseLimit - purchasesInWindow} compra(s) restante(s) nesta janela (${priceInfo}). Próxima janela às <t:${nextUnix}:t> (Brasília).`;
}

// Aviso mostrado quando o jogador fica sem vidas: diz se dá para comprar uma vida
// (e quanto custa / se o saldo cobre) ou quando as vidas renovam, com botão de lembrete.
async function buildNoLivesNotice(discordId, state, now = new Date()) {
    const windowKey = getLifeWindowKey(now);
    const purchasesInWindow = state?.lives_purchase_window === windowKey ? Number(state?.lives_purchased_today || 0) : 0;
    const purchaseLimit = getLifePurchaseLimit(windowKey);
    const used = purchasesInWindow >= purchaseLimit;
    const purchaseNumber = purchasesInWindow + 1;
    const cost = LIFE_PURCHASE_COSTS[Math.min(purchaseNumber - 1, LIFE_PURCHASE_COSTS.length - 1)];
    const floor = Number(state?.current_floor || 1);
    const resetAt = getNextLifeWindowAt(now);

    let compra;
    if (used) {
        const nextAt = getNextLifeWindowAt(now);
        compra = `🛒 Você já usou ${purchaseLimit === 1 ? 'a compra' : `as ${purchaseLimit} compras`} desta janela. A próxima oportunidade abre <t:${Math.floor(nextAt.getTime() / 1000)}:R>, começando em **${LIFE_PURCHASE_COSTS[0].toLocaleString('pt-BR')} PC**.`;
    } else {
        const restantes = `${purchaseLimit - purchasesInWindow}/${purchaseLimit} nesta janela`;
        let saldo = null;
        try {
            const rows = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [discordId]);
            saldo = Number(rows && rows[0] ? rows[0].purple_coins : 0) || 0;
        } catch (error) {
            console.warn('[torre] Não foi possível consultar o saldo para o aviso de vidas:', error.message);
        }
        if (saldo !== null && saldo < cost) {
            compra = `🛒 Você pode comprar uma vida por **${cost.toLocaleString('pt-BR')} PC** com \`/torre comprarvida\` (compra restante nesta janela: **${restantes}**), mas seu saldo é **${saldo.toLocaleString('pt-BR')} PC** (faltam **${(cost - saldo).toLocaleString('pt-BR')} PC**).`;
        } else {
            const saldoTexto = saldo !== null ? ` Seu saldo: **${saldo.toLocaleString('pt-BR')} PC**.` : '';
            compra = `🛒 **Dá para comprar uma vida agora!** Use \`/torre comprarvida\` por **${cost.toLocaleString('pt-BR')} PC** (compra restante nesta janela: **${restantes}**).${saldoTexto}`;
        }
    }

    const nextRegenUnix = Math.floor(getNextLifeWindowAt(now).getTime() / 1000);
    const ascension = clampAscensionLevel(state?.ascension_level || 0);
    const chance = getLifeDropChance(floor, ascension);
    const content = `💔 **Você ficou sem vidas na Torre!**\n${compra}\n` +
        `⏳ Próxima regeneração: <t:${nextRegenUnix}:R> (**+${getLifeRegenAmount(getLifeWindowKey(resetAt))} vida${getLifeRegenAmount(getLifeWindowKey(resetAt)) > 1 ? 's' : ''}**, até 5).\n` +
        `🎲 Chance de encontrar vida no andar comum ${floor}, ${getAscensionLabel(ascension)}: **${(chance * 100).toFixed(1).replace('.', ',')}%**. Chefes mantêm a recompensa garantida atual.\n` +
        `🏰 Seu progresso fica salvo no andar **${floor}/${TOTAL_FLOORS}**.`;
    return { content, components: [buildReminderRow('torre', discordId, resetAt.getTime())] };
}

async function comprarVidaTorre(discordId) {
    await ensureProgressRow(discordId);
    const now = new Date();
    const { dateKey } = getSaoPauloDateParts(now);
    const windowKey = getLifeWindowKey(now);
    const slot = getLifeWindowSlot(windowKey); // '00' | '12' | '18' — identifica a janela; o preço depende da compra 1/2
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query(`SELECT *, TO_CHAR(lives_purchase_date, 'YYYY-MM-DD') AS purchase_date_key FROM tower_progress WHERE discord_id = ? FOR UPDATE`, [discordId]);
        let state = progressRows?.[0];
        if (!state) throw new Error('Progresso da Torre não encontrado.');
        await applyPendingLifeRegenerations(conn, state, now);
        if (state.match_active) throw new Error('Você não pode comprar vida durante uma partida.');
        if (Number(state.current_floor) > TOTAL_FLOORS) throw new Error('Você já concluiu a Torre desta temporada.');
        if (Number(state.lives) >= MAX_LIVES) throw new Error(`Você já está no limite de ${MAX_LIVES} vidas.`);
        const purchasesInWindow = state.lives_purchase_window === windowKey && state.purchase_date_key === dateKey
            ? Number(state.lives_purchased_today || 0) : 0;
        const purchaseLimit = getLifePurchaseLimit(windowKey);
        if (purchasesInWindow >= purchaseLimit) {
            const nextAt = getNextLifeWindowAt(now);
            throw new Error(`Você já utilizou ${purchaseLimit === 1 ? 'a compra' : `as ${purchaseLimit} compras`} desta janela. A próxima abre <t:${Math.floor(nextAt.getTime() / 1000)}:R>, começando em ${LIFE_PURCHASE_COSTS[0].toLocaleString('pt-BR')} PC (Brasília).`);
        }
        const purchaseNumber = purchasesInWindow + 1;
        const cost = LIFE_PURCHASE_COSTS[purchaseNumber - 1];
        const [playerRows] = await conn.query('SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE', [discordId]);
        const player = playerRows?.[0];
        if (!player) throw new Error('Jogador não encontrado. Use `/obter` primeiro.');
        const balanceBefore = Number(player.purple_coins) || 0;
        if (balanceBefore < cost) throw new Error(`Você precisa de ${cost.toLocaleString('pt-BR')} PC. Seu saldo: ${balanceBefore.toLocaleString('pt-BR')} PC.`);
        const balanceAfter = balanceBefore - cost;
        await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [balanceAfter, discordId]);
        await conn.query(`UPDATE tower_progress SET lives = LEAST(lives + 1, ?), lives_purchased_today = ?, lives_purchase_date = ?, lives_purchase_window = ?, updated_at = NOW() WHERE discord_id = ?`, [MAX_LIVES, purchaseNumber, dateKey, windowKey, discordId]);
        await conn.query(`INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata) VALUES (?, ?, 'LOSS', 'torre_vida', ?, ?, ?, ?, ?) RETURNING id`, [discordId, player.username || player.name || null, `Vida extra da Torre (janela ${slot}h)`, -cost, balanceBefore, balanceAfter, JSON.stringify({ source: 'tower_life_purchase', purchaseWindow: windowKey, priceSlot: slot })]);
        await conn.commit();
        return { lives: Math.min(Number(state.lives) + 1, MAX_LIVES), purchaseNumber, cost, balance: balanceAfter, remainingPurchases: purchaseLimit - purchaseNumber, purchaseLimit, purchaseWindow: windowKey, slot };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally { conn.release(); }
}

function getBuffByCode(code) {
    return TOWER_BUFFS.find(buff => buff.code === code) || null;
}

async function showBuffDraft(interaction, state, floor) {
    let options = parseTowerJson(state.pending_buff_options, []);
    if (Number(state.pending_buff_floor) !== floor || !Array.isArray(options) || options.length !== 3) {
        options = sampleUnique(TOWER_BUFFS, 3).map(buff => buff.code);
        await query(`
            UPDATE tower_progress SET pending_buff_options = ?::jsonb, pending_buff_floor = ?, updated_at = NOW()
            WHERE discord_id = ?
        `, [JSON.stringify(options), floor, interaction.user.id]);
    }
    const buffs = options.map(getBuffByCode).filter(Boolean);
    const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle(`🧪 PREPARAÇÃO PARA O CHEFE · ANDAR ${floor}`)
        .setDescription(`Escolha **1 entre 3 melhorias**. Você terá **somente 1 buff ativo**: ele vale para este chefe e os andares comuns até o próximo chefe, com **15% de chance de quebrar após cada vitória em andar comum**. Ao chegar no próximo chefe, o buff anterior é removido automaticamente. A escolha fica salva mesmo que você saia do Discord.`)
        .addFields(buffs.map(buff => ({ name: buff.name, value: getBuffDisplayDescription(buff, floor), inline: false })))
        .setFooter({ text: 'Uma escolha por bloco de chefe · o buff pode quebrar antes do próximo chefe.' });
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`tower_buff|${interaction.user.id}|${floor}`)
        .setPlaceholder('Escolha seu único buff para este bloco de chefes')
        .addOptions(buffs.map(buff => ({ label: buff.name.replace(/^\S+\s/, '').slice(0, 100), value: buff.code, description: getBuffDisplayDescription(buff, floor).slice(0, 100) })));
    const payload = { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };

    // A escolha de buff é privada. O /torre entrar mantém partidas/resultados públicos,
    // mas remove a resposta pública temporária antes de enviar o menu ephemeral.
    try {
        await interaction.deleteReply();
    } catch (error) {
        console.warn('[torre] Não foi possível remover o placeholder público do draft:', error.message);
        try {
            await interaction.editReply({ content: '🔒 Uma escolha privada da Torre foi enviada para você.', embeds: [], components: [] });
        } catch (_) { }
    }
    return interaction.followUp({ ...payload, ephemeral: true });
}

async function handleBuffSelection(interaction) {
    const [, ownerId, floorRaw] = interaction.customId.split('|');
    if (ownerId !== interaction.user.id) return interaction.reply({ content: '❌ Esta escolha não pertence a você.', ephemeral: true });
    const floor = Number(floorRaw);
    const code = interaction.values && interaction.values[0];
    const buff = getBuffByCode(code);
    if (!buff) return interaction.reply({ content: '❌ Buff inválido. Use `/torre entrar` novamente.', ephemeral: true });

    await interaction.deferUpdate();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(
            'SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE',
            [ownerId]
        );
        const state = rows?.[0];
        const options = parseTowerJson(state?.pending_buff_options, []);
        if (!state || Number(state.current_floor) !== floor || Number(state.pending_buff_floor) !== floor || !options.includes(code) || state.match_active) {
            throw new Error('Essa seleção expirou ou já foi utilizada. Use `/torre entrar` para continuar.');
        }
        if (Number(state.lives || 0) <= 0) {
            throw new Error('Você está sem vidas. Use `/torre entrar` para ver quando elas regeneram.');
        }

        const activeBuff = { ...buff, startFloor: floor, untilFloor: getBuffUntilFloor(floor) };
        const history = [{ code: buff.code, category: buff.category, floor, chosenAt: new Date().toISOString() }];
        await conn.query(`
            UPDATE tower_progress
            SET active_buff = ?::jsonb, active_buff_until_floor = ?, buff_history = ?::jsonb,
                pending_buff_options = '[]'::jsonb, pending_buff_floor = NULL, updated_at = NOW()
            WHERE discord_id = ?
        `, [JSON.stringify(activeBuff), activeBuff.untilFloor, JSON.stringify(history), ownerId]);
        await conn.commit();
        // Após escolher o buff, apresenta os contratos imediatamente no mesmo menu privado.
        // Assim o usuário não precisa de /torre contrato nem de outro /torre entrar só para abrir opções.
        await interaction.editReply(buildContractMenuPayload(ownerId, floor, state, {
            intro: `✅ Você escolheu **${buff.name}**! ${getBuffDisplayDescription(buff, floor)}\n\n⏳ Efeito ativo dos andares **${floor} a ${activeBuff.untilFloor}**.\n\nAgora escolha um contrato opcional para este chefe, ou siga sem contrato.`
        }));
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        await interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
    } finally {
        conn.release();
    }
}

function addCardEffects(card, effects) {
    if (!card || !effects) return;
    for (const [stat, amount] of Object.entries(effects)) {
        card[stat] = clamp(numberOr(card[stat], 50) + Number(amount || 0), 1, 100);
    }
    syncCardStats(card);
}

function applyTowerRoguelikeEffects(cards, state, floor, contract) {
    const equipped = parseTowerJson(state.equipped_relics, []);
    const buff = parseTowerJson(state.active_buff, {});
    const applied = [];

    // Apenas o campo active_buff concede bônus. buff_history nunca é somado:
    // serve somente como trilha do último buff escolhido, sem sinergias acumuláveis.
    if (buff && buff.code && floor >= Number(buff.startFloor || 0)
        && floor <= Number(buff.untilFloor || state.active_buff_until_floor || 0)
        && !isBuffExpiredAtFloor(buff, floor)) {
        const brainBonus = equipped.includes('cerebro_tatico') ? 2 : 0;
        const scalingBonus = Number.isFinite(Number(buff.scalingBonus))
            ? Number(buff.scalingBonus)
            : getBuffScalingBonus(Number(buff.startFloor || floor));
        for (const role of POSITIONS) {
            const roleEffects = { ...(buff.effects?.all || {}), ...(buff.effects?.[role] || {}) };
            for (const key of Object.keys(roleEffects)) {
                roleEffects[key] = Number(roleEffects[key]) + scalingBonus + brainBonus;
            }
            addCardEffects(cards[role], roleEffects);
        }
        applied.push(buff.name || 'Buff da Torre');
    }

    if (equipped.includes('luvas_tita')) { addCardEffects(cards.gk, { defesa: 3 }); applied.push('Luvas do Titã (+3 DEF GK)'); }
    if (equipped.includes('chuteira_fantasma')) { addCardEffects(cards.pv, { drible: 4 }); applied.push('Chuteira Fantasma (+4 DRI PV)'); }
    const relicState = parseTowerJson(state.relic_state, {});
    if (equipped.includes('maestro_posicao')) {
        const role = POSITIONS.includes(relicState.maestroPosition) ? relicState.maestroPosition : 'gk';
        for (const stat of ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao']) {
            cards[role][stat] = clamp(numberOr(cards[role][stat], 50) * 1.05, 1, 99);
        }
        syncCardStats(cards[role]);
        applied.push(`Maestro da Posição (+5% em todos os atributos de ${role.toUpperCase()})`);
    }
    for (const mb of (relicState.merchantBuffs || [])) {
        if (mb.kind === 'attack') for (const role of ['vl','pv']) for (const stat of ['finalizacao','drible','passe']) cards[role][stat] = clamp(Math.round(numberOr(cards[role][stat],50)*(1+Number(mb.value||0))),1,100);
        if (mb.kind === 'defense') for (const role of ['gk','vl']) for (const stat of ['defesa','posicionamento','saidaDeBola']) cards[role][stat] = clamp(Math.round(numberOr(cards[role][stat],50)*(1+Number(mb.value||0))),1,100);
    }
    if (equipped.includes('coroa_espinhos')) applied.push('Coroa de Espinhos (IA +4%, PC +25%, carta extra +10 p.p.)');
    if (contract?.code === 'canhao_vidro') {
        addCardEffects(cards.gk, { defesa: -5 });
        addCardEffects(cards.pv, { finalizacao: 8 });
        applied.push('Contrato Canhão de Vidro');
    }
    if (equipped.includes('ruptura_regras')) {
        for (const role of POSITIONS) {
            for (const stat of ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao']) {
                cards[role][stat] = clamp(Math.round(numberOr(cards[role][stat], 50) * 1.02), 1, 100);
            }
            syncCardStats(cards[role]);
        }
        applied.push('Ruptura da Raridade (+2% em todos os atributos do time)');
    }
    return { applied, equipped };
}

async function carregarRelics(discordId) {
    await ensureTowerTables();
    return query(`
        SELECT relic_code, acquired_at, source, is_damaged
        FROM tower_relic_inventory WHERE discord_id = ? ORDER BY acquired_at ASC
    `, [discordId]);
}

async function getActiveEquippedRelicCodes(discordId, state) {
    const equipped = parseTowerJson(state?.equipped_relics, []);
    if (!equipped.length) return [];
    const marks = equipped.map(() => '?').join(',');
    const damagedRows = await query(`SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ? AND is_damaged = TRUE AND relic_code IN (${marks})`, [discordId, ...equipped]);
    const damaged = new Set((damagedRows || []).map(row => row.relic_code));
    return applyOperationalRelicSlots(equipped.filter(code => !damaged.has(code)));
}

async function handleRelics(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const [state, inventory] = await Promise.all([ensureProgressRow(interaction.user.id), carregarRelics(interaction.user.id)]);
    if (!inventory.length) {
        const bossesWithoutRelic = Number(state.bosses_since_relic_event || 0);
        const progressText = bossesWithoutRelic >= RELIC_EVENT_PITY_BOSSES
            ? '🎁 Ao derrotar o próximo chefe, você receberá um baú de relíquia garantido.'
            : `🎁 Há 35% de chance de Baú Escolhido e 20% de Baú Surpresa nos eventos pós-chefe. Se um chefe passar sem você receber relíquia, o próximo garante um baú (${bossesWithoutRelic}/${RELIC_EVENT_PITY_BOSSES}).`;
        return interaction.editReply({ content: `🧿 Você ainda não possui relíquias. Você pode encontrá-las em eventos de chefe, em algumas vitórias comuns ou fabricá-las com PC e fragmentos.\n\n${progressText}` });
    }
    const equipped = parseTowerJson(state.equipped_relics, []);
    const options = inventory.map(item => {
        const relic = TOWER_RELICS[item.relic_code];
        if (!relic) return null;
        const spent = relic.code === 'segunda_chance' && state.second_chance_used;
        const details = getRelicChoiceDetails(relic.code);
        return {
            label: `🟢 ${details?.rarityBadge || '⚪'} · ${relic.name.replace(/^\S+\s/, '')}`.slice(0, 100),
            value: relic.code,
            description: `${item.is_damaged ? '🔧 DESGASTADA · ' : ''}${relic.description}${spent ? ' Já foi consumida neste ciclo de proteção.' : ''}`.slice(0, 100),
            default: equipped.includes(relic.code)
        };
    }).filter(Boolean).slice(0, 25);
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`tower_relics|${interaction.user.id}`)
        .setPlaceholder('Escolha suas relíquias para a Torre')
        .setMinValues(0)
        .setMaxValues(Math.min(4, Math.max(1, options.length)))
        .addOptions(options);
    const embed = new EmbedBuilder()
        .setColor(0x7C3AED)
        .setTitle('🧿 RELÍQUIAS DA TORRE')
        .setDescription(`Você possui **${inventory.length}** relíquia(s). Pode equipar **2 relíquias normais** (qualquer raridade) e **1 Suprema** em um slot separado. O **Trono do Ascendente** libera ainda **1 slot adicional exclusivo para uma Lendária**. Só pode equipar uma Suprema e não pode repetir a mesma relíquia. Só as equipadas concedem efeito; o inventário é permanente.\n\n${options.map(option => `${option.default ? '✅' : '▫️'} **${option.label}** — ${option.description}`).join('\n')}\n\n🎁 Baú Escolhido aparece em 35% e Baú Surpresa em 20% dos eventos pós-chefe; se passar um chefe sem receber relíquia, o próximo chefe garante um Baú Escolhido.`)
        .setFooter({ text: 'As relíquias ficam com você entre temporadas.' });
    const components = [new ActionRowBuilder().addComponents(menu)];
    const relicState = parseTowerJson(state.relic_state, {});
    const addPositionMenu = (relicCode, label, stateKey) => {
        if (!equipped.includes(relicCode)) return;
        const selectedPosition = relicState[stateKey] || 'gk';
        const positionMenu = new StringSelectMenuBuilder()
            .setCustomId(`tower_relic_position|${interaction.user.id}|${relicCode}`)
            .setPlaceholder(`${label}: ${selectedPosition.toUpperCase()}`)
            .setMinValues(1).setMaxValues(1)
            .addOptions([
                { label: 'GK — Goleiro', value: 'gk', default: selectedPosition === 'gk' },
                { label: 'VL — Volante', value: 'vl', default: selectedPosition === 'vl' },
                { label: 'PV — Ponta', value: 'pv', default: selectedPosition === 'pv' }
            ]);
        components.push(new ActionRowBuilder().addComponents(positionMenu));
    };
    addPositionMenu('ima_cartas', 'Ímã favorece', 'imaPosition');
    addPositionMenu('maestro_posicao', 'Maestro potencializa', 'maestroPosition');
    return interaction.editReply({ embeds: [embed], components });
}

async function handleRelicPositionSelection(interaction) {
    const [, ownerId, rawRelicCode] = interaction.customId.split('|');
    const relicCode = rawRelicCode || 'ima_cartas';
    if (ownerId !== interaction.user.id) return interaction.reply({ content: '❌ Esse menu não pertence a você.', ephemeral: true });
    if (!['ima_cartas', 'maestro_posicao'].includes(relicCode)) return interaction.reply({ content: '❌ Relíquia de posição inválida.', ephemeral: true });
    const position = interaction.values?.[0];
    if (!POSITIONS.includes(position)) return interaction.reply({ content: '❌ Posição inválida. Use GK, VL ou PV.', ephemeral: true });
    await interaction.deferUpdate();
    const rows = await query('SELECT equipped_relics, relic_state FROM tower_progress WHERE discord_id = ?', [ownerId]);
    if (!rows?.[0] || !parseTowerJson(rows[0].equipped_relics, []).includes(relicCode)) {
        const name = TOWER_RELICS[relicCode]?.name || relicCode;
        return interaction.followUp({ content: `❌ Equipe **${name}** antes de escolher uma posição.`, ephemeral: true });
    }
    const relicState = parseTowerJson(rows[0].relic_state, {});
    const stateKey = relicCode === 'ima_cartas' ? 'imaPosition' : 'maestroPosition';
    relicState[stateKey] = position;
    await query('UPDATE tower_progress SET relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(relicState), ownerId]);
    const feedback = relicCode === 'ima_cartas' ? '🧲 Ímã de Cartas' : '⚽ Maestro da Posição';
    return interaction.followUp({ content: `${feedback}: posição escolhida **${position.toUpperCase()}**.`, ephemeral: true });
}

async function handleRelicSelection(interaction) {
    const [, ownerId] = interaction.customId.split('|');
    if (ownerId !== interaction.user.id) return interaction.reply({ content: '❌ Esse menu não pertence a você.', ephemeral: true });
    const selected = (interaction.values || []).filter(value => value !== 'none');

    await interaction.deferUpdate();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query(
            'SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE',
            [ownerId]
        );
        if (!progressRows?.[0]) throw new Error('Progresso da Torre não encontrado.');
        const [inventory] = await conn.query(
            'SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ? FOR UPDATE',
            [ownerId]
        );
        const owned = new Set(inventory.map(row => row.relic_code));
        if (selected.some(code => !owned.has(code) || !TOWER_RELICS[code])) {
            throw new Error('Uma das relíquias selecionadas não pertence a você.');
        }
        validateRelicLoadout(selected, Number(progressRows[0].ascension_level || 0));
        const normalizedSelection = normalizeRelicLoadout(selected);
        await conn.query(
            'UPDATE tower_progress SET equipped_relics = ?::jsonb, updated_at = NOW() WHERE discord_id = ?',
            [JSON.stringify(normalizedSelection), ownerId]
        );
        await conn.commit();
        const names = normalizedSelection.map(code => TOWER_RELICS[code]?.name).filter(Boolean);
        await interaction.editReply({ content: selected.length ? `✅ Relíquias equipadas:\n${names.join('\n')}` : '✅ Todas as relíquias foram desequipadas.', embeds: [], components: [] });
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        await interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
    } finally {
        conn.release();
    }
}

function createChosenRelicOptions(rng = Math.random, options = {}) {
    const ascensionLevel = Number(options.ascensionLevel || 0);
    const floor = Number(options.floor || 1);
    const ownsSupreme = Boolean(options.ownsSupreme);
    const chosen = [];
    const eligibleRarities = ascensionLevel >= 2
        ? ['rara', 'epica', 'lendaria', 'suprema']
        : ['rara', 'epica', 'lendaria'];
    const pickFromTier = rarity => {
        const pool = Object.values(TOWER_RELICS).filter(relic => relic.rarity === rarity && !chosen.includes(relic.code));
        return pool.length ? pool[Math.floor(rng() * pool.length)].code : null;
    };
    const pickWeightedAvailable = () => {
        const weights = { rara: 60, epica: 30, lendaria: 10 };
        const available = Object.keys(weights).filter(rarity => Object.values(TOWER_RELICS).some(relic => relic.rarity === rarity && !chosen.includes(relic.code)));
        if (!available.length) return null;
        // Se um tier já foi esgotado pelas opções, redistribui o peso entre os tiers restantes.
        const filteredWeights = Object.fromEntries(available.map(rarity => [rarity, weights[rarity]]));
        const rarity = pickWeightedRarity(rng, filteredWeights);
        return pickFromTier(rarity) || pickFromTier(available[0]);
    };

    // Usa a mesma regra do drop direto: primeira Suprema 35%; depois 5–10% conforme o andar.
    const supremeOfferChance = getSupremeRelicDropChance(floor, ascensionLevel, ownsSupreme);
    if (supremeOfferChance > 0 && rng() < supremeOfferChance) {
        const supreme = pickFromTier('suprema');
        if (supreme) chosen.push(supreme);
    }

    // Pelo menos uma das três opções é Épica ou superior (75% Épica / 25% Lendária).
    const epicPlus = pickWeightedRarity(rng, { epica: 75, lendaria: 25 });
    const guaranteed = pickFromTier(epicPlus) || pickFromTier(epicPlus === 'epica' ? 'lendaria' : 'epica');
    if (guaranteed) chosen.push(guaranteed);

    while (chosen.length < 3) {
        const code = pickWeightedAvailable();
        if (!code) {
            const fallback = Object.values(TOWER_RELICS).find(relic => eligibleRarities.includes(relic.rarity) && !chosen.includes(relic.code));
            if (!fallback) break;
            chosen.push(fallback.code);
        } else chosen.push(code);
    }
    return chosen;
}

function rerollChosenRelicOptionsKeepingRarities(currentOptions = [], rng = Math.random, ascensionLevel = 0) {
    const used = new Set();
    return currentOptions.map(code => {
        const original = TOWER_RELICS[code];
        const rarity = original?.rarity;
        if (!rarity || rarity === 'legado') return code;
        let pool = Object.values(TOWER_RELICS).filter(relic => relic.rarity === rarity && relic.code !== code && !used.has(relic.code));
        if (!pool.length) pool = Object.values(TOWER_RELICS).filter(relic => relic.rarity === rarity && !used.has(relic.code));
        if (!pool.length) return code;
        const nextCode = pool[Math.floor(rng() * pool.length)].code;
        used.add(nextCode);
        return nextCode;
    });
}

function makeRandomTowerEvent(floor, rng = Math.random, options = {}) {
    if (options.forceTreasure) {
        return {
            type: 'tesouro_escolhido',
            title: '🎁 Baú Escolhido Garantido',
            description: 'A Torre garantiu três opções de relíquia porque você venceu um chefe sem receber uma. Escolha uma.',
            options: createChosenRelicOptions(rng, { ascensionLevel: options.ascensionLevel, floor, ownsSupreme: options.ownsSupreme }),
            floor,
            pityGuaranteed: true,
            createdAt: new Date().toISOString()
        };
    }
    const totalWeight = TOWER_EVENT_WEIGHTS.reduce((sum, item) => sum + item.weight, 0);
    let roll = rng() * totalWeight;
    let type = TOWER_EVENT_WEIGHTS[TOWER_EVENT_WEIGHTS.length - 1].type;
    for (const option of TOWER_EVENT_WEIGHTS) {
        roll -= option.weight;
        if (roll < 0) { type = option.type; break; }
    }
    if (type === 'medico') return { type, title: '🧑‍⚕️ Médico da Torre', description: 'Um médico apareceu entre os andares. Ele pode recuperar uma vida.', floor, createdAt: new Date().toISOString() };
    if (type === 'tesouro_escolhido') return { type, title: '🎁 Baú Escolhido', description: 'Escolha uma entre três relíquias. Há sempre ao menos uma opção Épica ou superior.', floor, options: createChosenRelicOptions(rng, { ascensionLevel: options.ascensionLevel, floor, ownsSupreme: options.ownsSupreme }), createdAt: new Date().toISOString() };
    if (type === 'tesouro_surpresa') return { type, title: '🧪 Baú Surpresa', description: 'Receba uma relíquia aleatória. Duplicatas são convertidas em fragmentos.', floor, ascensionLevel: Number(options.ascensionLevel || 0), ownsSupreme: Boolean(options.ownsSupreme), createdAt: new Date().toISOString() };
    if (type === 'laboratorio') return { type, title: '🧪 Laboratório', description: 'Escolha seu único buff ativo. Ele dura até antes do próximo chefe e pode quebrar após uma vitória em andar comum.', floor, options: sampleUnique(TOWER_BUFFS, 3).map(buff => buff.code), createdAt: new Date().toISOString() };
    if (type === 'mercador') {
        const activeCodes = new Set(options.activeMerchantCodes || []);
        const base = MERCHANT_OFFERS.filter(buff => buff.kind !== 'orb' && !activeCodes.has(buff.code));
        const pool = base.length >= 3 ? base : MERCHANT_OFFERS.filter(buff => buff.kind !== 'orb');
        const offerCodes = sampleUnique(pool, 3).map(buff => buff.code);
        if (rng() < 0.30) {
            const allowed = floor >= 35 ? [['refino',60],['wock',30],['purple',10]] : floor >= 20 ? [['refino',60],['wock',30]] : [['refino',60]];
            let roll=rng()*allowed.reduce((sum,[,weight])=>sum+weight,0);
            let picked=allowed[allowed.length-1][0];
            for(const [code,weight] of allowed){ roll-=weight; if(roll<0){picked=code;break;} }
            offerCodes[2]=`orb_${picked}`;
        }
        return { type, title: '🔮 Mercador Misterioso', description: 'Escolha uma das ofertas. Em alguns encontros há uma Orb permanente (Refino 1+, Wock 20+, Purple 35+).', floor, options: offerCodes, createdAt: new Date().toISOString() };
    }
    return { type, title: '⚠️ Arena Amaldiçoada', description: 'Aceite uma luta mais perigosa no próximo andar em troca de uma recompensa maior.', floor, createdAt: new Date().toISOString() };
}

function rollTreasureHunterEvent(floor, relicCodes = [], relicState = {}, rng = Math.random, options = {}) {
    if (!relicCodes.includes('fita_isolante') || isBossFloor(floor) || Number(floor) >= TOTAL_FLOORS || Boolean(relicState.treasureHunterEventUsedSinceBoss)) {
        return { triggered: false, event: null };
    }
    if (rng() >= TREASURE_HUNTER_EVENT_CHANCE) return { triggered: false, event: null };
    const event = makeRandomTowerEvent(floor, rng, {
        ascensionLevel: options.ascensionLevel,
        ownsSupreme: Boolean(options.ownsSupreme),
        activeMerchantCodes: options.activeMerchantCodes || []
    });
    event.foundByRelic = 'fita_isolante';
    return { triggered: true, event };
}

function buildAscendantChallengeRow(userId, bossFloor) {
    return new ActionRowBuilder().addComponents(
        ...ASCENDANT_CHALLENGE_STAKES.map(stake => new ButtonBuilder()
            .setCustomId(`tower_challenge|${userId}|${bossFloor}|${stake}`)
            .setLabel(`Apostar ${stake} PC`)
            .setStyle(stake === 500 ? ButtonStyle.Success : ButtonStyle.Primary))
    );
}

async function handleAscendantChallengeButton(interaction) {
    const [, ownerId, rawBossFloor, rawStake] = interaction.customId.split('|');
    if (ownerId !== interaction.user.id) return interaction.reply({ content: '❌ Esse desafio não pertence a você.', ephemeral: true });
    const bossFloor = Number(rawBossFloor);
    const stake = Number(rawStake);
    if (!isBossFloor(bossFloor) || bossFloor >= TOTAL_FLOORS || !ASCENDANT_CHALLENGE_STAKES.includes(stake)) {
        return interaction.reply({ content: '❌ Aposta ou chefe inválido para o Desafio do Ascendente.', ephemeral: true });
    }
    await interaction.deferUpdate();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query('SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE', [ownerId]);
        const state = progressRows?.[0];
        if (!state || Number(state.current_floor) !== bossFloor + 1) throw new Error('Esse desafio não corresponde mais ao seu progresso atual.');
        if (state.match_active) throw new Error('Termine a partida atual antes de aceitar um desafio.');
        const relicState = parseTowerJson(state.relic_state, {});
        if (!parseTowerJson(state.equipped_relics, []).includes('aposta_ascendente')) throw new Error('Equipe a relíquia Desafio do Ascendente para aceitar a aposta.');
        const [relicRows] = await conn.query('SELECT is_damaged FROM tower_relic_inventory WHERE discord_id = ? AND relic_code = ? FOR UPDATE', [ownerId, 'aposta_ascendente']);
        if (!relicRows?.[0] || relicRows[0].is_damaged) throw new Error('O Desafio do Ascendente está desgastado. Reative a relíquia antes de apostar.');
        const usedBosses = Array.isArray(relicState.challengeBossesUsed) ? relicState.challengeBossesUsed.map(Number) : [];
        if (usedBosses.includes(bossFloor)) throw new Error('Você já tentou o Desafio do Ascendente neste bloco. Não é possível repetir no mesmo chefe.');
        if (relicState.ascendantChallenge) throw new Error('Você já tem um Desafio do Ascendente em andamento.');
        if (Number(relicState.challengeRewardCountRun || 0)>=ASCENDANT_CHALLENGE_RUN_LIMIT) throw new Error('Você já recebeu as 2 recompensas do Desafio nesta run.');
        const [dailyRows] = await conn.query("SELECT COUNT(*)::int AS total FROM tower_challenge_rewards WHERE discord_id=? AND rewarded_at > NOW() - INTERVAL '24 hours'",[ownerId]);
        if(Number(dailyRows[0]?.total || 0)>=ASCENDANT_CHALLENGE_24H_LIMIT) throw new Error('Você já recebeu 2 recompensas do Desafio nas últimas 24 horas.');
        const [oldRewards] = await conn.query('SELECT id FROM tower_challenge_rewards WHERE discord_id=? AND season_key=? AND ascension_level=? AND boss_floor=? LIMIT 1',[ownerId,state.season_key,state.ascension_level,bossFloor]);
        const fragmentsOffered = oldRewards.length ? Math.floor(getAscendantChallengeReward(stake).fragments * .75) : getAscendantChallengeReward(stake).fragments;
        const [playerRows] = await conn.query('SELECT purple_coins, purple_coins_earned, username, name FROM players WHERE discord_id = ? FOR UPDATE', [ownerId]);
        const player = playerRows?.[0];
        if (!player || Number(player.purple_coins || 0) < stake) throw new Error(`Você precisa de ${stake} PC para aceitar esse desafio.`);
        const before = Number(player.purple_coins) || 0;
        const after = before - stake;
        await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [after, ownerId]);
        await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'LOSS','tower_ascendant_challenge','Aposta do Desafio do Ascendente',?,?,?,?) RETURNING id`, [ownerId, player.username || player.name || null, -stake, before, after, JSON.stringify({ bossFloor, stake, source: 'tower_ascendant_challenge' })]);
        usedBosses.push(bossFloor);
        relicState.challengeBossesUsed = usedBosses.slice(-20);
        relicState.ascendantChallenge = { bossFloor, stake, stage: 'rematch', acceptedAt: new Date().toISOString() };
        await conn.query('UPDATE tower_progress SET relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(relicState), ownerId]);
        await conn.commit();
        const pendingEvent = Boolean(state.pending_event);
        const challengePrize = getAscendantChallengeReward(stake);
        await interaction.editReply({ content: `🎰 **Desafio do Ascendente aceito!** Você apostou **${stake} PC**.\n\n${pendingEvent ? 'Primeiro resolva o evento pendente da Torre. ' : ''}Depois use **/torre entrar** para enfrentar a revanche do chefe ${bossFloor}. Se vencer a revanche e a próxima luta, recebe a aposta de volta, **+${fragmentsOffered} fragmentos** e **1 carta Médio+** (Médio ${challengePrize.cardWeights.medio}% / GOAT ${challengePrize.cardWeights.goat}% / Prime ${challengePrize.cardWeights.prime}%). Uma derrota encerra o desafio e a aposta é perdida.`, components: [] });
    } catch (error) {
        try { await conn.rollback(); } catch (_) {}
        await interaction.editReply({ content: `❌ ${error.message}`, components: [] });
    } finally {
        conn.release();
    }
}

const RELIC_RARITY_PRESENTATION = {
    rara: { label: 'Rara', badge: '🟢 RARA', color: 0x22C55E },
    epica: { label: 'Épica', badge: '🔵 ÉPICA', color: 0x3B82F6 },
    lendaria: { label: 'Lendária', badge: '🟣 LENDÁRIA', color: 0xA855F7 },
    suprema: { label: 'Suprema', badge: '🔴 SUPREMA', color: 0xEF4444 },
    legado: { label: 'Legado', badge: '⚪ LEGADO', color: 0x9CA3AF }
};

function getRelicChoiceDetails(code) {
    const relic = TOWER_RELICS[code];
    if (!relic) return null;
    const rarity = RELIC_RARITY_PRESENTATION[relic.rarity] || { label: relic.rarity || 'Desconhecida', badge: '⚪ RARIDADE DESCONHECIDA' };
    const description = relic.description || 'Esta relíquia não possui uma descrição cadastrada.';
    return {
        code: relic.code,
        name: relic.name,
        rarity: relic.rarity,
        rarityLabel: rarity.label,
        rarityBadge: rarity.badge,
        description,
        menuLabel: `${relic.name} · ${rarity.label}`.slice(0, 100),
        menuDescription: `${rarity.badge} · ${description}`.slice(0, 100)
    };
}

function buildRelicChoiceFieldData(codes = []) {
    return codes.map((code, index) => {
        const relic = getRelicChoiceDetails(code);
        if (!relic) return null;
        return {
            name: `${index + 1}. ${relic.rarityBadge} · ${relic.name}`.slice(0, 256),
            value: `**Efeito:** ${relic.description}`.slice(0, 1024),
            inline: false
        };
    }).filter(Boolean);
}

function buildRelicAcquisitionMessage(code, options = {}) {
    const relic = getRelicChoiceDetails(code);
    if (!relic) return 'A relíquia foi recebida, mas seus detalhes não estão cadastrados.';
    if (options.duplicate) {
        const amount = Number(options.duplicateCompensation) || 250;
        return `🎁 **Relíquia duplicada:** ${relic.name}\n**Raridade:** ${relic.rarityBadge}\n**Efeito:** ${relic.description}\n\nVocê já possuía esta relíquia e recebeu **+${amount} PC** pela duplicata.`;
    }
    if (options.compensation) {
        return `🎁 **Compensação recebida!**\n**${relic.name}**\n**Raridade:** ${relic.rarityBadge}\n**Efeito:** ${relic.description}\n\nA relíquia foi adicionada à sua coleção. Use /torre reliquias para equipá-la.`;
    }
    return `🎉 **RELÍQUIA RECEBIDA!**\n**${relic.name}**\n**Raridade:** ${relic.rarityBadge}\n**Efeito:** ${relic.description}\n\nAdicionada à sua coleção. Use /torre reliquias para equipá-la.`;
}

// Um baú do chefe pode ser escolhido por 5 min. Depois disso, a Torre entrega
// uma relíquia automaticamente, sem cancelar a recompensa do jogador.
const CHEST_REMINDER_MS = 2 * 60 * 1000;
const CHEST_CHOICE_MS = 5 * 60 * 1000;
const chestSchedules = new Map();

function isTimedTowerChest(event) {
    return event?.type === 'tesouro_escolhido' || event?.type === 'tesouro_surpresa';
}

function getChestExpiration(event) {
    const createdAt = Date.parse(event?.createdAt || '');
    return Number.isFinite(createdAt) ? createdAt + CHEST_CHOICE_MS : null;
}

function isChestExpired(event, now = Date.now()) {
    const expiry = getChestExpiration(event);
    return Boolean(isTimedTowerChest(event) && expiry && now >= expiry);
}

function chooseAutomaticChestOption(event, rng = Math.random) {
    if (event?.type === 'tesouro_surpresa') return 'relic';
    if (event?.type === 'tesouro_escolhido' && event.options?.length) {
        return `choose_relic:${event.options[Math.floor(rng() * event.options.length)]}`;
    }
    return null;
}

async function readMatchingPendingChest(ownerId, event) {
    const rows = await query('SELECT pending_event FROM tower_progress WHERE discord_id = ?', [ownerId]);
    const pending = parseTowerJson(rows?.[0]?.pending_event, null);
    return pending && isTimedTowerChest(pending) && pending.createdAt === event.createdAt
        && pending.type === event.type && Number(pending.floor) === Number(event.floor)
        ? pending : null;
}

// Reusa a transação da própria escolha manual. O FOR UPDATE no handler protege
// contra clique e expiração concorrentes: só a primeira resolução gera o prêmio.
async function resolveChestAutomatically(ownerId, event) {
    const fresh = await readMatchingPendingChest(ownerId, event);
    if (!fresh || !isChestExpired(fresh)) return null;
    const selected = chooseAutomaticChestOption(fresh);
    if (!selected) return null;
    let result = null;
    await handleEventSelection({
        customId: `tower_event|${ownerId}`,
        user: { id: ownerId },
        expectedChestCreatedAt: fresh.createdAt,
        values: [selected],
        deferUpdate: async () => {},
        editReply: async payload => { result = payload?.content || null; },
        reply: async () => {}
    });
    return result && !result.startsWith('❌') ? result : null;
}

async function scheduleChestReminders(interaction, ownerId, event) {
    if (!isTimedTowerChest(event) || !getChestExpiration(event)) return;
    const key = String(ownerId);
    const old = chestSchedules.get(key);
    if (old?.eventId === event.createdAt) return;
    if (old) { clearTimeout(old.reminder); clearTimeout(old.expiration); }
    const now = Date.now();
    const created = Date.parse(event.createdAt);
    const schedule = { eventId: event.createdAt, reminder: null, expiration: null };
    chestSchedules.set(key, schedule);
    if (now < created + CHEST_REMINDER_MS) {
        schedule.reminder = setTimeout(async () => {
            try {
                const pending = await readMatchingPendingChest(ownerId, event);
                if (!pending) return;
                if (interaction.channel?.send) {
                    await interaction.channel.send({
                        content: `<@${ownerId}> ⏰ Seu baú da Torre ainda está aguardando! Você tem **3 minutos restantes** para escolher a relíquia. Confira a escolha privada ou use \`/torre entrar\`.`,
                        allowedMentions: { users: [ownerId] }
                    });
                }
            } catch (error) { console.warn('[torre] Não foi possível enviar lembrete do baú:', error.message); }
        }, created + CHEST_REMINDER_MS - now);
        schedule.reminder.unref?.();
    }
    schedule.expiration = setTimeout(async () => {
        try {
            const result = await resolveChestAutomatically(ownerId, event);
            if (result && interaction.channel?.send) {
                await interaction.channel.send({
                    content: `<@${ownerId}> ⌛ Os 5 minutos para escolher o baú terminaram. A Torre resolveu a recompensa automaticamente.\n${result}`,
                    allowedMentions: { users: [ownerId] }
                });
            }
        } catch (error) { console.warn('[torre] Erro ao concluir baú expirado:', error.message); }
        finally { if (chestSchedules.get(key) === schedule) chestSchedules.delete(key); }
    }, Math.max(0, created + CHEST_CHOICE_MS - now));
    schedule.expiration.unref?.();
}

function buildTowerEventEmbed(event) {
    const embed = new EmbedBuilder()
        .setColor(event.type === 'tesouro_escolhido' ? 0x7C3AED : 0xF59E0B)
        .setTitle(event.title || '🎲 Evento da Torre')
        .setDescription(event.description || 'Escolha o que fazer neste evento.');

    if (event.type === 'tesouro_escolhido') {
        const fields = buildRelicChoiceFieldData(event.options || []);
        if (fields.length) {
            embed.addFields(fields);
            embed.setFooter({ text: '⏳ 5 minutos para escolher · lembrete com @ após 2 min · após o prazo a Torre escolhe automaticamente.' });
        }
    } else if (event.type === 'tesouro_surpresa') {
        embed.setFooter({ text: '⏳ 5 minutos para abrir · lembrete com @ após 2 min · após o prazo a Torre abre automaticamente.' });
    }
    return embed;
}

async function buildEventRow(userId, event) {
    let options = [];
    if (event.type === 'medico') options = [{ label: 'Recuperar 1 vida', value: 'heal', description: 'Recupere uma vida (máximo 5).', emoji: '❤️' }];
    else if (event.type === 'tesouro_escolhido') {
        const ownedRows = await query('SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ?', [userId]);
        const owned = new Set((ownedRows || []).map(row => row.relic_code));
        options = (event.options || []).map(code => {
            const relic = getRelicChoiceDetails(code);
            const alreadyOwned = owned.has(code);
            return relic ? {
                label: `${alreadyOwned ? '🟢 JÁ POSSUI · ' : ''}${relic.menuLabel}`.slice(0, 100),
                value: `choose_relic:${code}`,
                description: `${alreadyOwned ? 'Duplicata: destrua para receber fragmentos. ' : ''}${relic.menuDescription}`.slice(0, 100)
            } : null;
        }).filter(Boolean);
    }
    else if (event.type === 'tesouro_surpresa') options = [{ label: 'Abrir o baú surpresa', value: 'relic', description: 'Você verá nome, raridade e efeito após abrir.', emoji: '🎁' }];
    else if (event.type === 'laboratorio' || event.type === 'mercador') {
        options = (event.options || []).map(code => {
            if (event.type === 'mercador') { const offer = MERCHANT_OFFERS.find(item => item.code === code); return offer ? {label:offer.name.slice(0,100),value:`merchant:${code}`,description:`${offer.price} PC · ${offer.description}`.slice(0,100)} : null; }
            const buff = getBuffByCode(code);
            return buff ? { label: buff.name.replace(/^\S+\s/, '').slice(0, 100), value: `buff:${code}`, description: getBuffDisplayDescription(buff, event.floor).slice(0, 100) } : null;
        }).filter(Boolean);
    } else if (event.type === 'arena') options = [{ label: 'Aceitar a Arena Amaldiçoada', value: 'accept', description: 'Próximo combate: IA +5% de pressão e recompensa +30%.', emoji: '☠️' }];
    if (!event.compensationRelic) {
        const progress=await query('SELECT equipped_relics,relic_state,current_floor FROM tower_progress WHERE discord_id=?',[userId]);
        const tower=progress?.[0] || {};
        const equipped=parseTowerJson(tower.equipped_relics,[]);
        const relicState=parseTowerJson(tower.relic_state,{});
        if (equipped.includes('bussola_explorador') && Number(relicState.compassUsedFloor||0)!==Number(event.floor||tower.current_floor)) {
            const compass=await query('SELECT is_damaged FROM tower_relic_inventory WHERE discord_id=? AND relic_code=?',[userId,'bussola_explorador']);
            if (compass?.length && !compass[0].is_damaged) options.push({ label: '🔄 Rerrolar evento', value: 'reroll', description: 'Usar Bússola do Explorador equipada.' });
        }
        options.push({ label: 'Ignorar evento', value: 'skip', description: 'Continuar sem pegar a oferta.', emoji: '➡️' });
    }
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`tower_event|${userId}`)
            .setPlaceholder('Escolha como interagir com o evento')
            .addOptions(options.slice(0, 25))
    );
}

async function handleEventSelection(interaction) {
    const [, ownerId] = interaction.customId.split('|');
    if (ownerId !== interaction.user.id) {
        return interaction.reply({ content: '❌ Este evento não pertence a você.', ephemeral: true });
    }

    await interaction.deferUpdate();
    let selected = interaction.values?.[0] || 'skip';
    let expiredChest = false;
    const conn = await pool.getConnection();
    let message = 'Você ignorou o evento.';
    let eventTitle = 'Evento da Torre';

    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query(
            'SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE',
            [ownerId]
        );
        const state = progressRows?.[0];
        const event = state ? parseTowerJson(state.pending_event, null) : null;
        if (!state || !event) throw new Error('Este evento já foi resolvido. Use `/torre entrar`.');
        if (interaction.expectedChestCreatedAt && event.createdAt !== interaction.expectedChestCreatedAt) throw new Error('Este baú foi substituído por outro evento.');
        eventTitle = event.title || eventTitle;
        expiredChest = isChestExpired(event);
        if (expiredChest) selected = chooseAutomaticChestOption(event) || 'skip';

        if (selected === 'reroll') {
            if (event.compensationRelic) {
                throw new Error('Este baú é uma compensação garantida e não pode ser rerrolado. Abra-o para receber sua relíquia.');
            }
            const equipped = parseTowerJson(state.equipped_relics, []);
            const relicState = parseTowerJson(state.relic_state, {});
            const [rerollRelicRows] = await conn.query('SELECT relic_code, is_damaged FROM tower_relic_inventory WHERE discord_id = ? AND relic_code = ? FOR UPDATE', [ownerId, 'bussola_explorador']);
            const compassActive = equipped.includes('bussola_explorador') && rerollRelicRows?.[0] && !rerollRelicRows[0].is_damaged;
            const canCompass = compassActive && Number(relicState.compassUsedFloor || 0) !== Number(event.floor || state.current_floor);
            if (!canCompass) throw new Error('Você precisa da Bússola do Explorador ativa e ainda não utilizada neste evento.');
            relicState.compassUsedFloor = Number(event.floor || state.current_floor);
            const merchantCodes = (relicState.merchantBuffs || []).filter(buff => Number(buff.remaining || 0) > 0).map(buff => buff.code);
            const [supremeRows] = await conn.query('SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ?', [ownerId]);
            const ownsSupreme = (supremeRows || []).some(row => TOWER_RELICS[row.relic_code]?.rarity === 'suprema');
            const nextEvent = makeRandomTowerEvent(Number(event.floor || state.current_floor), Math.random, {
                ascensionLevel: Number(state.ascension_level || 0),
                ownsSupreme,
                activeMerchantCodes: merchantCodes
            });
            await conn.query('UPDATE tower_progress SET pending_event = ?::jsonb, relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(nextEvent), JSON.stringify(relicState), ownerId]);
            await conn.commit();
            const rerolledEmbed = buildTowerEventEmbed({ ...nextEvent, description: `🔄 O resultado foi rerrolado.\n\n${nextEvent.description}` });
            const updated = await interaction.editReply({ embeds: [rerolledEmbed], components: [await buildEventRow(ownerId, nextEvent)] });
            await scheduleChestReminders(interaction, ownerId, nextEvent);
            return updated;
        }

        if (selected === 'heal' && event.type === 'medico') {
            const before = Number(state.lives) || 0;
            const after = Math.min(MAX_LIVES, before + 1);
            await conn.query(
                'UPDATE tower_progress SET lives = ?, pending_event = NULL, updated_at = NOW() WHERE discord_id = ?',
                [after, ownerId]
            );
            message = after > before
                ? '❤️ O médico recuperou uma vida!'
                : `❤️ Você já estava no limite de ${MAX_LIVES} vidas. O médico não conseguiu recuperar outra.`;
        } else if ((selected === 'relic' && event.type === 'tesouro_surpresa') || (selected.startsWith('choose_relic:') && event.type === 'tesouro_escolhido')) {
            const [inventoryRows] = await conn.query(
                'SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ?',
                [ownerId]
            );
            const ownedCodes = new Set((inventoryRows || []).map(row => row.relic_code));
            const eligibleRelics = Object.values(TOWER_RELICS).filter(r => r.rarity !== 'legado' && (r.rarity !== 'suprema' || Number(state.ascension_level || 0) >= 2) && (!event.compensationRelic || !ownedCodes.has(r.code)));
            const selectedCode = selected.startsWith('choose_relic:') ? selected.slice('choose_relic:'.length) : null;
            if (selectedCode && !(event.options || []).includes(selectedCode)) throw new Error('Essa relíquia não faz parte do baú escolhido.');
            if (!eligibleRelics.length) {
                const compensationAmount = event.compensationRelic ? 500 : 250;
                const [playerRows] = await conn.query('SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE', [ownerId]);
                const player = playerRows?.[0];
                if (!player) throw new Error('Jogador não encontrado para a compensação.');
                const before = Number(player.purple_coins) || 0;
                const after = before + compensationAmount;
                await conn.query('UPDATE players SET purple_coins = ?, purple_coins_earned = COALESCE(purple_coins_earned,0) + ?, updated_at = NOW() WHERE discord_id = ?', [after, compensationAmount, ownerId]);
                await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'GAIN',?,?,?, ?,?,?) RETURNING id`, [ownerId, player.username || player.name || null, event.compensationRelic ? 'tower_relic_compensation' : 'tower_relic_duplicate', event.compensationRelic ? 'Coleção completa — compensação' : 'Coleção disponível esgotada — duplicata', compensationAmount, before, after, JSON.stringify({ source: event.compensationRelic ? 'tower_update_compensation' : 'tower_chest_full_collection' })]);
                const stateAfterComp = parseTowerJson(state.relic_state, {});
                if (event.compensationRelic) {
                    stateAfterComp.relicCompensationPending = false;
                    stateAfterComp.relicCompensationGranted = true;
                }
                await conn.query('UPDATE tower_progress SET pending_event = NULL, bosses_since_relic_event = 0, relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(stateAfterComp), ownerId]);
                message = event.compensationRelic
                    ? `🎁 Sua coleção elegível já está completa. A compensação foi convertida em **${compensationAmount} PC**.`
                    : `🎁 Você já possui todas as relíquias disponíveis nesta ascensão. Recebeu **${compensationAmount} PC**.`;
                await conn.commit();
                return interaction.editReply({ content: `🎲 **Evento resolvido — ${eventTitle}**\n${message}`, embeds: [], components: [] });
            }
            let code = selectedCode;
            if (event.compensationRelic && code && ownedCodes.has(code)) {
                const preferred = eligibleRelics.filter(relic => relic.rarity === TOWER_RELICS[code]?.rarity);
                code = (preferred.length ? preferred : eligibleRelics)[randomInt(0, (preferred.length ? preferred : eligibleRelics).length - 1)].code;
            }
            if (!code) {
                const ownsSupreme = [...ownedCodes].some(code => TOWER_RELICS[code]?.rarity === 'suprema');
                const supremeChance = getSupremeRelicDropChance(Number(event.floor || state.current_floor), Number(state.ascension_level || 0), ownsSupreme);
                const tierRoll = Math.random();
                const rarity = supremeChance > 0 && tierRoll < supremeChance
                    ? 'suprema'
                    : tierRoll < 0.60 ? 'rara' : tierRoll < 0.90 ? 'epica' : 'lendaria';
                let pool = eligibleRelics.filter(r => r.rarity === rarity);
                if (!pool.length) pool = eligibleRelics.filter(r => ['rara','epica','lendaria'].includes(r.rarity));
                if (!pool.length) pool = eligibleRelics;
                code = pool[randomInt(0, pool.length - 1)].code;
            }
            const relic = TOWER_RELICS[code];
            const source = event.compensationRelic ? 'tower_update_compensation' : event.type === 'tesouro_escolhido' ? 'tower_chosen_chest' : 'tower_surprise_chest';
            const [insert] = await conn.query(`
                INSERT INTO tower_relic_inventory (discord_id, relic_code, source)
                VALUES (?, ?, ?)
                ON CONFLICT (discord_id, relic_code) DO NOTHING
                RETURNING relic_id
            `, [ownerId, code, source]);
            if (Number(insert?.affectedRows || 0) === 0) {
                const [playerRows] = await conn.query(
                    'SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE',
                    [ownerId]
                );
                const player = playerRows?.[0];
                if (!player) throw new Error('Jogador não encontrado para receber a compensação da relíquia duplicada.');
                const duplicateFragments = getDuplicateRelicFragmentReward(code);
                await conn.query(
                    'UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments, 0) + ? WHERE discord_id = ?',
                    [duplicateFragments, ownerId]
                );
                await auditTowerFragments(conn, {discordId:ownerId, source:'duplicata_reliquia', delta:duplicateFragments,
                    seasonKey:state.season_key, ascensionLevel:state.ascension_level, floor:event.floor ?? state.current_floor,
                    details:{relic:code,event:event.type}});
                await conn.query(`
                    INSERT INTO player_transactions (
                        discord_user_id, discord_username, transaction_type, item_type, item_name,
                        amount, balance_before, balance_after, metadata
                    ) VALUES (?, ?, 'GAIN', 'tower_relic_duplicate_fragments', ?, ?, 0, 0, ?)
                    RETURNING id
                `, [ownerId, player.username || player.name || null, `${relic.name} destruída por fragmentos`, duplicateFragments,
                    JSON.stringify({ source: event.type === 'tesouro_escolhido' ? 'tower_chosen_chest' : 'tower_surprise_chest', duplicateRelic: code, rarity: relic.rarity })]);
                message = `♻️ **Duplicata destruída!**\n**${relic.name}** · ${relic.rarity}\n\nVocê já possuía esta relíquia. Ela foi convertida em **+${duplicateFragments} fragmentos**.`;
            } else {
                message = buildRelicAcquisitionMessage(code, { compensation: Boolean(event.compensationRelic) });
            }
            const nextRelicState = parseTowerJson(state.relic_state, {});
            if (event.compensationRelic && Number(insert?.affectedRows || 0) > 0) {
                nextRelicState.relicCompensationPending = false;
                nextRelicState.relicCompensationGranted = true;
            }
            await conn.query('UPDATE tower_progress SET pending_event = NULL, bosses_since_relic_event = 0, relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(nextRelicState), ownerId]);
        } else if (selected.startsWith('merchant:') && event.type === 'mercador') {
            const offer = MERCHANT_OFFERS.find(item => item.code === selected.slice('merchant:'.length));
            if (!offer || !(event.options || []).includes(offer.code)) throw new Error('Oferta inválida para este mercador.');
            const currentBuffs = parseTowerJson(state.relic_state, {}).merchantBuffs || [];
            if (!['orb','fragments'].includes(offer.kind) && currentBuffs.some(buff => buff.code === offer.code && Number(buff.remaining || 0) > 0)) {
                throw new Error(`**${offer.name}** já está ativo. Buffs iguais não acumulam e nenhuma moeda foi cobrada.`);
            }
            if (offer.kind === 'heal' && Number(state.lives || 0) >= MAX_LIVES) throw new Error(`Você já está no limite de ${MAX_LIVES} vidas. Não vou cobrar por uma recuperação sem efeito.`);
            const [playerRows] = await conn.query('SELECT purple_coins,purple_coins_earned,username,name FROM players WHERE discord_id = ? FOR UPDATE',[ownerId]);
            const player=playerRows?.[0];
            if (!player || Number(player.purple_coins)<offer.price) throw new Error(`Você precisa de ${offer.price} PC. O evento continua aberto; use /torre entrar para reabrir ou ignore-o.`);
            const before=Number(player.purple_coins)||0, after=before-offer.price;
            await conn.query('UPDATE players SET purple_coins=?,updated_at=NOW() WHERE discord_id=?',[after,ownerId]);
            await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'LOSS','torre_mercador',?,?,?, ?,?) RETURNING id`,[ownerId,player.username||player.name||null,offer.name,-offer.price,before,after,JSON.stringify({source:'tower_merchant',offer:offer.code})]);
            const relicState=parseTowerJson(state.relic_state,{});
            if (offer.kind==='orb') {
                if (Number(event.floor || state.current_floor)<ORB_SYSTEM.ORBS[offer.orbCode].minFloor) throw new Error('Essa Orb não está disponível neste andar.');
                await ORB_SYSTEM.grantOrb(conn,ownerId,offer.orbCode);
                await conn.query('UPDATE tower_progress SET pending_event=NULL,updated_at=NOW() WHERE discord_id=?',[ownerId]);
                message=`✅ Comprou ${offer.name} por ${offer.price.toLocaleString('pt-BR')} PC. Use \`/orb inventario\` e \`/orb usar\`.`;
            } else if (offer.kind==='fragments') {
                await conn.query('UPDATE tower_progress SET relic_fragments=COALESCE(relic_fragments,0)+?,pending_event=NULL,updated_at=NOW() WHERE discord_id=?',[offer.value,ownerId]);
                await auditTowerFragments(conn,{discordId:ownerId,source:'mercador_fragmentos',delta:offer.value,seasonKey:state.season_key,ascensionLevel:state.ascension_level,floor:event.floor || state.current_floor,details:{offer:offer.code,price:offer.price}});
                message=`🧩 Comprou **+${offer.value} fragmentos** por **${offer.price.toLocaleString('pt-BR')} PC**.`;
            } else if (offer.kind==='heal') {
                const lives=Math.min(MAX_LIVES,Number(state.lives||0)+1);
                await conn.query('UPDATE tower_progress SET lives=?,pending_event=NULL,updated_at=NOW() WHERE discord_id=?',[lives,ownerId]);
                message=lives>Number(state.lives||0)?`🩹 Recuperação comprada: +1 vida (${lives}/${MAX_LIVES}).`:`🩹 Você já está no limite de ${MAX_LIVES} vidas.`;
            } else {
                const buffs=Array.isArray(relicState.merchantBuffs)?relicState.merchantBuffs:[];
                const activeSameBuff = buffs.find(buff => buff.code === offer.code && Number(buff.remaining || 0) > 0);
                if (activeSameBuff) throw new Error('Esse buff já está ativo; ele não pode acumular nem ser cobrado novamente.');
                buffs.push({...offer,remaining:offer.count||1,bonusEarned:0,acquiredFloor:Number(state.current_floor||event.floor||1)});
                relicState.merchantBuffs=buffs;
                await conn.query('UPDATE tower_progress SET relic_state=?::jsonb,pending_event=NULL,updated_at=NOW() WHERE discord_id=?',[JSON.stringify(relicState),ownerId]);
                message=`✅ Comprou **${offer.name}** por ${offer.price} PC. ${offer.description}`;
            }
        } else if (selected.startsWith('buff:') && event.type === 'laboratorio') {
            const buff = getBuffByCode(selected.slice(5));
            if (!buff || !(event.options || []).includes(buff.code)) {
                throw new Error('Melhoria inválida para este evento.');
            }
            if (event.type === 'mercador') {
                const [playerRows] = await conn.query(
                    'SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE',
                    [ownerId]
                );
                const player = playerRows?.[0];
                if (!player || Number(player.purple_coins) < 300) {
                    throw new Error('Você precisa de 300 PC para comprar essa melhoria. O evento continua disponível; use /torre entrar para reabrir as opções ou ignore-o.');
                }
                const before = Number(player.purple_coins) || 0;
                const after = before - 300;
                await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [after, ownerId]);
                await conn.query(`
                    INSERT INTO player_transactions (
                        discord_user_id, discord_username, transaction_type, item_type, item_name,
                        amount, balance_before, balance_after, metadata
                    ) VALUES (?, ?, 'LOSS', 'torre_mercador', ?, -300, ?, ?, ?)
                    RETURNING id
                `, [ownerId, player.username || player.name || null, buff.name, before, after, JSON.stringify({ source: 'tower_merchant', buff: buff.code })]);
            }
            const nextFloor = Number(state.current_floor);
            const activeBuff = { ...buff, startFloor: nextFloor, untilFloor: getBuffUntilFloor(nextFloor) };
            const history = [{ code: buff.code, category: buff.category, floor: nextFloor, source: event.type, chosenAt: new Date().toISOString() }];
            await conn.query(`
                UPDATE tower_progress SET active_buff = ?::jsonb, active_buff_until_floor = ?,
                    buff_history = ?::jsonb, pending_event = NULL, updated_at = NOW()
                WHERE discord_id = ?
            `, [JSON.stringify(activeBuff), activeBuff.untilFloor, JSON.stringify(history), ownerId]);
            message = `✅ Você recebeu **${buff.name}**. ${getBuffDisplayDescription(buff, nextFloor)} É seu único buff ativo: vale até o andar ${activeBuff.untilFloor}, antes do próximo chefe, com 15% de chance de quebrar após cada vitória em andar comum.`;
        } else if (selected === 'accept' && event.type === 'arena') {
            const nextFloor = Number(state.current_floor);
            const contract = { ...TOWER_CONTRACTS.sem_misericordia, floor: nextFloor, source: 'tower_event' };
            await conn.query(
                'UPDATE tower_progress SET active_contract = ?::jsonb, pending_event = NULL, updated_at = NOW() WHERE discord_id = ?',
                [JSON.stringify(contract), ownerId]
            );
            message = '☠️ Você aceitou a Arena Amaldiçoada! Próximo combate: IA +5% de pressão e recompensas em PC +30%.';
        } else if (selected === 'skip') {
            if (event.compensationRelic) throw new Error('Este baú é uma compensação garantida. Abra-o para receber sua relíquia.');
            await conn.query('UPDATE tower_progress SET pending_event = NULL, updated_at = NOW() WHERE discord_id = ?', [ownerId]);
            message = 'Você ignorou o evento e seguiu em frente.';
        } else {
            throw new Error('Essa opção não pertence ao evento atual.');
        }

        await conn.commit();
        await interaction.editReply({ content: `${expiredChest ? '⌛ **Prazo encerrado: recompensa automática!**\n' : ''}🎲 **Evento resolvido — ${eventTitle}**\n${message}`, embeds: [], components: [] });
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        await interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
    } finally {
        conn.release();
    }
}

function getRelicTier(code) { return TOWER_RELICS[code]?.rarity || 'suprema'; }
async function handleCraftMenu(interaction) {
 await interaction.deferReply({ ephemeral: true });
 const state = await ensureProgressRow(interaction.user.id);
 const inv = await carregarRelics(interaction.user.id);
 const owned = new Set((inv || []).map(x => x.relic_code));

 // Menu de fabricação: mantém as relíquias possuídas desabilitadas.
 const craftableRelics = Object.values(TOWER_RELICS)
  .filter(r => ['rara', 'epica', 'lendaria'].includes(r.rarity));
 const opts = craftableRelics.map(r => ({
  label: `${owned.has(r.code) ? '🟢' : '▫️'} ${r.name}`.slice(0, 100),
  value: `target:${r.code}`,
  description: `${owned.has(r.code) ? '🟢 JÁ POSSUI · ' : ''}${RELIC_CRAFT_COSTS[r.rarity].coins.toLocaleString('pt-BR')} PC + ${RELIC_CRAFT_COSTS[r.rarity].fragments} fragmentos`.slice(0, 100),
  disabled: owned.has(r.code)
 }));
 for (const [tier, label] of [['rara', 'T1 aleatória'], ['epica', 'T2 aleatória'], ['lendaria', 'T3 aleatória']]) {
  const cost = RELIC_CRAFT_COSTS[tier];
  opts.push({
   label: `🎲 ${label}`,
   value: `random:${tier}`,
   description: `${cost.randomCoins.toLocaleString('pt-BR')} PC + ${cost.randomFragments} fragmentos`
  });
 }
 const menu = new StringSelectMenuBuilder()
  .setCustomId(`tower_craft|${interaction.user.id}`)
  .setPlaceholder('Escolha a relíquia para fabricar')
  .setMinValues(1)
  .setMaxValues(1)
  .addOptions(opts.slice(0, 25));

 // Guia completo usando as descrições reais definidas em TOWER_RELICS.
 // Um campo por raridade evita ultrapassar o limite de 1.024 caracteres por campo do Discord.
 const raritySections = [
  { rarity: 'rara', title: '🔹 T1 · Raras' },
  { rarity: 'epica', title: '🟣 T2 · Épicas' },
  { rarity: 'lendaria', title: '🟠 T3 · Lendárias' },
  { rarity: 'suprema', title: '🔴 T4 · Supremas (Ascensão)' }
 ];
 const guideFields = raritySections.map(section => {
  const lines = Object.values(TOWER_RELICS)
   .filter(relic => relic.rarity === section.rarity)
   .map(relic => `${owned.has(relic.code) ? '🟢' : '▫️'} **${relic.name}**\n${relic.description}`);
  return {
   name: section.title,
   value: lines.length ? lines.join('\n\n').slice(0, 1024) : 'Nenhuma relíquia nesta raridade.',
   inline: false
  };
 });
 const embed = new EmbedBuilder()
  .setColor(0x7C3AED)
  .setTitle('🔧 Oficina de Relíquias')
  .setDescription(
   `Fragmentos disponíveis: **${Number(state.relic_fragments || 0)}**\n` +
   '🟢 = você já possui esta relíquia. Ela não pode ser fabricada novamente.\n' +
   '▫️ = ainda não está na sua coleção.\n\n' +
   '**Fabricação direcionada:** T1 2.500 PC + 10 fragmentos · T2 4.000 PC + 25 · T3 10.000 PC + 60.\n' +
   '**Fabricação aleatória:** T1 2.000 PC + 7 fragmentos · T2 3.000 PC + 18 · T3 7.000 PC + 45.\n' +
   '**T4 supremas** são exclusivas da Ascensão.\n\n' +
   '**📖 Guia de efeitos:** confira abaixo o que cada relíquia faz antes de escolher.'
  )
  .addFields(guideFields);

 return interaction.editReply({
  embeds: [embed],
  components: [new ActionRowBuilder().addComponents(menu)]
 });
}
async function handleCraftSelection(interaction) {
 const [,ownerId]=interaction.customId.split('|'); if(ownerId!==interaction.user.id)return interaction.reply({content:'❌ Esse menu não pertence a você.',ephemeral:true}); await interaction.deferUpdate(); const sel=interaction.values?.[0]||''; const conn=await pool.getConnection();
 try { await conn.beginTransaction(); const [ps]=await conn.query('SELECT * FROM tower_progress WHERE discord_id=? FOR UPDATE',[ownerId]); const state=ps?.[0]; if(!state)throw new Error('Progresso da Torre não encontrado.'); const [players]=await conn.query('SELECT purple_coins,username,name FROM players WHERE discord_id=? FOR UPDATE',[ownerId]); const player=players?.[0]; if(!player)throw new Error('Jogador não encontrado.'); const [rows]=await conn.query('SELECT relic_code FROM tower_relic_inventory WHERE discord_id=? FOR UPDATE',[ownerId]); const owned=new Set((rows||[]).map(r=>r.relic_code)); let code,rarity,randomMode=false;
 if(sel.startsWith('target:')){code=sel.slice(7);const relic=TOWER_RELICS[code];if(!relic||!['rara','epica','lendaria'].includes(relic.rarity))throw new Error('Relíquia não fabricável.');if(owned.has(code))throw new Error('Você já possui essa relíquia.');rarity=relic.rarity;} else if(sel.startsWith('random:')){rarity=sel.slice(7);randomMode=true;} else throw new Error('Escolha inválida.');
 const c=RELIC_CRAFT_COSTS[rarity];if(!c)throw new Error('Tier não fabricável.');const coins=randomMode?c.randomCoins:c.coins,frags=randomMode?c.randomFragments:c.fragments;if(Number(state.relic_fragments||0)<frags)throw new Error(`Você precisa de ${frags} fragmentos; possui ${Number(state.relic_fragments||0)}.`);if(Number(player.purple_coins||0)<coins)throw new Error(`Você precisa de ${coins.toLocaleString('pt-BR')} PC.`);
 if(randomMode){const pool=Object.values(TOWER_RELICS).filter(r=>r.rarity===rarity&&!owned.has(r.code));if(!pool.length)throw new Error('Você já possui todas as relíquias dessa raridade.');code=pool[randomInt(0,pool.length-1)].code;} const relic=TOWER_RELICS[code],before=Number(player.purple_coins)||0,after=before-coins;
 await conn.query('UPDATE players SET purple_coins=?,updated_at=NOW() WHERE discord_id=?',[after,ownerId]);await conn.query('UPDATE tower_progress SET relic_fragments=relic_fragments-?,updated_at=NOW() WHERE discord_id=?',[frags,ownerId]);await auditTowerFragments(conn, {discordId:ownerId, source:'fabricacao_reliquia', delta:-frags, seasonKey:state.season_key, ascensionLevel:state.ascension_level, floor:state.current_floor, details:{relic:code,randomMode}});await conn.query('INSERT INTO tower_relic_inventory (discord_id,relic_code,source,is_damaged) VALUES (?,?,?,FALSE) RETURNING relic_id',[ownerId,code,randomMode?'tower_craft_random':'tower_craft_targeted']);await conn.query(`INSERT INTO player_transactions (discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata) VALUES (?,?,'LOSS','tower_relic_craft',?,?,?, ?,?) RETURNING id`,[ownerId,player.username||player.name||null,relic.name,-coins,before,after,JSON.stringify({relic:code,rarity,fragments:frags,randomMode})]);await conn.commit();return interaction.editReply({content:`✅ **${relic.name}** fabricada! Custo: ${coins.toLocaleString('pt-BR')} PC + ${frags} fragmentos. Use /torre reliquias para equipá-la.`,embeds:[],components:[]});
 } catch(e){try{await conn.rollback()}catch(_){}return interaction.editReply({content:`❌ ${e.message}`,embeds:[],components:[]});}finally{conn.release()}
}
async function handleFragments(interaction) {
    await interaction.deferReply({ ephemeral: true });

    const state = await ensureProgressRow(interaction.user.id);
    const inv = await carregarRelics(interaction.user.id);
    const owned = new Set((inv || []).map(item => item.relic_code));

    const sections = [
        {
            rarity: 'rara',
            title: '🔹 T1 · Raras',
            costs: '**Direcionada:** 2.500 PC + 10 fragmentos · **Aleatória:** 2.000 PC + 7 fragmentos.'
        },
        {
            rarity: 'epica',
            title: '🟣 T2 · Épicas',
            costs: '**Direcionada:** 4.000 PC + 25 fragmentos · **Aleatória:** 3.000 PC + 18 fragmentos.'
        },
        {
            rarity: 'lendaria',
            title: '🟠 T3 · Lendárias',
            costs: '**Direcionada:** 10.000 PC + 60 fragmentos · **Aleatória:** 7.000 PC + 45 fragmentos.'
        },
        {
            rarity: 'suprema',
            title: '🔴 T4 · Supremas',
            costs: '**Custo:** não podem ser fabricadas. São exclusivas da Ascensão.'
        }
    ];

    const fields = sections.map(section => {
        const relicLines = Object.values(TOWER_RELICS)
            .filter(relic => relic.rarity === section.rarity)
            .map(relic => `${owned.has(relic.code) ? '🟢' : '▫️'} **${relic.name}**\n${relic.description}`);

        return {
            name: section.title,
            value: `${section.costs}\n\n${relicLines.length ? relicLines.join('\n\n') : 'Nenhuma relíquia cadastrada nesta categoria.'}`,
            inline: false
        };
    });

    const embed = new EmbedBuilder()
        .setColor(0x7C3AED)
        .setTitle('🧩 Fragmentos de Relíquia')
        .setDescription(
            `**Fragmentos disponíveis:** ${Number(state.relic_fragments || 0)}\n` +
            `**Relíquias na coleção:** ${inv.length}\n` +
            '🟢 = você já possui a relíquia · ▫️ = ainda não possui.\n\n' +
            '**Como conseguir fragmentos e relíquias**\n' +
            '• Vitória comum: 25% de chance de +1 fragmento na Base, aumentando 15% relativos por Ascensão (até 40%).\n' +
            '• Vitória em andar comum: 5% de chance de receber uma relíquia diretamente.\n' +
            '• Chefes podem liberar Baú Escolhido ou Baú Surpresa. Se passar um chefe sem receber relíquia, o próximo chefe garante um Baú Escolhido.\n\n' +
            'A fabricação direcionada permite escolher uma relíquia que ainda não possui. A aleatória sorteia uma relíquia não possuída do tier escolhido. Use **/torre fabricar** para abrir a oficina.'
        )
        .addFields(fields)
        .setFooter({ text: 'Os efeitos abaixo são os cadastrados na Torre. Confira os custos do tier antes de fabricar.' });

    return interaction.editReply({ embeds: [embed] });
}

// Retorna somente relíquias EQUIPADAS que realmente estão quebradas.
// Relíquias inativas por falta do slot do Trono não são cobradas indevidamente.
async function listBrokenEquippedRelics(discordId, progress) {
    const equipped = parseTowerJson(progress?.equipped_relics, []);
    if (!Array.isArray(equipped) || !equipped.length) return [];
    const marks = equipped.map(() => '?').join(',');
    const rows = await query(
        `SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ? AND is_damaged = TRUE AND relic_code IN (${marks})`,
        [discordId, ...equipped]
    );
    return (rows || []).filter(row => TOWER_RELICS[row.relic_code]).map(row => {
        const relic = TOWER_RELICS[row.relic_code];
        return { code: row.relic_code, name: relic.name, rarity: relic.rarity, price: getRelicRepairCost(row.relic_code) };
    });
}

function getRelicRepairCost(code) {
    return RELIC_CRAFT_COSTS[getRelicTier(code)]?.reactivate ?? 800;
}
function newRelicRepairSession(discordId, origin = 'command', floor = null) {
    const token = crypto.randomBytes(9).toString('hex');
    relicRepairSessions.set(token, { discordId: String(discordId), origin, floor, createdAt: Date.now(), selected: null });
    // Evita reter menus abandonados indefinidamente.
    for (const [key, item] of relicRepairSessions) {
        if (Date.now() - item.createdAt > RELIC_REPAIR_MENU_MS) relicRepairSessions.delete(key);
    }
    return token;
}
function getRelicRepairSession(token, ownerId) {
    const session = relicRepairSessions.get(token);
    if (!session || session.discordId !== String(ownerId) || Date.now() - session.createdAt > RELIC_REPAIR_MENU_MS) {
        relicRepairSessions.delete(token);
        return null;
    }
    return session;
}
function renderRelicRepairMenu(userId, token, damaged, balance) {
    const options = damaged.slice(0, 25).map(r => ({
        label: `${r.name}`.slice(0, 100),
        value: r.code,
        description: `${r.rarity.toUpperCase()} · ${r.price.toLocaleString('pt-BR')} PC para consertar`.slice(0, 100)
    }));
    const select = new StringSelectMenuBuilder()
        .setCustomId(`tower_repair_select|${userId}|${token}`)
        .setPlaceholder('Selecione uma ou mais relíquias para reparar')
        .setMinValues(1).setMaxValues(options.length).addOptions(options);
    const embed = new EmbedBuilder().setColor(0x7C3AED).setTitle('🔧 Reativar relíquias')
        .setDescription(`💰 **Seu saldo:** ${balance.toLocaleString('pt-BR')} PC\n\n${damaged.map(r => `• **${r.name}** — **${r.price.toLocaleString('pt-BR')} PC**`).join('\n')}\n\nEscolha as relíquias. O PC só será descontado depois da confirmação.\n**Rara:** 80 PC · **Épica:** 180 PC · **Lendária:** 520 PC · **Suprema:** 800 PC.`);
    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(select)] };
}

async function showRelicRepairMenu(interaction, token, useUpdate = false) {
    const [state, balanceRows] = await Promise.all([
        ensureProgressRow(interaction.user.id),
        query('SELECT purple_coins FROM players WHERE discord_id = ?', [interaction.user.id])
    ]);
    if (state.match_active) {
        const payload = { content: '❌ Não é possível reparar relíquias durante uma partida.', embeds: [], components: [] };
        return useUpdate ? interaction.update(payload) : interaction.editReply(payload);
    }
    const damaged = await listBrokenEquippedRelics(interaction.user.id, state);
    if (!damaged.length) {
        const payload = { content: '✅ Nenhuma relíquia equipada está desgastada.', embeds: [], components: [] };
        return useUpdate ? interaction.update(payload) : interaction.editReply(payload);
    }
    const payload = renderRelicRepairMenu(interaction.user.id, token, damaged, Number(balanceRows?.[0]?.purple_coins || 0));
    return useUpdate ? interaction.update(payload) : interaction.editReply(payload);
}

async function handleReactivateRelics(interaction) {
    await interaction.deferReply({ ephemeral: true });
    try {
        const token = newRelicRepairSession(interaction.user.id);
        return await showRelicRepairMenu(interaction, token);
    } catch (error) {
        console.error('[torre reativar]', error);
        return interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
    }
}

async function handleRelicRepairSelect(interaction) {
    const [, userId, token] = interaction.customId.split('|');
    if (interaction.user.id !== userId) return interaction.reply({ content: '❌ Menu de outro jogador.', ephemeral: true });
    const session = getRelicRepairSession(token, userId);
    if (!session) return interaction.reply({ content: '⌛ Este menu expirou. Use `/torre reativar` novamente.', ephemeral: true });
    try {
        const [state, balanceRows] = await Promise.all([
            ensureProgressRow(userId), query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId])
        ]);
        if (state.match_active) throw new Error('Não é possível reparar durante uma partida.');
        const damaged = await listBrokenEquippedRelics(userId, state);
        const allowed = new Map(damaged.map(r => [r.code, r]));
        const selected = [...new Set(interaction.values || [])];
        if (!selected.length || selected.some(code => !allowed.has(code))) throw new Error('Seleção inválida ou a relíquia já foi reparada. Abra novamente o menu.');
        const total = selected.reduce((sum, code) => sum + allowed.get(code).price, 0);
        const balance = Number(balanceRows?.[0]?.purple_coins || 0);
        session.selected = selected;
        const embed = new EmbedBuilder().setColor(0x7C3AED).setTitle('🔧 Confirmar reparo')
            .setDescription(`${selected.map(code => `• ${allowed.get(code).name} — **${allowed.get(code).price.toLocaleString('pt-BR')} PC**`).join('\n')}\n\n💰 **Total:** ${total.toLocaleString('pt-BR')} PC\n💼 **Saldo:** ${balance.toLocaleString('pt-BR')} PC\n💵 **Após reparar:** ${(balance - total).toLocaleString('pt-BR')} PC\n\nA durabilidade será renovada para 7 a 14 combates.`);
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`tower_repair_confirm|${userId}|${token}`).setLabel(session.origin === 'enter' ? 'Reparar e entrar na Torre' : 'Confirmar reparo').setStyle(ButtonStyle.Success).setDisabled(balance < total),
            new ButtonBuilder().setCustomId(`tower_repair_cancel|${userId}|${token}`).setLabel(session.origin === 'enter' ? 'Ignorar e entrar' : 'Cancelar').setStyle(ButtonStyle.Secondary)
        );
        return interaction.update({ embeds: [embed], components: [row], content: null });
    } catch (error) {
        relicRepairSessions.delete(token);
        return interaction.update({ content: `❌ ${error.message}`, embeds: [], components: [] });
    }
}

async function performRelicRepair(discordId, codes, expectedFloor = null) {
    if (!Array.isArray(codes) || !codes.length || codes.some(code => !TOWER_RELICS[code])) throw new Error('Relíquia inválida.');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [progressRows] = await conn.query('SELECT equipped_relics, relic_state, match_active, current_floor FROM tower_progress WHERE discord_id = ? FOR UPDATE', [discordId]);
        const progress = progressRows?.[0];
        if (!progress || progress.match_active || localLocks.has(discordId)) throw new Error('Não é possível reparar durante uma partida.');
        if (expectedFloor !== null && Number(progress.current_floor) !== Number(expectedFloor)) throw new Error('O andar mudou. Abra `/torre entrar` novamente antes de reparar.');
        const equipped = parseTowerJson(progress.equipped_relics, []);
        if (codes.some(code => !equipped.includes(code))) throw new Error('Uma das relíquias não está mais equipada.');
        const placeholders = codes.map(() => '?').join(',');
        const [damagedRows] = await conn.query(`SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ? AND is_damaged = TRUE AND relic_code IN (${placeholders}) FOR UPDATE`, [discordId, ...codes]);
        if (damagedRows.length !== codes.length) throw new Error('Uma das relíquias já foi reparada. Nenhum PC foi cobrado.');
        const total = codes.reduce((sum, code) => sum + getRelicRepairCost(code), 0);
        const [playerRows] = await conn.query('SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE', [discordId]);
        const player = playerRows?.[0];
        if (!player || Number(player.purple_coins || 0) < total) throw new Error(`Saldo insuficiente: o reparo custa ${total.toLocaleString('pt-BR')} PC.`);
        const before = Number(player.purple_coins);
        const after = before - total;
        await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [after, discordId]);
        await conn.query(`UPDATE tower_relic_inventory SET is_damaged = FALSE WHERE discord_id = ? AND relic_code IN (${placeholders})`, [discordId, ...codes]);
        const relicState = resetRelicDurability(parseTowerJson(progress.relic_state, {}), codes);
        await conn.query('UPDATE tower_progress SET relic_state = ?::jsonb, updated_at = NOW() WHERE discord_id = ?', [JSON.stringify(relicState), discordId]);
        await conn.query(`INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata) VALUES (?, ?, 'LOSS', 'tower_relic_reactivation', 'Reativação de relíquias da Torre', ?, ?, ?, ?) RETURNING id`, [discordId, player.username || player.name || null, -total, before, after, JSON.stringify({ relics: codes, newDurability: relicState.relicDurability })]);
        await conn.commit();
        return { count: codes.length, cost: total, balance: after };
    } catch (error) {
        try { await conn.rollback(); } catch (_) {}
        throw error;
    } finally { conn.release(); }
}

async function resumeTowerAfterRelicChoice(interaction, session) {
    // O mesmo andar pode receber menus de buff/contrato antes de iniciar a luta.
    await interaction.deferReply({ ephemeral: false });
    const fresh = await ensureProgressRow(interaction.user.id);
    if (session.floor !== null && Number(fresh.current_floor) !== Number(session.floor)) {
        return interaction.editReply({ content: '⌛ O andar mudou. Use `/torre entrar` novamente.', embeds: [], components: [] });
    }
    try { await interaction.message?.edit({ components: [] }); } catch (_) {}
    return handleEnter(interaction, { skipRelicPrompt: true });
}

async function handleRelicRepairButton(interaction) {
    const [action, userId, token, entryAction] = interaction.customId.split('|');
    if (interaction.user.id !== userId) return interaction.reply({ content: '❌ Menu de outro jogador.', ephemeral: true });
    const session = getRelicRepairSession(token, userId);
    if (!session) return interaction.reply({ content: '⌛ Este menu já foi usado ou expirou. Use `/torre entrar` ou `/torre reativar` novamente.', ephemeral: true });
    if (action === 'tower_repair_entry' && entryAction === 'repair') {
        return showRelicRepairMenu(interaction, token, true);
    }
    if (action === 'tower_repair_entry' && entryAction === 'ignore' || action === 'tower_repair_cancel' && session.origin === 'enter') {
        relicRepairSessions.delete(token);
        return resumeTowerAfterRelicChoice(interaction, session);
    }
    if (action === 'tower_repair_cancel') {
        relicRepairSessions.delete(token);
        return interaction.update({ content: '❌ Reparo cancelado. Nenhum PC foi descontado.', components: [], embeds: [] });
    }
    if (action !== 'tower_repair_confirm' || !session.selected?.length) {
        return interaction.reply({ content: '❌ Selecione as relíquias antes de confirmar.', ephemeral: true });
    }
    // Remove ANTES do await: botão duplicado não pode executar duas cobranças.
    relicRepairSessions.delete(token);
    const entering = session.origin === 'enter';
    if (entering) await interaction.deferReply({ ephemeral: false });
    else await interaction.deferUpdate();
    try {
        const result = await performRelicRepair(userId, session.selected, entering ? session.floor : null);
        const message = `✅ ${result.count} relíquia(s) reativada(s) por **${result.cost.toLocaleString('pt-BR')} PC**. Saldo: **${result.balance.toLocaleString('pt-BR')} PC**.`;
        if (entering) {
            try { await interaction.message?.edit({ components: [] }); } catch (_) {}
            await interaction.followUp({ content: `🔧 ${message} Iniciando a Torre...`, ephemeral: true }).catch(() => {});
            return handleEnter(interaction, { skipRelicPrompt: true });
        }
        return interaction.editReply({ content: message, components: [], embeds: [] });
    } catch (error) {
        console.error('[torre reparo]', error);
        return interaction.editReply({ content: `❌ ${error.message}`, components: [], embeds: [] });
    }
}

async function handleBuyLife(interaction) {
    await interaction.deferReply({ ephemeral: true });
    try {
        const result = await comprarVidaTorre(interaction.user.id);
        return interaction.editReply({
            embeds: [new EmbedBuilder().setColor(0xA855F7).setTitle('❤️ Vida extra comprada!')
                .setDescription(`Compra ${result.purchaseNumber}/${result.purchaseLimit} da janela das **${result.slot}h** realizada.\n\n❤️ Vidas disponíveis: **${result.lives}/${MAX_LIVES}**\n💸 Custo: **${result.cost.toLocaleString('pt-BR')} PC**\n💰 Saldo: **${result.balance.toLocaleString('pt-BR')} PC**\n🛒 Compras restantes nesta janela: **${result.remainingPurchases}/${result.purchaseLimit}**\n⏳ Próxima janela/regeneração: <t:${Math.floor(getNextLifeWindowAt().getTime() / 1000)}:R>.`)]
        });
    } catch (error) {
        return interaction.editReply({ content: `❌ ${error.message}` });
    }
}

function buildContractMenuPayload(userId, floor, state, options = {}) {
    const available = Object.values(TOWER_CONTRACTS)
        .filter(contract => !contract.requiresOneLife || Number(state.lives) === 1)
        .map(contract => ({
            label: contract.name.replace(/^\S+\s/, '').slice(0, 100),
            value: contract.code,
            description: contract.description.slice(0, 100)
        }));
    available.push({
        label: 'Seguir sem contrato',
        value: 'none',
        description: 'Enfrentar o chefe sem desvantagens ou bônus adicionais.'
    });
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`tower_contract|${userId}|${floor}`)
        .setPlaceholder('Escolha um contrato opcional')
        .addOptions(available);
    const intro = options.intro ? `${options.intro}\n\n` : '';
    return {
        embeds: [new EmbedBuilder()
            .setColor(0xDC2626)
            .setTitle(`📜 CONTRATOS · CHEFE DO ANDAR ${floor}`)
            .setDescription(`${intro}Aceite uma desvantagem para receber uma recompensa maior. Contratos são opcionais e valem para **uma única tentativa**. Se perder, o contrato é consumido; ao tentar o chefe novamente, você escolhe outro ou segue sem contrato. **Ao selecionar uma opção, a partida começa automaticamente.**`)],
        components: [new ActionRowBuilder().addComponents(menu)]
    };
}

async function showContractDraft(interaction, state, floor) {
    const payload = buildContractMenuPayload(interaction.user.id, floor, state);
    // /torre entrar é público por causa da partida; as opções do contrato são privadas.
    try {
        await interaction.deleteReply();
    } catch (error) {
        console.warn('[torre] Não foi possível remover o placeholder público do contrato:', error.message);
        try {
            await interaction.editReply({ content: '🔒 Uma escolha privada da Torre foi enviada para você.', embeds: [], components: [] });
        } catch (_) { }
    }
    return interaction.followUp({ ...payload, ephemeral: true });
}

async function handleContractSelection(interaction) {
    const [, ownerId, floorRaw] = interaction.customId.split('|');
    if (ownerId !== interaction.user.id) return interaction.reply({ content: '❌ Este contrato não pertence a você.', ephemeral: true });
    if (localLocks.has(ownerId)) return interaction.reply({ content: '⏳ Sua Torre já está iniciando uma partida. Aguarde.', ephemeral: true });

    // Trava a seleção antes de tocar no banco: evita dois cliques iniciarem duas partidas.
    localLocks.add(ownerId);
    let conn = null;
    let handedToMatch = false;
    try {
        // A escolha é privada, mas a partida ao vivo precisa ser pública. Esta nova
        // interação do menu cria a resposta pública que handleEnter atualizará.
        await interaction.deferReply({ ephemeral: false });
        const floor = Number(floorRaw);
        const code = interaction.values?.[0];
        conn = await pool.getConnection();
        await conn.beginTransaction();
        const [rows] = await conn.query(
            'SELECT * FROM tower_progress WHERE discord_id = ? FOR UPDATE',
            [ownerId]
        );
        const state = rows?.[0];
        if (!state || Number(state.current_floor) !== floor || !isBossFloor(floor) || state.match_active) {
            throw new Error('Este contrato expirou. Use `/torre entrar` para abrir as opções novamente.');
        }
        if (Number(state.lives || 0) <= 0) {
            throw new Error('Você está sem vidas. Use `/torre entrar` para ver quando elas regeneram ou `/torre comprarvida`.');
        }

        if (code === 'none') {
            await conn.query('UPDATE tower_progress SET active_contract = NULL, updated_at = NOW() WHERE discord_id = ?', [ownerId]);
        } else {
            const contract = TOWER_CONTRACTS[code];
            if (!contract || (contract.requiresOneLife && Number(state.lives) !== 1)) {
                throw new Error('Contrato indisponível para sua situação atual.');
            }
            await conn.query(
                'UPDATE tower_progress SET active_contract = ?::jsonb, updated_at = NOW() WHERE discord_id = ?',
                [JSON.stringify({ ...contract, floor }), ownerId]
            );
        }
        await conn.commit();
        conn.release();
        conn = null;

        // A escolha do contrato já dispara o combate; não há segundo /torre entrar.
        handedToMatch = true;
        return await handleEnter(interaction, { lockAlreadyHeld: true, skipBossDrafts: true });
    } catch (error) {
        if (conn) {
            try { await conn.rollback(); } catch (_) { }
        }
        try {
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
            } else {
                await interaction.reply({ content: `❌ ${error.message}`, ephemeral: true });
            }
        } catch (_) { }
    } finally {
        if (conn) conn.release();
        if (!handedToMatch) localLocks.delete(ownerId);
    }
}

async function showPendingEvent(interaction, state, privateFollowUp = false) {
    const event = parseTowerJson(state.pending_event, null);
    if (!event) return false;
    if (isChestExpired(event)) {
        const autoMessage = await resolveChestAutomatically(interaction.user.id, event);
        await interaction.editReply({ content: autoMessage || '🎁 O baú já foi resolvido. Confira suas relíquias com `/torre reliquias`.', embeds: [], components: [] });
        return true;
    }
    await scheduleChestReminders(interaction, interaction.user.id, event);
    const payload = {
        embeds: [buildTowerEventEmbed(event)],
        components: [await buildEventRow(interaction.user.id, event)]
    };

    if (privateFollowUp) {
        // Chamado pelo /torre entrar, cuja resposta pública é usada para as partidas.
        // O menu do evento nunca deve ficar anexado a uma mensagem pública.
        try {
            await interaction.deleteReply();
        } catch (error) {
            console.warn('[torre] Não foi possível remover o placeholder público do evento:', error.message);
            try {
                await interaction.editReply({ content: '🔒 Você tem uma escolha privada da Torre. Confira o menu enviado somente para você.', embeds: [], components: [] });
            } catch (_) { }
        }
        await interaction.followUp({ ...payload, ephemeral: true });
        return true;
    }

    // A reapresentação privada do evento é disparada automaticamente por /torre entrar.
    await interaction.editReply(payload);
    return true;
}



// Responde sobre vidas ANTES de abrir menus do chefe, buff ou contrato.
async function showNoLivesBeforeDraft(interaction, discordId, state) {
    const notice = await buildNoLivesNotice(discordId, state);
    try {
        await interaction.deleteReply();
    } catch (error) {
        console.warn('[torre] Não foi possível remover o placeholder público do aviso de vidas:', error.message);
        try { await interaction.editReply({ content: '🔒 Uma mensagem privada da Torre foi enviada para você.', embeds: [], components: [] }); } catch (_) { }
    }
    return interaction.followUp({ ...notice, ephemeral: true });
}

async function handleEnter(interaction, options = {}) {
    const discordId = interaction.user.id;
    const lockAlreadyHeld = options.lockAlreadyHeld === true;
    if (!lockAlreadyHeld && localLocks.has(discordId)) {
        const message = '⏳ Você já está em uma partida da Torre.';
        return interaction.deferred || interaction.replied
            ? interaction.editReply({ content: message, embeds: [], components: [] })
            : interaction.reply({ content: message, ephemeral: true });
    }
    // Trava o jogador desde a leitura das cartas, não só após match_active no banco.
    const matchLease = await liveMatchGuard.acquirePlayers([discordId], 'Torre');
    if (!matchLease) {
        const content = liveMatchGuard.lockMessage(await liveMatchGuard.activeMode(discordId));
        return interaction.deferred || interaction.replied
            ? interaction.editReply({ content, embeds: [], components: [] })
            : interaction.reply({ content, ephemeral: true });
    }
    if (!lockAlreadyHeld) localLocks.add(discordId);
    let reservation = null;

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply();
        const team = await getTeamByOwner(discordId);
        if (!team || !team.id) {
            return await interaction.editReply('❌ Você precisa registrar um time primeiro com `/registrartime`.');
        }
        const renewal = await sponsorRenewal.getSponsorRenewalRequirement(team.id);
        if (renewal) {
            const notice = sponsorRenewal.sponsorRenewalMessage(renewal, '/torre entrar');
            let deleted = false;
            try { await interaction.deleteReply(); deleted = true; } catch (_) { }
            return deleted
                ? interaction.followUp({ content: notice, ephemeral: true })
                : interaction.editReply({ content: notice, embeds: [], components: [] });
        }

        const userCards = await getUserTeamCards(team);
        if (!userCards) {
            return await interaction.editReply('❌ Seu time precisa estar completo com GK, VL e PV. Use `/escalar`.');
        }
        // Captura a base limpa antes de aplicar treinador, estilo, buffs ou relíquias do jogador.
        const botReferenceCards = cloneTowerReferenceCards(userCards);
        try {
            const duplicate = await require('../utils/timeRegras').nomeRepetidoNoTime(team, discordId, null, null);
            if (duplicate) return await interaction.editReply(`❌ Sua escalação tem **${duplicate}** repetido. Cada jogador só pode ocupar uma posição.`);
        } catch (error) {
            console.warn('[torre] Não foi possível validar nomes repetidos:', error.message);
        }

        const preState = await ensureProgressRow(discordId);
        // Primeiro valida a vida disponível; só depois abre eventos/contratos do chefe.
        if (Number(preState.lives || 0) <= 0) {
            return await showNoLivesBeforeDraft(interaction, discordId, preState);
        }
        if (preState.pending_event) {
            await showPendingEvent(interaction, preState, true);
            return;
        }
        const upcomingFloor = Number(preState.current_floor);
        const challengeBeforeMatch = parseTowerJson(preState.relic_state, {}).ascendantChallenge || null;
        const isChallengeRematch = Boolean(challengeBeforeMatch?.stage === 'rematch' && Number(challengeBeforeMatch.bossFloor) + 1 === upcomingFloor);
        let activeBuffBefore = parseTowerJson(preState.active_buff, {});
        // Limpa dados antigos que possam ter atravessado a atualização: chegar
        // a um novo chefe sempre encerra o buff do bloco anterior.
        if (isBossFloor(upcomingFloor) && Number(activeBuffBefore.startFloor || 0) !== upcomingFloor) {
            if (activeBuffBefore.code || parseTowerJson(preState.buff_history, []).length) {
                await query(`
                    UPDATE tower_progress
                    SET active_buff = '{}'::jsonb, active_buff_until_floor = 0,
                        buff_history = '[]'::jsonb, updated_at = NOW()
                    WHERE discord_id = ?
                `, [discordId]);
                preState.active_buff = {};
                preState.active_buff_until_floor = 0;
                preState.buff_history = [];
                activeBuffBefore = {};
            }
        }
        const buffAlreadyChosen = Number(activeBuffBefore.startFloor) === upcomingFloor;
        if (!isChallengeRematch && !options.skipBossDrafts && isBossFloor(upcomingFloor) && !buffAlreadyChosen) {
            await showBuffDraft(interaction, preState, upcomingFloor);
            return;
        }

        // Ao entrar em um chefe, contratos são oferecidos automaticamente.
        // O usuário não precisa executar /torre contrato.
        if (!isChallengeRematch && !options.skipBossDrafts && isBossFloor(upcomingFloor)) {
            const currentContract = parseTowerJson(preState.active_contract, null);
            if (!currentContract || Number(currentContract.floor) !== upcomingFloor) {
                await showContractDraft(interaction, preState, upcomingFloor);
                return;
            }
        }

        // Pre-flight: antes de reservar vidas/luta, oferece reparo de relíquias quebradas.
        // Na confirmação ou em "Ignorar", o botão chama handleEnter com skipRelicPrompt.
        if (!options.skipRelicPrompt) {
            const brokenRelics = await listBrokenEquippedRelics(discordId, preState);
            if (brokenRelics.length) {
                const token = newRelicRepairSession(discordId, 'enter', upcomingFloor);
                const cost = brokenRelics.reduce((sum, relic) => sum + relic.price, 0);
                const embed = new EmbedBuilder().setColor(0xEAB308).setTitle('🔧 Relíquia desgastada!')
                    .setDescription(`Antes de enfrentar o andar **${upcomingFloor}**, suas relíquias quebradas estão sem efeito:\n${brokenRelics.map(r => `• **${r.name}** — ${r.price.toLocaleString('pt-BR')} PC`).join('\n')}\n\n💰 Reparar todas custaria **${cost.toLocaleString('pt-BR')} PC**. Você pode escolher quais reparar ou ignorar e jogar sem os efeitos delas.`);
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`tower_repair_entry|${discordId}|${token}|repair`).setStyle(ButtonStyle.Success).setLabel('🔧 Reparar'),
                    new ButtonBuilder().setCustomId(`tower_repair_entry|${discordId}|${token}|ignore`).setStyle(ButtonStyle.Secondary).setLabel('Ignorar e entrar')
                );
                try { await interaction.deleteReply(); }
                catch (_) { await interaction.editReply({ content: '🔒 Confira a escolha privada de reparo de relíquias.', embeds: [], components: [] }).catch(() => {}); }
                await interaction.followUp({ embeds: [embed], components: [row], ephemeral: true });
                return;
            }
        }
        reservation = await reserveTowerMatch(discordId);
        if (!reservation.allowed) {
            if (reservation.reason === 'no_lives') {
                // Uma vida pode acabar entre a verificação e a reserva; confere de novo.
                const freshState = await ensureProgressRow(discordId);
                return await showNoLivesBeforeDraft(interaction, discordId, freshState);
            }
            const message = reservation.reason === 'active'
                ? '⏳ Você já tem uma partida da Torre em andamento. Aguarde ela terminar.'
                : `🏆 Você já concluiu os 50 andares na Ascensão ${ASCENSION_MAX}/4 (PC ×3). A próxima run será liberada na próxima temporada.`;
            return await interaction.editReply(message);
        }

        const floor = isChallengeRematch ? Number(challengeBeforeMatch.bossFloor) : reservation.floor;
        const progressState = await ensureProgressRow(discordId);
        const activeEquippedRelics = await getActiveEquippedRelicCodes(discordId, progressState);
        progressState.equipped_relics = JSON.stringify(activeEquippedRelics);
        const storedContract = parseTowerJson(progressState.active_contract, null);
        const activeContract = !isChallengeRematch && storedContract && Number(storedContract.floor) === floor ? storedContract : null;
        const ascensionLevel = clampAscensionLevel(progressState.ascension_level);
        const userCoachId = await getUserCoachId(discordId);
        const [userSponsor, templates] = await Promise.all([
            getUserSponsor(team),
            getAllTemplates()
        ]);
        const botSponsor = await getBotSponsor(userSponsor?.code || null);

        const userCoach = typeof amistosoHelpers.applyCoachBuffs === 'function'
            ? amistosoHelpers.applyCoachBuffs(userCards, userCoachId, COACH_MULTIPLIERS.amistoso)
            : (userCoachId && TREINADORES[userCoachId] ? TREINADORES[userCoachId] : null);
        if (!userCoach && userCoachId && TREINADORES[userCoachId]) {
            const coach = TREINADORES[userCoachId];
            for (const card of Object.values(userCards)) {
                for (const [key, value] of Object.entries(coach.buffs || {})) card[key] = Math.min(99, numberOr(card[key], 50) + Number(value || 0));
                syncCardStats(card);
            }
        }
        require('../utils/estilosJogo').applyStyleToCards(userCards, team.estilo_jogo); // 🎭 só o seu time tem estilo
        const roguelikeEffects = applyTowerRoguelikeEffects(userCards, progressState, floor, activeContract);

        // Patrocínio do jogador não é copiado para a IA, que recebe um parceiro próprio.
        applySponsorBuffs(userCards, userSponsor);

        // O auxílio extra de 1,10x é aplicado depois e exclusivamente no time do jogador.
        if (userCoachId && userCoach) {
            if (typeof amistosoHelpers.applyCoachBuffs === 'function') {
                amistosoHelpers.applyCoachBuffs(userCards, userCoachId, COACH_MULTIPLIERS.torrePlayer - COACH_MULTIPLIERS.amistoso);
            } else {
                const coach = TREINADORES[userCoachId];
                for (const card of Object.values(userCards)) {
                    if (!card || !card.id) continue;
                    for (const [key, value] of Object.entries(coach?.buffs || {})) {
                        card[key] = Math.min(99, numberOr(card[key], 50) + Number(value || 0) * (COACH_MULTIPLIERS.torrePlayer - COACH_MULTIPLIERS.amistoso));
                    }
                    syncCardStats(card);
                }
            }
        }

        const botSponsorRows = await Promise.resolve(botSponsor);
        const builtBot = buildTowerBotTeam(botReferenceCards, floor, userCoachId, team.patrocinio_id || null, templates || [], botSponsorRows, ascensionLevel, activeEquippedRelics, parseTowerJson(progressState.relic_state, {}));
        builtBot.pressure = clamp(Number(builtBot.pressure || 0) + Number(activeContract?.pressure || 0), 0, 0.20);
        const botCards = builtBot.botCards;
        // 🎭 Sorteio independente a cada andar: pode repetir o estilo do jogador
        // ou o do andar anterior. Não existe memória nem exclusão de resultados.
        const estilosLib = require('../utils/estilosJogo');
        const botStyleId = typeof amistosoHelpers.chooseBotStyle === 'function'
            ? amistosoHelpers.chooseBotStyle()
            : estilosLib.ESTILO_IDS[Math.floor(Math.random() * estilosLib.ESTILO_IDS.length)];
        estilosLib.applyStyleToCards(botCards, botStyleId);
        const userEstiloId = team.estilo_jogo;
        const userOverall = calculateTeamOverall(userCards);
        const botOverall = calculateTeamOverall(botCards);
        const userTeamName = team.name || interaction.user.username || 'Seu time';
        const botName = isBossFloor(floor) ? `Chefe da Torre · ${String(floor).padStart(2, '0')}` : `Desafiante da Torre · ${String(floor).padStart(2, '0')}`;
        const duration = isBossFloor(floor) ? BOSS_DURATION_SECONDS : COMMON_DURATION_SECONDS;
        const livesAtStart = reservation.lives;
        const initialStats = { team1: { shots: 0, saves: 0 }, team2: { shots: 0, saves: 0 } };

        await interaction.editReply({
            embeds: [buildTowerLiveEmbed({
                floor, lives: livesAtStart, teamName: userTeamName, botName,
                teamOverall: userOverall, botOverall, botCards, userCoach,
                botCoach: builtBot.botCoach, userSponsor, botSponsor: botSponsorRows, userEstiloId, buffs: roguelikeEffects.applied, contract: activeContract,
                ascensionLevel, difficultyMultiplier: builtBot.multiplier,
                score: { team1: 0, team2: 0 }, lines: [], stats: initialStats, duration
            })]
        });

        const commentator = createCommentator({ userCards, botCards, duration });
        let liveQueue = Promise.resolve();
        let lastEditAt = 0;
        const onUpdate = update => {
            try { commentator.narrate(update); } catch (error) { console.warn('[torre] Narração falhou:', error.message); }
            const now = Date.now();
            const event = update && update.event;
            const urgent = event && (event.type === 'goal' || event.type === 'own_goal');
            if (!urgent && now - lastEditAt < 1200) return;
            lastEditAt = now;
            const snapshot = {
                score: { team1: Number(update.score && update.score.team1) || 0, team2: Number(update.score && update.score.team2) || 0 },
                lines: commentator.getLines(),
                stats: commentator.getStats()
            };
            liveQueue = liveQueue.then(() => interaction.editReply({
                embeds: [buildTowerLiveEmbed({
                    floor, lives: livesAtStart, teamName: userTeamName, botName,
                    teamOverall: userOverall, botOverall, botCards, userCoach,
                    botCoach: builtBot.botCoach, userSponsor, botSponsor: botSponsorRows, userEstiloId, buffs: roguelikeEffects.applied, contract: activeContract,
                    ascensionLevel, difficultyMultiplier: builtBot.multiplier,
                    score: snapshot.score, lines: snapshot.lines, stats: snapshot.stats, duration
                })]
            })).catch(error => console.warn('[torre] Falha ao atualizar partida ao vivo:', error.message));
        };

        await new Promise(resolve => setTimeout(resolve, 700));
        const result = await simulateMatchRealtime(
            userCards,
            botCards,
            userTeamName,
            botName,
            onUpdate,
            {
                durationSeconds: duration,
                stepMs: isBossFloor(floor) ? 900 : 500,
                initialDelay: 500,
                getStepMs: isBossFloor(floor) ? getAmistosoStepMs : (() => 450),
                symmetricTeamSelection: true,
                team2GoalChanceBonus: builtBot.pressure,
                team2SaveChanceBonus: builtBot.pressure
            }
        );

        await liveQueue;
        const scoreUser = Number(result.score && result.score.team1) || 0;
        const scoreBot = Number(result.score && result.score.team2) || 0;

        // 📊 Registro detalhado para o painel (nunca interrompe a partida)
        require('../utils/matchLog').logMatch({
            kind: 'arena', cards1: userCards, cards2: botCards, result,
            name1: userTeamName, name2: botName, p1Id: discordId, p2Id: null,
            coach1: userCoach, coach2: builtBot.botCoach, sponsor1: userSponsor, sponsor2: botSponsorRows,
            style1: userEstiloId, style2: botCards.estilo, durationSeconds: duration,
            meta: {
                floor, is_boss: isBossFloor(floor), ascension: ascensionLevel, rematch: !!isChallengeRematch,
                relics: activeEquippedRelics, buff: (parseTowerJson(progressState.active_buff, {}) || {}).code || null, effects: roguelikeEffects.applied || [],
                contract: activeContract ? (activeContract.code || activeContract.id || null) : null,
                pressure: Number(builtBot.pressure) || 0, difficulty: Number(builtBot.multiplier) || null, sponsorMetrics: result.sponsorMetrics || {}
            }
        });
        const won = scoreUser > scoreBot;
        let rewardPlan = { coins: 0, multiplier: null, packType: null, packLabel: null, normalPackBonus: 0 };
        let finalResult;
        if (isChallengeRematch) {
            finalResult = await finalizeTowerMatch({
                discordId, token: reservation.token, floor, won, rewardPlan, packCards: [], challengeMode: true
            });
        } else if (won) {
            const supremeInventoryRows = await query(
                'SELECT relic_code FROM tower_relic_inventory WHERE discord_id = ?',
                [discordId]
            );
            const ownsSupreme = (supremeInventoryRows || []).some(row => TOWER_RELICS[row.relic_code]?.rarity === 'suprema');
            const coins = buildRewardPlan(
                floor, activeContract, roguelikeEffects.equipped, ascensionLevel,
                Number(progressState.bosses_since_relic_event || 0),
                parseTowerJson(progressState.relic_state, {}), Math.random, { ownsSupreme }
            );
            rewardPlan = coins;
            const activeChallenge = parseTowerJson(progressState.relic_state, {}).ascendantChallenge;
            rewardPlan.ascendantChallengeReward = activeChallenge?.stage === 'next';
            rewardPlan.ascendantChallengeStake = rewardPlan.ascendantChallengeReward ? Number(activeChallenge.stake || 300) : 0;
            finalResult = await commitWinnerReward(discordId, reservation.token, floor, rewardPlan, interaction);
        } else {
            finalResult = await finalizeTowerMatch({ discordId, token: reservation.token, floor, won: false, rewardPlan, packCards: [] });
        }

        let sponsorMatchBonus = 0;
        if (userSponsor) {
            try {
                sponsorMatchBonus = await require('../utils/patrocinioV2').awardSponsorMatchBonus(discordId, userSponsor, won ? 'win' : 'loss', 'torre');
                const freshBalance = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [discordId]);
                if (freshBalance?.[0]) finalResult.balance = Number(freshBalance[0].purple_coins || 0);
            } catch (sponsorRewardError) {
                console.warn('[torre] Falha ao pagar bônus de partida do patrocínio:', sponsorRewardError.message);
            }
        }

        const finalEmbed = buildFinalEmbed({
            floor,
            won,
            scoreUser,
            scoreBot,
            rewardPlan: finalResult.rewardPlan || rewardPlan,
            result: finalResult,
            lives: finalResult.lives,
            teamName: userTeamName,
            botName,
            seasonKey: reservation.seasonKey,
            userCoach,
            botCoach: builtBot.botCoach,
            userSponsor,
            botSponsor: botSponsorRows,
            userEstiloId,
            userCards,
            botCards,
            matchSummary: (() => {
                try { return require('../utils/amistosoCommentary').summarizeMatch(result.events, userCards, botCards); } catch (_) { return null; }
            })()
        });
        if (floor === TOTAL_FLOORS && won) {
            finalEmbed.setTitle('🏆 TORRE CONCLUÍDA!');
            finalEmbed.setDescription(`🔴 **${userTeamName}** ${scoreUser} × ${scoreBot} **${botName}** 🔵\n\n👑 **Você concluiu os 50 andares da Torre DreamTeam!**`);
        }
        if (finalResult.normalRelicReward) finalEmbed.addFields({name:'🧩 Recompensa de relíquia',value:finalResult.normalRelicReward.text,inline:false});
        if (sponsorMatchBonus > 0) finalEmbed.addFields({ name: '🏢 Bônus do patrocínio', value: `+${sponsorMatchBonus} PC por esta partida. O bônus de patrocinador não avança contrato na Torre.`, inline: false });
        if (finalResult.treasureHunterEventTriggered) finalEmbed.addFields({ name: '🔎 Caçador de Tesouros', value: 'Seu faro encontrou um evento extra! Confira a escolha privada enviada pelo bot.', inline: false });
        if (finalResult.lifeSavedByRelic) finalEmbed.addFields({ name: finalResult.lifeSavedByMochila ? '🎒 Mochila de Emergência' : '🔥 Relíquia de proteção', value: finalResult.lifeSavedByMochila ? 'A tentativa extra da Mochila evitou a perda desta vida. Uma carga foi consumida.' : 'Sua relíquia evitou a perda desta vida.', inline: false });
        if (finalResult.lifeRecoveredByKit) finalEmbed.addFields({ name: '🎁 Kit Médico', value: 'Você recuperou 1 vida! A carga desta janela foi consumida e volta a ficar disponível na próxima janela das 00h ou 18h de Brasília.', inline: false });
        else if (finalResult.kitMedicalHealAttempted) finalEmbed.addFields({ name: '🎁 Kit Médico', value: 'A cura não aconteceu desta vez. Nenhuma carga foi consumida: o Kit tentará novamente após o próximo combate. Só recarrega após uma cura bem-sucedida, com novas janelas às 00h e 18h de Brasília.', inline: false });
        if (finalResult.kitMedicalCoins > 0) finalEmbed.addFields({ name: '🎁 Kit Médico', value: `Compensação por derrota: **+${finalResult.kitMedicalCoins.toLocaleString('pt-BR')} PC** (20% da recompensa-base). O valor já está incluído no saldo exibido acima.`, inline: false });
        if (finalResult.newlyWornRelics?.length) finalEmbed.addFields({ name: '🔧 Desgaste de relíquias', value: `Ficaram desgastadas após esta tentativa: ${finalResult.newlyWornRelics.map(code => TOWER_RELICS[code]?.name || code).join(', ')}. Elas deixam de funcionar até a reativação, mas não impedem sua entrada na Torre.`, inline: false });
        if (isChallengeRematch && won) finalEmbed.addFields({ name: '🎰 Desafio do Ascendente', value: `Você venceu a revanche! Agora vença a próxima luta sem perder. A aposta de **${challengeBeforeMatch?.stake || 0} PC** volta com **até +${getAscendantChallengeReward(challengeBeforeMatch?.stake).fragments} fragmentos** (repetições -25%) e uma carta Médio+ (a chance de GOAT/Prime melhora com a aposta).`, inline: false });
        if (finalResult.ascendantChallengeWon) {
            const prize = getAscendantChallengeReward(finalResult.ascendantChallengeStake);
            finalEmbed.addFields({ name: '🏆 Desafio do Ascendente concluído!', value: `Aposta devolvida: **${finalResult.ascendantChallengeStake} PC** · **+${finalResult.ascendantChallengeFragments} fragmentos**${finalResult.ascendantChallengeRepeated?' (repetição: -25%)':''} · **1 carta Médio+** (Médio ${prize.cardWeights.medio}% / GOAT ${prize.cardWeights.goat}% / Prime ${prize.cardWeights.prime}%).`, inline: false });
        }
        if (finalResult.ascendantChallengeFailed) finalEmbed.addFields({ name: '💸 Desafio do Ascendente encerrado', value: `Você perdeu uma das lutas do desafio. ${finalResult.lifeSavedByRelic || finalResult.lifeSavedByMochila ? 'Mesmo que Fênix, Mochila ou Segunda Chance tenham preservado sua vida, a luta perdida conta como derrota para o desafio. ' : ''}A aposta de **${finalResult.ascendantChallengeStake} PC** foi perdida. Não é possível repetir neste mesmo bloco.`, inline: false });
        if (isChallengeRematch && !won) finalEmbed.setDescription(`🏰 **Revanche do chefe do andar ${floor}**\n🔴 **${userTeamName}** ${scoreUser} × ${scoreBot} **${botName}** 🔵\n\n❌ Você perdeu a revanche. Seu progresso regular permanece no andar **${finalResult.nextFloor}**; a aposta do desafio foi perdida.`);

        // JOJOSCORE da Torre é apenas da partida; não altera a média oficial.
        const jojoTower = require('../utils/jojoscore');
        const mitadasTowerRated=jojoTower.buildRatings(userCards,botCards,result.events,result.score,result.jojoActions,{durationSeconds:duration});
        finalEmbed.addFields({name:'🌟 JOJOSCORE · NOTAS FINAIS',value:jojoTower.formatRatings(mitadasTowerRated,{team1:userTeamName,team2:botName}),inline:false});
        // JOJOSCORE da Torre: somente cartas do jogador, nunca IA.
        // Resultado da partida continua público; a escolha do evento vai em follow-up privado.
        await interaction.editReply({ embeds: [finalEmbed], components: [] });
        require('../utils/mitadas').notifyPerformance({matchKey:`torre:${interaction.id}`,mode:'torre',guildId:interaction.guildId,entries:mitadasTowerRated.entries,owners:{team1:discordId}});
        for(const gained of (finalResult.cardIds||[]))require('../utils/mitadas').notifyCard(gained.id,discordId,{eventKey:`carta:${gained.id}`,guildId:interaction.guildId});
        // Placar público completo + confirmação privada curta, como no amistoso.
        await interaction.followUp({
            content: `🏰 <@${discordId}> ${won ? '✅ Vitória' : '❌ Derrota'} no andar **${floor}**! **${scoreUser} × ${scoreBot}** · ❤️ ${finalResult.lives}/${MAX_LIVES} vidas${finalResult.orbReward ? ` · ${ORB_SYSTEM.ORBS[finalResult.orbReward]?.name || 'Orb obtida'}` : ''}`,
            ephemeral: true
        }).catch(error => console.warn('[torre] Aviso privado de resultado:', error.message));
        if (!won && Number(finalResult.lives) <= 0) {
            // Ficou sem vidas: aviso privado com opção de compra e lembrete de renovação.
            try {
                const freshState = await ensureProgressRow(discordId);
                const notice = await buildNoLivesNotice(discordId, freshState);
                await interaction.followUp({ ...notice, ephemeral: true });
            } catch (error) {
                console.warn('[torre] Não foi possível enviar o aviso de vidas:', error.message);
            }
        }
        if (won && finalResult.pendingEvent) {
            const eventEmbed = buildTowerEventEmbed(finalResult.pendingEvent);
            await interaction.followUp({ embeds: [eventEmbed], components: [await buildEventRow(discordId, finalResult.pendingEvent)], ephemeral: true });
            await scheduleChestReminders(interaction, discordId, finalResult.pendingEvent);
        }
        if (finalResult.challengeOfferAvailable) {
            await interaction.followUp({
                embeds: [new EmbedBuilder().setColor(0x7C3AED).setTitle('🎰 DESAFIO DO ASCENDENTE').setDescription('Aposte **300, 400 ou 500 PC**. Primeiro você enfrenta a revanche do chefe; depois, precisa vencer a próxima luta. Se vencer as duas, recebe a aposta de volta, fragmentos e uma carta Médio+. A recompensa cresce com a aposta: **300 PC = 5 fragmentos**, **400 PC = 8 fragmentos**, **500 PC = 12 fragmentos**, além de chances maiores de GOAT/Prime. Qualquer luta perdida encerra o desafio, mesmo que Fênix, Mochila ou Segunda Chance salvem sua vida. Uma tentativa por chefe. Máximo de 2 recompensas por run e 2 em 24h; repetições rendem 75% dos fragmentos.')],
                components: [buildAscendantChallengeRow(discordId, floor)],
                ephemeral: true
            });
        }
        await require('../utils/dicasPosJogo').enviarDicaPosJogo(interaction, {
            userId: discordId,
            scoreFor: scoreUser,
            scoreAgainst: scoreBot,
            coach: userCoach || userCoachId,
            sponsor: userSponsor,
            estiloId: userEstiloId,
            cards: userCards
        });
        return;
    } catch (error) {
        console.error('[torre] Erro:', error);
        if (reservation && reservation.token) await releaseTowerMatch(discordId, reservation.token);
        try {
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ content: `❌ Não foi possível concluir a Torre: ${error.message}`, embeds: [] });
            } else {
                await interaction.reply({ content: `❌ Não foi possível iniciar a Torre: ${error.message}`, ephemeral: true });
            }
        } catch (_) { }
    } finally {
        localLocks.delete(discordId);
        matchLease.release();
    }
}

async function handleStatus(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const [state, relicInventory] = await Promise.all([
        ensureProgressRow(interaction.user.id),
        carregarRelics(interaction.user.id)
    ]);
    const completed = Number(state.current_floor) > TOTAL_FLOORS;
    const floor = completed ? TOTAL_FLOORS : Number(state.current_floor);
    const ascensionLevel = clampAscensionLevel(state.ascension_level);
    const ascensionMultiplier = getAscensionRewardMultiplier(ascensionLevel);
    const scaleRange = value => Math.floor(Number(value || 0) * ascensionMultiplier);
    const nextReward = completed ? null : getFloorRewardRange(floor);
    const equippedRelics = parseTowerJson(state.equipped_relics, []);
    const hasPurpleCore = equippedRelics.includes('nucleo_purple');
    const nextExtraCardChance = nextReward?.extraCardChance
        ? Math.min(0.95, nextReward.extraCardChance + (hasPurpleCore ? 0.05 : 0))
        : 0;
    const bossesWithoutRelic = Number(state.bosses_since_relic_event || 0);
    const relicPityText = bossesWithoutRelic >= RELIC_EVENT_PITY_BOSSES
        ? 'Baú garantido após derrotar o próximo chefe'
        : `35% Baú Escolhido + 20% Baú Surpresa · garantia de Baú Escolhido após chefe sem relíquia (${bossesWithoutRelic}/${RELIC_EVENT_PITY_BOSSES})`;
    const activeBuffForStatus = parseTowerJson(state.active_buff, {});
    const rewardText = !nextReward ? '' : floor === 40
        ? `${scaleRange(2500).toLocaleString('pt-BR')} PC garantidos + 10% de chance de ×2 a ×6 (até ${scaleRange(15000).toLocaleString('pt-BR')} PC)${nextExtraCardChance ? ` + ${Math.round(nextExtraCardChance * 100)}% de chance de carta extra${hasPurpleCore ? ' (com Núcleo Purple)' : ''}` : ''}`
        : floor === 50
            ? 'Pacote Super Purple (aberto automaticamente; pacote não é multiplicado)'
            : `${scaleRange(nextReward.minCoins).toLocaleString('pt-BR')}–${scaleRange(nextReward.maxCoins).toLocaleString('pt-BR')} PC${nextReward.packName ? ` + ${nextReward.packName}${nextReward.packType === 'normal' ? ` (+${scaleRange(15)} PC do pacote)` : ''}` : ''}${nextExtraCardChance ? ` + ${Math.round(nextExtraCardChance * 100)}% de chance de carta extra${hasPurpleCore ? ' (com Núcleo Purple)' : ''}` : ''}`;
    const description = completed
        ? `🏆 Você concluiu os 50 andares na **Ascensão ${ASCENSION_MAX}/${ASCENSION_MAX}**. Recompensas em PC: **×3**. A próxima run será liberada na próxima temporada.`
        : `🏰 **Andar atual:** ${floor}/${TOTAL_FLOORS}\n` +
          `⚔️ **Dificuldade:** ${getAscensionLabel(ascensionLevel)} · Recompensas em PC: **×${formatRewardMultiplier(ascensionMultiplier)}**\n` +
          `📈 **Progresso:** ${progressBar(Number(state.best_floor), TOTAL_FLOORS, 20)} ${state.best_floor}/${TOTAL_FLOORS}\n` +
          `🎯 **Próxima recompensa:** ${rewardText}`;
    const embed = new EmbedBuilder()
        .setColor(completed ? 0x16A34A : 0x8B5CF6)
        .setTitle('🏰 TORRE DREAMTEAM · SEU PROGRESSO')
        .setDescription(description)
        .addFields(
            { name: '❤️ Vidas', value: `${formatLives(Number(state.lives))}  ${formatLivesCount(state.lives)}`, inline: true },
            { name: '⏳ Próxima regeneração', value: `<t:${Math.floor(getNextLifeWindowAt().getTime() / 1000)}:R> ( +${getLifeRegenAmount(getLifeWindowKey(getNextLifeWindowAt()))} vida${getLifeRegenAmount(getLifeWindowKey(getNextLifeWindowAt())) > 1 ? 's' : ''}, até 5 )`, inline: true },
            { name: '🏅 Melhor andar desta ascensão', value: `**${state.best_floor}/${TOTAL_FLOORS}**`, inline: true },
            { name: '🌎 Melhor andar histórico', value: `**${state.all_time_best_floor}/${TOTAL_FLOORS}**`, inline: true },
            { name: '🛒 Próxima compra de vida', value: getLifePurchaseStatus(state), inline: false },
            { name: '🎲 Chance de vida extra', value: completed ? 'Torre concluída.' : `Andar comum ${floor} · ${getAscensionLabel(ascensionLevel)}: **${(getLifeDropChance(floor, ascensionLevel) * 100).toFixed(1).replace('.', ',')}%** (máx. 12%). Chefes: recompensa garantida conforme regra atual.`, inline: false },
            { name: '🧿 Relíquias', value: `${relicInventory.length} encontrada(s)\nEquipadas: ${(parseTowerJson(state.equipped_relics, []).map(code => TOWER_RELICS[code]?.name).filter(Boolean).join(', ') || 'Nenhuma')}`, inline: true },
            { name: '🎁 Próximo baú', value: relicPityText, inline: false },
            { name: '🧪 Buff ativo', value: activeBuffForStatus.code && !isBuffExpiredAtFloor(activeBuffForStatus, floor) ? `${activeBuffForStatus.name || activeBuffForStatus.code}\nEscala: +${formatBuffAmount(getBuffScalingBonus(Number(activeBuffForStatus.startFloor || floor)))} por atributo` : 'Nenhum — você escolhe um ao entrar no próximo chefe.', inline: true },
            { name: '⚔️ Ascensão atual', value: `**${getAscensionLabel(ascensionLevel)}**\nRecompensas em PC: **×${formatRewardMultiplier(ascensionMultiplier)}**`, inline: true }
        )
        .setFooter({ text: `Temporada ${state.season_key} · Regeneração às 00h, 12h e 18h de Brasília` })
        .setTimestamp();
    if (!completed && Number(state.lives) <= 0) {
        const notice = await buildNoLivesNotice(interaction.user.id, state);
        return interaction.editReply({ content: notice.content, embeds: [embed], components: notice.components });
    }
    return interaction.editReply({ embeds: [embed] });
}

async function handleRanking(interaction) {
    await interaction.deferReply({ ephemeral: false });
    await ensureTowerTables();
    const { seasonKey } = getSaoPauloDateParts();
    const rows = await query(`
        SELECT t.discord_id, t.best_floor, t.all_time_best_floor, t.completed_at, t.ascension_level,
               COALESCE(p.username, p.name, 'Jogador') AS display_name
        FROM tower_progress t
        LEFT JOIN players p ON p.discord_id = t.discord_id
        WHERE t.season_key = ? AND (t.best_floor > 0 OR t.ascension_level > 0)
        ORDER BY t.ascension_level DESC, t.best_floor DESC, t.completed_at ASC NULLS LAST, t.updated_at ASC
        LIMIT 10
    `, [seasonKey]);

    const description = rows.length
        ? rows.map((row, index) => {
            const medal = ['🥇', '🥈', '🥉'][index] || `**${index + 1}.**`;
            const level = clampAscensionLevel(row.ascension_level);
            const complete = level >= ASCENSION_MAX && Number(row.best_floor) >= 50 ? ' 🏆' : '';
            return `${medal} <@${row.discord_id}> — **${getAscensionLabel(level)} · Andar ${row.best_floor}/50**${complete}`;
        }).join('\n')
        : 'Ainda não há jogadores no ranking desta temporada. Seja o primeiro a subir!';

    const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('🏆 RANKING DA TORRE')
        .setDescription(description)
        .setFooter({ text: `Temporada ${seasonKey} · Ranking por ascensão e andar alcançado` })
        .setTimestamp();
    return interaction.editReply({ embeds: [embed] });
}

async function handleRewards(interaction) {
    const state = await ensureProgressRow(interaction.user.id);
    const { seasonKey } = getSaoPauloDateParts();
    const ascensionLevel = clampAscensionLevel(state.ascension_level);
    const ascensionMultiplier = getAscensionRewardMultiplier(ascensionLevel);
    const scaleRange = value => Math.floor(Number(value || 0) * ascensionMultiplier);
    const equippedRelics = parseTowerJson(state.equipped_relics, []);
    const hasPurpleCore = equippedRelics.includes('nucleo_purple');
    const relicState = parseTowerJson(state.relic_state, {});
    const lines = [];
    for (let floor = 1; floor <= TOTAL_FLOORS; floor++) {
        const range = getFloorRewardRange(floor);
        const effectiveExtraCardChance = getRelicExtraCardChance(floor, equippedRelics, relicState);
        const boss = isBossFloor(floor);
        const label = boss ? `👑 **${floor} — CHEFE**` : `**${floor}.**`;
        let coins;
        if (floor === 40) coins = `${scaleRange(2500).toLocaleString('pt-BR')} PC garantidos + 10% de chance de ×2 a ×6 (até ${scaleRange(15000).toLocaleString('pt-BR')} PC)`;
        else if (floor === 50) coins = 'Sem PC';
        else if (range.minCoins === range.maxCoins) coins = `${scaleRange(range.minCoins).toLocaleString('pt-BR')} PC`;
        else coins = `${scaleRange(range.minCoins).toLocaleString('pt-BR')}–${scaleRange(range.maxCoins).toLocaleString('pt-BR')} PC`;

        let pack = '';
        if (range.packType === 'normal') pack = ` + Pacote Normal (3 cartas + ${scaleRange(15)} PC de bônus)`;
        else if (range.packType) pack = ` + ${range.packName} (aberto automaticamente)`;
        let extraDrop = '';
        if (effectiveExtraCardChance) {
            const weights = Object.entries(range.extraCardProbabilities || {});
            const totalWeight = weights.reduce((sum, [, value]) => sum + Number(value || 0), 0) || 1;
            const rarityNames = { bagre: 'Bagre', medio: 'Médio', goat: 'GOAT', prime: 'Prime', purpleprime: 'Prime Purple' };
            const distribution = weights
                .filter(([, value]) => Number(value) > 0)
                .map(([key, value]) => `${rarityNames[key] || key}: ${(Number(value) / totalWeight * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`)
                .join(', ');
            extraDrop = ` + 🎴 ${Math.round(effectiveExtraCardChance * 100)}% carta extra${hasPurpleCore ? ' (Núcleo Purple)' : ''} (${distribution})`;
        }
        lines.push(`${label} ${coins}${pack}${extraDrop}`);
    }

    const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('🎁 RECOMPENSAS DA TORRE')
        .setDescription(`Recompensas em PC da sua run: **×${formatRewardMultiplier(ascensionMultiplier)} (${getAscensionLabel(ascensionLevel)})**. Os pacotes e a quantidade de cartas permanecem iguais; o multiplicador aumenta os PC. Os pacotes de chefes são abertos automaticamente após a vitória.`);
    // Mantém cada campo abaixo do limite de 1.024 caracteres do Discord.
    for (let i = 0; i < lines.length; i += 5) {
        const start = i + 1;
        const end = Math.min(TOTAL_FLOORS, i + 5);
        embed.addFields({
            name: `Andares ${start}–${end}`,
            value: lines.slice(i, i + 5).join('\n'),
            inline: false
        });
    }
    embed.addFields(
        { name: 'Regras — progressão', value: `• Primeira vitória por andar/Ascensão/temporada: 100% das recompensas. Repetições: 75% dos PC e das chances de drops (inclusive chefes), sem repetir conquistas únicas.\n• Ao concluir os 50 andares, a próxima ascensão é desbloqueada automaticamente: Base → ×1,5 → ×2 → ×2,5 → ×3.\n• A IA fica mais forte a cada ascensão; o máximo é ×3 PC.\n• Vitória avança sem consumir vida; derrota consome 1 vida.\n• Só existe 1 buff ativo por jogador. Ele tem 15% de chance de quebrar após cada vitória em andar comum e expira automaticamente ao chegar no próximo chefe.\n• Os buffs temporários escalam +0,5 em cada atributo por chefe já derrotado (primeiro chefe usa o valor-base). As relíquias permanentes mantêm seus efeitos fixos.`, inline: false },
        { name: 'Regras — recompensas e vidas', value: `• Cada chefe derrotado fortalece a IA em +2 pontos percentuais para o próximo bloco.\n• Baú Escolhido aparece em 35% e Baú Surpresa em 20% dos eventos pós-chefe; se o jogador passar um chefe sem receber relíquia, o próximo garante um Baú Escolhido.\n• Regeneração (Brasília): +2 vidas às 00h, +1 vida às 12h e +2 vidas às 18h, acumulando até o máximo de 5; vidas excedentes não ficam guardadas.\n• Compras de vida extra: as janelas de 00h e 12h liberam até 2 compras (1ª por 1.000 PC e 2ª por 1.800 PC); a janela de 18h libera só 1 compra (1.000 PC). Oportunidades não acumulam.\n• Derrotar um chefe dá +1 vida. Em andares comuns, a chance começa em 5% e aumenta +0,5 p.p. por Ascensão e +0,1 p.p. por andar (máximo 12%).\n• Pacotes são abertos automaticamente, sem consumir o cooldown do \`/pacote\`; quantidade de pacotes e cartas não é multiplicada pela ascensão.\n• Cartas extras têm chance e raridade próprias por faixa. A Torre não possui conquistas próprias nem altera estatísticas oficiais.`, inline: false },
        { name: 'Temporada', value: `${seasonKey} · 50 andares por ascensão · +2 às 00h, +1 às 12h e +2 às 18h (máx. 5)`, inline: false }
    );
    return interaction.reply({ embeds: [embed], ephemeral: true });
}


function orbShopPayload(ownerId, fragments, notice='') {
  const orbs=Object.values(ORB_SYSTEM.ORBS);
  const available=Number(fragments)||0;
  const embed=new EmbedBuilder()
    .setTitle('🧪 Loja de Orbs da Torre')
    .setColor(0x9333EA)
    .setDescription(`🧩 **Seus fragmentos: ${available}**\n\nCada Orb é consumível e cada tipo só pode ser utilizado uma vez por carta.${notice ? `\n\n${notice}` : ''}`)
    .addFields(orbs.map(orb=>({
      name:`${orb.name} — ${orb.fragments} 🧩`,
      value:`**Usa em:** ${orb.useOn}\n${orb.effect}`,
      inline:false
    })));
  const selector=new StringSelectMenuBuilder()
    .setCustomId(`tower_orb_select|${ownerId}`)
    .setPlaceholder('Escolha a Orb que quer comprar')
    .addOptions(orbs.map(orb=>({
      label:ORB_SYSTEM.orbChoiceName(orb),
      value:orb.code,
      description:`${orb.fragments} fragmentos · ${orb.useOn}`.slice(0,100)
    })));
  return {embeds:[embed],components:[new ActionRowBuilder().addComponents(selector)],content:''};
}

async function handleOrbFragmentShop(interaction){
  await interaction.deferReply({ephemeral:true});
  try{
    const state=await ensureProgressRow(interaction.user.id);
    return interaction.editReply(orbShopPayload(interaction.user.id, state.relic_fragments));
  }catch(e){console.error('[torre lojaorbs]',e);return interaction.editReply(`❌ ${e.message}`);}
}

async function handleOrbShopSelect(interaction){
  const ownerId=interaction.customId.split('|')[1];
  if(ownerId!==interaction.user.id) return interaction.reply({content:'❌ Essa loja é de outro jogador.',ephemeral:true});
  const code=interaction.values?.[0];
  const orb=ORB_SYSTEM.ORBS[code];
  if(!orb) return interaction.reply({content:'❌ Orbe inválida.',ephemeral:true});
  await interaction.deferUpdate();
  try{
    const state=await ensureProgressRow(ownerId);
    const fragments=Number(state.relic_fragments)||0;
    if(fragments<orb.fragments) return interaction.editReply(orbShopPayload(ownerId, fragments, `❌ Faltam **${orb.fragments-fragments} fragmentos** para comprar ${orb.name}.`));
    const token=crypto.randomUUID();
    const buttons=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`tower_orb_buy|${ownerId}|${code}|${token}`).setLabel(`Comprar por ${orb.fragments} fragmentos`).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`tower_orb_cancel|${ownerId}`).setLabel('Voltar à loja').setStyle(ButtonStyle.Secondary)
    );
    return interaction.editReply({
      embeds:[new EmbedBuilder().setTitle('🧪 Confirmar compra').setColor(0x9333EA)
        .setDescription(`${orb.name}\n\n**Usa em:** ${orb.useOn}\n${orb.effect}\n\n🧩 Seus fragmentos: **${fragments}**\n💰 Preço: **${orb.fragments} fragmentos**\n\nAo confirmar, a Orb será adicionada ao seu inventário.`)],
      components:[buttons],content:''
    });
  }catch(e){console.error('[torre orb shop select]',e);return interaction.editReply({content:`❌ ${e.message}`,embeds:[],components:[]});}
}

async function handleOrbShopButton(interaction){
  const [act, ownerId, code, token]=interaction.customId.split('|');
  if(ownerId!==interaction.user.id) return interaction.reply({content:'❌ Essa compra é de outro jogador.',ephemeral:true});
  await interaction.deferUpdate();
  try{
    if(act==='tower_orb_cancel'){
      const state=await ensureProgressRow(ownerId);
      return interaction.editReply(orbShopPayload(ownerId,state.relic_fragments));
    }
    const orb=ORB_SYSTEM.ORBS[code];
    if(!orb || !/^[0-9a-f-]{36}$/i.test(token||'')) throw Error('Compra inválida. Abra /torre lojaorbs novamente.');
    await ensureProgressRow(ownerId);
    const conn=await pool.getConnection();
    let balance;
    try{
      await conn.beginTransaction();
      const [rows]=await conn.query('SELECT relic_fragments, season_key, ascension_level, current_floor FROM tower_progress WHERE discord_id=? FOR UPDATE',[ownerId]);
      const fragments=Number(rows?.[0]?.relic_fragments)||0;
      if(fragments<orb.fragments) throw Error(`Fragmentos insuficientes: ${fragments}/${orb.fragments}.`);
      // Token persistente: dois cliques (ou dois workers) não compram a mesma oferta duas vezes.
      const [registered]=await conn.query('INSERT INTO tower_orb_purchases(purchase_token,discord_id,orb_code) VALUES(?,?,?) ON CONFLICT (purchase_token) DO NOTHING RETURNING purchase_token',[token,ownerId,code]);
      if(!registered?.affectedRows) throw Error('Esta compra já foi processada. Abra /torre lojaorbs para consultar seu saldo.');
      await conn.query('UPDATE tower_progress SET relic_fragments=relic_fragments-?,updated_at=NOW() WHERE discord_id=?',[orb.fragments,ownerId]);
      await ORB_SYSTEM.grantOrb(conn,ownerId,code);
      await auditTowerFragments(conn, {discordId:ownerId, source:'loja_orbs', delta:-orb.fragments, seasonKey:rows?.[0]?.season_key, ascensionLevel:rows?.[0]?.ascension_level, floor:rows?.[0]?.current_floor, details:{orb:code, purchaseToken:token}});
      await conn.commit();
      balance=fragments-orb.fragments;
    }catch(e){await conn.rollback().catch(()=>{});throw e;}finally{conn.release();}
    return interaction.editReply(orbShopPayload(ownerId,balance,`✅ **${orb.name} comprada!** Ela já está no seu inventário. Use \`/orb inventario\` para conferir.`));
  }catch(e){console.error('[torre orb shop confirm]',e);return interaction.editReply({content:`❌ ${e.message}`,embeds:[],components:[]});}
}
async function handleResetRequest(interaction){
 await interaction.deferReply({ephemeral:true});
 try{
   const state=await ensureProgressRow(interaction.user.id);
   const destination=interaction.options.getInteger('ascensao');
   const current=Number(state.ascension_level)||0;
   if(destination>current||destination<0) return interaction.editReply(`❌ Você está na Ascensão ${current}. Selecione uma entre 0 e ${current}.`);
   if(state.match_active) return interaction.editReply('❌ Termine a partida da Torre antes de desistir.');
   const {ActionRowBuilder,ButtonBuilder,ButtonStyle}=require('discord.js');
   const row=new ActionRowBuilder().addComponents(
     new ButtonBuilder().setCustomId(`tower_reset|${interaction.user.id}|${destination}|${current}|${Number(state.current_floor)}|${state.season_key}`).setLabel('Confirmar desistência').setStyle(ButtonStyle.Danger),
     new ButtonBuilder().setCustomId(`tower_reset_cancel|${interaction.user.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
   );
   return interaction.editReply({content:`⚠️ **Desistir da Torre**: Ascensão ${current}, andar ${state.current_floor} → Ascensão ${destination}, andar 1.\nVidas NÃO são restauradas. Você precisará concluir as Ascensões em sequência para subir novamente. Buffs e eventos temporários serão apagados, mas cartas, PC, relíquias, fragmentos e Orbs permanecem. Andares já premiados renderão apenas 75% dos PC e das chances de drops.`,components:[row]});
 }catch(e){return interaction.editReply(`❌ ${e.message}`);}
}
async function handleResetButton(interaction){
 if(interaction.customId.startsWith('tower_reset_cancel|')){
  if(interaction.customId.split('|')[1]!==interaction.user.id)return interaction.reply({content:'❌ Outro jogador.',ephemeral:true});
  return interaction.update({content:'✅ Desistência cancelada.',components:[]});
 }
 const [,userId,targetText,ascText,floorText,seasonKey]=interaction.customId.split('|');
 if(userId!==interaction.user.id)return interaction.reply({content:'❌ Confirmação de outro jogador.',ephemeral:true});
 await interaction.deferUpdate();
 const conn=await pool.getConnection();
 try{
  await conn.beginTransaction();
  const [rows]=await conn.query('SELECT * FROM tower_progress WHERE discord_id=? FOR UPDATE',[userId]);
  const state=rows?.[0]; const target=Number(targetText);
  if(!state||state.match_active||state.season_key!==seasonKey||Number(state.ascension_level)!==Number(ascText)||Number(state.current_floor)!==Number(floorText)||target<0||target>Number(state.ascension_level))throw Error('Estado da Torre mudou. Use /torre desistir novamente.');
  // Preserva o recorde histórico, relíquias equipadas, vidas e saldos.
  await conn.query(`UPDATE tower_progress SET current_floor=1,ascension_level=?,best_floor=0,completed_at=NULL,
   active_buff='{}'::jsonb,active_buff_until_floor=0,buff_history='[]'::jsonb,pending_buff_options='[]'::jsonb,
   pending_buff_floor=NULL,pending_event=NULL,active_contract=NULL,second_chance_used=FALSE,bosses_since_relic_event=0,
   relic_state='{}'::jsonb,match_active=FALSE,match_token=NULL,match_started_at=NULL,updated_at=NOW() WHERE discord_id=?`,[target,userId]);
  await conn.commit();
  return interaction.editReply({content:`🏰 Torre reiniciada na **Ascensão ${target}, andar 1**. Vidas e inventário preservados. Para subir de novo, conclua as Ascensões na ordem.`,components:[]});
 }catch(e){await conn.rollback().catch(()=>{});return interaction.editReply({content:`❌ ${e.message}`,components:[]});}finally{conn.release();}
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('torre')
        .setDescription('🏰 Suba os 50 andares da Torre DreamTeam.')
        .addSubcommand(option => option.setName('entrar').setDescription('Enfrentar o próximo adversário da Torre.'))
        .addSubcommand(option => option.setName('status').setDescription('Ver seu andar atual e as vidas disponíveis.'))
        .addSubcommand(option => option.setName('ranking').setDescription('Ver os melhores jogadores da temporada.'))
        .addSubcommand(option => option.setName('recompensas').setDescription('Consultar as recompensas dos 50 andares.'))
        .addSubcommand(option => option.setName('comprarvida').setDescription('Comprar 1 vida extra (00h/12h: até 2 por janela; 18h: 1 compra). 1ª 1.000 PC, 2ª 1.800 PC.'))
        .addSubcommand(option => option.setName('reliquias').setDescription('Ver e equipar relíquias da Torre.'))
        .addSubcommand(option => option.setName('fabricar').setDescription('Fabricar relíquias com PC e fragmentos.'))
        .addSubcommand(option => option.setName('fragmentos').setDescription('Consultar fragmentos de relíquia.'))
        .addSubcommand(option => option.setName('reativar').setDescription('Reativar relíquias desgastadas pagando PC.'))
        .addSubcommand(option => option.setName('lojaorbs').setDescription('Abrir o mercado de Orbs e comprar com fragmentos.'))
        .addSubcommand(option => option.setName('desistir').setDescription('Resetar no andar 1 de uma Ascensão igual ou inferior à atual.')
            .addIntegerOption(o=>o.setName('ascensao').setDescription('Ascensão de destino, entre zero e a atual').setMinValue(0).setMaxValue(4).setRequired(true))),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();
        if (subcommand === 'entrar') return handleEnter(interaction);
        if (subcommand === 'status') return handleStatus(interaction);
        if (subcommand === 'ranking') return handleRanking(interaction);
        if (subcommand === 'recompensas') return handleRewards(interaction);
        if (subcommand === 'comprarvida') return handleBuyLife(interaction);
        if (subcommand === 'reliquias') return handleRelics(interaction);
        if (subcommand === 'fabricar') return handleCraftMenu(interaction);
        if (subcommand === 'fragmentos') return handleFragments(interaction);
        if (subcommand === 'reativar') return handleReactivateRelics(interaction);
        if (subcommand === 'lojaorbs') return handleOrbFragmentShop(interaction);
        if (subcommand === 'desistir') return handleResetRequest(interaction);
        return interaction.reply({ content: 'Subcomando da Torre desconhecido.', ephemeral: true });
    },

    __test: {
        calculateFloorReward,
        getFloorRewardRange,
        getSupremeRelicDropChance,
        COMMON_FLOOR_BASE_REWARD_MULTIPLIER,
        TOWER_GROSS_PC_MULTIPLIER,
        getNormalFloorBaseRange,
        getFloorCardDropRule,
        generateTowerExtraCard,
        FLOOR_CARD_DROPS,
        isBossFloor,
        buildTowerBotTeam,
        getDifficultyMultiplier,
        getBossProgressionBonus,
        getMaxDifficultyMultiplier,
        getBuffUntilFloor,
        getBuffScalingBonus,
        getBuffDisplayDescription,
        BUFF_SCALING_PER_BOSS,
        isBuffExpiredAtFloor,
        getRelicPityAfterBoss,
        shouldSaveLifeWithSecondChance,
        clampAscensionLevel,
        getAscensionRewardMultiplier,
        getAscensionLabel,
        ASCENSION_MAX,
        ASCENSION_REWARD_MULTIPLIERS,
        ASCENSION_DIFFICULTY_STEP,
        ASCENSION_PRESSURE_STEP,
        BUFF_BREAK_CHANCE,
        TOWER_EVENT_WEIGHTS,
        RELIC_EVENT_PITY_BOSSES,
        makeRandomTowerEvent,
        createChosenRelicOptions,
        getRelicChoiceDetails,
        buildRelicChoiceFieldData,
        buildRelicAcquisitionMessage,
        DUPLICATE_RELIC_FRAGMENT_RATES,
        getDuplicateRelicFragmentReward,
        buildTowerEventEmbed,
        isTimedTowerChest, getChestExpiration, isChestExpired, chooseAutomaticChestOption,
        pickWeightedRarity,
        advanceMerchantBuffs,
        rerollChosenRelicOptionsKeepingRarities,
        advanceRelicDurability,
        resetRelicDurability,
        consumeMochilaCharge,
        getAscendantChallengeReward,
        generateAscendantChallengeBonusCard,
        shouldDoubleInvestmentReward,
        applyInvestmentDoubleReward,
        attemptKitMedicalHeal,
        getKitMedicalWindowKey,
        rollTreasureHunterEvent,
        buildDefeatRewardDisplay,
        calculateKitMedicalBaseReward,
        TREASURE_HUNTER_EVENT_CHANCE,
        isAscendantChallengeFailure,
        ASCENDANT_CHALLENGE_STAKES,
        ASCENDANT_CHALLENGE_REWARDS,
        RELIC_WEAR_MIN_ATTEMPTS,
        RELIC_WEAR_MAX_ATTEMPTS,
        shouldBuffBreak,
        getRelicExtraCardChance,
        upgradeRarityBand,
        normalizeTowerRarityKey,
        applyRupturaRarityUpgrades,
        getTitanBossPcBonus,
        getTitanNormalDropBonus,
        validateRelicLoadout,
        normalizeRelicLoadout,
        applyOperationalRelicSlots,
        DAILY_LIVES,
        MAX_LIVES,
        LIFE_DROP_CHANCE,
        getLifeDropChance,
        getLifeWindowKey,
        getNextLifeWindowAt,
        applyPendingLifeRegenerations,
        nextLifeWindowKey,
        rollLifeBonus,
        finalizeTowerMatch,
        buildRewardPlan,
        applyAscensionRewardMultiplier,
        applyTitanPcBonus,
        comprarVidaTorre,
        buildNoLivesNotice,
        getNextSaoPauloMidnight,
        getLifePurchaseResetMessage,
        getLifePurchaseStatus,
        applyTowerRoguelikeEffects,
        cloneTowerReferenceCards,
        TOWER_BUFFS,
        TOWER_RELICS,
        RELIC_CRAFT_COSTS,
        MERCHANT_OFFERS,
        TOWER_CONTRACTS,
        getRelicRepairCost,
        renderRelicRepairMenu,
        listBrokenEquippedRelics,
        performRelicRepair,
        buildContractMenuPayload,
        TOTAL_FLOORS,
        rollNormalRelicReward,
        handleResetButton
    },
    handleResetButton,
    handleBuffSelection,
    handleRelicSelection,
    handleCraftSelection,
    handleRelicPositionSelection,
    handleEventSelection,
    handleContractSelection,
    handleAscendantChallengeButton,
    handleOrbShopSelect,
    handleOrbShopButton,
    handleRelicRepairSelect,
    handleRelicRepairButton
};
