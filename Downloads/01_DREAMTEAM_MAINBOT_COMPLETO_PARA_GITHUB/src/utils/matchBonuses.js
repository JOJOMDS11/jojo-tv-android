// Bônus de TREINADOR e PATROCÍNIO aplicados nas partidas (usado pelo /desafiar).
//
// • Treinador: soma pontos nos atributos das 3 cartas (em memória, nunca no banco).
//   Corrige o bug antigo: os buffs usam nomes longos (defesa/posicionamento/saidaDeBola)
//   e o simulador lê os curtos (def/pos/sai) — aqui os dois são sincronizados.
// • Patrocínio: vira PONTOS DE TIME (ataque/defesa) lidos pelo simulador, sem depender
//   de qual atributo ele boosta, para sempre ter efeito forte e visível.
// Tudo ajustável em BONUS_CONFIG.
const { query } = require('../database/connection');
const { COACH_MULTIPLIERS } = require('./coachMultipliers');

const BONUS_CONFIG = {
    coachScale: COACH_MULTIPLIERS.desafiar, // /desafiar: 1,00x
    statCap: 115,                // teto interno em jogo (a carta continua até 99 no banco)
    sponsorPointsPerValue: 2.5,  // patrocínio: bonus_valor x 2.5 = pontos de time (ex.: +3 => 7.5)
    sponsorMaxPoints: 15
};

function num(value, fallback = 50) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

// Mantém nomes longos e curtos iguais (o simulador lê def/pos/sai)
function syncCardStats(card) {
    card.pos = num(card.posicionamento);
    card.sai = num(card.saidaDeBola);
    card.def = num(card.defesa);
    card.stats = {
        ...(card.stats && typeof card.stats === 'object' ? card.stats : {}),
        posicionamento: num(card.posicionamento),
        saidaDeBola: num(card.saidaDeBola),
        defesa: num(card.defesa),
        drible: num(card.drible),
        passe: num(card.passe),
        finalizacao: num(card.finalizacao),
        pos: card.pos, sai: card.sai, def: card.def
    };
}

const STAT_ALIASES = {
    defesa: 'defesa', def: 'defesa',
    posicionamento: 'posicionamento', pos: 'posicionamento',
    saidadebola: 'saidaDeBola', saida_de_bola: 'saidaDeBola', saida: 'saidaDeBola', sai: 'saidaDeBola',
    drible: 'drible', dri: 'drible', passe: 'passe', pas: 'passe', finalizacao: 'finalizacao', fin: 'finalizacao'
};
function normalizeStatName(name) {
    const key = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z_]/g, '');
    return STAT_ALIASES[key] || null;
}

function applyCoachBuffs(cards, coachOrId) {
    // require tardio evita dependência circular com commands/treinador
    const { TREINADORES } = require('../commands/treinador');
    const coach = typeof coachOrId === 'string' ? TREINADORES[coachOrId] : coachOrId;
    if (!coach || !coach.buffs) return null;
    for (const card of Object.values(cards)) {
        if (!card || !card.id) continue; // carta genérica (sem id) não recebe buff
        for (const [statName, bonus] of Object.entries(coach.buffs)) {
            const stat = normalizeStatName(statName);
            if (!stat) continue;
            card[stat] = Math.min(BONUS_CONFIG.statCap, num(card[stat]) + Number(bonus || 0) * BONUS_CONFIG.coachScale);
        }
        syncCardStats(card);
    }
    return coach;
}

async function getCoachId(discordId) {
    try {
        const rows = await query('SELECT treinador_id FROM players WHERE discord_id = ?', [discordId]);
        return rows && rows[0] ? rows[0].treinador_id || null : null;
    } catch (e) {
        console.warn('[matchBonuses] Erro ao buscar treinador:', e && e.message ? e.message : e);
        return null;
    }
}

async function getTeamSponsor(team) {
    return require('./patrocinioV2').getTeamSponsor(team);
}


// Quanto cada atributo vira em pontos de ataque / defesa do time
function sponsorToTeamBonus(sponsor) {
    if (!sponsor) return { attack: 0, defense: 0 };
    const fixed = sponsor.fixed || require('./patrocinioV2').getSponsor(sponsor.code)?.fixed || {};
    return { attack: Number(fixed.teamAttack || 0), defense: Number(fixed.teamDefense || 0) };
}

function applySponsorToCards(cards, sponsor) {
    return require('./patrocinioV2').applySponsorToCards(cards, sponsor);
}

/**
 * Aplica treinador (nas cartas) e devolve o bônus de patrocínio (pontos de time).
 * @returns {{coach, sponsor, bonus: {attack:number, defense:number}}}
 */
async function applyTeamBonuses(cards, team) {
    const coachId = team && team.owner_discord_id ? await getCoachId(team.owner_discord_id) : null;
    const coach = coachId ? applyCoachBuffs(cards, coachId) : null;
    const sponsor = await getTeamSponsor(team);
    applySponsorToCards(cards, sponsor);
    // 🎭 Estilo de jogo do time (grátis, /estilo): o simulador lê da escalação
    const estilo = require('./estilosJogo').applyStyleToCards(cards, team && team.estilo_jogo);
    return { coach, sponsor, estilo, bonus: sponsorToTeamBonus(sponsor) };
}

module.exports = { BONUS_CONFIG, syncCardStats, applyCoachBuffs, getCoachId, getTeamSponsor, sponsorToTeamBonus, applySponsorToCards, applyTeamBonuses };
