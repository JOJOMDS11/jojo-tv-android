const { query } = require('../database/connection');
const { randomColor, pickSolidBackground } = require('./purplePrimeVisual');

// Chances condicionais: só valem DEPOIS que a carta já saiu PRIME.
// Um único sorteio entre três resultados (não sorteia fundo e borda separados).
const CHANCE_FUNDO_E_BORDA = 0.001429;     // 0,1429%
const CHANCE_SO_FUNDO_OU_BORDA = 0.005714; // 0,5714% (metade só fundo, metade só borda)

let esquemaBorda = null;

function garantirEsquemaBorda() {
    if (!esquemaBorda) {
        esquemaBorda = query('ALTER TABLE borda_codes ADD COLUMN IF NOT EXISTS exclusivo_card_id INTEGER')
            .then(() => true)
            .catch(err => {
                esquemaBorda = null;
                console.error('❌ [primeEspecial] Não foi possível preparar a tabela borda_codes:', err.message);
                return false;
            });
    }
    return esquemaBorda;
}

function ehPrime(raridade) {
    const nome = typeof raridade === 'string' ? raridade : raridade && raridade.rarity;
    return String(nome || '').trim().toLowerCase() === 'prime';
}

function sortearPrimeEspecial(rng = Math.random) {
    const r = rng();
    if (r < CHANCE_FUNDO_E_BORDA) return 'ambos';
    if (r < CHANCE_FUNDO_E_BORDA + CHANCE_SO_FUNDO_OU_BORDA / 2) return 'fundo';
    if (r < CHANCE_FUNDO_E_BORDA + CHANCE_SO_FUNDO_OU_BORDA) return 'borda';
    return null;
}

function hslParaHex(h, s, l) {
    const sat = s / 100, luz = l / 100;
    const k = n => (n + h / 30) % 12;
    const a = sat * Math.min(luz, 1 - luz);
    const f = n => luz - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`.toUpperCase();
}

const gerarCoresFundo = (matiz, rng) => ({
    cor1: hslParaHex(matiz, 70, 36),
    cor2: hslParaHex((matiz + 30 + rng() * 50) % 360, 75, 24)
});
const gerarCoresBorda = (matiz, rng) => ({
    cor1: hslParaHex(matiz, 90, 58),
    cor2: hslParaHex((matiz + 90 + rng() * 90) % 360, 90, 52)
});

async function aplicarPrimeEspecial(cardId, discordId, tipo, rng = Math.random) {
    const resultado = { tipo, borda: null, fundo: null };
    const matizFundo = rng() * 360;
    const matizBorda = tipo === 'ambos' ? (matizFundo + 150 + rng() * 60) % 360 : rng() * 360;

    if (tipo === 'fundo' || tipo === 'ambos') {
        const fundo = gerarCoresFundo(matizFundo, rng);
        await query(
            'UPDATE user_cards SET custom_background = ?, fundo_cor1 = ?, fundo_cor2 = ? WHERE id = ?',
            [`${fundo.cor1}|${fundo.cor2}`, fundo.cor1, fundo.cor2, cardId]
        );
        resultado.fundo = fundo;
    }

    if (tipo === 'borda' || tipo === 'ambos') {
        const borda = gerarCoresBorda(matizBorda, rng);
        const exclusivo = await garantirEsquemaBorda();
        const codigo = `PRIME-ESP-${cardId}-${Math.floor(rng() * 1679616).toString(36).toUpperCase().padStart(4, '0')}`;
        const colunaExtra = exclusivo ? ', exclusivo_card_id' : '';
        const valorExtra = exclusivo ? ', ?' : '';
        const params = [codigo, borda.cor1, borda.cor2, discordId];
        if (exclusivo) params.push(cardId);
        const inserido = await query(
            `INSERT INTO borda_codes (code, cor1, cor2, valor, usado, usado_por_discord_id, data_uso${colunaExtra}) VALUES (?, ?, ?, 0, TRUE, ?, NOW()${valorExtra}) RETURNING id`,
            params
        );
        await query('UPDATE user_cards SET borda_id = ? WHERE id = ?', [inserido.insertId, cardId]);
        resultado.borda = borda;
    }
    return resultado;
}

async function rolarEAplicar(cardId, discordId, rng = Math.random) {
    const tipo = sortearPrimeEspecial(rng);
    if (!tipo) {
        // Como os resultados do Prime Especial ocupam ~0,7143% dos sorteios,
        // ajusta a probabilidade condicional para preservar 6% no total.
        const specialChance = CHANCE_FUNDO_E_BORDA + CHANCE_SO_FUNDO_OU_BORDA;
        return rolarFundoAlternativoPrime(cardId, discordId, rng, CHANCE_FUNDO_ALTERNATIVO_PRIME / (1-specialChance));
    }
    try {
        const resultado = await aplicarPrimeEspecial(cardId, discordId, tipo, rng);
        console.log(`✨ [primeEspecial] Carta #${cardId} de ${discordId} saiu PRIME ESPECIAL (${tipo})`);
        return resultado;
    } catch (err) {
        console.error(`❌ [primeEspecial] Falha ao aplicar cosméticos na carta #${cardId}:`, err.message);
        return null;
    }
}

// Novo visual de Prime comum: 6% de chance de receber SOMENTE fundo
// alternativo, com 65% de fundo sólido e 35% de fundo com duas cores.
// Usa os campos cosméticos atuais; jamais sobrescreve um fundo já presente.
const CHANCE_FUNDO_ALTERNATIVO_PRIME = 0.06;
const CHANCE_FUNDO_SOLIDO_PRIME = 0.65;
function sortearFundoAlternativoPrime(rng = Math.random, chance = CHANCE_FUNDO_ALTERNATIVO_PRIME) {
    if (rng() >= chance) return null;
    const two = rng() >= CHANCE_FUNDO_SOLIDO_PRIME;
    const cor1 = two ? randomColor(rng) : pickSolidBackground(rng);
    let cor2 = null;
    if (two) {
        cor2 = randomColor(rng);
        // Dois tons realmente diferentes para não parecer um fundo sólido.
        let attempts = 0;
        const distance = (a,b) => Math.hypot(...[1,3,5].map(i => parseInt(a.slice(i,i+2),16) - parseInt(b.slice(i,i+2),16)));
        while (distance(cor1,cor2)<90 && ++attempts<20) cor2=randomColor(rng);
        if(distance(cor1,cor2)<90) cor2 = cor1 === '#FF0088' ? '#00FF77' : '#FF0088';
    }
    return { cor1, cor2 };
}
async function rolarFundoAlternativoPrime(cardId, discordId, rng = Math.random, chance = CHANCE_FUNDO_ALTERNATIVO_PRIME) {
    const fundo = sortearFundoAlternativoPrime(rng, chance);
    if (!fundo) return null;
    try {
        const applied = await query(`UPDATE user_cards
          SET custom_background=?, fundo_cor1=?, fundo_cor2=?
          WHERE id=? AND rarity='Prime'
            AND (custom_background IS NULL OR custom_background='')
            AND fundo_cor1 IS NULL AND fundo_cor2 IS NULL
            AND borda_id IS NULL`,
            [fundo.cor2 ? `${fundo.cor1}|${fundo.cor2}` : fundo.cor1, fundo.cor1, fundo.cor2, cardId]);
        if (applied?.affectedRows === 0 || applied?.rowCount === 0) return null;
        console.log(`[primeVisual] Carta #${cardId} de ${discordId} ganhou fundo alternativo (${fundo.cor2?'duas':'uma'} cor(es))`);
        return { tipo: 'fundo_alternativo', fundo, borda: null };
    } catch (err) {
        console.error(`[primeVisual] Falha ao aplicar fundo alternativo na carta #${cardId}:`, err.message);
        return null;
    }
}

// A borda especial só aparece como opção na carta dona dela
async function filtroBordaExclusiva(cartaId) {
    const ok = await garantirEsquemaBorda();
    if (!ok) return { sql: '', params: [] };
    return { sql: ' AND (exclusivo_card_id IS NULL OR exclusivo_card_id = ?)', params: [cartaId] };
}

async function acompanharTransferencia(cardId, novoDonoId) {
    try {
        const ok = await garantirEsquemaBorda();
        if (!ok) return;
        await query('UPDATE borda_codes SET usado_por_discord_id = ? WHERE exclusivo_card_id = ?', [novoDonoId, cardId]);
    } catch (err) {
        console.warn('[primeEspecial] Não foi possível transferir a borda exclusiva:', err.message);
    }
}

module.exports = {
    CHANCE_FUNDO_E_BORDA, CHANCE_SO_FUNDO_OU_BORDA,
    ehPrime, sortearPrimeEspecial, aplicarPrimeEspecial, rolarEAplicar,
    CHANCE_FUNDO_ALTERNATIVO_PRIME, CHANCE_FUNDO_SOLIDO_PRIME,
    sortearFundoAlternativoPrime, rolarFundoAlternativoPrime,
    filtroBordaExclusiva, acompanharTransferencia, garantirEsquemaBorda
};
