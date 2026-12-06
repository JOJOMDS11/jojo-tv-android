// Grava cada partida (amistoso, desafiar e Torre/arena) na tabela match_log para o painel jojosdtadmin.
// NUNCA interrompe a partida: qualquer erro é engolido (só um aviso no console).
// Crie a tabela antes: supabase/20261101_match_log.sql
const { query } = require('../database/connection');

const ROLES = ['gk', 'vl', 'pv'];
const EV_CODE = { goal: 'g', own_goal: 'o', shot: 's', miss: 'm', blocked: 'b' };
let warned = false;

const int = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };
const str = (v, max) => (v === undefined || v === null || v === '' ? null : String(v).slice(0, max));

function abilityOf(card) {
    return card && (card.habilidade_equipada || card.habilidade) ? String(card.habilidade_equipada || card.habilidade) : null;
}
function emptyStat() { return { goals: 0, assists: 0, shots: 0, on_target: 0, saves: 0, blocked: 0, missed: 0, own_goals: 0 }; }

function roleById(cards, id) {
    if (id === null || id === undefined) return null;
    for (const r of ROLES) if (cards && cards[r] && cards[r].id != null && String(cards[r].id) === String(id)) return r;
    return null;
}

function snapshot(cards, stats) {
    return ROLES.filter(r => cards && cards[r]).map(r => {
        const c = cards[r];
        return {
            role: r,
            card_id: c.id != null ? c.id : null,
            name: str(c.player_name, 60),
            ovr: int(c.overall_rating),
            rarity: str(c.rarity || c.tier, 30),
            ability: abilityOf(c),
            ...stats[r]
        };
    });
}

async function logMatch(o) {
    try {
        const { kind, cards1, cards2, result } = o || {};
        if (!kind || !cards1 || !cards2 || !result || !result.score) return;

        const sides = { team1: { cards: cards1 }, team2: { cards: cards2 } };
        const st = { team1: { gk: emptyStat(), vl: emptyStat(), pv: emptyStat() }, team2: { gk: emptyStat(), vl: emptyStat(), pv: emptyStat() } };
        const tot = { team1: { shots: 0, on_target: 0, saves: 0, blocked: 0, missed: 0, own_goals: 0 }, team2: { shots: 0, on_target: 0, saves: 0, blocked: 0, missed: 0, own_goals: 0 } };
        const other = (t) => (t === 'team1' ? 'team2' : 'team1');
        const events = [];
        let maxT = 0;

        for (const ev of (result.events || [])) {
            const code = EV_CODE[ev && ev.type];
            if (!code) continue;
            const t = ev.team === 'team2' ? 'team2' : 'team1';
            const time = int(ev.time) || 0;
            if (time > maxT) maxT = time;

            if (code === 'o') {
                // scorerTeam = time de quem fez o gol contra; sem ele, é o oposto do time que ganhou o gol
                const ownerSide = ev.scorerTeam ? (ev.scorerTeam === 'team2' ? 'team2' : 'team1') : other(t);
                const role = roleById(sides[ownerSide].cards, ev.scorerId);
                tot[ownerSide].own_goals++;
                if (role) st[ownerSide][role].own_goals++;
                events.push([time, 'o', ownerSide === 'team1' ? 1 : 2, role, null]);
                continue;
            }

            const role = roleById(sides[t].cards, ev.scorerId);
            tot[t].shots++;
            if (role) st[t][role].shots++;
            let assistRole = null;
            if (code === 'g') {
                tot[t].on_target++; if (role) st[t][role].on_target++;
                if (role) st[t][role].goals++;
                assistRole = roleById(sides[t].cards, ev.assisterId);
                if (assistRole) st[t][assistRole].assists++;
            } else if (code === 's') {
                tot[t].on_target++; if (role) st[t][role].on_target++;
                tot[other(t)].saves++; st[other(t)].gk.saves++;
            } else if (code === 'm') {
                tot[t].missed++; if (role) st[t][role].missed++;
            } else if (code === 'b') {
                // chute do atacante que foi bloqueado (não é o bloqueio do defensor)
                tot[t].blocked++; if (role) st[t][role].blocked++;
            }
            events.push([time, code, t === 'team1' ? 1 : 2, role, assistRole]);
        }

        const s1 = int(result.score.team1) || 0;
        const s2 = int(result.score.team2) || 0;
        const winner = s1 > s2 ? 1 : s2 > s1 ? 2 : 0; // 0 = empate (não conta como vitória de ninguém)
        const dur = int(o.durationSeconds);
        const goldenGoal = dur ? maxT > dur : false;
        const durationS = dur ? Math.max(dur, maxT) : (maxT || null); // duração real (inclui prorrogação)
        const ovr = (cards) => { try { return int(require('./matchSimulator').calculateTeamOverall(cards)); } catch (_) { return null; } };
        const coachName = (c) => (c && typeof c === 'object' ? (c.id || c.nome) : c) || null;
        const sponsorName = (s) => (s && typeof s === 'object' ? s.nome : s) || null;
        const ab = (cards, r) => str(abilityOf(cards && cards[r]), 40);

        // O JOJOSCORE da partida e calculado pelo Mainbot na conclusao, nao pelo DTAdmin.
        // Inclui os dois lados somente no snapshot da partida; notas da IA nunca entram
        // nas tabelas/rankings oficiais nem em jojo_exhibition_card_ratings.
        let matchRatings = null;
        try {
            matchRatings = require('./jojoscore').buildRatings(
                cards1, cards2, result.events || [], result.score, result.jojoActions || {},
                { durationSeconds: o.durationSeconds }
            );
        } catch (ratingError) {
            console.warn('[matchLog] Sem nota para o snapshot: ' + ratingError.message);
        }
        const logMeta = { ...(o.meta && typeof o.meta === 'object' && !Array.isArray(o.meta) ? o.meta : {}) };
        if (matchRatings && Array.isArray(matchRatings.entries)) {
            logMeta.jojoscore_match_ratings = matchRatings.entries
                .filter(e => ['team1', 'team2'].includes(e.side) &&
                    ['GK', 'VL', 'PV'].includes(e.position) &&
                    Number.isFinite(Number(e.rating)))
                .map(e => ({
                    side: e.side === 'team1' ? 1 : 2,
                    position: e.position,
                    card_id: Number.isSafeInteger(Number(e.cardId)) ? Number(e.cardId) : null,
                    rating: Number(e.rating),
                    is_mvp: Boolean(e.isMvp)
                }));
        }

        const logWrite = await query(
            `INSERT INTO match_log (
                kind, p1_discord_id, p2_discord_id, p1_team, p2_team, score1, score2, winner, golden_goal, duration_s,
                p1_style, p2_style, p1_coach, p2_coach, p1_sponsor, p2_sponsor, p1_ovr, p2_ovr,
                p1_shots, p2_shots, p1_on_target, p2_on_target, p1_saves, p2_saves, p1_blocked, p2_blocked, p1_missed, p2_missed, p1_own_goals, p2_own_goals,
                p1_gk_ability, p1_vl_ability, p1_pv_ability, p2_gk_ability, p2_vl_ability, p2_pv_ability,
                p1_cards, p2_cards, events, meta
            ) VALUES (?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?, ?::jsonb,?::jsonb,?::jsonb,?::jsonb)`,
            [
                kind, str(o.p1Id, 32), str(o.p2Id, 32), str(o.name1, 120), str(o.name2, 120), s1, s2, winner, goldenGoal, durationS,
                str(o.style1 !== undefined ? o.style1 : cards1.estilo, 30), str(o.style2 !== undefined ? o.style2 : cards2.estilo, 30),
                str(coachName(o.coach1), 30), str(coachName(o.coach2), 30), str(sponsorName(o.sponsor1), 80), str(sponsorName(o.sponsor2), 80),
                ovr(cards1), ovr(cards2),
                tot.team1.shots, tot.team2.shots, tot.team1.on_target, tot.team2.on_target, tot.team1.saves, tot.team2.saves,
                tot.team1.blocked, tot.team2.blocked, tot.team1.missed, tot.team2.missed, tot.team1.own_goals, tot.team2.own_goals,
                ab(cards1, 'gk'), ab(cards1, 'vl'), ab(cards1, 'pv'), ab(cards2, 'gk'), ab(cards2, 'vl'), ab(cards2, 'pv'),
                JSON.stringify(snapshot(cards1, st.team1)), JSON.stringify(snapshot(cards2, st.team2)),
                JSON.stringify(events), JSON.stringify(logMeta)
            ]
        );
        // Registra notas opcionais para o painel sem tocar nos contadores oficiais.
        // O ID real de match_log impede eventos duplicados, inclusive em rematches.
        // Continua sendo somente para cartas do jogador: a IA e ignorada.
        if ((kind === 'amistoso' || kind === 'arena') && Number(logWrite?.insertId) > 0 && o.p1Id) {
            try {
                const jojo = require('./jojoscore');
                const rated = matchRatings || jojo.buildRatings(cards1,cards2,result.events,result.score,result.jojoActions,
                    { durationSeconds: o.durationSeconds });
                await jojo.recordExhibition({
                    matchKey: (kind === 'arena' ? 'torre:' : 'amistoso:') + String(logWrite.insertId),
                    kind: kind === 'arena' ? 'torre' : 'amistoso',
                    userId: o.p1Id,
                    score: result.score,
                    rated
                });
            } catch (extraError) {
                console.warn('[matchLog] Nota extra nao registrada: '+extraError.message);
            }
        }
    } catch (e) {
        if (!warned) {
            warned = true;
            console.warn('[matchLog] Não foi possível gravar a partida (a tabela match_log existe? rode supabase/20261101_match_log.sql):', e && e.message ? e.message : e);
        }
    }
}

module.exports = { logMatch };
