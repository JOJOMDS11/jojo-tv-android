const GOAL_SHOUTS = [
    'DE CORTADAAAAAAAAAAAA',
    'DE TABELAAAAAAAAAAA',
    'MIGUEEEEEEEL',
    'SEMANAAAAAAAL',
    'ESSA NEM O BLACK RUITO NO AUGE PEGAVA',
    'TOMOU GOL DO PAI DE VOCES',
    'QUE GOLAÇO, MEU AMIGO!',
    'ABSURDOOOOOO!',
    'É DO BRASIIIIL!',
    'PINTOU A BOLA NO ÂNGULO!',
    'NÃO TEM GOLEIRO QUE PEGUE!',
    'FOI UM FOGUETE!'
];

const OWN_GOAL_SHOUTS = [
    'heterio é voce',
    'KIMIKAAAAAAAADA!',
    'ih, deu fake!',
    'PARECEU O BOOM EIN!',
    'NÃO É PRA ESSELADO!',
    'ERROU O ENDEREÇO!',
    'FOI DE CORTADA!',
    'CORTADA FATAL, FOI NA PRÓPRIA REDE!',
    'DE CORTADAAAAAAAAAAAA... PRO LADO ERRADO!'
];

const GOAL_OPENERS = [
    (s) => `⚽ **GOOOOOOL!** ${s} balança as redes!`,
    (s) => `⚽ **É GOL!** ${s} não perdoa!`,
    (s) => `⚽ **GOLAÇO!** ${s} manda pra dentro!`,
    (s) => `⚽ **PRA DENTRO!** ${s} estufa a rede!`,
    (s) => `⚽ **ELE FEZ!** ${s} abre o berreiro!`
];

const ASSIST_LINES = [
    (a) => `🎯 Passe açucarado de **${a}**`,
    (a) => `🎯 **${a}** serviu na medida`,
    (a) => `🎯 **${a}** deixou na cara do gol`,
    (a) => `🎯 Tabela perfeita com **${a}**`,
    (a) => `🎯 **${a}** enxergou o companheiro`
];

const SOLO_LINES = [
    '🏃 Jogada individual, sem ajuda de ninguém!',
    '🏃 Foi sozinho e resolveu!',
    '🏃 Driblou todo mundo e finalizou!'
];

const MISS_LINES = [
    (s) => `❌ **${s}** arrisca de longe e a bola passa longe do gol!`,
    (s) => `❌ **${s}** pega a sobra, bate de primeira e manda pra fora!`,
    (s) => `❌ **${s}** tenta o chute colocado e a bola sai raspando a trave! 😮`,
    (s) => `❌ Era gol! **${s}** perdeu uma chance incrível!`,
    (s) => `❌ **${s}** bate mal e a bola vai embora. Vai ouvir da torcida!`,
    (s) => `❌ **${s}** invade a área, chuta forte e vai pra fora. Que susto!`
];

const SAVE_LINES = [
    (s, g) => `🧤 **${s}** bate cruzado, mas **${g}** espalma!`,
    (s, g) => `🧤 **${g}** voa no canto e tira o gol de **${s}**!`,
    (s, g) => `🧤 **${s}** cara a cara com **${g}**... e o goleiro fecha o ângulo!`,
    (s, g) => `🧤 Que defesaça de **${g}**! **${s}** já gritava gol.`,
    (s, g) => `🧤 **${g}** tá inspirado! Segura o chute de **${s}**!`,
    (s, g) => `🧤 **${s}** bate colocado e **${g}** faz o milagre!`
];

const BLOCK_LINES = [
    (s, d) => `🛡️ **${s}** tenta a finalização, mas **${d}** se joga na frente e bloqueia!`,
    (s, d) => `🛡️ **${d}** chega junto e trava o chute de **${s}**!`,
    (s, d) => `🛡️ A zaga fecha o espaço e **${s}** não consegue finalizar!`,
    (s, d) => `🛡️ **${s}** recebe no meio, mas **${d}** desarma na hora H!`
];

const OWN_GOAL_LINES = [
    (s) => `🤡 **GOL CONTRA!** **${s}** desvia contra o próprio gol!`,
    (s) => `🤡 **QUE FALHA!** **${s}** coloca a bola na própria rede!`,
    (s) => `🤡 **INACREDITÁVEL!** **${s}** faz o gol do adversário!`
];

function pickFrom(list, memory, key) {
    if (!list.length) return null;
    let index = Math.floor(Math.random() * list.length);
    if (list.length > 1 && memory[key] === index) {
        index = (index + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    memory[key] = index;
    return list[index];
}

function progressBar(current, total, width = 12) {
    const safeTotal = Math.max(1, Number(total) || 1);
    const ratio = Math.max(0, Math.min(1, (Number(current) || 0) / safeTotal));
    const filled = Math.round(ratio * width);
    return '▰'.repeat(filled) + '▱'.repeat(width - filled);
}

function formatClock(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function createCommentator({ userCards, botCards, duration }) {
    const cardIndex = new Map();
    for (const card of Object.values(userCards || {})) cardIndex.set(String(card.id), { card, side: 'team1' });
    for (const card of Object.values(botCards || {})) cardIndex.set(String(card.id), { card, side: 'team2' });

    const memory = {};
    const lines = [];
    const rawEvents = [];
    const score = { team1: 0, team2: 0 };
    const scorerGoals = new Map();
    const stats = {
        team1: { shots: 0, saves: 0, goals: 0 },
        team2: { shots: 0, saves: 0, goals: 0 }
    };

    function nameOf(id, fallback) {
        const entry = id != null ? cardIndex.get(String(id)) : null;
        return entry ? entry.card.player_name : fallback;
    }

    function cardsOf(side) {
        return side === 'team1' ? userCards : botCards;
    }

    function otherSide(side) {
        return side === 'team1' ? 'team2' : 'team1';
    }

    function goalContext(side, scorerName, timeSeconds) {
        const other = otherSide(side);
        const before = score[side] - 1;
        const diffBefore = before - score[other];
        const diffAfter = diffBefore + 1;
        const totalBefore = before + score[other];
        const goalsByScorer = scorerGoals.get(scorerName) || 0;

        if (timeSeconds > duration) return '🏆 **GOL DE OURO!** Acabou o jogo!';
        if (goalsByScorer >= 4) return `🐐 **CHUVA DE GOLS!** ${scorerName} chega a ${goalsByScorer}!`;
        if (goalsByScorer === 3) return `🎩 **HAT-TRICK!** ${scorerName} marca o terceiro!`;
        if (totalBefore === 0) return '🔥 Abriu o placar!';
        if (diffBefore < 0 && diffAfter === 0) return '⚖️ Empatou o jogo!';
        if (diffBefore < 0 && diffAfter > 0) return '😱 VIROU O JOGO!';
        if (diffAfter >= 3) return '🧹 Já é goleada!';
        if (timeSeconds >= duration - 30) return '⏰ No apagar das luzes!';
        if (diffBefore >= 0) return '💪 Amplia a vantagem!';
        return '🔥 Diminui o prejuízo!';
    }

    function narrate(update) {
        const event = update && update.event;
        if (!event) return null;
        rawEvents.push(event);

        const side = event.team === 'team2' ? 'team2' : 'team1';
        const defendingSide = otherSide(side);
        const shooterName = nameOf(event.scorerId, 'Jogador');
        const defendingCards = cardsOf(defendingSide) || {};
        const keeperName = defendingCards.gk ? defendingCards.gk.player_name : 'Goleiro';
        const defenderName = defendingCards.vl ? defendingCards.vl.player_name : keeperName;
        const time = event.timeFormatted || formatClock(event.time);
        let text;
        let markerSide = side;
        let isGoal = false;
        let isOwnGoal = false;

        if (event.type === 'goal') {
            isGoal = true;
            stats[side].shots += 1;
            stats[side].goals += 1;
            score[side] = Number(update.score && update.score[side]) || score[side] + 1;
            scorerGoals.set(shooterName, (scorerGoals.get(shooterName) || 0) + 1);
            const opener = pickFrom(GOAL_OPENERS, memory, 'goal')(shooterName);
            const shout = pickFrom(GOAL_SHOUTS, memory, 'shout');
            const assisterName = event.assisterId != null ? nameOf(event.assisterId, null) : null;
            const assistLine = assisterName
                ? pickFrom(ASSIST_LINES, memory, 'assist')(assisterName)
                : pickFrom(SOLO_LINES, memory, 'solo');
            const context = goalContext(side, shooterName, Number(event.time) || 0);
            text = `${opener} ${shout}\n${assistLine}\n${context}`;
        } else if (event.type === 'own_goal' || event.isOwnGoal) {
            isGoal = true;
            isOwnGoal = true;
            stats[side].goals += 1;
            score[side] = Number(update.score && update.score[side]) || score[side] + 1;
            const owner = cardIndex.get(String(event.scorerId));
            if (owner) markerSide = owner.side;
            const shout = pickFrom(OWN_GOAL_SHOUTS, memory, 'ownShout');
            text = `${pickFrom(OWN_GOAL_LINES, memory, 'own')(shooterName)} ${shout}`;
        } else if (event.type === 'shot') {
            stats[side].shots += 1;
            stats[defendingSide].saves += 1;
            text = pickFrom(SAVE_LINES, memory, 'save')(shooterName, keeperName);
        } else if (event.type === 'blocked') {
            stats[side].shots += 1;
            text = pickFrom(BLOCK_LINES, memory, 'block')(shooterName, defenderName);
        } else if (event.type === 'miss') {
            stats[side].shots += 1;
            text = pickFrom(MISS_LINES, memory, 'miss')(shooterName);
        } else {
            text = event.text || 'Lance da partida';
        }

        const line = {
            time,
            seconds: Number(event.time) || 0,
            text,
            side: markerSide,
            isGoal,
            isOwnGoal,
            type: event.type
        };
        lines.push(line);
        return line;
    }

    return {
        narrate,
        getLines: () => lines.slice(),
        getEvents: () => rawEvents.slice(),
        getStats: () => ({
            team1: { ...stats.team1 },
            team2: { ...stats.team2 }
        }),
        getScore: () => ({ ...score })
    };
}

function getAmistosoStepMs(event) {
    if (!event) return 700;
    if (event.type === 'goal' || event.type === 'own_goal') return 1800;
    if (event.type === 'shot') return 1000;
    return 700;
}

function tallyEntries(map) {
    return [...map.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
        .map(([name, count]) => `${name} (${count})`)
        .join(', ');
}

function summarizeMatch(events, userCards, botCards) {
    const cardIndex = new Map();
    for (const card of Object.values(userCards || {})) cardIndex.set(String(card.id), { card, side: 'team1' });
    for (const card of Object.values(botCards || {})) cardIndex.set(String(card.id), { card, side: 'team2' });

    const summary = {
        team1: { goals: new Map(), assists: new Map(), ownGoals: new Map() },
        team2: { goals: new Map(), assists: new Map(), ownGoals: new Map() }
    };

    for (const event of Array.isArray(events) ? events : []) {
        if (!event) continue;
        const side = event.team === 'team2' ? 'team2' : 'team1';
        const scorerEntry = event.scorerId != null ? cardIndex.get(String(event.scorerId)) : null;
        const scorerName = scorerEntry ? scorerEntry.card.player_name : 'Jogador';

        if (event.type === 'goal') {
            summary[side].goals.set(scorerName, (summary[side].goals.get(scorerName) || 0) + 1);
            if (event.assisterId != null) {
                const assisterEntry = cardIndex.get(String(event.assisterId));
                const assisterName = assisterEntry ? assisterEntry.card.player_name : 'Jogador';
                summary[side].assists.set(assisterName, (summary[side].assists.get(assisterName) || 0) + 1);
            }
        } else if (event.type === 'own_goal' || event.isOwnGoal) {
            const ownerSide = scorerEntry ? scorerEntry.side : (side === 'team1' ? 'team2' : 'team1');
            summary[ownerSide].ownGoals.set(scorerName, (summary[ownerSide].ownGoals.get(scorerName) || 0) + 1);
        }
    }

    return {
        goals: (side) => tallyEntries(summary[side].goals),
        assists: (side) => tallyEntries(summary[side].assists),
        ownGoals: (side) => tallyEntries(summary[side].ownGoals)
    };
}

function buildLiveParts({ lines, stats, duration, previousCount = 4 }) {
    const list = Array.isArray(lines) ? lines : [];
    const latest = list.length ? list[list.length - 1] : null;
    const seconds = latest ? latest.seconds : 0;
    const overtime = seconds > duration;

    const timeLine = overtime
        ? `🥇 **GOL DE OURO** · \`${formatClock(seconds)}\` · quem marcar vence`
        : `⏱️ \`${formatClock(seconds)}\` ${progressBar(seconds, duration)} \`${formatClock(duration)}\``;

    const statsLine = stats
        ? `🎯 Chutes 🔴 **${stats.team1.shots}** × **${stats.team2.shots}** 🔵  ·  🧤 Defesas 🔴 **${stats.team1.saves}** × **${stats.team2.saves}** 🔵`
        : '';

    const narrationText = latest
        ? `${latest.side === 'team1' ? '🔴' : '🔵'} **${latest.time}**  ${latest.text}`
        : '🎙️ Apita o árbitro! A bola vai rolar...';

    const previous = list.slice(-(previousCount + 1), -1);
    const previousText = previous.map(line => {
        const firstLine = String(line.text).split('\n')[0];
        return `${line.side === 'team1' ? '🔴' : '🔵'} **${line.time}** ${firstLine}`;
    }).join('\n');

    return {
        latest,
        seconds,
        goalNow: Boolean(latest && latest.isGoal),
        ownGoalNow: Boolean(latest && latest.isOwnGoal),
        timeLine,
        statsLine,
        narrationText,
        previousText
    };
}

function formatLiveTally(summary, side, label, marker) {
    const goals = summary.goals(side) || '—';
    const assists = summary.assists(side) || '—';
    const own = summary.ownGoals(side);
    return `${marker} **${label}**  ⚽ ${goals}  🅰️ ${assists}${own ? `  🤡 ${own}` : ''}`;
}

module.exports = {
    createCommentator,
    summarizeMatch,
    getAmistosoStepMs,
    buildLiveParts,
    formatLiveTally,
    progressBar,
    formatClock
};
