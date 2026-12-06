const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query, pool } = require('../database/connection');
const patrocinioV2 = require('../utils/patrocinioV2');
const { COACH_MULTIPLIERS } = require('../utils/coachMultipliers');
const { getTeamByOwner } = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { getAllTemplates } = require('../database/models/playerTemplate');
const { simulateMatchRealtime, calculateTeamOverall } = require('../utils/matchSimulator');
const { generateStats } = require('../utils/stats');
const { TREINADORES } = require('./treinador');
const { createCommentator, summarizeMatch, getAmistosoStepMs, buildLiveParts } = require('../utils/amistosoCommentary');

// Economia dos amistosos.
const MAX_REWARDED_MATCHES_PER_HOUR = 10;
const WINDOW_MINUTES = 60;
const POSITIONS = ['gk', 'vl', 'pv'];
const AMISTOSO_DURATION_SECONDS = 360;
const activeAmistosoUserIds = new Set();
const matchGuard = require('../utils/liveMatchGuard');

// Somente estes jogadores podem ser sorteados para a equipe da IA.
// A posição é uma regra de elegibilidade do amistoso e não depende da posição
// cadastrada no template original.
const BOT_ROSTER = [
    { name: 'ESQUECE', positions: ['vl', 'pv'] },
    { name: 'KIMIKO', positions: ['gk'] },
    { name: 'PK', positions: ['gk'] },
    { name: 'JOJO', positions: ['vl', 'pv'] },
    { name: 'SILBÃO', positions: ['pv', 'vl'] },
    { name: 'RIVELINDO', positions: ['gk'] },
    { name: 'ENZOESPANCAUTERO', positions: ['gk', 'vl', 'pv'] },
    { name: 'THIGAS', positions: ['vl', 'pv'] },
    { name: 'NINTEN', positions: ['vl', 'pv'] },
    { name: 'HETERIO', positions: ['gk', 'vl', 'pv'] }
];

const ROLE_ABILITIES = {
    gk: ['Muralha', 'GK Libero', 'GK Skill'],
    vl: ['Maestro', 'Pitbull', 'Box to Box'],
    pv: ['Matador', 'Falso 9', 'Ponta']
};

let historyTablePromise = null;

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom(items) {
    if (!items || !items.length) return null;
    return items[randomInt(0, items.length - 1)];
}

function normalizeName(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

function numberOr(value, fallback = 50) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function parseStats(rawStats) {
    if (!rawStats) return {};
    if (typeof rawStats === 'object') return { ...rawStats };
    try {
        const parsed = JSON.parse(rawStats);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function normalizeCard(card, role) {
    if (!card) return null;

    const rawStats = parseStats(card.stats);
    const normalizedStats = {
        posicionamento: numberOr(rawStats.posicionamento ?? card.posicionamento ?? card.pos, 50),
        saidaDeBola: numberOr(rawStats.saidaDeBola ?? card.saidaDeBola ?? card.sai, 50),
        defesa: numberOr(rawStats.defesa ?? card.defesa ?? card.def, 50),
        drible: numberOr(rawStats.drible ?? card.drible, 50),
        passe: numberOr(rawStats.passe ?? card.passe, 50),
        finalizacao: numberOr(rawStats.finalizacao ?? card.finalizacao, 50)
    };

    return {
        id: Number(card.id),
        player_name: card.player_name || card.template_name || `Jogador ${role.toUpperCase()}`,
        avatar: card.avatar || card.template_avatar || (role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽'),
        overall_rating: numberOr(card.overall_rating ?? card.overall, 50),
        rarity: card.rarity || 'Médio',
        purple_power: card.purple_power || null,
        role,
        position: role.toUpperCase(),
        ...normalizedStats,
        // Aliases utilizados diretamente pelo matchSimulator.js.
        pos: normalizedStats.posicionamento,
        sai: normalizedStats.saidaDeBola,
        def: normalizedStats.defesa,
        stats: normalizedStats,
        baseStats: { ...normalizedStats }, // stats puros: o simulador só comprime a diferença de nível disso
        habilidade_equipada: card.habilidade_equipada || null,
        custom_border: card.custom_border || null,
        borda_cor1: card.borda_cor1 || null,
        borda_cor2: card.borda_cor2 || null,
        custom_background: card.custom_background || null,
        fundo_cor1: card.fundo_cor1 || null,
        fundo_cor2: card.fundo_cor2 || null
    };
}

async function buildUserTeamCards(team) {
    const cards = {};

    for (const role of POSITIONS) {
        const cardId = team[`${role}_card_id`];
        if (!cardId) return null;

        const card = await getCardById(cardId, team.owner_discord_id);
        if (!card) return null;

        cards[role] = normalizeCard(card, role);
    }

    return cards;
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

async function getUserCoachId(discordId) {
    const rows = await query(
        'SELECT treinador_id FROM players WHERE discord_id = ?',
        [discordId]
    );
    return rows && rows[0] ? rows[0].treinador_id || null : null;
}

// A IA sorteia seu treinador de forma totalmente uniforme.
// Não há preferência por contra-estratégia, exclusão do treinador do usuário
// ou memória do treinador utilizado na partida/andar anterior.
function chooseBotCoach() {
    return pickRandom(Object.values(TREINADORES));
}

// Cada partida/andar também recebe um estilo sorteado de forma independente.
// Pode coincidir com o estilo do usuário ou com o estilo da luta anterior.
function chooseBotStyle() {
    const { ESTILO_IDS } = require('../utils/estilosJogo');
    return pickRandom(ESTILO_IDS);
}

function applyCoachBuffs(cards, coachOrId, scale = COACH_MULTIPLIERS.amistoso) {
    const coach = typeof coachOrId === 'string'
        ? TREINADORES[coachOrId]
        : coachOrId;
    if (!coach || !coach.buffs) return null;

    for (const card of Object.values(cards)) {
        for (const [stat, bonus] of Object.entries(coach.buffs)) {
            if (typeof card[stat] === 'number') {
                card[stat] = Math.min(99, card[stat] + Number(bonus || 0) * Math.max(0, Number(scale) || 0));
            }
        }
        syncCardStats(card);
    }

    return coach;
}

async function getTeamSponsor(team) {
    return patrocinioV2.getTeamSponsor(team);
}

async function getRandomBotSponsor(excludeSponsorCode = null) {
    return patrocinioV2.chooseRandomAiSponsor(excludeSponsorCode);
}

function applySponsorBuffs(cards, sponsor) {
    if (!sponsor) return null;
    return patrocinioV2.applySponsorToCards(cards, sponsor);
}

function sponsorDisplay(sponsor) {
    return sponsor ? `**${patrocinioV2.displayName(sponsor)}**` : 'Sem patrocínio';
}

// Pequena vantagem de dificuldade para a IA: mantém o OVR exibido próximo,
// mas fortalece atributos decisivos por posição. O objetivo é tornar o amistoso
// competitivo sem alterar cartas, estatísticas ou dados permanentes do jogador.
function applyBotDifficulty(cards) {
    const boosts = {
        gk: { defesa: 3, posicionamento: 2, saidaDeBola: 1 },
        vl: { defesa: 1, passe: 2, drible: 2, finalizacao: 1 },
        pv: { finalizacao: 3, drible: 2, passe: 1, posicionamento: 1 }
    };

    for (const [role, card] of Object.entries(cards)) {
        for (const [stat, bonus] of Object.entries(boosts[role] || {})) {
            if (typeof card[stat] === 'number') {
                card[stat] = Math.min(99, card[stat] + bonus);
            }
        }
        syncCardStats(card);
    }
}

function makeBalancedOverallValues(targetOverall) {
    const target = Math.max(50, Math.min(99, Math.round(numberOr(targetOverall, 50))));
    const offsets = [];

    // Os três desvios somam zero: a média do bot permanece exatamente igual
    // ao OVR-alvo definido para a dificuldade desta partida.
    for (let a = -2; a <= 2; a++) {
        for (let b = -2; b <= 2; b++) {
            const c = -(a + b);
            if (c < -2 || c > 2) continue;
            const values = [target + a, target + b, target + c];
            if (values.every(value => value >= 50 && value <= 99)) offsets.push(values);
        }
    }

    return pickRandom(offsets) || [target, target, target];
}

function selectBotRoster(userCards) {
    const excludedNames = new Set(
        Object.values(userCards).map(card => normalizeName(card.player_name))
    );
    const selectedNames = new Set();
    const lineup = {};

    for (const role of POSITIONS) {
        let available = BOT_ROSTER.filter(candidate =>
            candidate.positions.includes(role) &&
            !selectedNames.has(normalizeName(candidate.name)) &&
            !excludedNames.has(normalizeName(candidate.name))
        );

        // Fallback raro: se o usuário possuir uma combinação que esgote a lista
        // de uma posição, permite um nome já usado pela própria escalação da IA,
        // mas nunca usa o mesmo nome do time do usuário quando há alternativa.
        if (!available.length) {
            available = BOT_ROSTER.filter(candidate =>
                candidate.positions.includes(role) &&
                !excludedNames.has(normalizeName(candidate.name))
            );
        }
        if (!available.length) {
            available = BOT_ROSTER.filter(candidate => candidate.positions.includes(role));
        }

        const chosen = pickRandom(available);
        if (!chosen) throw new Error(`Não há jogadores de IA cadastrados para a posição ${role.toUpperCase()}.`);

        selectedNames.add(normalizeName(chosen.name));
        lineup[role] = chosen;
    }

    return lineup;
}

function buildTemplateMap(templateRows = []) {
    const map = new Map();
    for (const template of templateRows) {
        const key = normalizeName(template.name);
        if (key && !map.has(key)) map.set(key, template);
    }
    return map;
}

function rarityFromOverall(overall) {
    if (overall >= 90) return 'Prime';
    if (overall >= 82) return 'GOAT';
    if (overall >= 74) return 'Médio';
    return 'Bagre';
}

function chooseBotAbility(role) {
    const options = ROLE_ABILITIES[role] || ['Muralha', 'Maestro', 'Falso 9'];
    return pickRandom(options)
        || (role === 'gk' ? 'Muralha' : role === 'vl' ? 'Maestro' : 'Falso 9');
}

function buildBotTeam(userCards, targetOverall, templateRows = []) {
    const selected = selectBotRoster(userCards);
    const templateMap = buildTemplateMap(templateRows);
    const overalls = makeBalancedOverallValues(targetOverall);
    const botCards = {};

    POSITIONS.forEach((role, index) => {
        const player = selected[role];
        const template = templateMap.get(normalizeName(player.name));
        const overall = overalls[index];
        const position = role.toUpperCase();
        const stats = generateStats(position, overall);
        const avatarFallback = role === 'gk' ? '🥅' : role === 'pv' ? '🎯' : '⚽';
        const botAbility = chooseBotAbility(role);

        const card = {
            id: -(1001 + index),
            player_name: player.name,
            avatar: template && template.avatar ? template.avatar : avatarFallback,
            overall_rating: overall,
            rarity: rarityFromOverall(overall),
            tier: rarityFromOverall(overall),
            template_tier: rarityFromOverall(overall),
            role,
            position,
            ...stats,
            habilidade_equipada: botAbility
        };

        syncCardStats(card);
        card.baseStats = { ...card.stats };
        botCards[role] = card;
    });

    return botCards;
}

function getRewardForResult(resultLabel) {
    if (resultLabel === 'vitória') return randomInt(3, 5);
    if (resultLabel === 'derrota') return randomInt(1, 2);
    return 2; // empate: recompensa intermediária; o simulador normalmente decide no gol de ouro.
}

async function ensureHistoryTable() {
    if (!historyTablePromise) {
        historyTablePromise = (async () => {
            await query(`
                CREATE TABLE IF NOT EXISTS amistoso_match_history (
                    id BIGSERIAL PRIMARY KEY,
                    discord_id VARCHAR(32) NOT NULL,
                    team_id BIGINT NOT NULL,
                    status VARCHAR(16) NOT NULL DEFAULT 'running',
                    reward INTEGER NOT NULL DEFAULT 0,
                    result VARCHAR(12),
                    team_overall INTEGER,
                    reward_slot BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    completed_at TIMESTAMPTZ
                )
            `);

            // Compatibilidade com a tabela criada pela versão anterior do /amistoso.
            await query(`
                ALTER TABLE amistoso_match_history
                ADD COLUMN IF NOT EXISTS reward_slot BOOLEAN NOT NULL DEFAULT TRUE
            `);

            await query(`
                CREATE INDEX IF NOT EXISTS idx_amistoso_history_user_created
                ON amistoso_match_history (discord_id, created_at DESC)
            `);
        })();
    }

    try {
        await historyTablePromise;
    } catch (error) {
        historyTablePromise = null;
        throw error;
    }
}

// Reserva a vaga de recompensa dentro de uma transação. O lock na linha do
// time serializa comandos simultâneos do mesmo usuário e impede passar de 10.
// Quando as 10 vagas já foram usadas, a partida ainda pode acontecer, mas é
// gravada com reward_slot=false e não paga PC.
async function reserveMatchSlot(discordId, teamId, teamOverall) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [lockedTeamRows] = await connection.query(
            'SELECT id FROM teams WHERE id = ? AND owner_discord_id = ? FOR UPDATE',
            [teamId, discordId]
        );

        if (!lockedTeamRows || lockedTeamRows.length === 0) {
            await connection.rollback();
            return { allowed: false, reason: 'team_missing' };
        }

        const [countRows] = await connection.query(`
            SELECT COUNT(*) AS matches_used
            FROM amistoso_match_history
            WHERE discord_id = ?
              AND created_at >= NOW() - INTERVAL '60 minutes'
              AND reward_slot = TRUE
              AND status IN ('running', 'completed')
        `, [discordId]);

        const matchesUsed = Number(countRows && countRows[0] ? countRows[0].matches_used : 0);
        const rewardEligible = matchesUsed < MAX_REWARDED_MATCHES_PER_HOUR;

        let waitMs = 0;
        if (!rewardEligible) {
            const [oldestRows] = await connection.query(`
                SELECT MIN(created_at) AS oldest_match
                FROM amistoso_match_history
                WHERE discord_id = ?
                  AND created_at >= NOW() - INTERVAL '60 minutes'
                  AND reward_slot = TRUE
                  AND status IN ('running', 'completed')
            `, [discordId]);

            const oldestMatch = oldestRows && oldestRows[0] ? oldestRows[0].oldest_match : null;
            waitMs = oldestMatch
                ? Math.max(1000, new Date(oldestMatch).getTime() + WINDOW_MINUTES * 60 * 1000 - Date.now())
                : WINDOW_MINUTES * 60 * 1000;
        }

        const [insertResult] = await connection.query(`
            INSERT INTO amistoso_match_history
                (discord_id, team_id, status, reward, team_overall, reward_slot, created_at)
            VALUES (?, ?, 'running', 0, ?, ?, NOW())
            RETURNING id
        `, [discordId, teamId, teamOverall, rewardEligible]);

        const reservationId = insertResult && Number(insertResult.insertId);
        if (!reservationId) throw new Error('Não foi possível registrar a partida amistosa.');

        await connection.commit();
        return {
            allowed: true,
            reservationId,
            rewardEligible,
            matchesUsedBefore: matchesUsed,
            matchesUsedAfter: rewardEligible ? matchesUsed + 1 : matchesUsed,
            waitMs
        };
    } catch (error) {
        try { await connection.rollback(); } catch (_) { }
        throw error;
    } finally {
        connection.release();
    }
}

async function finishMatchAndPay({ reservationId, discordId, reward, result }) {
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        const [columnRows] = await connection.query(`
            SHOW COLUMNS FROM players
        `);
        const playerColumns = Array.isArray(columnRows) ? columnRows : [];
        const hasPurpleCoinsEarnedColumn = playerColumns.some((row) => {
            const fieldName = row && (row.Field || row.field || row.COLUMN_NAME || row.column_name);
            return String(fieldName || '').toLowerCase() === 'purple_coins_earned';
        });

        if (reward > 0) {
            const walletSql = hasPurpleCoinsEarnedColumn
                ? `
                    UPDATE players
                    SET purple_coins = COALESCE(purple_coins, 0) + ?,
                        purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?,
                        updated_at = NOW()
                    WHERE discord_id = ?
                `
                : `
                    UPDATE players
                    SET purple_coins = COALESCE(purple_coins, 0) + ?,
                        updated_at = NOW()
                    WHERE discord_id = ?
                `;

            const walletParams = hasPurpleCoinsEarnedColumn
                ? [reward, reward, discordId]
                : [reward, discordId];

            const [walletUpdate] = await connection.query(walletSql, walletParams);
            if (walletUpdate && walletUpdate.affectedRows === 0) {
                console.warn('[amistoso] A recompensa foi calculada, mas não houve linha da tabela players para creditar o saldo:', discordId);
            }
        }

        const [historyUpdate] = await connection.query(`
            UPDATE amistoso_match_history
            SET status = 'completed', reward = ?, result = ?, completed_at = NOW()
            WHERE id = ? AND discord_id = ? AND status = 'running'
        `, [reward, result, reservationId, discordId]);

        if (!historyUpdate || historyUpdate.affectedRows === 0) {
            throw new Error('A reserva da partida não está disponível para conclusão.');
        }

        const [balanceRows] = await connection.query(
            'SELECT purple_coins FROM players WHERE discord_id = ?',
            [discordId]
        );

        await connection.commit();
        return Number(balanceRows && balanceRows[0] ? balanceRows[0].purple_coins : 0);
    } catch (error) {
        try { await connection.rollback(); } catch (_) { }
        throw error;
    } finally {
        connection.release();
    }
}

async function markMatchFailed(reservationId, discordId) {
    if (!reservationId) return;
    try {
        await query(`
            UPDATE amistoso_match_history
            SET status = 'failed'
            WHERE id = ? AND discord_id = ? AND status = 'running'
        `, [reservationId, discordId]);
    } catch (error) {
        console.warn('[amistoso] Não foi possível marcar a partida como falha:', error.message);
    }
}

function formatWait(waitMs) {
    const totalSeconds = Math.max(1, Math.ceil(waitMs / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes > 0 ? `${minutes}min ${seconds}s` : `${seconds}s`;
}

function abilityLabel(card) {
    return card && card.habilidade_equipada ? card.habilidade_equipada : 'sem habilidade';
}

function formatMatchTime(seconds) {
    const value = Math.max(0, Math.floor(numberOr(seconds, 0)));
    const minutes = Math.floor(value / 60);
    const remainingSeconds = value % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

function getEventSide(event, userCards, botCards) {
    let side = event && event.team;
    // Em gol contra, event.team representa quem recebeu o gol no placar;
    // a identificação visual acompanha o jogador que praticou o lance.
    if (event && (event.type === 'own_goal' || event.isOwnGoal)) {
        if (event.scorerTeam === 'team1' || event.scorerTeam === 'team2') {
            side = event.scorerTeam;
        } else if (event.scorerId != null) {
            const scorerId = String(event.scorerId);
            if (Object.values(userCards || {}).some(card => String(card.id) === scorerId)) side = 'team1';
            else if (Object.values(botCards || {}).some(card => String(card.id) === scorerId)) side = 'team2';
        }
    }
    return side;
}

function formatSideMarker(event, userCards, botCards) {
    const side = getEventSide(event, userCards, botCards);
    return side === 'team1' ? '🔴' : side === 'team2' ? '🔵' : '⚪';
}

function buildSetupWarningLine({ label, coach, sponsor, estiloId, isBot = false }) {
    const warnings = [];
    if (!coach) warnings.push('Sem treinador');
    if (!sponsor) warnings.push('Sem patrocínio');
    if (!estiloId) warnings.push('Sem estilo');

    if (!warnings.length) {
        return `✅ ${label}: setup completo`;
    }

    const hint = isBot
        ? 'A IA pode continuar, mas está mais fraca sem essa base.'
        : 'Use treinador, patrocínio e estilo para ganhar buffs.';

    return `${label}: ${warnings.join(' • ')}\n💡 ${hint}`;
}

function buildLiveMatchEmbed({
    teamName,
    botName,
    teamOverall,
    botOverall,
    botCards,
    userCoach,
    botCoach,
    userSponsor,
    botSponsor,
    userEstiloId = null,
    score = { team1: 0, team2: 0 },
    lines = [],
    stats = null
}) {
    const scoreUser = Number(score.team1) || 0;
    const scoreBot = Number(score.team2) || 0;
    const parts = buildLiveParts({ lines, stats, duration: AMISTOSO_DURATION_SECONDS, previousCount: 4 });

    const lineupText = POSITIONS.map(role => {
        const card = botCards[role];
        return `**${role.toUpperCase()}** ${card.player_name} · ${card.overall_rating} OVR · ${abilityLabel(card)}`;
    }).join('\n');

    const coachText = `🔴 Seu time: ${userCoach ? `**${userCoach.nome}**` : 'Sem treinador'}\n🔵 IA: ${botCoach ? `**${botCoach.nome}**` : 'Sem treinador'}`;
    const sponsorText = `🔴 Seu time: ${sponsorDisplay(userSponsor)}\n🔵 IA: ${sponsorDisplay(botSponsor)}`;

    const { formatarEstilo } = require('../utils/estilosJogo');
    const styleText = `🔴 Seu time: **${formatarEstilo(userEstiloId)}**\n🔵 IA: **${formatarEstilo(botCards && botCards.estilo)}**`;
    const setupWarningText = [
        buildSetupWarningLine({ label: '🔴 Seu time', coach: userCoach, sponsor: userSponsor, estiloId: userEstiloId }),
        buildSetupWarningLine({ label: '🔵 IA', coach: botCoach, sponsor: botSponsor, estiloId: botCards && botCards.estilo, isBot: true })
    ].join('\n\n');

    const embed = new EmbedBuilder()
        .setColor(parts.goalNow ? 0xF1C40F : scoreUser > scoreBot ? 0x2ECC71 : scoreBot > scoreUser ? 0x8E44AD : 0x5865F2)
        .setTitle(parts.ownGoalNow ? '🤡 GOL CONTRA!' : parts.goalNow ? '⚽ GOOOOOOOL!' : '🤖 AMISTOSO CONTRA IA · AO VIVO')
        .setDescription(
            `🔴 **${teamName}**  **${scoreUser} × ${scoreBot}**  **${botName}** 🔵\n` +
            `${parts.timeLine}${parts.statsLine ? `\n${parts.statsLine}` : ''}`
        )
        .addFields({ name: '🎙️ Narração', value: parts.narrationText.slice(0, 1024), inline: false });

    if (parts.previousText) {
        embed.addFields({ name: '📣 Lances anteriores', value: parts.previousText.slice(0, 1024), inline: false });
    }

    embed.addFields(
        { name: '⚖️ Overall', value: `Seu time: **${teamOverall} OVR**\nIA: **${botOverall} OVR**`, inline: true },
        { name: '🎓 Treinadores', value: coachText, inline: true },
        { name: '🏢 Patrocínios', value: sponsorText, inline: true },
        { name: '🎭 Estilos de jogo', value: styleText, inline: false },
        { name: '⚠️ Avisos de setup', value: setupWarningText.slice(0, 1024), inline: false },
        { name: '🤖 Escalação da IA', value: lineupText.slice(0, 1024), inline: false }
    )
        .setFooter({ text: 'Amistoso não altera estatísticas oficiais.' })
        .setTimestamp();

    return embed;
}

function getAmistosoMissionDelta(missionKey, { won = false, scoredGoals = 0 } = {}) {
    const key = String(missionKey || '');
    if (key.startsWith('jogar_')) return 1;
    if (key.startsWith('ganhar_')) return won ? 1 : 0;
    if (key.startsWith('gols_')) return Math.max(0, Math.floor(Number(scoredGoals) || 0));
    return 0;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('amistoso')
        .setDescription('🤖 Jogue um amistoso contra jogadores da comunidade controlados por IA.'),

    async execute(interaction) {
        const userId = interaction.user.id;
        if (activeAmistosoUserIds.has(userId)) {
            return await interaction.reply({
                content: '⏳ Já existe um amistoso em andamento para você. Aguarde a partida atual terminar.',
                ephemeral: true
            });
        }

        const matchLease = await matchGuard.acquirePlayers([userId], 'Amistoso');
        if (!matchLease) return interaction.reply({content: matchGuard.lockMessage(await matchGuard.activeMode(userId)), ephemeral: true});
        activeAmistosoUserIds.add(userId);
        let reservationId = null;
        let rewardGranted = false;

        try {
            await interaction.deferReply();

            const team = await getTeamByOwner(interaction.user.id);
            if (!team || !team.id) {
                return await interaction.editReply({
                    content: '❌ Você ainda não tem um time registrado. Use `/registrartime` primeiro.'
                });
            }

            const renewal = await patrocinioV2.getSponsorRenewalRequirement(team.id);
            if (renewal) {
                const notice = patrocinioV2.sponsorRenewalMessage(renewal, '/amistoso');
                // /amistoso usa uma resposta pública para o placar. O bloqueio
                // de renovação, porém, é privado e não deve deixar placeholder.
                let deleted = false;
                try { await interaction.deleteReply(); deleted = true; } catch (_) { }
                return deleted
                    ? interaction.followUp({ content: notice, ephemeral: true })
                    : interaction.editReply({ content: notice, embeds: [], components: [] });
            }

            const userCards = await buildUserTeamCards(team);
            if (!userCards) {
                return await interaction.editReply({
                    content: '❌ Seu time precisa estar completo (GK, VL e PV). Use `/escalar` para montar a escalação.'
                });
            }

            const teamOverall = calculateTeamOverall(userCards);
            const [userCoachId, templateRows, userSponsor] = await Promise.all([
                getUserCoachId(interaction.user.id),
                getAllTemplates(),
                getTeamSponsor(team)
            ]);
            const botSponsor = await getRandomBotSponsor(userSponsor?.code || null);

            // A IA vem um ponto acima no OVR (quando possível) e recebe uma
            // pequena vantagem nos atributos decisivos para não ser presa fácil.
            const botTargetOverall = Math.min(99, teamOverall + 1);
            const botCards = buildBotTeam(userCards, botTargetOverall, templateRows || []);
            applyBotDifficulty(botCards);
            // 🎭 A IA joga com um estilo sorteado (o seu é o que você escolheu no /estilo)
            const estilosLib = require('../utils/estilosJogo');
            const botEstiloId = chooseBotStyle();
            estilosLib.applyStyleToCards(botCards, botEstiloId);
            const userEstiloId = team.estilo_jogo;

            // Cada lado tem sua própria comissão técnica e patrocínio.
            const userCoach = applyCoachBuffs(userCards, userCoachId);
            const botCoach = applyCoachBuffs(botCards, chooseBotCoach(userCoachId));
            applySponsorBuffs(userCards, userSponsor);
            require('../utils/estilosJogo').applyStyleToCards(userCards, team.estilo_jogo); // 🎭 só o seu time tem estilo
            applySponsorBuffs(botCards, botSponsor);
            const botOverall = calculateTeamOverall(botCards);

            await ensureHistoryTable();
            const reservation = await reserveMatchSlot(
                interaction.user.id,
                team.id,
                teamOverall
            );

            if (!reservation.allowed) {
                return await interaction.editReply({
                    content: '❌ Não consegui confirmar seu time no banco de dados. Tente novamente.'
                });
            }
            reservationId = reservation.reservationId;

            const userTeamName = team.name || interaction.user.username || 'Seu time';
            const botName = `IA • Nível ${botOverall}`;

            // Substitui o estado "JojosTeamLegends está pensando" por uma mensagem
            // de partida ao vivo antes de iniciar a simulação.
            await interaction.editReply({
                embeds: [buildLiveMatchEmbed({
                    teamName: userTeamName,
                    botName,
                    teamOverall,
                    botOverall,
                    botCards,
                    userCoach,
                    botCoach,
                    userSponsor,
                    botSponsor,
                    userEstiloId
                })]
            });

            // O /desafiar aguarda 1 segundo antes de iniciar a simulação.
            await new Promise(resolve => setTimeout(resolve, 1000));

            // O simulador chama onUpdate a cada lance. Como a implementação da
            // engine não aguarda callbacks assíncronos, serializamos os edits para
            // impedir que atualizações antigas sobrescrevam as mais recentes.
            let liveUpdateQueue = Promise.resolve();
            const commentator = createCommentator({
                userCards,
                botCards,
                duration: AMISTOSO_DURATION_SECONDS
            });
            const onMatchUpdate = (update) => {
                try {
                    commentator.narrate(update);
                } catch (error) {
                    console.warn('[amistoso] Falha ao narrar lance:', error.message);
                }

                const snapshot = {
                    score: {
                        team1: Number(update && update.score && update.score.team1) || 0,
                        team2: Number(update && update.score && update.score.team2) || 0
                    },
                    lines: commentator.getLines(),
                    stats: commentator.getStats()
                };

                const isFinalEvent = !!(
                    update &&
                    typeof update.index === 'number' &&
                    typeof update.totalEvents === 'number' &&
                    update.index === update.totalEvents - 1
                );

                // Não publicar o placar final no 'ao vivo': o resultado final fica
                // reservado para o embed de resumo da partida, evitando esse "resultado
                // já aparecendo no render" antes do encerramento da simulação.
                if (isFinalEvent) {
                    return;
                }

                liveUpdateQueue = liveUpdateQueue
                    .then(() => interaction.editReply({
                        embeds: [buildLiveMatchEmbed({
                            teamName: userTeamName,
                            botName,
                            teamOverall,
                            botOverall,
                            botCards,
                            userCoach,
                            botCoach,
                            userSponsor,
                            botSponsor,
                            userEstiloId,
                            score: snapshot.score,
                            lines: snapshot.lines,
                            stats: snapshot.stats
                        })]
                    }))
                    .catch(error => {
                        console.warn('[amistoso] Falha ao atualizar placar ao vivo:', error.message);
                    });
            };

            const result = await simulateMatchRealtime(
                userCards,
                botCards,
                userTeamName,
                botName,
                onMatchUpdate,
                {
                    stepMs: 700,
                    initialDelay: 1500,
                    durationSeconds: AMISTOSO_DURATION_SECONDS,
                    getStepMs: getAmistosoStepMs
                }
            );

            // Aguarda os edits assíncronos pendentes antes de publicar o resultado final.
            await liveUpdateQueue;

            if (!result || !result.score || !Number.isFinite(Number(result.score.team1)) || !Number.isFinite(Number(result.score.team2))) {
                throw new Error('O simulador não retornou um placar válido.');
            }

            const scoreUser = Number(result.score.team1);
            const scoreBot = Number(result.score.team2);

            // 📊 Registro detalhado para o painel (nunca interrompe a partida)
            require('../utils/matchLog').logMatch({
                kind: 'amistoso', cards1: userCards, cards2: botCards, result,
                name1: userTeamName, name2: botName, p1Id: interaction.user.id, p2Id: null,
                coach1: userCoach, coach2: botCoach, sponsor1: userSponsor, sponsor2: botSponsor,
                style1: userEstiloId, style2: botCards.estilo, durationSeconds: AMISTOSO_DURATION_SECONDS,
                meta: { sponsorMetrics: result.sponsorMetrics || {}, rewardEligible: Boolean(reservation.rewardEligible) }
            });
            const won = scoreUser > scoreBot;
            const draw = scoreUser === scoreBot;
            const resultLabel = won ? 'vitória' : draw ? 'empate' : 'derrota';
            const baseReward = reservation.rewardEligible ? getRewardForResult(resultLabel) : 0;
            const reward = reservation.rewardEligible ? Math.ceil(baseReward * 1.05) : 0;

            let newBalance = await finishMatchAndPay({
                reservationId,
                discordId: interaction.user.id,
                reward,
                result: resultLabel
            });
            rewardGranted = true;

            // O patrocinador paga o pequeno bônus por partida ao jogador humano; a IA nunca recebe PC.
            const sponsorMatchBonus = (userSponsor && reservation.rewardEligible)
                ? await patrocinioV2.awardSponsorMatchBonus(interaction.user.id, userSponsor, won ? 'win' : 'loss', 'amistoso')
                : 0;
            if (sponsorMatchBonus > 0) {
                const [freshBalance] = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [interaction.user.id]);
                newBalance = Number(freshBalance?.purple_coins || newBalance);
            }

            // Somente os dez amistosos remunerados da janela móvel de 60 minutos contam para missões.
            if (reservation.rewardEligible) {
                try {
                    const missionModel = require('../database/models/mission');
                    const mission = await missionModel.getPlayerActiveMission(interaction.user.id);
                    const missionKey = String(mission?.missao_key || '');
                    if (mission && !mission.recompensa_resgatada) {
                        const missionDef = (require('./missao').MISSIONS || []).find(item => item.key === missionKey);
                        const createdAt = mission.created_at ? new Date(mission.created_at).getTime() : Date.now();
                        const missionIsActive = Number.isFinite(createdAt) && Date.now() - createdAt <= 2 * 60 * 60 * 1000;
                        const scoredGoals = (result.events || []).filter(event => event?.type === 'goal' && event.team === 'team1' && !event.isOwnGoal).length;
                        const delta = getAmistosoMissionDelta(missionKey, { won, scoredGoals });
                        if (missionIsActive && delta > 0) {
                            await missionModel.incrementPlayerMission(interaction.user.id, missionKey, delta, missionDef?.goal || null);
                        }
                    }
                } catch (missionError) {
                    console.warn('[amistoso] Não foi possível avançar missão de partidas:', missionError.message);
                }
            }

            const matchesUsed = reservation.matchesUsedAfter;
            const matchesRemaining = Math.max(0, MAX_REWARDED_MATCHES_PER_HOUR - matchesUsed);
            const resultTitle = won ? '🏆 Você venceu!' : draw ? '🤝 Empate!' : '🤖 A IA venceu desta vez.';
            const matchSummary = summarizeMatch(result.events, userCards, botCards);
            const finalStats = commentator.getStats();
            const dash = (value) => value || '—';
            const teamBlock = (side) =>
                `**Gols:** ${dash(matchSummary.goals(side))}\n` +
                `**Ass:** ${dash(matchSummary.assists(side))}\n` +
                `**Gols contra:** ${dash(matchSummary.ownGoals(side))}`;
            const userBlockName = `🔴 TIME ${String(userTeamName).toUpperCase()}`;
            const botBlockName = `🔵 TIME ${String(botName).toUpperCase()}`;
            const statsValue =
                `🎯 Chutes: 🔴 **${finalStats.team1.shots}** × **${finalStats.team2.shots}** 🔵\n` +
                `🧤 Defesas: 🔴 **${finalStats.team1.saves}** × **${finalStats.team2.saves}** 🔵`;

            const lineupText = POSITIONS.map(role => {
                const card = botCards[role];
                return `**${role.toUpperCase()}** ${card.player_name} · ${card.overall_rating} OVR · ${abilityLabel(card)}`;
            }).join('\n');

            const jojoResult = require('../utils/jojoscore').buildRatings(userCards,botCards,result.events,result.score,result.jojoActions,{durationSeconds:AMISTOSO_DURATION_SECONDS});
            const embed = new EmbedBuilder()
                .setColor(won ? 0x2ECC71 : 0x8E44AD)
                .setTitle('🤖 AMISTOSO CONTRA IA')
                .setDescription(
                    `**${team.name || 'Seu time'}**  ${scoreUser} × ${scoreBot}  **${botName}**\n` +
                    `${resultTitle}`
                )
                .addFields(
                    { name: '⚖️ Overall', value: `Seu time: **${teamOverall} OVR**\nIA: **${botOverall} OVR**`, inline: true },
                    { name: '💜 Recompensa', value: `${reward > 0 ? `**+${reward} PC** (base +5%)` : '**0 PC**\nLimite de recompensas atingido'}${sponsorMatchBonus ? `\n🏢 Patrocínio: **+${sponsorMatchBonus} PC**` : ''}`, inline: true },
                    { name: '💰 Saldo', value: `**${newBalance.toLocaleString('pt-BR')} PC**`, inline: true },
                    { name: userBlockName.slice(0, 256), value: teamBlock('team1').slice(0, 1024), inline: false },
                    { name: botBlockName.slice(0, 256), value: teamBlock('team2').slice(0, 1024), inline: false },
                    { name: '📊 Estatísticas', value: statsValue, inline: false },
                    { name:'🌟 JOJOSCORE · NOTAS FINAIS',value:require('../utils/jojoscore').formatRatings(jojoResult,{team1:userTeamName,team2:botName}),inline:false },
                    { name: '🎭 Estilos de jogo', value: `🔴 Seu time: **${require('../utils/estilosJogo').formatarEstilo(userEstiloId)}**\n🔵 IA: **${require('../utils/estilosJogo').formatarEstilo(botCards.estilo)}**`, inline: false },
                    { name: '🤖 Escalação da IA', value: lineupText.slice(0, 1024), inline: false },
                    { name: '🎓 Treinadores', value: `🔴 Seu time: ${userCoach ? `**${userCoach.nome}**` : 'Sem treinador'}\n🔵 IA: ${botCoach ? `**${botCoach.nome}**` : 'Sem treinador'}`, inline: true },
                    { name: '🏢 Patrocínios', value: `🔴 Seu time: ${sponsorDisplay(userSponsor)}\n🔵 IA: ${sponsorDisplay(botSponsor)}`.slice(0, 1024), inline: true },
                    {
                        name: '⏱️ Limite de recompensas',
                        value: reservation.rewardEligible
                            ? `**${matchesUsed}/${MAX_REWARDED_MATCHES_PER_HOUR}** partidas remuneradas nesta janela móvel de 60 minutos\n${matchesRemaining} vaga(s) restante(s)`
                            : `**${MAX_REWARDED_MATCHES_PER_HOUR}/${MAX_REWARDED_MATCHES_PER_HOUR}** partidas remuneradas usadas\nVocê ainda pode jogar, mas este amistoso não rende PC. Próxima vaga em aproximadamente **${formatWait(reservation.waitMs)}**.`,
                        inline: false
                    }
                )
                .setFooter({ text: 'Somente os 10 amistosos remunerados por janela móvel de 60 min contam para missões e recebem +5% de PC-base. A IA não recebe PC.' })
                .setTimestamp();

            const sent = await interaction.editReply({ embeds: [embed] });

            // Aviso curto privado, marcando o próprio jogador. O resultado detalhado
            // permanece no canal; uma falha nesta notificação não altera a recompensa.
            try {
                await interaction.followUp({
                    content: `<@${interaction.user.id}> ${won ? '🏆 Vitória' : draw ? '🤝 Empate' : '💔 Derrota'} no amistoso! **${scoreUser} × ${scoreBot}** contra a IA. 💜 **+${reward + sponsorMatchBonus} PC**.`,
                    ephemeral: true,
                    allowedMentions: { users: [interaction.user.id] }
                });
            } catch (notifyError) {
                console.warn('[amistoso] Falha no aviso privado do resultado:', notifyError.message);
            }

            // 💡 Dica privada (ephemeral) depois da partida — no máximo 1 a cada 15 min
            await require('../utils/dicasPosJogo').enviarDicaPosJogo(interaction, {
                userId: interaction.user.id,
                scoreFor: scoreUser,
                scoreAgainst: scoreBot,
                coach: userCoach || userCoachId,
                sponsor: userSponsor,
                estiloId: userEstiloId,
                cards: userCards
            });
            return sent;
        } catch (error) {
            console.error('[amistoso] Erro:', error);
            if (reservationId && !rewardGranted) {
                await markMatchFailed(reservationId, interaction.user.id);
            }

            const message = rewardGranted
                ? '✅ O amistoso foi concluído e a recompensa foi creditada, mas houve um problema ao exibir o resultado. Confira seu saldo com `/purplecoins`.'
                : '❌ Não foi possível concluir o amistoso. Nenhuma recompensa foi concedida.';
            try {
                if (interaction.deferred || interaction.replied) {
                    await interaction.editReply({ content: message, embeds: [] });
                } else {
                    await interaction.reply({ content: message, ephemeral: true });
                }
            } catch (_) { }
        } finally {
            activeAmistosoUserIds.delete(userId);
            matchLease.release();
        }
    },

    // Exportados para testes locais; não são usados pelo carregador de comandos.
    __test: {
        normalizeName,
        makeBalancedOverallValues,
        selectBotRoster,
        buildBotTeam,
        chooseBotCoach,
        chooseBotStyle,
        applyCoachBuffs,
        applySponsorBuffs,
        applyBotDifficulty,
        getEventSide,
        formatSideMarker,
        buildLiveMatchEmbed,
        getRewardForResult,
        getAmistosoMissionDelta,
        MAX_REWARDED_MATCHES_PER_HOUR,
        BOT_ROSTER
    }
};
