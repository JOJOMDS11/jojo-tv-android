const { query } = require('../database/connection');

// Métricas exclusivas de partidas oficiais (/desafiar).
// Os campos perf_* antigos eram alimentados pelo /amistoso e não são exibidos.
const OFFICIAL_PERFORMANCE_COLUMNS = [
    'challenge_saves',
    'challenge_shots',
    'challenge_shots_on_target',
    'challenge_shots_blocked'
];

let schemaPromise = null;

function ensurePerformanceSchema() {
    if (!schemaPromise) {
        schemaPromise = (async () => {
            for (const column of OFFICIAL_PERFORMANCE_COLUMNS) {
                await query(`ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS ${column} INTEGER NOT NULL DEFAULT 0`);
            }
        })().catch((error) => {
            schemaPromise = null;
            throw error;
        });
    }
    return schemaPromise;
}

function toInt(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/**
 * Monta os números individuais usando os eventos oficiais da simulação.
 * blocked é contabilizado no jogador que finalizou e teve o chute bloqueado,
 * seguindo exatamente o critério usado pelo matchLog.
 */
function buildOfficialPerformanceByCard(team1Cards, team2Cards, events) {
    const cardStats = new Map();
    const addTeam = (cards) => {
        for (const position of ['gk', 'vl', 'pv']) {
            const card = cards && cards[position];
            const id = card && Number(card.id);
            if (!Number.isFinite(id) || id <= 0) continue;
            if (!cardStats.has(id)) {
                cardStats.set(id, { saves: 0, shots: 0, shotsOnTarget: 0, shotsBlocked: 0 });
            }
        }
    };

    addTeam(team1Cards);
    addTeam(team2Cards);

    for (const event of Array.isArray(events) ? events : []) {
        if (!event || !['goal', 'shot', 'miss', 'blocked'].includes(event.type)) continue;

        // scorerId identifica quem finalizou; o GK também pode ser o finalizador.
        const shooterId = Number(event.scorerId);
        const shooterStats = cardStats.get(shooterId);
        if (shooterStats) {
            shooterStats.shots += 1;
            if (event.type === 'shot' || event.type === 'goal') {
                shooterStats.shotsOnTarget += 1;
            }
            if (event.type === 'blocked') {
                shooterStats.shotsBlocked += 1;
            }
        }

        // O evento "shot" representa uma defesa do goleiro adversário.
        if (event.type === 'shot') {
            const defendingCards = event.team === 'team2' ? team1Cards : team2Cards;
            const goalkeeperId = Number(defendingCards && defendingCards.gk && defendingCards.gk.id);
            const goalkeeperStats = cardStats.get(goalkeeperId);
            if (goalkeeperStats) goalkeeperStats.saves += 1;
        }
    }

    return cardStats;
}

async function recordOfficialChallengePerformance(team1Cards, team2Cards, events) {
    const performanceByCard = buildOfficialPerformanceByCard(team1Cards, team2Cards, events);
    if (!performanceByCard.size) return 0;

    await ensurePerformanceSchema();
    for (const [cardId, stats] of performanceByCard.entries()) {
        await query(
            `UPDATE user_cards
             SET challenge_saves = COALESCE(challenge_saves, 0) + ?,
                 challenge_shots = COALESCE(challenge_shots, 0) + ?,
                 challenge_shots_on_target = COALESCE(challenge_shots_on_target, 0) + ?,
                 challenge_shots_blocked = COALESCE(challenge_shots_blocked, 0) + ?
             WHERE id = ?`,
            [stats.saves, stats.shots, stats.shotsOnTarget, stats.shotsBlocked, cardId]
        );
    }
    return performanceByCard.size;
}

function readPerformance(card) {
    const source = card || {};
    // games_played é atualizado pelo /desafiar e serve como divisor oficial.
    const games = toInt(source.games_played);
    const saves = toInt(source.challenge_saves);
    const shots = toInt(source.challenge_shots);
    const shotsOnTarget = toInt(source.challenge_shots_on_target);
    const shotsBlocked = toInt(source.challenge_shots_blocked);
    const goals = toInt(source.goals);
    const assists = toInt(source.assists);
    const goalContributions = goals + assists;

    return {
        games,
        goals,
        assists,
        goalContributions,
        goalContributionsPerGame: games > 0 ? goalContributions / games : 0,
        saves,
        savesPerGame: games > 0 ? saves / games : 0,
        shots,
        shotsPerGame: games > 0 ? shots / games : 0,
        shotsOnTarget,
        shotAccuracy: shots > 0 ? (shotsOnTarget / shots) * 100 : 0,
        shotsBlocked,
        shotsBlockedPerGame: games > 0 ? shotsBlocked / games : 0,
        blockedShotPercentage: shots > 0 ? (shotsBlocked / shots) * 100 : 0
    };
}

function isGoalkeeper(card, position) {
    return String(position || (card && card.position) || '').toUpperCase() === 'GK';
}

function buildPerformanceFields(card) {
    const perf = readPerformance(card);
    const fields = [];

    if (isGoalkeeper(card)) {
        fields.push({
            name: '🧤 Defesa em desafios oficiais',
            value:
                `🏟️ **Jogos oficiais:** ${perf.games}\n` +
                `🧤 **Defesas totais:** ${perf.saves}\n` +
                `📊 **Defesas por jogo:** ${perf.savesPerGame.toFixed(2)}`,
            inline: true
        });
    }

    fields.push({
        name: '🎯 Finalizações em desafios oficiais',
        value:
            `🏟️ **Jogos oficiais:** ${perf.games}\n` +
            `🎯 **Chutes:** ${perf.shots}\n` +
            `📊 **Chutes por jogo:** ${perf.shotsPerGame.toFixed(2)}\n` +
            `✅ **Chutes certos:** ${perf.shotAccuracy.toFixed(1)}%\n` +
            `🛡️ **Chutes bloqueados:** ${perf.shotsBlocked}\n` +
            `📊 **Bloqueados por jogo:** ${perf.shotsBlockedPerGame.toFixed(2)}\n` +
            `📉 **% dos chutes bloqueados:** ${perf.blockedShotPercentage.toFixed(1)}%`,
        inline: true
    });

    return fields;
}

function compactPerformance(card, position) {
    const perf = readPerformance(card);
    const shooting =
        `🎯 ${perf.shots} chutes (${perf.shotsPerGame.toFixed(2)}/j) · ` +
        `🛡️ ${perf.shotsBlocked} bloqueados (${perf.shotsBlockedPerGame.toFixed(2)}/j · ${perf.blockedShotPercentage.toFixed(0)}%)`;

    if (isGoalkeeper(card, position)) {
        return `🧤 ${perf.saves} defesas (${perf.savesPerGame.toFixed(2)}/j) · ${shooting}`;
    }
    return shooting;
}

module.exports = {
    OFFICIAL_PERFORMANCE_COLUMNS,
    ensurePerformanceSchema,
    buildOfficialPerformanceByCard,
    recordOfficialChallengePerformance,
    readPerformance,
    buildPerformanceFields,
    compactPerformance
};
