// Função padronizada para calcular valor de venda das cartas
// Agora baseado em overall e stats, com limites por raridade razoáveis
// NOVO: Bônus de 15% para cartas com habilidades equipadas
function getCardSellPrice(card) {
    if (!card) return 10;

    const overall = Number(card.overall_rating || card.overall || 0) || 0;
    const rarity = card.rarity || 'Bagre';

    // Extrair estatísticas principais se existirem
    const stats = card.stats && typeof card.stats === 'object' ? card.stats : {};
    // stats pode ter campos diretos ou dentro de stats.positions
    const sample = (k) => {
        if (typeof stats[k] === 'number') return stats[k];
        if (typeof card[k] === 'number') return card[k];
        return 0;
    };
    const def = sample('defesa') || sample('DEF') || sample('def') || sample('defesa') || sample('defesa');
    const dri = sample('drible') || sample('DRI') || sample('dri');
    const pas = sample('passe') || sample('PAS') || sample('pass');
    const fin = sample('finalizacao') || sample('FIN') || sample('fin');

    const statSum = Number(def || 0) + Number(dri || 0) + Number(pas || 0) + Number(fin || 0);
    const statAvg = statSum ? Math.round(statSum / 4) : Math.round(overall);

    // Base por raridade (peso inicial)
    const baseByRarity = {
        'Prime Purple': 400, // Ainda mais valiosa que Prime normal
        'Prime': 300,
        'GOAT': 180,
        'Médio': 90,
        'Bagre': 20
    };

    const base = baseByRarity[rarity] || baseByRarity['Bagre'];

    // Overall adjustment (-20% a +100% aprox)
    const overNorm = Math.max(40, Math.min(overall, 99));
    const overMul = (overNorm - 50) / 50; // -0.2 .. ~0.98

    let value = Math.round(base * (1 + overMul));

    // Pequeno bônus por média de stats (mais peso para cartas equilibradas)
    value += Math.round((statAvg - 50) * 1.2);

    // Garantir um mínimo
    value = Math.max(8, value);

    // Caps por raridade (evitar bagre custando 100+)
    const caps = {
        'Prime Purple': 900, // Cap maior para Prime Purple
        'Prime': 700,
        'GOAT': 400,
        'Médio': 100,
        'Bagre': 40
    };

    const cap = caps[rarity] || 1000;
    value = Math.min(value, cap);

    // 🌟 NOVO: Bônus de 15% para cartas com habilidades equipadas
    const hasHabilidade = card.habilidade_equipada && card.habilidade_equipada.trim() !== '';
    if (hasHabilidade) {
        value = Math.round(value * 1.15); // +15%
        // Reaplicar cap após bônus
        value = Math.min(value, cap);
    }

    // Arredondar e retornar
    return Math.max(8, Math.round(value));
}

module.exports = { getCardSellPrice };
