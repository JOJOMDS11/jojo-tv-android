'use strict';

// Multiplicadores oficiais da comissão técnica por modo.
// Desafiar e Amistoso são competitivos (1,00x); na Torre somente o jogador
// recebe o auxílio extra (1,10x). A IA mantém 1,00x.
const COACH_MULTIPLIERS = Object.freeze({
    desafiar: 1.00,
    amistoso: 1.00,
    torrePlayer: 1.10,
    torreAI: 1.00
});

module.exports = { COACH_MULTIPLIERS };
