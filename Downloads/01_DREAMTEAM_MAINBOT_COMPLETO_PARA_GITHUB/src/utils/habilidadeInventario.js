const { query } = require('../database/connection');
const habilidades = require('./habilidades');
const { normalizeRarity } = require('./rarity');

const EMOJIS = {
    'Muralha': '🧱',
    'GK Libero': '🦅',
    'GK Skill': '🕹️',
    'Maestro': '🎼',
    'Pitbull': '🐶',
    'Box to Box': '📦',
    'Matador': '🎯',
    'Falso 9': '🕵️',
    'Ponta': '🏃'
};

const LIMITE_CARTAS = 10;

function parseHabilidades(player) {
    if (!player || !player.habilidades) return [];
    if (Array.isArray(player.habilidades)) return player.habilidades;
    try {
        const parsed = JSON.parse(player.habilidades);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function contarHabilidades(player) {
    const counts = {};
    for (const nome of parseHabilidades(player)) {
        counts[nome] = (counts[nome] || 0) + 1;
    }
    return counts;
}

function posicaoDaHabilidade(nome) {
    return Object.keys(habilidades).find(pos => habilidades[pos][nome]) || null;
}

async function listarCartasEquipaveis(discordId, opcoes = {}) {
    const { posicao = null, posicoes = null, busca = '', limite = LIMITE_CARTAS } = opcoes;
    const condicoes = ['discord_id = ?', "(habilidade_equipada IS NULL OR habilidade_equipada = '')"];
    const params = [discordId];
    const lista = posicao ? [posicao] : posicoes;
    if (lista && lista.length) {
        condicoes.push(`position IN (${lista.map(() => '?').join(',')})`);
        params.push(...lista);
    }
    const termo = String(busca || '').trim();
    if (termo) {
        condicoes.push('(CAST(id AS TEXT) LIKE ? OR player_name ILIKE ?)');
        params.push(`${termo}%`, `%${termo}%`);
    }
    params.push(limite);
    const rows = await query(
        `SELECT id, player_name, position, overall_rating, rarity FROM user_cards WHERE ${condicoes.join(' AND ')} ORDER BY overall_rating DESC, id DESC LIMIT ?`,
        params
    );
    return rows.map(row => ({ ...row, rarity: normalizeRarity(row.rarity) }));
}

function opcaoMenuCarta(carta) {
    return {
        label: `#${carta.id} ${carta.player_name} (${carta.position})`.slice(0, 100),
        description: `Overall ${carta.overall_rating} • ${carta.rarity}`.slice(0, 100),
        value: String(carta.id)
    };
}

function opcaoAutocompleteCarta(carta) {
    return {
        name: `#${carta.id} ${carta.player_name} · ${carta.position} · ⭐ ${carta.overall_rating} · ${carta.rarity}`.slice(0, 100),
        value: String(carta.id)
    };
}

module.exports = {
    EMOJIS,
    LIMITE_CARTAS,
    parseHabilidades,
    contarHabilidades,
    posicaoDaHabilidade,
    listarCartasEquipaveis,
    opcaoMenuCarta,
    opcaoAutocompleteCarta
};
