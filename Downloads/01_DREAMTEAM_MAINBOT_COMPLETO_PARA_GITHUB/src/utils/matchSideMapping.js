'use strict';

/**
 * Converte o resultado do simulador para a ordem canônica do /desafiar:
 * team1 = desafiante/iniciador; team2 = desafiado.
 * O motor pode sortear os lados internos para não atrelar o iniciador ao team1.
 */
function swapSide(side) {
    if (side === 'team1') return 'team2';
    if (side === 'team2') return 'team1';
    return side;
}

function mapScore(score, swapped) {
    if (!score || typeof score !== 'object' || !swapped) return score;
    return { ...score, team1: score.team2, team2: score.team1 };
}

function mapEvent(event, swapped) {
    if (!event || typeof event !== 'object' || !swapped) return event;
    return {
        ...event,
        ...(event.team ? { team: swapSide(event.team) } : {}),
        ...(event.scorerTeam ? { scorerTeam: swapSide(event.scorerTeam) } : {})
    };
}

function mapMatchSimulationUpdate(update, swapped) {
    if (!update || typeof update !== 'object' || !swapped) return update;
    return {
        ...update,
        event: mapEvent(update.event, true),
        score: mapScore(update.score, true),
        total: update.total && typeof update.total === 'object'
            ? { ...update.total, score: mapScore(update.total.score, true), events: Array.isArray(update.total.events) ? update.total.events.map(ev => mapEvent(ev, true)) : update.total.events }
            : update.total
    };
}

function mapSideBuckets(value, swapped) {
    if (!value || typeof value !== 'object' || !swapped) return value;
    return { ...value, team1: value.team2 || {}, team2: value.team1 || {} };
}

function mapMatchSimulationResult(result, swapped) {
    if (!result || typeof result !== 'object' || !swapped) return result;
    return {
        ...result,
        score: mapScore(result.score, true),
        winner: swapSide(result.winner),
        events: Array.isArray(result.events) ? result.events.map(ev => mapEvent(ev, true)) : result.events,
        scoreAfter: Array.isArray(result.scoreAfter) ? result.scoreAfter.map(score => mapScore(score, true)) : result.scoreAfter,
        styleMetrics: mapSideBuckets(result.styleMetrics, true),
        sponsorMetrics: mapSideBuckets(result.sponsorMetrics, true),
        statsBySide: mapSideBuckets(result.statsBySide, true)
    };
}

module.exports = { swapSide, mapScore, mapEvent, mapSideBuckets, mapMatchSimulationUpdate, mapMatchSimulationResult };
