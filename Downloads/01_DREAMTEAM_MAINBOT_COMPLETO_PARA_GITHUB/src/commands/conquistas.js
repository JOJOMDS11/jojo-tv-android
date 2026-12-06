const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getPlayerByDiscordId, addPurpleCoins } = require('../database/models/player');
const { getUserCards } = require('../database/models/card');
const { query } = require('../database/connection');


// Consultas das verificações de conquista: cache curto para não repetir o mesmo SELECT
// dezenas de vezes na mesma checagem (ex.: 6 conquistas de "cartas obtidas" = 1 consulta só).
const verificarCache = new Map();
function queryVerificar(sql, params = []) {
    const key = sql + '|' + JSON.stringify(params);
    const hit = verificarCache.get(key);
    if (hit && Date.now() - hit.at < 2000) return hit.promise;
    const promise = query(sql, params);
    const entry = { at: Date.now(), promise };
    verificarCache.set(key, entry);
    promise.catch(() => { if (verificarCache.get(key) === entry) verificarCache.delete(key); });
    const timer = setTimeout(() => { if (verificarCache.get(key) === entry) verificarCache.delete(key); }, 2000);
    if (timer.unref) timer.unref();
    return promise;
}

const cardsCache = new Map();

function getCardsCached(userId) {
    const hit = cardsCache.get(userId);
    if (hit && Date.now() - hit.at < 3000) return hit.promise;
    const promise = getUserCards(userId);
    const entry = { at: Date.now(), promise };
    cardsCache.set(userId, entry);
    promise.catch(() => {
        if (cardsCache.get(userId) === entry) cardsCache.delete(userId);
    });
    const timer = setTimeout(() => {
        if (cardsCache.get(userId) === entry) cardsCache.delete(userId);
    }, 3000);
    if (timer.unref) timer.unref();
    return promise;
}

// Repetição de conquistas: depois que o jogador resgata todas as conquistas,
// começa um novo ciclo. O baseline guarda o total que ele já possuía para que
// vitórias/gols/cartas/moedas antigas não completem o ciclo seguinte sozinhas.
let conquistaCycleTableReady = null;
const conquistaContextCache = new Map();

async function ensureConquistaCycleTable() {
    if (!conquistaCycleTableReady) {
        conquistaCycleTableReady = query(`
            CREATE TABLE IF NOT EXISTS player_conquista_cycles (
                discord_id VARCHAR(32) PRIMARY KEY,
                cycle_number INTEGER NOT NULL DEFAULT 1,
                baseline JSONB NOT NULL DEFAULT '{}'::jsonb,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `).catch(error => {
            conquistaCycleTableReady = null;
            throw error;
        });
    }
    await conquistaCycleTableReady;
}

function parseBaseline(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

async function captureConquistaMetrics(userId, freshCards = false) {
    const playerRows = await query(`
        SELECT vitorias, gols, clean_sheets, trocas, cartas_obtidas, purple_coins_earned
        FROM players WHERE discord_id = ?
    `, [userId]);
    const player = playerRows[0] || {};
    const cards = freshCards ? await getUserCards(userId) : await getCardsCached(userId);
    return {
        goat_cards: cards.filter(card => card.rarity === 'GOAT').length,
        prime_cards: cards.filter(card => card.rarity === 'Prime').length,
        prime_purple_cards: cards.filter(card => card.rarity === 'Prime Purple').length,
        vitorias: Number(player.vitorias) || 0,
        gols: Number(player.gols) || 0,
        clean_sheets: Number(player.clean_sheets) || 0,
        trocas: Number(player.trocas) || 0,
        cartas_obtidas: Number(player.cartas_obtidas) || 0,
        purple_coins_earned: Number(player.purple_coins_earned) || 0
    };
}

async function getConquistaContext(userId) {
    const cacheKey = String(userId);
    const hit = conquistaContextCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 1000) return hit.promise;

    const promise = (async () => {
        await ensureConquistaCycleTable();
        await query(`
            INSERT INTO player_conquista_cycles (discord_id, cycle_number, baseline)
            VALUES (?, 1, '{}'::jsonb)
            ON CONFLICT (discord_id) DO NOTHING
            RETURNING discord_id
        `, [userId]);
        const [cycleRows, current] = await Promise.all([
            query('SELECT cycle_number, baseline FROM player_conquista_cycles WHERE discord_id = ?', [userId]),
            captureConquistaMetrics(userId)
        ]);
        const cycle = cycleRows[0] || { cycle_number: 1, baseline: {} };
        const baseline = parseBaseline(cycle.baseline);
        return { cycleNumber: Number(cycle.cycle_number) || 1, current, baseline };
    })();

    conquistaContextCache.set(cacheKey, { at: Date.now(), promise });
    promise.catch(() => {
        if (conquistaContextCache.get(cacheKey)?.promise === promise) conquistaContextCache.delete(cacheKey);
    });
    return promise;
}

async function getConquistaMetric(userId, metric) {
    const context = await getConquistaContext(userId);
    const current = Number(context.current[metric]) || 0;
    const baseline = Number(context.baseline[metric]) || 0;
    return Math.max(0, current - baseline);
}

async function maybeAdvanceConquistaCycle(userId) {
    await ensureConquistaCycleTable();
    const totalConquistas = Object.keys(CONQUISTAS).length;
    const rows = await query(`
        SELECT COUNT(*) AS total
        FROM player_conquistas
        WHERE discord_id = ? AND COALESCE(resgatada, FALSE) = TRUE
    `, [userId]);
    if (Number(rows[0]?.total || 0) < totalConquistas) return false;

    // Captura o estado após creditar a última recompensa do ciclo.
    cardsCache.delete(userId);
    conquistaContextCache.delete(String(userId));
    const baseline = await captureConquistaMetrics(userId, true);
    const { pool } = require('../database/connection');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [claimRows] = await conn.query(`
            SELECT conquista_id
            FROM player_conquistas
            WHERE discord_id = ? AND COALESCE(resgatada, FALSE) = TRUE
            FOR UPDATE
        `, [userId]);
        if (!claimRows || claimRows.length < totalConquistas) {
            await conn.rollback();
            return false;
        }
        await conn.query(`
            INSERT INTO player_conquista_cycles (discord_id, cycle_number, baseline, updated_at)
            VALUES (?, 2, ?::jsonb, NOW())
            ON CONFLICT (discord_id) DO UPDATE SET
                cycle_number = player_conquista_cycles.cycle_number + 1,
                baseline = EXCLUDED.baseline,
                updated_at = NOW()
            RETURNING discord_id
        `, [userId, JSON.stringify(baseline)]);
        await conn.query('DELETE FROM player_conquistas WHERE discord_id = ?', [userId]);
        await conn.commit();
        conquistaContextCache.delete(String(userId));
        cardsCache.delete(userId);
        console.log(`🔁 [conquistas] ${userId} concluiu todas as ${totalConquistas} conquistas. Novo ciclo iniciado.`);
        return true;
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

// Definição das conquistas da temporada
const CONQUISTAS = {
    // === COLECIONADORES DE RARIDADES ===
    goat_collector_20: {
        id: 'goat_collector_20',
        nome: '🐐 Colecionador GOAT I',
        descricao: 'Tenha 20 cartas GOAT',
        objetivo: 20,
        recompensa: 500,
        verificar: async (userId) => { return getConquistaMetric(userId, 'goat_cards'); }
    },
    goat_collector_50: {
        id: 'goat_collector_50',
        nome: '🐐 Colecionador GOAT II',
        descricao: 'Tenha 50 cartas GOAT',
        objetivo: 50,
        recompensa: 575, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'goat_cards'); }
    },
    goat_collector_100: {
        id: 'goat_collector_100',
        nome: '🐐 Colecionador GOAT III',
        descricao: 'Tenha 100 cartas GOAT',
        objetivo: 100,
        recompensa: 661, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'goat_cards'); }
    },
    prime_collector_20: {
        id: 'prime_collector_20',
        nome: '💎 Colecionador Prime I',
        descricao: 'Tenha 20 cartas Prime',
        objetivo: 20,
        recompensa: 1000,
        verificar: async (userId) => { return getConquistaMetric(userId, 'prime_cards'); }
    },
    prime_collector_50: {
        id: 'prime_collector_50',
        nome: '💎 Colecionador Prime II',
        descricao: 'Tenha 50 cartas Prime',
        objetivo: 50,
        recompensa: 1150, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'prime_cards'); }
    },
    prime_purple_collector_5: {
        id: 'prime_purple_collector_5',
        nome: '🌟 Colecionador Prime Purple I',
        descricao: 'Tenha 5 cartas Prime Purple',
        objetivo: 5,
        recompensa: 2500,
        verificar: async (userId) => { return getConquistaMetric(userId, 'prime_purple_cards'); }
    },
    prime_purple_collector_10: {
        id: 'prime_purple_collector_10',
        nome: '🌟 Colecionador Prime Purple II',
        descricao: 'Tenha 10 cartas Prime Purple',
        objetivo: 10,
        recompensa: 2875, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'prime_purple_cards'); }
    },

    // === VITÓRIAS ===
    vitorias_5: {
        id: 'vitorias_5',
        nome: '🏆 Vencedor I',
        descricao: 'Ganhe 5 partidas',
        objetivo: 5,
        recompensa: 300,
        verificar: async (userId) => { return getConquistaMetric(userId, 'vitorias'); }
    },
    vitorias_15: {
        id: 'vitorias_15',
        nome: '🏆 Vencedor II',
        descricao: 'Ganhe 15 partidas',
        objetivo: 15,
        recompensa: 345, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'vitorias'); }
    },
    vitorias_25: {
        id: 'vitorias_25',
        nome: '🏆 Vencedor III',
        descricao: 'Ganhe 25 partidas',
        objetivo: 25,
        recompensa: 397, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'vitorias'); }
    },
    vitorias_50: {
        id: 'vitorias_50',
        nome: '🏆 Vencedor IV',
        descricao: 'Ganhe 50 partidas',
        objetivo: 50,
        recompensa: 456, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'vitorias'); }
    },
    vitorias_100: {
        id: 'vitorias_100',
        nome: '🏆 Vencedor Supremo',
        descricao: 'Ganhe 100 partidas',
        objetivo: 100,
        recompensa: 524, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'vitorias'); }
    },

    // === GOLS ===
    gols_100: {
        id: 'gols_100',
        nome: '⚽ Artilheiro I',
        descricao: 'Marque 100 gols',
        objetivo: 100,
        recompensa: 400,
        verificar: async (userId) => { return getConquistaMetric(userId, 'gols'); }
    },
    gols_200: {
        id: 'gols_200',
        nome: '⚽ Artilheiro II',
        descricao: 'Marque 200 gols',
        objetivo: 200,
        recompensa: 460, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'gols'); }
    },
    gols_350: {
        id: 'gols_350',
        nome: '⚽ Artilheiro III',
        descricao: 'Marque 350 gols',
        objetivo: 350,
        recompensa: 529, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'gols'); }
    },
    gols_500: {
        id: 'gols_500',
        nome: '⚽ Artilheiro Supremo',
        descricao: 'Marque 500 gols',
        objetivo: 500,
        recompensa: 608, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'gols'); }
    },

    // === CLEAN SHEETS ===
    cs_10: {
        id: 'cs_10',
        nome: '🧤 Muralha I',
        descricao: 'Consiga 10 jogos sem sofrer gols',
        objetivo: 10,
        recompensa: 350,
        verificar: async (userId) => { return getConquistaMetric(userId, 'clean_sheets'); }
    },
    cs_25: {
        id: 'cs_25',
        nome: '🧤 Muralha II',
        descricao: 'Consiga 25 jogos sem sofrer gols',
        objetivo: 25,
        recompensa: 403, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'clean_sheets'); }
    },
    cs_50: {
        id: 'cs_50',
        nome: '🧤 Muralha III',
        descricao: 'Consiga 50 jogos sem sofrer gols',
        objetivo: 50,
        recompensa: 463, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'clean_sheets'); }
    },
    cs_100: {
        id: 'cs_100',
        nome: '🧤 Muralha Suprema',
        descricao: 'Consiga 100 jogos sem sofrer gols',
        objetivo: 100,
        recompensa: 532, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'clean_sheets'); }
    },

    // === TROCAS DE JOGADORES ===
    trocas_1: {
        id: 'trocas_1',
        nome: '🔄 Trader I',
        descricao: 'Realize 1 troca de jogador',
        objetivo: 1,
        recompensa: 200,
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },
    trocas_3: {
        id: 'trocas_3',
        nome: '🔄 Trader II',
        descricao: 'Realize 3 trocas de jogador',
        objetivo: 3,
        recompensa: 230, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },
    trocas_6: {
        id: 'trocas_6',
        nome: '🔄 Trader III',
        descricao: 'Realize 6 trocas de jogador',
        objetivo: 6,
        recompensa: 265, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },
    trocas_12: {
        id: 'trocas_12',
        nome: '🔄 Trader IV',
        descricao: 'Realize 12 trocas de jogador',
        objetivo: 12,
        recompensa: 305, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },
    trocas_15: {
        id: 'trocas_15',
        nome: '🔄 Trader V',
        descricao: 'Realize 15 trocas de jogador',
        objetivo: 15,
        recompensa: 351, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },
    trocas_20: {
        id: 'trocas_20',
        nome: '🔄 Trader Supremo',
        descricao: 'Realize 20 trocas de jogador',
        objetivo: 20,
        recompensa: 800, // Premiação boa final
        verificar: async (userId) => { return getConquistaMetric(userId, 'trocas'); }
    },

    // === CARTAS OBTIDAS ===
    cartas_25: {
        id: 'cartas_25',
        nome: '📦 Coletor I',
        descricao: 'Obtenha 25 cartas',
        objetivo: 25,
        recompensa: 250,
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },
    cartas_35: {
        id: 'cartas_35',
        nome: '📦 Coletor II',
        descricao: 'Obtenha 35 cartas',
        objetivo: 35,
        recompensa: 288, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },
    cartas_50: {
        id: 'cartas_50',
        nome: '📦 Coletor III',
        descricao: 'Obtenha 50 cartas',
        objetivo: 50,
        recompensa: 331, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },
    cartas_60: {
        id: 'cartas_60',
        nome: '📦 Coletor IV',
        descricao: 'Obtenha 60 cartas',
        objetivo: 60,
        recompensa: 381, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },
    cartas_70: {
        id: 'cartas_70',
        nome: '📦 Coletor V',
        descricao: 'Obtenha 70 cartas',
        objetivo: 70,
        recompensa: 438, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },
    cartas_100: {
        id: 'cartas_100',
        nome: '📦 Coletor Supremo',
        descricao: 'Obtenha 100 cartas',
        objetivo: 100,
        recompensa: 504, // +15%
        verificar: async (userId) => { return getConquistaMetric(userId, 'cartas_obtidas'); }
    },

    // === PURPLE COINS ===
    magnata: {
        id: 'magnata',
        nome: '💰 Magnata',
        descricao: 'Acumule um total de 10.000 Purple Coins',
        objetivo: 10000,
        recompensa: 1500,
        verificar: async (userId) => { return getConquistaMetric(userId, 'purple_coins_earned'); }
    }
};

const CATEGORIAS = [
    { nome: 'GOAT', keys: ['goat_collector_20', 'goat_collector_50', 'goat_collector_100'] },
    { nome: 'Prime', keys: ['prime_collector_20', 'prime_collector_50'] },
    { nome: 'Prime Purple', keys: ['prime_purple_collector_5', 'prime_purple_collector_10'] },
    { nome: 'Vitórias', keys: ['vitorias_5', 'vitorias_15', 'vitorias_25', 'vitorias_50', 'vitorias_100'] },
    { nome: 'Gols', keys: ['gols_100', 'gols_200', 'gols_350', 'gols_500'] },
    { nome: 'Clean Sheets', keys: ['cs_10', 'cs_25', 'cs_50', 'cs_100'] },
    { nome: 'Trocas', keys: ['trocas_1', 'trocas_3', 'trocas_6', 'trocas_12', 'trocas_15', 'trocas_20'] },
    { nome: 'Cartas', keys: ['cartas_25', 'cartas_35', 'cartas_50', 'cartas_60', 'cartas_70', 'cartas_100'] },
    { nome: 'Purple Coins', keys: ['magnata'] }
];

const claimLocks = new Set();

function formatPC(value) {
    return Number(value || 0).toLocaleString('pt-BR');
}

function progressBar(progresso, objetivo, size = 10) {
    const filled = Math.max(0, Math.min(size, Math.floor((progresso / objetivo) * size)));
    return '█'.repeat(filled) + '░'.repeat(size - filled);
}

function limitarLinhas(linhas, max) {
    let out = '';
    for (let i = 0; i < linhas.length; i++) {
        const proxima = out ? `${out}\n${linhas[i]}` : linhas[i];
        if (proxima.length > max - 40) {
            return `${out}\n… e mais ${linhas.length - i}`;
        }
        out = proxima;
    }
    return out;
}

async function carregarProgressos(userId) {
    await ensureConquistaCycleTable();
    let rows = await query(
        'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
        [userId]
    );
    const totalClaimed = rows.filter(r => r.resgatada === true || r.resgatada === 1 || r.resgatada === 'true' || r.resgatada === 't').length;
    if (totalClaimed >= Object.keys(CONQUISTAS).length) {
        await maybeAdvanceConquistaCycle(userId);
        rows = await query(
            'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
            [userId]
        );
    }
    const resgatadas = new Set(rows.filter(r => r.resgatada).map(r => r.conquista_id));

    const progressos = await Promise.all(Object.entries(CONQUISTAS).map(async ([key, conquista]) => {
        const progresso = Number(await conquista.verificar(userId)) || 0;
        return {
            ...conquista,
            key,
            progresso,
            completada: progresso >= conquista.objetivo,
            resgatada: resgatadas.has(conquista.id),
            percentual: Math.min(100, (progresso / conquista.objetivo) * 100)
        };
    }));
    const context = await getConquistaContext(userId);
    progressos.cycleNumber = context.cycleNumber;
    return progressos;
}

// Mostra somente o nível atual de cada categoria.
// Uma conquista continua sendo exibida até ser resgatada; depois disso,
// a próxima etapa da mesma categoria passa a ocupar seu lugar.
function getItensVisiveis(progressos) {
    const visiveis = [];

    for (const categoria of CATEGORIAS) {
        const itens = categoria.keys
            .map(key => progressos.find(p => p.key === key))
            .filter(Boolean);

        if (!itens.length) continue;

        const atual = itens.find(item => !item.resgatada) || itens[itens.length - 1];
        visiveis.push(atual);
    }

    return visiveis.sort((a, b) => {
        if (a.resgatada !== b.resgatada) return Number(a.resgatada) - Number(b.resgatada);
        if (a.completada !== b.completada) return Number(b.completada) - Number(a.completada);
        return b.percentual - a.percentual;
    });
}

function montarView(progressos, userId, aviso) {
    const ordenados = [...progressos].sort((a, b) => {
        if (a.resgatada !== b.resgatada) return Number(a.resgatada) - Number(b.resgatada);
        if (a.completada !== b.completada) return Number(b.completada) - Number(a.completada);
        return b.percentual - a.percentual;
    });

    const visiveis = getItensVisiveis(ordenados);
    const prontas = progressos.filter(p => p.completada && !p.resgatada);
    const totalResgatadas = progressos.filter(p => p.resgatada).length;

    const embed = new EmbedBuilder()
        .setTitle('🏅 Conquistas da Temporada')
        .setColor(prontas.length ? 0x10B981 : 0x8B5CF6)
        .setFooter({ text: `📊 ${totalResgatadas}/${progressos.length} resgatadas · Ciclo ${progressos.cycleNumber || 1}` });

    if (!visiveis.length) {
        embed.setDescription('Nenhuma conquista pronta agora. Continue jogando! 💪');
    } else {
        const linhas = visiveis.map(p => {
            const faltam = Math.max(0, p.objetivo - p.progresso);
            const percentual = Math.min(100, Math.round(p.percentual));
            const barra = progressBar(p.progresso, p.objetivo, 10);
            const status = p.resgatada
                ? '✅ RESGATADA'
                : p.completada
                    ? '🎁 PRONTA PARA RESGATAR'
                    : '📈 Em progresso';
            return `${p.nome}\n└ 📋 ${p.descricao}\n└ ${status} · ${barra} ${p.progresso}/${p.objetivo} (${percentual}%) · faltam ${faltam} · 💰 ${formatPC(p.recompensa)}`;
        });

        const texto = `📈 Em progresso (mais perto primeiro)\n\n${limitarLinhas(linhas, 1024)}`;
        embed.setDescription(texto);
    }

    const botoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`conq_resgatar_${userId}`)
            .setLabel(prontas.length ? `Resgatar tudo (${prontas.length})` : 'Nada para resgatar')
            .setEmoji('🎁')
            .setStyle(ButtonStyle.Success)
            .setDisabled(!prontas.length),
        new ButtonBuilder()
            .setCustomId(`conq_atualizar_${userId}`)
            .setLabel('Atualizar')
            .setEmoji('🔄')
            .setStyle(ButtonStyle.Secondary)
    );

    return { content: aviso || null, embeds: [embed], components: [botoes] };
}

async function resgatarConquistas(userId, apenasIds) {
    if (claimLocks.has(userId)) {
        return { resgatadas: [], total: 0, saldo: null, ocupado: true };
    }
    claimLocks.add(userId);

    const marcadas = [];
    try {
        const jogador = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId]);
        if (!jogador.length) {
            throw new Error('Jogador não encontrado! Use `/obter` primeiro.');
        }

        const progressos = await carregarProgressos(userId);
        const prontas = progressos.filter(p =>
            p.completada && !p.resgatada && (!apenasIds || apenasIds.includes(p.id))
        );

        for (const conquista of prontas) {
            const atualizado = await query(
                'UPDATE player_conquistas SET resgatada = TRUE WHERE discord_id = ? AND conquista_id = ? AND COALESCE(resgatada, FALSE) = FALSE',
                [userId, conquista.id]
            );
            if (atualizado.affectedRows > 0) {
                marcadas.push(conquista);
                continue;
            }
            const existente = await query(
                'SELECT 1 AS ok FROM player_conquistas WHERE discord_id = ? AND conquista_id = ?',
                [userId, conquista.id]
            );
            if (existente.length) continue;
            try {
                await query(
                    'INSERT INTO player_conquistas (discord_id, conquista_id, resgatada) VALUES (?, ?, TRUE) RETURNING discord_id',
                    [userId, conquista.id]
                );
                marcadas.push(conquista);
            } catch (insertError) {
                console.error(`❌ [conquistas] Falha ao registrar ${conquista.id}:`, insertError.message);
            }
        }

        const total = marcadas.reduce((soma, c) => soma + c.recompensa, 0);
        if (total > 0) {
            try {
                await addPurpleCoins(userId, total, {
                    transactionType: 'GAIN',
                    itemType: 'conquista',
                    itemName: marcadas.length === 1 ? marcadas[0].nome : 'Múltiplas conquistas',
                    metadata: {
                        source: 'conquista_reward',
                        conquistaIds: marcadas.map(c => c.id),
                        conquistaCount: marcadas.length
                    }
                });
            } catch (payError) {
                for (const conquista of marcadas) {
                    try {
                        await query(
                            'UPDATE player_conquistas SET resgatada = FALSE WHERE discord_id = ? AND conquista_id = ?',
                            [userId, conquista.id]
                        );
                    } catch (undoError) {
                        console.error(`❌ [conquistas] Falha ao desfazer ${conquista.id}:`, undoError.message);
                    }
                }
                throw payError;
            }
        }

        const cicloReiniciado = marcadas.length ? await maybeAdvanceConquistaCycle(userId) : false;
        const saldoRows = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId]);
        return { resgatadas: marcadas, total, saldo: saldoRows[0]?.purple_coins ?? null, ocupado: false, cicloReiniciado };
    } finally {
        claimLocks.delete(userId);
    }
}

function montarAvisoResgate(resultado) {
    if (resultado.ocupado) return '⏳ Seu resgate anterior ainda está sendo processado.';
    if (!resultado.resgatadas.length) return 'ℹ️ Nenhuma conquista pronta para resgatar.';
    const nomes = resultado.resgatadas.map(c => c.nome);
    const lista = nomes.length > 8 ? `${nomes.slice(0, 8).join(', ')} e mais ${nomes.length - 8}` : nomes.join(', ');
    const cicloInfo = resultado.cicloReiniciado ? '\n\n🔁 **Você resgatou todas as conquistas! Um novo ciclo foi iniciado e você já pode conquistá-las novamente.**' : '';
    return `🎉 **${resultado.resgatadas.length} ${resultado.resgatadas.length === 1 ? 'conquista resgatada' : 'conquistas resgatadas'}!** +${formatPC(resultado.total)} Purple Coins\n${lista}\n💼 Novo saldo: **${formatPC(resultado.saldo)} PC**${cicloInfo}`;
}

async function handleConquistaButton(interaction) {
    const [, acao, donoId] = interaction.customId.split('_');

    if (donoId !== interaction.user.id) {
        return interaction.reply({ content: '❌ Esses botões não são seus. Use `/conquistas`.', ephemeral: true });
    }

    try {
        await interaction.deferUpdate();
    } catch (deferErr) {
        console.error('❌ [conquistas] Erro ao fazer deferUpdate:', deferErr?.message || deferErr);
        return;
    }

    try {
        let aviso = '';
        if (acao === 'resgatar') {
            const resultado = await resgatarConquistas(donoId);
            if (resultado.ocupado) return;
            aviso = montarAvisoResgate(resultado);
            if (resultado.resgatadas.length) {
                console.log(`🏅 ${interaction.user.tag} resgatou ${resultado.resgatadas.length} conquistas (+${resultado.total} PC)`);
            }
        }
        const progressos = await carregarProgressos(donoId);
        await interaction.editReply(montarView(progressos, donoId, aviso));
    } catch (error) {
        console.error('❌ [conquistas] Erro no botão:', error);
        try {
            await interaction.followUp({ content: `❌ Erro ao processar conquistas: ${error.message}`, ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [conquistas] Falha ao notificar erro do botão:', replyErr);
        }
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('conquistas')
        .setDescription('🏅 Ver suas conquistas da temporada e resgatar recompensas'),

    async execute(interaction) {
        let deferred = false;
        try {
            await interaction.deferReply({ ephemeral: true });
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [conquistas] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [conquistas] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            const userId = interaction.user.id;
            const progressos = await carregarProgressos(userId);
            await interaction.editReply(montarView(progressos, userId));
        } catch (error) {
            console.error('❌ [conquistas] Erro no comando:', error);
            console.error('Stack trace:', error.stack);
            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao buscar conquistas: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [conquistas] Falha ao notificar erro:', replyErr);
            }
        }
    },

    CONQUISTAS,
    CATEGORIAS,
    handleConquistaButton,
    resgatarConquistas,
    montarAvisoResgate,
    maybeAdvanceConquistaCycle,
    getConquistaMetric
};

// Função auxiliar para verificar e marcar conquistas completas automaticamente
const checagensEmAndamento = new Map();
function checkAndMarkConquistas(userId) {
    const key = String(userId);
    if (checagensEmAndamento.has(key)) return checagensEmAndamento.get(key);
    const p = checkAndMarkConquistasReal(userId).finally(() => checagensEmAndamento.delete(key));
    checagensEmAndamento.set(key, p);
    return p;
}

async function checkAndMarkConquistasReal(userId) {
    try {
        // Buscar conquistas já marcadas
        const completadas = await query(
            'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
            [userId]
        );

        const completadasMap = {};
        completadas.forEach(c => {
            completadasMap[c.conquista_id] = c.resgatada;
        });

        // Verificar todas as conquistas
        for (const [key, conquista] of Object.entries(CONQUISTAS)) {
            const progresso = await conquista.verificar(userId);
            const completada = progresso >= conquista.objetivo;

            // Se está completa e ainda não foi marcada no banco
            if (completada && !completadasMap[conquista.id]) {
                try {
                    const result=await query(
                        'INSERT INTO player_conquistas (discord_id, conquista_id, resgatada) VALUES (?, ?, FALSE) ON CONFLICT (discord_id, conquista_id) DO NOTHING RETURNING discord_id',
                        [userId, conquista.id]
                    );
                    if(Number(result.affectedRows||0)>0){
                      console.log(`✅ Conquista "${conquista.nome}" marcada como completa para ${userId}`);
                      const client=global.__dreamteamClient;
                      if(client?.users?.fetch){
                        client.users.fetch(userId).then(user=>user.send(`🏆 **CONQUISTA DESBLOQUEADA!**\n**${conquista.nome}** — ${conquista.descricao}\n🎁 Use \`/resgatarconquista\` para resgatar a recompensa.`))
                           .catch(e=>console.warn('[conquistas DM] Indisponível:',e.message));
                      }
                    }
                } catch (err) {
                    console.error(`❌ Erro ao marcar conquista ${conquista.id}:`, err.message);
                }
            }
        }
    } catch (error) {
        console.error('❌ Erro ao verificar conquistas:', error);
    }
}

module.exports.checkAndMarkConquistas = checkAndMarkConquistas;

