// Utilitários para influência dos stats por posição
function getGKStatInfluence(gk) {
    if (!gk) return 0;
    // GK: POS (interceptar/receber passes), SAI (passes), DEF (defesa), DRIBLE (sair jogando)
    // Peso: DEF 40%, POS 20%, SAI 20%, DRIBLE 20%
    return (
        (Number(gk.def) || 0) * 0.4 +
        (Number(gk.pos) || 0) * 0.2 +
        (Number(gk.sai) || 0) * 0.2 +
        (Number(gk.drible) || 0) * 0.2
    );
}

function getVLStatInfluence(vl) {
    if (!vl) return 0;
    // VL: DEF (bloquear/interceptar), DRIBLE (passes/finalizar), PASSE (assist), FINALIZACAO (gol)
    // Peso: DEF 30%, DRIBLE 25%, PASSE 25%, FINALIZACAO 20%
    return (
        (Number(vl.def) || 0) * 0.3 +
        (Number(vl.drible) || 0) * 0.25 +
        (Number(vl.passe) || 0) * 0.25 +
        (Number(vl.finalizacao) || 0) * 0.2
    );
}

function getPVStatInfluence(pv) {
    if (!pv) return 0;
    // PV: POS (receber bola), DRIBLE (criar jogada), PASSE (tabelar/assist), FINALIZACAO (gol)
    // Peso: FINALIZACAO 35%, DRIBLE 25%, POS 20%, PASSE 20%
    return (
        (Number(pv.finalizacao) || 0) * 0.35 +
        (Number(pv.drible) || 0) * 0.25 +
        (Number(pv.pos) || 0) * 0.2 +
        (Number(pv.passe) || 0) * 0.2
    );
}

// Minimal match simulator - single, clean implementation

function calculateTeamOverall(cards) {
    if (!cards || Object.keys(cards).length === 0) return 50;
    const arr = Object.values(cards || {});
    const total = arr.reduce((s, c) => s + (Number(c.overall_rating) || 0), 0);
    return Math.max(1, Math.floor(total / (arr.length || 1)));
}

// Simple ability multipliers (tunable). Values are multiplicative bonuses to relevant stat groups.
const HABILIDADE_EFFECTS = {
    'Muralha': { scope: 'def', multiplier: 0.15 },
    'GK Libero': { scope: 'saidaDeBola', multiplier: 0.18 },
    'GK Skill': { scope: 'drible', multiplier: 0.12, extraDefInDuels: 0.10 },
    'Maestro': { scope: 'passe', multiplier: 0.16 },
    'Pitbull': { scope: 'def', multiplier: 0.18 },
    'Box to Box': { scope: 'finalizacao', multiplier: 0.10 },
    'Matador': { scope: 'finalizacao', multiplier: 0.20 },
    'Falso 9': { scope: 'posicionamento', multiplier: 0.14 },
    'Ponta': { scope: 'drible', multiplier: 0.16 }
};

// Helper used by older/deployed versions: format seconds to M:SS
function displayTime(seconds) {
    const sec = Number(seconds) || 0;
    const minutes = Math.floor(sec / 60);
    const remaining = sec % 60;
    return `${minutes}:${String(remaining).padStart(2, '0')}`;
}

function getRandomPlayer(cards, preferPV = false) {
    const arr = Object.values(cards || {});
    if (!arr.length) return { player_name: 'Jogador Genérico', avatar: '⚽', id: null, role: null };
    let pick;
    if (preferPV && cards.pv) {
        // 60% de chance de ser o PV
        if (Math.random() < 0.6) pick = cards.pv;
        else pick = arr[Math.floor(Math.random() * arr.length)];
    } else {
        pick = arr[Math.floor(Math.random() * arr.length)];
    }
    // determine role by comparing reference to known positions (gk, vl, pv)
    let role = null;
    try {
        if (cards && cards.gk && pick && cards.gk.id === pick.id) role = 'gk';
        else if (cards && cards.vl && pick && cards.vl.id === pick.id) role = 'vl';
        else if (cards && cards.pv && pick && cards.pv.id === pick.id) role = 'pv';
    } catch (e) { /* ignore */ }
    return Object.assign({}, pick, { role });
}

// Apply ability multipliers silently. options: { applyAbilities: true/false, logAbilities: true/false }
function applyAbilityMultipliers(player, opponentGK, baseContext = {}, options = {}) {
    try {
        if (!options.applyAbilities) return { playerMultiplier: 1, gkMultiplier: 1 };
        const abil = player && (player.habilidade_equipada || player.habilidade) ? (player.habilidade_equipada || player.habilidade) : null;
        let playerMultiplier = 1;
        let gkMultiplier = 1;
        if (abil && HABILIDADE_EFFECTS[abil]) {
            const ef = HABILIDADE_EFFECTS[abil];
            // apply multiplier to the stat used in context: baseContext.type = 'finalizacao'|'def'|'passe' etc.
            if (ef.scope && baseContext.type && ef.scope === baseContext.type) {
                playerMultiplier += ef.multiplier;
            }
            // special: Muralha and GK Skill affect GK save power
            if (abil === 'Muralha') gkMultiplier += (HABILIDADE_EFFECTS['Muralha'].multiplier || 0);
            if (abil === 'GK Skill' && baseContext.duel) gkMultiplier += (HABILIDADE_EFFECTS['GK Skill'].extraDefInDuels || 0);
            if (options.logAbilities) console.debug('Ability applied', abil, { playerMultiplier, gkMultiplier, playerId: player && player.id });
        }
        return { playerMultiplier, gkMultiplier };
    } catch (e) { return { playerMultiplier: 1, gkMultiplier: 1 }; }
}

function simulateMatch(team1Cards = {}, team2Cards = {}, team1Name = 'Time 1', team2Name = 'Time 2', bordas1 = {}, bordas2 = {}) {
    const events = [];
    let s1 = 0, s2 = 0;

    const baseProb = 0.04;
    const over1 = calculateTeamOverall(team1Cards);
    const over2 = calculateTeamOverall(team2Cards);
    const bias1 = (over1 - over2) / 100; // Calcula o bias baseado na diferença de overall
    const bias2 = (over2 - over1) / 100; // Calcula o bias para o time 2

    // 🎨 BÔNUS SECRETO P2W DAS BORDAS (5% por posição)
    // Aplicado apenas se a carta tiver borda equipada
    function aplicarBonusBorda(player, bordas) {
        if (!player || !player.id || !bordas || !bordas[player.id]) return 1;
        
        // 5% de bônus baseado na posição
        if (player.role === 'gk') {
            // GK: +5% defesa (reduz chances de gol adversário)
            return 1.05;
        } else if (player.role === 'vl') {
            // VL: +5% roubo de bola e bloqueio de assistências
            return 1.05;
        } else if (player.role === 'pv') {
            // PV: +5% finalização (aumenta chances de gol)
            return 1.05;
        }
        return 1;
    }


    // Emojis para cada ação
    const EMOJIS = {
        goal: '⚽',
        own_goal: '🤣',
        shot: '💥',
        miss: '❌',
        blocked: '🛡️',
        save: '🧤',
        assist: '🎯'
    };

    const GOAL_PHRASES = [
        'DE CORTADAAAAAAAAAAAA',
        'DE TABELAAAAAAAAAAA',
        'MIGUEEEEEEEL',
        'SEMANAAAAAAAL',
        'ESSA NEM O BLACK RUITO NO AUGE PEGAVA',
        'TOMOU GOL DO PAI DE VOCES',
        'QUE GOLAÇO, MEU AMIGO!'
    ];
    const MISS_PHRASES = [
        'PERDEU UMA INCRÍVEL!',
        'CHUTOU PRA FORA!',
        'QUE CHANCE DESPERDIÇADA!',
        'Bateu mal, foi longe!',
        'A bola saiu raspando!',
        'Tentou, mas não deu!'
    ];
    const SAVE_PHRASES = [
        'DEFESAÇA DO GOLEIRO!',
        'QUE DEFESA!',
        'GOLEIRO SALVOU!',
        'DEFENDEU NO REFLEXO!',
        'QUE PAREDÃO!',
        'GOLEIRO TÁ INSPIRADO!'
    ];
    const BLOCKED_PHRASES = [
        'BLOQUEADO NA HORA H!',
        'DEFESA FECHOU O ESPAÇO!',
        'A ZAGA TRAVOU!',
        'BLOQUEIO PERFEITO!'
    ];
    const ASSIST_PHRASES = [
        'com aquele velho passe da parede',
        'que passe foi esse?',
        'deu o passe na medida para',
        'deixou na cara do gol para',
        'assistência perfeita de'
    ];
    const OWN_GOAL_PHRASES = [
        'heterio é voce',
        'KIMIKAAAAAAAADA!',
        'ih, deu fake!',
        'PARECEU O BOOM EIN!',
        'NÃO É PRA ESSELADO!'
    ];


    // FRENÉTICO: Reduzir intervalo para 15s e aumentar tentativas (6~10 por time)
    for (let sec = 15; sec <= 360; sec += 15) {
        // 6-10 tentativas por time por slot de 15s
        const attemptsTeam1 = 6 + Math.floor(Math.random() * 5); // 6~10
        const attemptsTeam2 = 6 + Math.floor(Math.random() * 5); // 6~10

        // --- TIME 1 ---
        for (let a = 0; a < attemptsTeam1; a++) {
            // Para gol contra, qualquer jogador pode ser sorteado (inclusive adversário)
            const allPlayers = { ...team1Cards, ...team2Cards };
            const isOwnGoal = Math.random() < 0.03;
            const scorer = isOwnGoal ? getRandomPlayer(allPlayers) : getRandomPlayer(team1Cards, true);
            let scorerStat = 50;
            if (scorer.role === 'pv') scorerStat = getPVStatInfluence(scorer);
            else if (scorer.role === 'vl') scorerStat = getVLStatInfluence(scorer);
            else if (scorer.role === 'gk') scorerStat = getGKStatInfluence(scorer);
            scorerStat = Math.max(1, Math.min(100, scorerStat));
            // apply ability multipliers silently
            const abilContext = { type: scorer.role === 'pv' ? 'finalizacao' : scorer.role === 'vl' ? 'passe' : scorer.role === 'gk' ? 'def' : null, duel: false };
            const abilMult = applyAbilityMultipliers(scorer, team2Cards && team2Cards.gk ? team2Cards.gk : null, abilContext, { applyAbilities: true, logAbilities: false });
            const effectiveScorerStat = Math.max(1, Math.min(100, scorerStat * abilMult.playerMultiplier));
            // Determine upset chance based on rating gap: if opposite team much stronger, increase upset chance for this underdog
            const gap = Math.abs(over1 - over2);
            // default upset chance per attempt
            let upsetChance = 0.02;
            // if difference >= 10 points, underdog attempts get a higher upset chance (30%)
            if (gap >= 10) {
                // decide which team is underdog for this attempt
                const isUnderdog = bias1 < 0; // bias1 < 0 means team1 is weaker
                if (isUnderdog) upsetChance = 0.30;
            }
            const upsetBoost = (Math.random() < upsetChance) ? 0.12 : 0;
            const prob = Math.min(0.95, Math.max(0.01, baseProb + (effectiveScorerStat - 50) * 0.01 + 0.02 + upsetBoost));
            if (Math.random() < prob) {
                // Gol contra se o scorer está no time adversário
                const isOwn = isOwnGoal && scorer && team2Cards && Object.values(team2Cards).some(p => p && p.id === scorer.id);
                let shotRoll = Math.random();
                if (scorer.role === 'pv') shotRoll += 0.12;
                if (scorer.role === 'pv' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.002;
                if (scorer.role === 'vl' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.0015;
                const opponentGK = team2Cards && team2Cards.gk ? team2Cards.gk : { player_name: 'Goleiro', id: null };
                let gkStat = getGKStatInfluence(opponentGK);
                gkStat = Math.max(1, Math.min(100, gkStat));
                // apply GK ability multipliers (opponentGK) and any attacker effect on GK
                const gkMultObj = applyAbilityMultipliers(opponentGK, scorer, { type: 'def', duel: false }, { applyAbilities: true, logAbilities: false });
                // also consider scorer's ability affecting GK
                const attackerAbl = applyAbilityMultipliers(scorer, opponentGK, { type: abilContext.type, duel: false }, { applyAbilities: true, logAbilities: false });
                const gkBordaBonus = aplicarBonusBorda(opponentGK, bordas2); // 🎨 BÔNUS SECRETO P2W DO GK
                const effectiveGkStat = Math.max(1, Math.min(100, gkStat * gkMultObj.playerMultiplier * attackerAbl.gkMultiplier * gkBordaBonus));
                const saveChance = 0.6 + (effectiveGkStat - 50) * 0.003;

                if (isOwn) {
                    s2++;
                    const phrase = OWN_GOAL_PHRASES[Math.floor(Math.random() * OWN_GOAL_PHRASES.length)];
                    events.push({ time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true });
                } else {
                    if (shotRoll < 0.30) {
                        const missPhrase = MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)];
                        events.push({ time: sec, type: 'miss', text: `${EMOJIS.miss} ${missPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                    } else if (shotRoll < 0.75) {
                        if (Math.random() < saveChance) {
                            const savePhrase = SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)];
                            events.push({ time: sec, type: 'shot', text: `${EMOJIS.save} ${savePhrase} ${opponentGK.player_name} em ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                        } else {
                            // Assistência: influência do passe do VL/PV
                            let assistChance = 0.7;
                            let assister = null;
                            const candidates = Object.values(team1Cards || {}).filter(p => p && p.player_name && p.player_name !== scorer.player_name);
                            if (candidates.length) {
                                // PV tem mais chance de ser o assistente
                                let pvCandidates = candidates.filter(p => p.role === 'pv');
                                if (pvCandidates.length && Math.random() < 0.5) {
                                    assister = pvCandidates[Math.floor(Math.random() * pvCandidates.length)];
                                } else {
                                    assister = candidates[Math.floor(Math.random() * candidates.length)];
                                }
                                // Influência do stat de passe
                                if (assister && assister.passe) assistChance += (Number(assister.passe) - 50) * 0.002;
                            }
                            if (Math.random() < assistChance) {
                                s1++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const assisterName = assister ? (assister.player_name || assister.avatar || 'Jogador') : null;
                                const text = assister ? `${EMOJIS.goal} ${scorer.player_name} (${team1Name}) ${phrase} ${EMOJIS.assist} ${ASSIST_PHRASES[Math.floor(Math.random() * ASSIST_PHRASES.length)]} ${assisterName}` : `${EMOJIS.goal} ${scorer.player_name} (${team1Name}) ${phrase}`;
                                events.push({ time: sec, type: 'goal', text, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, assisterId: assister ? (assister.id || null) : null, assisterAvatar: assister ? (assister.avatar || null) : null });
                            } else {
                                // Gol sem assistência
                                s1++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name} (${team1Name}) ${phrase}`;
                                events.push({ time: sec, type: 'goal', text, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                            }
                        }
                    } else if (shotRoll < 0.88) {
                        const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                        events.push({ time: sec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                    }
                }
            }
        }

        // --- TIME 2 ---
        for (let a = 0; a < attemptsTeam2; a++) {
            const allPlayers = { ...team1Cards, ...team2Cards };
            const isOwnGoal = Math.random() < 0.03;
            const scorer = isOwnGoal ? getRandomPlayer(allPlayers) : getRandomPlayer(team2Cards);
            let scorerStat = 50;
            if (scorer.role === 'pv') scorerStat = getPVStatInfluence(scorer);
            else if (scorer.role === 'vl') scorerStat = getVLStatInfluence(scorer);
            else if (scorer.role === 'gk') scorerStat = getGKStatInfluence(scorer);
            scorerStat = Math.max(1, Math.min(100, scorerStat));
            const abilContext = { type: scorer.role === 'pv' ? 'finalizacao' : scorer.role === 'vl' ? 'passe' : scorer.role === 'gk' ? 'def' : null, duel: false };
            const abilMult = applyAbilityMultipliers(scorer, team1Cards && team1Cards.gk ? team1Cards.gk : null, abilContext, { applyAbilities: true, logAbilities: false });
            const bordaBonus2 = aplicarBonusBorda(scorer, bordas2); // 🎨 P2W TIME 2
            const effectiveScorerStat = Math.max(1, Math.min(100, scorerStat * abilMult.playerMultiplier * bordaBonus2));
            const gap2 = Math.abs(over1 - over2);
            let upsetChance2 = 0.02;
            if (gap2 >= 10) {
                const isUnderdog2 = bias2 < 0; // bias2 < 0 means team2 is weaker
                if (isUnderdog2) upsetChance2 = 0.30;
            }
            const upsetBoost2 = (Math.random() < upsetChance2) ? 0.12 : 0;
            const prob = Math.min(0.95, Math.max(0.01, baseProb + (effectiveScorerStat - 50) * 0.01 + 0.02 + upsetBoost2));
            if (Math.random() < prob) {
                const isOwn = isOwnGoal && scorer && team1Cards && Object.values(team1Cards).some(p => p && p.id === scorer.id);
                let shotRoll = Math.random();
                if (scorer.role === 'pv') shotRoll += 0.12;
                if (scorer.role === 'pv' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.002;
                if (scorer.role === 'vl' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.0015;
                const opponentGK = team1Cards && team1Cards.gk ? team1Cards.gk : { player_name: 'Goleiro', id: null };
                let gkStat = getGKStatInfluence(opponentGK);
                gkStat = Math.max(1, Math.min(100, gkStat));
                const gkMultObj = applyAbilityMultipliers(opponentGK, scorer, { type: 'def', duel: false }, { applyAbilities: true, logAbilities: false });
                const attackerAbl = applyAbilityMultipliers(scorer, opponentGK, { type: abilContext.type, duel: false }, { applyAbilities: true, logAbilities: false });
                const gkBordaBonus1 = aplicarBonusBorda(opponentGK, bordas1); // 🎨 BÔNUS SECRETO P2W GK TIME 1
                const effectiveGkStat = Math.max(1, Math.min(100, gkStat * gkMultObj.playerMultiplier * attackerAbl.gkMultiplier * gkBordaBonus1));
                const saveChance = 0.6 + (effectiveGkStat - 50) * 0.003;

                if (isOwn) {
                    s1++;
                    const phrase = OWN_GOAL_PHRASES[Math.floor(Math.random() * OWN_GOAL_PHRASES.length)];
                    events.push({ time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true });
                } else {
                    if (shotRoll < 0.30) {
                        const missPhrase = MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)];
                        events.push({ time: sec, type: 'miss', text: `${EMOJIS.miss} ${missPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                    } else if (shotRoll < 0.75) {
                        if (Math.random() < saveChance) {
                            const savePhrase = SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)];
                            events.push({ time: sec, type: 'shot', text: `${EMOJIS.save} ${savePhrase} ${opponentGK.player_name} em ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                        } else {
                            let assistChance = 0.45;
                            let assister = null;
                            const candidates = Object.values(team2Cards || {}).filter(p => p && p.player_name && p.player_name !== scorer.player_name);
                            if (candidates.length) {
                                let pvCandidates = candidates.filter(p => p.role === 'pv');
                                if (pvCandidates.length && Math.random() < 0.5) {
                                    assister = pvCandidates[Math.floor(Math.random() * pvCandidates.length)];
                                } else {
                                    assister = candidates[Math.floor(Math.random() * candidates.length)];
                                }
                                if (assister && assister.passe) assistChance += (Number(assister.passe) - 50) * 0.002;
                            }
                            if (Math.random() < assistChance) {
                                s2++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const assisterName = assister ? (assister.player_name || assister.avatar || 'Jogador') : null;
                                const text = assister ? `${EMOJIS.goal} ${scorer.player_name} (${team2Name}) ${phrase} ${EMOJIS.assist} ${ASSIST_PHRASES[Math.floor(Math.random() * ASSIST_PHRASES.length)]} ${assisterName}` : `${EMOJIS.goal} ${scorer.player_name} (${team2Name}) ${phrase}`;
                                events.push({ time: sec, type: 'goal', text, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, assisterId: assister ? (assister.id || null) : null, assisterAvatar: assister ? (assister.avatar || null) : null });
                            } else {
                                s2++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name} (${team2Name}) ${phrase}`;
                                events.push({ time: sec, type: 'goal', text, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                            }
                        }
                    } else if (shotRoll < 0.88) {
                        const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                        events.push({ time: sec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null });
                    }
                }
            }
        }
    }


    // PRORROGAÇÃO: Gol de ouro infinito até sair gol (sem empate)
    let otSec = 360;
    while (s1 === s2) {
        otSec += 15;
        // Frenético também no OT: 6-10 tentativas por time
        const attempts1 = 6 + Math.floor(Math.random() * 5);
        const attempts2 = 6 + Math.floor(Math.random() * 5);
        let golNaRodada = false;
        for (let a = 0; a < attempts1; a++) {
            if (Math.random() < Math.min(0.95, baseProb + 0.15)) {
                const scorer = getRandomPlayer(team1Cards);
                const shotRoll = Math.random();
                const opponentGK = team2Cards && team2Cards.gk ? team2Cards.gk : { player_name: 'Goleiro', id: null };
                if (shotRoll < 0.30) events.push({ time: otSec, type: 'miss', text: `${EMOJIS.miss} ${MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)]} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null });
                else if (shotRoll < 0.75) {
                    if (Math.random() < 0.55) events.push({ time: otSec, type: 'shot', text: `${EMOJIS.save} ${SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)]} ${opponentGK.player_name} em ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null });
                    else { s1++; golNaRodada = true; const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)]; events.push({ time: otSec, type: 'goal', text: `${EMOJIS.goal} ${scorer.player_name} (${team1Name}) ${phrase}`, team: 'team1', scorerId: scorer.id || null }); break; }
                } else if (shotRoll < 0.88) {
                    const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                    events.push({ time: otSec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null });
                }
            }
        }
        if (s1 !== s2) break;
        for (let a = 0; a < attempts2; a++) {
            if (Math.random() < Math.min(0.95, baseProb + 0.15)) {
                const scorer = getRandomPlayer(team2Cards);
                const shotRoll = Math.random();
                const opponentGK = team1Cards && team1Cards.gk ? team1Cards.gk : { player_name: 'Goleiro', id: null };
                if (shotRoll < 0.30) events.push({ time: otSec, type: 'miss', text: `${EMOJIS.miss} ${MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)]} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null });
                else if (shotRoll < 0.75) {
                    if (Math.random() < 0.55) events.push({ time: otSec, type: 'shot', text: `${EMOJIS.save} ${SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)]} ${opponentGK.player_name} em ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null });
                    else { s2++; golNaRodada = true; const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)]; events.push({ time: otSec, type: 'goal', text: `${EMOJIS.goal} ${scorer.player_name} (${team2Name}) ${phrase}`, team: 'team2', scorerId: scorer.id || null }); break; }
                } else if (shotRoll < 0.88) {
                    const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                    events.push({ time: otSec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null });
                }
            }
        }
        // Continua até sair gol
    }

    const winner = s1 > s2 ? 'team1' : s2 > s1 ? 'team2' : 'draw';
    // attach a human-friendly M:SS formatted time to each event for callers
    events.forEach(ev => { ev.timeFormatted = displayTime(ev.time || 0); });

    // Calcular duração final da partida com base no último evento (fallback 360s)
    const durationSeconds = events.length ? Math.max(...events.map(ev => Number(ev.time) || 0)) : 360;
    const durationStr = displayTime(durationSeconds);

    // Artilharia e assistências detalhadas por time (sem duplicação de emojis)
    const statsByTeam = { [team1Name]: {}, [team2Name]: {} };
    for (const ev of events) {
        if (ev.type === 'goal' && ev.scorerId) {
            const team = ev.team === 'team1' ? team1Name : team2Name;
            const id = ev.scorerId;
            let playerName = null;

            // Buscar player name nas cartas do time correto
            const teamCards = ev.team === 'team1' ? team1Cards : team2Cards;
            if (teamCards) {
                // Procurar em todas as posições (gk, vl, pv)
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (teamCards[pos] && teamCards[pos].id === id) {
                        playerName = teamCards[pos].player_name;
                        break;
                    }
                }
            }

            if (!playerName) {
                playerName = ev.scorerAvatar ? `${ev.scorerAvatar}` : 'Jogador';
            }
            if (!statsByTeam[team][id]) statsByTeam[team][id] = { playerName, goals: 0, assists: 0 };
            statsByTeam[team][id].goals++;
        }
        if (ev.type === 'goal' && ev.assisterId) {
            // Assistência só conta se for gol
            const assisterId = ev.assisterId;
            let team = null;
            let playerName = null;

            // Procurar em qual time está o assistente
            if (team1Cards) {
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (team1Cards[pos] && team1Cards[pos].id === assisterId) {
                        team = team1Name;
                        playerName = team1Cards[pos].player_name;
                        break;
                    }
                }
            }
            if (!team && team2Cards) {
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (team2Cards[pos] && team2Cards[pos].id === assisterId) {
                        team = team2Name;
                        playerName = team2Cards[pos].player_name;
                        break;
                    }
                }
            }

            if (team) {
                if (!playerName) {
                    playerName = ev.assisterAvatar ? `${ev.assisterAvatar}` : 'Jogador';
                }
                if (!statsByTeam[team][assisterId]) statsByTeam[team][assisterId] = { playerName, goals: 0, assists: 0 };
                statsByTeam[team][assisterId].assists++;
            }
        }
    }

    // Função utilitária para formatar artilharia e assistências por time
    function formatStatsByTeam(statsByTeam) {
        let out = '';
        for (const [team, players] of Object.entries(statsByTeam)) {
            out += `\n${team}:`;
            const arr = Object.values(players).filter(p => (p.goals > 0 || p.assists > 0 || p.ownGoals > 0));
            if (arr.length === 0) {
                out += ' nenhum';
            } else {
                out += ` ⚽ Gols:`;
                // Mostrar gols normais e contra
                const gols = arr.filter(x => x.goals > 0 || x.ownGoals > 0).map(p => {
                    let txt = '';
                    if (p.goals > 0) txt += `${p.playerName} (${p.goals})`;
                    if (p.ownGoals > 0) txt += `${p.playerName} (${p.ownGoals} contra)`;
                    return txt;
                }).filter(Boolean).join(', ');
                out += gols ? ` ${gols}` : ' nenhum';
                out += `\n   🅰️ Assistencia:`;
                const assists = arr.filter(x => x.assists > 0).map(p => `${p.playerName} (${p.assists})`).join(', ');
                out += assists ? ` ${assists}` : ' nenhum';
            }
        }
        return out.trim();
    }

    return { score: { team1: s1, team2: s2 }, winner, events, duration: durationStr, statsByTeam, formatStatsByTeam };
}

async function simulateMatchRealtime(team1Cards, team2Cards, team1Name, team2Name, onUpdate, options = {}) {
    // default to a snappier step for a more frenetic replay; callers can override with options.stepMs
    const stepMs = Number(options.stepMs || 600);
    // optional initial delay before the first event (ms)
    const initialDelay = Number(options.initialDelay || 400);

    // Validate cards before simulation
    if (!team1Cards || !team2Cards) {
        console.error('❌ Cards não fornecidos para simulação');
        return { score: { team1: 0, team2: 0 }, winner: 'draw', events: [], duration: '00:00', statsByTeam: {}, formatStatsByTeam: () => '' };
    }

    // Check if teams have required positions
    const requiredPositions = ['gk', 'vl', 'pv'];
    for (const pos of requiredPositions) {
        if (!team1Cards[pos]) {
            console.error(`❌ Time 1 não tem ${pos.toUpperCase()} configurado`);
            return { score: { team1: 0, team2: 0 }, winner: 'team2', events: [], duration: '00:00', statsByTeam: {}, formatStatsByTeam: () => '' };
        }
        if (!team2Cards[pos]) {
            console.error(`❌ Time 2 não tem ${pos.toUpperCase()} configurado`);
            return { score: { team1: 0, team2: 0 }, winner: 'team1', events: [], duration: '00:00', statsByTeam: {}, formatStatsByTeam: () => '' };
        }

        // Validate card properties
        const card1 = team1Cards[pos];
        const card2 = team2Cards[pos];

        if (!card1.player_name || !card1.id) {
            console.error(`❌ Time 1 ${pos.toUpperCase()} não tem player_name ou id válido`);
            return { score: { team1: 0, team2: 0 }, winner: 'team2', events: [], duration: '00:00', statsByTeam: {}, formatStatsByTeam: () => '' };
        }
        if (!card2.player_name || !card2.id) {
            console.error(`❌ Time 2 ${pos.toUpperCase()} não tem player_name ou id válido`);
            return { score: { team1: 0, team2: 0 }, winner: 'team1', events: [], duration: '00:00', statsByTeam: {}, formatStatsByTeam: () => '' };
        }
    }

    // Simulate the match step by step instead of pre-calculating everything
    const events = [];
    let s1 = 0, s2 = 0;
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    if (initialDelay > 0) {
        console.log(`⏳ Aguardando delay inicial de ${initialDelay}ms...`);
        await sleep(initialDelay);
    }

    // Simulate match events in real-time
    const baseProb = 0.04;
    const over1 = calculateTeamOverall(team1Cards);
    const over2 = calculateTeamOverall(team2Cards);
    // REMOVER VANTAGEM DO TIME DA CASA - Jogo equilibrado baseado apenas nos stats
    const bias1 = 0; // (over1 - over2) * 0.01;
    const bias2 = 0; // (over2 - over1) * 0.01;

    // Log sanitized info (avoid exposing uninitialized variables or sensitive tokens)
    try {
        console.log(`✅ Iniciando simulação: ${team1Name} vs ${team2Name}`);
        console.log(`⚙️ Configuração: stepMs=${stepMs}, initialDelay=${initialDelay}`);
        console.log(`📊 Overall calculado: ${team1Name}=${over1}, ${team2Name}=${over2}`);
    } catch (e) {
        // swallow logging errors to avoid crashing under restricted environments
    }

    // Emojis and phrases
    // NOTE: use `assist` key (used by text builders) to avoid inserting 'undefined' when formatting assist events
    const EMOJIS = {
        goal: '⚽',
        own_goal: options && options.isFinal ? '🤡' : '🤣',
        shot: '💥',
        miss: '❌',
        blocked: '🛡️',
        save: '🧤',
        assist: '🎯'
    };

    const GOAL_PHRASES = [
        'DE CORTADAAAAAAAAAAAA',
        'DE TABELAAAAAAAAAAA',
        'MIGUEEEEEEEL',
        'SEMANAAAAAAAL',
        'ESSA NEM O BLACK RUITO NO AUGE PEGAVA',
        'TOMOU GOL DO PAI DE VOCES',
        'QUE GOLAÇO, MEU AMIGO!'
    ];
    const MISS_PHRASES = [
        'PERDEU UMA INCRÍVEL!',
        'CHUTOU PRA FORA!',
        'QUE CHANCE DESPERDIÇADA!',
        'Bateu mal, foi longe!',
        'A bola saiu raspando!',
        'Tentou, mas não deu!'
    ];
    const SAVE_PHRASES = [
        'DEFESAÇA DO GOLEIRO!',
        'QUE DEFESA!',
        'GOLEIRO SALVOU!',
        'DEFENDEU NO REFLEXO!',
        'QUE PAREDÃO!',
        'GOLEIRO TÁ INSPIRADO!'
    ];
    const BLOCKED_PHRASES = [
        'BLOQUEADO NA HORA H!',
        'DEFESA FECHOU O ESPAÇO!',
        'A ZAGA TRAVOU!',
        'BLOQUEIO PERFEITO!'
    ];
    const ASSIST_PHRASES = [
        'com aquele velho passe da parede',
        'que passe foi esse?',
        'deu o passe na medida para',
        'deixou na cara do gol para',
        'assistência perfeita de'
    ];
    const OWN_GOAL_PHRASES = [
        'heterio é voce',
        'KIMIKAAAAAAAADA!',
        'ih, deu fake!',
        'PARECEU O BOOM EIN!',
        'NÃO É PRA ESSELADO!'
    ];

    // Simulate events in real-time
    // Reduce attempts per interval to avoid absurdly large scores. Use 4-6 attempts per team per slot.
    for (let sec = 15; sec <= 360; sec += 15) {
        // Team 1 attempts
        const attemptsTeam1 = 4 + Math.floor(Math.random() * 3); // 4~6
        for (let a = 0; a < attemptsTeam1; a++) {
            const allPlayers = { ...team1Cards, ...team2Cards };
            const isOwnGoal = Math.random() < 0.03;
            const scorer = isOwnGoal ? getRandomPlayer(allPlayers) : getRandomPlayer(team1Cards, true);
            let scorerStat = 50;
            if (scorer.role === 'pv') scorerStat = getPVStatInfluence(scorer);
            else if (scorer.role === 'vl') scorerStat = getVLStatInfluence(scorer);
            else if (scorer.role === 'gk') scorerStat = getGKStatInfluence(scorer);
            scorerStat = Math.max(1, Math.min(100, scorerStat));
            const abilContext = { type: scorer.role === 'pv' ? 'finalizacao' : scorer.role === 'vl' ? 'passe' : scorer.role === 'gk' ? 'def' : null, duel: false };
            const abilMult = applyAbilityMultipliers(scorer, team2Cards && team2Cards.gk ? team2Cards.gk : null, abilContext, { applyAbilities: true, logAbilities: false });
            const effectiveScorerStat = Math.max(1, Math.min(100, scorerStat * abilMult.playerMultiplier));
            const prob = Math.min(0.95, Math.max(0.01, baseProb + bias1 + (effectiveScorerStat - 50) * 0.01 + 0.05));

            if (Math.random() < prob) {
                // Determine if this event is an own-goal and which team the scorer belongs to.
                let ownerTeam = null;
                if (isOwnGoal && scorer && scorer.id != null) {
                    try {
                        if (Object.values(team1Cards || {}).some(p => p && String(p.id) === String(scorer.id))) ownerTeam = 'team1';
                        else if (Object.values(team2Cards || {}).some(p => p && String(p.id) === String(scorer.id))) ownerTeam = 'team2';
                    } catch (e) { ownerTeam = null; }
                }
                let shotRoll = Math.random();
                if (scorer.role === 'pv') shotRoll += 0.12;
                if (scorer.role === 'pv' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.002;
                if (scorer.role === 'vl' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.0015;
                const opponentGK = team2Cards && team2Cards.gk ? team2Cards.gk : { player_name: 'Goleiro', id: null };
                let gkStat = getGKStatInfluence(opponentGK);
                gkStat = Math.max(1, Math.min(100, gkStat));
                const gkMultObj = applyAbilityMultipliers(opponentGK, scorer, { type: 'def', duel: false }, { applyAbilities: true, logAbilities: false });
                const attackerAbl = applyAbilityMultipliers(scorer, opponentGK, { type: abilContext.type, duel: false }, { applyAbilities: true, logAbilities: false });
                const effectiveGkStat = Math.max(1, Math.min(100, gkStat * gkMultObj.playerMultiplier * attackerAbl.gkMultiplier));
                const saveChance = 0.6 + (effectiveGkStat - 50) * 0.003;

                let event;
                if (isOwnGoal && ownerTeam) {
                    // own goal: credit to the opposing team of the owner
                    const phrase = OWN_GOAL_PHRASES[Math.floor(Math.random() * OWN_GOAL_PHRASES.length)];
                    if (ownerTeam === 'team1') {
                        s2++;
                        event = { time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name || "Jogador"} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true };
                    } else {
                        s1++;
                        event = { time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name || "Jogador"} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true };
                    }
                } else {
                    if (shotRoll < 0.30) {
                        const missPhrase = MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)];
                        event = { time: sec, type: 'miss', text: `${EMOJIS.miss} ${missPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                    } else if (shotRoll < 0.75) {
                        if (Math.random() < saveChance) {
                            const savePhrase = SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)];
                            event = { time: sec, type: 'shot', text: `${EMOJIS.save} ${savePhrase} ${opponentGK.player_name} em ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                        } else {
                            // Assistência: influência do passe do VL/PV
                            let assistChance = 0.7;
                            let assister = null;
                            const candidates = Object.values(team1Cards || {}).filter(p => p && p.player_name && p.player_name !== scorer.player_name);
                            if (candidates.length) {
                                // PV tem mais chance de ser o assistente
                                let pvCandidates = candidates.filter(p => p.role === 'pv');
                                if (pvCandidates.length && Math.random() < 0.5) {
                                    assister = pvCandidates[Math.floor(Math.random() * pvCandidates.length)];
                                } else {
                                    assister = candidates[Math.floor(Math.random() * candidates.length)];
                                }
                                // Influência do stat de passe
                                if (assister && assister.passe) assistChance += (Number(assister.passe) - 50) * 0.002;
                            }
                            if (Math.random() < assistChance) {
                                s1++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const assisterName = (assister && (assister.player_name || assister.avatar)) ? (assister.player_name || assister.avatar) : 'Jogador';
                                const assistPhrase = ASSIST_PHRASES[Math.floor(Math.random() * ASSIST_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name || 'Jogador'} (${team1Name}) ${phrase} ${EMOJIS.assist} ${assistPhrase} ${assisterName}`;
                                event = { time: sec, type: 'goal', text, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, assisterId: assister ? (assister.id || null) : null, assisterAvatar: assister ? (assister.avatar || null) : null };
                            } else {
                                // Gol sem assistência
                                s1++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name || 'Jogador'} (${team1Name}) ${phrase}`;
                                event = { time: sec, type: 'goal', text, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                            }
                        }
                    } else if (shotRoll < 0.88) {
                        const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                        event = { time: sec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                    }
                }

                if (event) {
                    event.timeFormatted = displayTime(event.time || 0);
                    events.push(event);

                    // Update callback with current state
                    if (typeof onUpdate === 'function') {
                        try {
                            onUpdate({
                                index: events.length - 1,
                                event: event,
                                score: { team1: s1, team2: s2 },
                                total: { events: events.slice(), score: { team1: s1, team2: s2 } }
                            });
                        } catch (err) { /* swallow */ }
                    }

                    // Wait before next event
                    await sleep(stepMs);
                }
            }
        }

        // Team 2 attempts (similar logic)
        const attemptsTeam2 = 4 + Math.floor(Math.random() * 3); // 4~6
        for (let a = 0; a < attemptsTeam2; a++) {
            const allPlayers = { ...team1Cards, ...team2Cards };
            const isOwnGoal = Math.random() < 0.03;
            const scorer = isOwnGoal ? getRandomPlayer(allPlayers) : getRandomPlayer(team2Cards);
            let scorerStat = 50;
            if (scorer.role === 'pv') scorerStat = getPVStatInfluence(scorer);
            else if (scorer.role === 'vl') scorerStat = getVLStatInfluence(scorer);
            else if (scorer.role === 'gk') scorerStat = getGKStatInfluence(scorer);
            scorerStat = Math.max(1, Math.min(100, scorerStat));
            const abilContext = { type: scorer.role === 'pv' ? 'finalizacao' : scorer.role === 'vl' ? 'passe' : scorer.role === 'gk' ? 'def' : null, duel: false };
            const abilMult = applyAbilityMultipliers(scorer, team1Cards && team1Cards.gk ? team1Cards.gk : null, abilContext, { applyAbilities: true, logAbilities: false });
            const effectiveScorerStat = Math.max(1, Math.min(100, scorerStat * abilMult.playerMultiplier));
            const prob = Math.min(0.95, Math.max(0.01, baseProb + bias2 + (effectiveScorerStat - 50) * 0.01 + 0.05));

            if (Math.random() < prob) {
                // Determine owner team for own-goal cases (robust string-id comparison)
                let ownerTeam = null;
                if (isOwnGoal && scorer && scorer.id != null) {
                    try {
                        if (Object.values(team1Cards || {}).some(p => p && String(p.id) === String(scorer.id))) ownerTeam = 'team1';
                        else if (Object.values(team2Cards || {}).some(p => p && String(p.id) === String(scorer.id))) ownerTeam = 'team2';
                    } catch (e) { ownerTeam = null; }
                }
                let shotRoll = Math.random();
                if (scorer.role === 'pv') shotRoll += 0.12;
                if (scorer.role === 'pv' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.002;
                if (scorer.role === 'vl' && scorer.finalizacao) shotRoll += (Number(scorer.finalizacao) - 50) * 0.0015;
                const opponentGK = team1Cards && team1Cards.gk ? team1Cards.gk : { player_name: 'Goleiro', id: null };
                let gkStat = getGKStatInfluence(opponentGK);
                gkStat = Math.max(1, Math.min(100, gkStat));
                const gkMultObj = applyAbilityMultipliers(opponentGK, scorer, { type: 'def', duel: false }, { applyAbilities: true, logAbilities: false });
                const attackerAbl = applyAbilityMultipliers(scorer, opponentGK, { type: abilContext.type, duel: false }, { applyAbilities: true, logAbilities: false });
                const effectiveGkStat = Math.max(1, Math.min(100, gkStat * gkMultObj.playerMultiplier * attackerAbl.gkMultiplier));
                const saveChance = 0.6 + (effectiveGkStat - 50) * 0.003;

                let event;
                if (isOwnGoal && ownerTeam) {
                    const phrase = OWN_GOAL_PHRASES[Math.floor(Math.random() * OWN_GOAL_PHRASES.length)];
                    if (ownerTeam === 'team1') {
                        s2++;
                        event = { time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name || 'Jogador'} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true };
                    } else {
                        s1++;
                        event = { time: sec, type: 'own_goal', text: `${EMOJIS.own_goal} ${scorer.player_name || 'Jogador'} (${scorer.role ? (scorer.role.toUpperCase()) : ''}) [CONTRA] ${phrase}`, team: 'team1', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, isOwnGoal: true };
                    }
                } else {
                    if (shotRoll < 0.30) {
                        const missPhrase = MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)];
                        event = { time: sec, type: 'miss', text: `${EMOJIS.miss} ${missPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                    } else if (shotRoll < 0.75) {
                        if (Math.random() < saveChance) {
                            const savePhrase = SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)];
                            event = { time: sec, type: 'shot', text: `${EMOJIS.save} ${savePhrase} ${opponentGK.player_name} em ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                        } else {
                            let assistChance = 0.45;
                            let assister = null;
                            const candidates = Object.values(team2Cards || {}).filter(p => p && p.player_name && p.player_name !== scorer.player_name);
                            if (candidates.length) {
                                let pvCandidates = candidates.filter(p => p.role === 'pv');
                                if (pvCandidates.length && Math.random() < 0.5) {
                                    assister = pvCandidates[Math.floor(Math.random() * pvCandidates.length)];
                                } else {
                                    assister = candidates[Math.floor(Math.random() * candidates.length)];
                                }
                                if (assister && assister.passe) assistChance += (Number(assister.passe) - 50) * 0.002;
                            }
                            if (Math.random() < assistChance) {
                                s2++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const assisterName = (assister && (assister.player_name || assister.avatar)) ? (assister.player_name || assister.avatar) : 'Jogador';
                                const assistPhrase = ASSIST_PHRASES[Math.floor(Math.random() * ASSIST_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name || 'Jogador'} (${team2Name}) ${phrase} ${EMOJIS.assist} ${assistPhrase} ${assisterName}`;
                                event = { time: sec, type: 'goal', text, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null, assisterId: assister ? (assister.id || null) : null, assisterAvatar: assister ? (assister.avatar || null) : null };
                            } else {
                                s2++;
                                const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)];
                                const text = `${EMOJIS.goal} ${scorer.player_name || 'Jogador'} (${team2Name}) ${phrase}`;
                                event = { time: sec, type: 'goal', text, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                            }
                        }
                    } else if (shotRoll < 0.88) {
                        const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                        event = { time: sec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null, scorerAvatar: scorer.avatar || null };
                    }
                }

                if (event) {
                    event.timeFormatted = displayTime(event.time || 0);
                    events.push(event);

                    // Update callback with current state
                    if (typeof onUpdate === 'function') {
                        try {
                            onUpdate({
                                index: events.length - 1,
                                event: event,
                                score: { team1: s1, team2: s2 },
                                total: { events: events.slice(), score: { team1: s1, team2: s2 } }
                            });
                        } catch (err) { /* swallow */ }
                    }

                    // Wait before next event
                    await sleep(stepMs);
                }
            }
        }
    }

    // Handle overtime (golden-goal style). We progressively increase attempts and a local overtime boost
    // so that ties are resolved quickly ("gol de ouro até a morte"). otRound grows each loop, increasing
    // the probability and attempts to make a decisive moment inevitable within a few iterations.
    let otSec = 360;
    let otRound = 0;
    while (s1 === s2) {
        otRound += 1;
        otSec += 15;

        // otBoost increases each round but is capped to avoid immediate certainty
        const otBoost = Math.min(0.6, 0.15 + otRound * 0.06);

        // Increase attempts during overtime to create more scoring opportunities, but keep modest
        const attempts1 = 5 + Math.floor(Math.random() * 4) + otRound; // 5~8 + otRound
        const attempts2 = 5 + Math.floor(Math.random() * 4) + otRound; // 5~8 + otRound

        let golNaRodada = false;

        // Team 1 overtime attempts (golden-goal: stop immediately when someone scores)
        for (let a = 0; a < attempts1; a++) {
            if (Math.random() < Math.min(0.99, baseProb + bias1 + otBoost)) {
                const scorer = getRandomPlayer(team1Cards);
                const shotRoll = Math.random();
                const opponentGK = team2Cards && team2Cards.gk ? team2Cards.gk : { player_name: 'Goleiro', id: null };

                let event;
                if (shotRoll < 0.30) {
                    event = { time: otSec, type: 'miss', text: `${EMOJIS.miss} ${MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)]} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null };
                } else if (shotRoll < 0.80) {
                    // slightly higher chance to convert in overtime
                    if (Math.random() < 0.5) event = { time: otSec, type: 'shot', text: `${EMOJIS.save} ${SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)]} ${opponentGK.player_name} em ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null };
                    else { s1++; golNaRodada = true; const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)]; event = { time: otSec, type: 'goal', text: `${EMOJIS.goal} ${scorer.player_name} (${team1Name}) ${phrase}`, team: 'team1', scorerId: scorer.id || null }; }
                } else if (shotRoll < 0.95) {
                    const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                    event = { time: otSec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team1Name})`, team: 'team1', scorerId: scorer.id || null };
                }

                if (event) {
                    event.timeFormatted = displayTime(event.time || 0);
                    events.push(event);

                    if (typeof onUpdate === 'function') {
                        try {
                            onUpdate({
                                index: events.length - 1,
                                event: event,
                                score: { team1: s1, team2: s2 },
                                total: { events: events.slice(), score: { team1: s1, team2: s2 } }
                            });
                        } catch (err) { /* swallow */ }
                    }

                    await sleep(stepMs);
                }

                if (golNaRodada) break;
            }
        }

        if (s1 !== s2) break;

        // Team 2 overtime attempts
        for (let a = 0; a < attempts2; a++) {
            if (Math.random() < Math.min(0.99, baseProb + bias2 + otBoost)) {
                const scorer = getRandomPlayer(team2Cards);
                const shotRoll = Math.random();
                const opponentGK = team1Cards && team1Cards.gk ? team1Cards.gk : { player_name: 'Goleiro', id: null };

                let event;
                if (shotRoll < 0.30) {
                    event = { time: otSec, type: 'miss', text: `${EMOJIS.miss} ${MISS_PHRASES[Math.floor(Math.random() * MISS_PHRASES.length)]} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null };
                } else if (shotRoll < 0.80) {
                    if (Math.random() < 0.5) event = { time: otSec, type: 'shot', text: `${EMOJIS.save} ${SAVE_PHRASES[Math.floor(Math.random() * SAVE_PHRASES.length)]} ${opponentGK.player_name} em ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null };
                    else { s2++; golNaRodada = true; const phrase = GOAL_PHRASES[Math.floor(Math.random() * GOAL_PHRASES.length)]; event = { time: otSec, type: 'goal', text: `${EMOJIS.goal} ${scorer.player_name} (${team2Name}) ${phrase}`, team: 'team2', scorerId: scorer.id || null }; }
                } else if (shotRoll < 0.95) {
                    const blockPhrase = BLOCKED_PHRASES[Math.floor(Math.random() * BLOCKED_PHRASES.length)];
                    event = { time: otSec, type: 'blocked', text: `${EMOJIS.blocked} ${blockPhrase} ${scorer.player_name} (${team2Name})`, team: 'team2', scorerId: scorer.id || null };
                }

                if (event) {
                    event.timeFormatted = displayTime(event.time || 0);
                    events.push(event);

                    if (typeof onUpdate === 'function') {
                        try {
                            onUpdate({
                                index: events.length - 1,
                                event: event,
                                score: { team1: s1, team2: s2 },
                                total: { events: events.slice(), score: { team1: s1, team2: s2 } }
                            });
                        } catch (err) { /* swallow */ }
                    }

                    await sleep(stepMs);
                }

                if (golNaRodada) break;
            }
        }

        // continue loop until someone scores; otBoost ensures probability increases each round
    }

    // Build final result
    const winner = s1 > s2 ? 'team1' : s2 > s1 ? 'team2' : 'draw';
    const durationSeconds = events.length ? Math.max(...events.map(ev => Number(ev.time) || 0)) : 360;
    const durationStr = displayTime(durationSeconds);

    // Calculate stats
    const statsByTeam = { [team1Name]: {}, [team2Name]: {} };
    for (const ev of events) {
        if (ev.type === 'goal' && ev.scorerId) {
            const team = ev.team === 'team1' ? team1Name : team2Name;
            const id = ev.scorerId;
            let playerName = null;

            const teamCards = ev.team === 'team1' ? team1Cards : team2Cards;
            if (teamCards) {
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (teamCards[pos] && teamCards[pos].id === id) {
                        playerName = teamCards[pos].player_name;
                        break;
                    }
                }
            }

            if (!playerName) {
                playerName = ev.scorerAvatar ? `${ev.scorerAvatar}` : 'Jogador';
            }
            if (!statsByTeam[team][id]) statsByTeam[team][id] = { playerName, goals: 0, assists: 0 };
            statsByTeam[team][id].goals++;
        }
        if (ev.type === 'goal' && ev.assisterId) {
            const assisterId = ev.assisterId;
            let team = null;
            let playerName = null;

            if (team1Cards) {
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (team1Cards[pos] && team1Cards[pos].id === assisterId) {
                        team = team1Name;
                        playerName = team1Cards[pos].player_name;
                        break;
                    }
                }
            }
            if (!team && team2Cards) {
                for (const pos of ['gk', 'vl', 'pv']) {
                    if (team2Cards[pos] && team2Cards[pos].id === assisterId) {
                        team = team2Name;
                        playerName = team2Cards[pos].player_name;
                        break;
                    }
                }
            }

            if (team) {
                if (!playerName) {
                    playerName = ev.assisterAvatar ? `${ev.assisterAvatar}` : 'Jogador';
                }
                if (!statsByTeam[team][assisterId]) statsByTeam[team][assisterId] = { playerName, goals: 0, assists: 0 };
                statsByTeam[team][assisterId].assists++;
            }
        }
    }

    function formatStatsByTeam(statsByTeam) {
        let out = '';
        for (const [team, players] of Object.entries(statsByTeam)) {
            out += `\n${team}:`;
            const arr = Object.values(players).filter(p => (p.goals > 0 || p.assists > 0 || p.ownGoals > 0));
            if (arr.length === 0) {
                out += ' nenhum';
            } else {
                out += ` ⚽ Gols:`;
                const gols = arr.filter(x => x.goals > 0 || x.ownGoals > 0).map(p => {
                    let txt = '';
                    if (p.goals > 0) txt += `${p.playerName} (${p.goals})`;
                    if (p.ownGoals > 0) txt += `${p.playerName} (${p.ownGoals} contra)`;
                    return txt;
                }).filter(Boolean).join(', ');
                out += gols ? ` ${gols}` : ' nenhum';
                out += `\n   🅰️ Assistencia:`;
                const assists = arr.filter(x => x.assists > 0).map(p => `${p.playerName} (${p.assists})`).join(', ');
                out += assists ? ` ${assists}` : ' nenhum';
            }
        }
        return out.trim();
    }

    return { score: { team1: s1, team2: s2 }, winner, events, duration: durationStr, statsByTeam, formatStatsByTeam };
}

// Função para atualizar stats persistentes do time após a partida
const { updateTeamStats, getTeamByName } = require('../database/models/team');

/**
 * Atualiza stats persistentes do time após a partida.
 * Chame após simular a partida, passando os nomes dos times e statsByTeam.
 * @param {string} teamName Nome do time
 * @param {object} statsByTeam statsByTeam[teamName] do resultado da simulação
 * @param {object} matchResult { win, draw, loss, goalsFor, goalsAgainst, cleanSheet }
 */
async function updatePersistentTeamStats(teamName, statsByTeam, matchResult) {
    // Somar gols e assistências de todos os jogadores do time
    let goals = 0, assists = 0;
    if (statsByTeam && typeof statsByTeam === 'object') {
        for (const playerId in statsByTeam) {
            if (Object.prototype.hasOwnProperty.call(statsByTeam, playerId)) {
                goals += Number(statsByTeam[playerId].goals) || 0;
                assists += Number(statsByTeam[playerId].assists) || 0;
            }
        }
    }
    // Buscar o time pelo nome para obter o ID
    const team = await getTeamByName(teamName);
    if (!team || !team.id) {
        console.error('updatePersistentTeamStats: Time não encontrado para nome', teamName);
        return;
    }

    // Garantir que todos os campos são números (não undefined/null na lista de bindings)
    const safe = v => (typeof v === 'number' && !isNaN(v) ? v : 0);
    const goalsVal = safe(goals);
    const assistsVal = safe(assists);
    const cleanSheetInc = matchResult && matchResult.cleanSheet ? 1 : 0;
    const winsInc = matchResult && matchResult.win ? 1 : 0;
    const drawsInc = matchResult && matchResult.draw ? 1 : 0;
    const lossesInc = matchResult && matchResult.loss ? 1 : 0;
    const goalsForVal = safe(matchResult && matchResult.goalsFor);
    const goalsAgainstVal = safe(matchResult && matchResult.goalsAgainst);

    try {
        // detectar colunas existentes na tabela teams e montar update dinâmico
        const cols = await (async () => {
            const { query } = require('../database/connection');
            const rows = await query('SHOW COLUMNS FROM teams');
            return (rows || []).map(r => r.Field);
        })();

        const updates = [];
        const params = [];

        // sempre incrementar partidas/jogos via campos existentes
        if (cols.includes('matches_played')) {
            updates.push('matches_played = COALESCE(matches_played,0)+1');
        }
        if (cols.includes('wins')) { updates.push('wins = COALESCE(wins,0)+?'); params.push(winsInc); }
        if (cols.includes('losses')) { updates.push('losses = COALESCE(losses,0)+?'); params.push(lossesInc); }
        if (cols.includes('draws')) { updates.push('draws = COALESCE(draws,0)+?'); params.push(drawsInc); }

        // goals columns variations
        if (cols.includes('goals_scored') && cols.includes('goals_conceded')) {
            updates.push('goals_scored = COALESCE(goals_scored,0)+?'); params.push(goalsForVal);
            updates.push('goals_conceded = COALESCE(goals_conceded,0)+?'); params.push(goalsAgainstVal);
        } else if (cols.includes('goals_for') && cols.includes('goals_against')) {
            updates.push('goals_for = COALESCE(goals_for,0)+?'); params.push(goalsForVal);
            updates.push('goals_against = COALESCE(goals_against,0)+?'); params.push(goalsAgainstVal);
        } else if (cols.includes('goals') && cols.includes('goals_against')) {
            updates.push('goals = COALESCE(goals,0)+?'); params.push(goalsForVal);
            updates.push('goals_against = COALESCE(goals_against,0)+?'); params.push(goalsAgainstVal);
        }

        // assists
        if (cols.includes('assists')) { updates.push('assists = COALESCE(assists,0)+?'); params.push(assistsVal); }

        // clean sheets: garantir que ambos sejam incrementados se existirem
        if (cols.includes('clean_sheets')) {
            updates.push('clean_sheets = COALESCE(clean_sheets,0)+?'); params.push(cleanSheetInc);
        }
        if (cols.includes('cleanSheets')) {
            updates.push('cleanSheets = COALESCE(cleanSheets,0)+?'); params.push(cleanSheetInc);
        }

        if (updates.length === 0) {
            // nothing to update on teams table
            return;
        }

        const sql = `UPDATE teams SET ${updates.join(', ')} WHERE id = ?`;
        params.push(team.id);
        const { query } = require('../database/connection');
        await query(sql, params);
    } catch (e) {
        console.error('updatePersistentTeamStats - Erro ao atualizar estatísticas:', e);
    }
}

module.exports = { simulateMatch, simulateMatchRealtime, calculateTeamOverall, updatePersistentTeamStats };
