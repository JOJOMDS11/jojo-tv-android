const { getCardById } = require('../database/models/card');

const normalizarNome = nome => String(nome || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Regra: um jogador por NOME no time (não pode 3 "jojos" em GK, VL e PV).
// Retorna o nome repetido (ou null) considerando a escalação com `cartaNova` no lugar de `campoSlot`.
async function nomeRepetidoNoTime(team, donoId, campoSlot, cartaNova) {
    const slots = ['gk_card_id', 'vl_card_id', 'pv_card_id'];
    const nomes = [];
    if (cartaNova) nomes.push(cartaNova.player_name);
    for (const slot of slots) {
        if (slot === campoSlot) continue;
        const id = team[slot];
        if (!id) continue;
        const carta = await getCardById(id, donoId);
        if (carta) nomes.push(carta.player_name);
    }
    const vistos = new Set();
    for (const n of nomes) {
        const k = normalizarNome(n);
        if (vistos.has(k)) return n;
        vistos.add(k);
    }
    return null;
}

module.exports = { nomeRepetidoNoTime, normalizarNome };
