// 🎭 Estilos de jogo — cada estilo adiciona eventos táticos ao motor principal.
// As chances são avaliadas por oportunidade/posse elegível (não por frame/segundo).
// Eventos encadeados nunca geram novos eventos encadeados, evitando loops.
// O texto público explica a identidade; os números ficam no motor.

const ESTILOS = {
    park_the_bus: {
        id: 'park_the_bus', emoji: '🚌', nome: 'Park the Bus', categoria: 'Defensivo',
        inspiracao: 'Inspirado na retranca de Mourinho.',
        descricao: 'Protege a meta, reduz a construção adversária e procura contra-ataques fulminantes quando recupera a bola.',
        mods: {
            defense: 3, attack: -2, create: -0.02, oppCreate: -0.03,
            counterChance: 0.06, counterBoost: 0.10
        }
    },
    dinizismo: {
        id: 'dinizismo', emoji: '🇧🇷', nome: 'Dinizismo', categoria: 'Associação',
        inspiracao: 'Inspirado no futebol de Fernando Diniz.',
        descricao: 'Prioriza aproximação, tabelas rápidas e jogadas combinadas para encontrar espaços na defesa.',
        mods: {
            attack: 1, assist: 0.06, comboChance: 0.15, comboBoost: 0.10,
            quickTableChance: 0.07, quickTableBoost: 0.05
        }
    },
    tiki_taka: {
        id: 'tiki_taka', emoji: '🔵', nome: 'Tiki-Taka', categoria: 'Posse de bola',
        inspiracao: 'Inspirado no Barcelona de Guardiola.',
        descricao: 'Controla o ritmo, prolonga a posse quando empata e tenta recuperar a bola quando está atrás.',
        mods: {
            assist: 0.08, create: 0.02, secondChance: 0.08, secondChanceBoost: 0.05,
            onTarget: -0.03, losingStealChance: 0.02, losingStealBoost: 0.05,
            drawControlChance: 0.02, drawControlBoost: 0.08
        }
    },
    gegenpressing: {
        id: 'gegenpressing', emoji: '🔴', nome: 'Gegenpressing', categoria: 'Pressão intensa',
        inspiracao: 'Inspirado no Liverpool de Klopp.',
        descricao: 'Sufoca o adversário, tenta recuperar a bola imediatamente e assume riscos quando erra o bote.',
        mods: {
            oppAttempts: 0.94, counterChance: 0.10, coordinatedPressChance: 0.025,
            counterBoost: 0.10, coordinatedPressBoost: 0.05,
            foulChance: 0.08, foulBoost: 0.08
        }
    },
    catenaccio: {
        id: 'catenaccio', emoji: '🇮🇹', nome: 'Catenaccio', categoria: 'Defesa estratégica',
        inspiracao: 'Inspirado na tradição defensiva italiana.',
        descricao: 'Compacta a defesa para neutralizar assistências e procura roubadas limpas para sair jogando.',
        mods: {
            defense: 1, save: 0.01, oppCreate: -0.01, create: -0.02,
            compactChance: 0.05, stealChance: 0.015, stealBoost: 0.08
        }
    },
    jogo_vertical: {
        id: 'jogo_vertical', emoji: '⚡', nome: 'Jogo Vertical', categoria: 'Ataque direto',
        inspiracao: 'Inspirado no futebol de transições rápidas.',
        descricao: 'Acelera as transições, procura o PV diretamente e troca assistências elaboradas por objetividade.',
        mods: {
            attempts: 1.03, counterChance: 0.05, counterBoost: 0.10,
            assist: -0.06, verticalPassChance: 0.025, verticalPassBoost: 0.05
        }
    },
    futebol_total: {
        id: 'futebol_total', emoji: '🔄', nome: 'Futebol Total', categoria: 'Versátil',
        inspiracao: 'Inspirado na seleção holandesa de 1974 e no Ajax de Cruyff.',
        descricao: 'Movimentação coletiva, roubadas durante a construção rival e evolução de todos os jogadores a partir da metade da partida.',
        mods: {
            attack: 1, defense: 1, assist: 0.03, comboChance: 0.10,
            comboBoost: 0.06, stealChance: 0.025, midMatchStats: 0.0075
        }
    }
};

const ESTILO_IDS = Object.keys(ESTILOS);

function getEstilo(id) {
    return id && ESTILOS[id] ? ESTILOS[id] : null;
}

function listarEstilos() {
    return ESTILO_IDS.map(id => ESTILOS[id]);
}

function formatarEstilo(id) {
    const e = getEstilo(id);
    return e ? `${e.emoji} ${e.nome}` : '❌ Sem estilo';
}

function getStyleMods(id) {
    const e = getEstilo(id);
    return e ? e.mods : {};
}

// Metadado não enumerável: não interfere em Object.values(cards).
function applyStyleToCards(cards, estiloId) {
    const id = getEstilo(estiloId) ? estiloId : null;
    if (cards && typeof cards === 'object') {
        Object.defineProperty(cards, 'estilo', { value: id, enumerable: false, configurable: true, writable: true });
    }
    return id;
}

async function getTeamEstiloId(teamId) {
    try {
        const { query } = require('../database/connection');
        const rows = await query('SELECT estilo_jogo FROM teams WHERE id = ?', [teamId]);
        const id = rows && rows[0] ? rows[0].estilo_jogo : null;
        return getEstilo(id) ? id : null;
    } catch (e) {
        console.warn('[estilosJogo] Erro ao ler estilo:', e && e.message ? e.message : e);
        return null;
    }
}

async function setTeamEstiloId(teamId, estiloId) {
    const { query } = require('../database/connection');
    const id = getEstilo(estiloId) ? estiloId : null;
    await query('UPDATE teams SET estilo_jogo = ? WHERE id = ?', [id, teamId]);
    return id;
}

module.exports = { ESTILOS, ESTILO_IDS, getEstilo, listarEstilos, formatarEstilo, getStyleMods, applyStyleToCards, getTeamEstiloId, setTeamEstiloId };
