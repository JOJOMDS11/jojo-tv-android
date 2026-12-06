
const generateStats = (position, overall) => {
    let stats = {};
    // Define os stats válidos para cada posição
    const positionStats = {
        GK: ['posicionamento', 'saidaDeBola', 'defesa', 'drible'],
        VL: ['defesa', 'passe', 'finalizacao', 'drible'],
        PV: ['finalizacao', 'posicionamento', 'drible', 'passe']
    };
    // Stats base para cada posição
    const baseStats = {
        GK: {
            posicionamento: 50,
            saidaDeBola: 45,
            defesa: 55,
            drible: 30
        },
        VL: {
            defesa: 55,
            passe: 50,
            finalizacao: 35,
            drible: 40
        },
        PV: {
            finalizacao: 55,
            posicionamento: 45,
            drible: 50,
            passe: 40
        }
    };

    if (baseStats[position]) {
        let prime99 = 0;
        let goat99 = 0;
        let goat90plus = 0;
        for (let stat in baseStats[position]) {
            const baseStat = baseStats[position][stat];
            let targetStat;
            if (overall >= 90) { // PRIME
                // Stats entre 81 e 99
                targetStat = 81 + Math.random() * 18; // 81-99
                // 99 só se prime99==0 e chance muito rara
                if (prime99 === 0 && Math.random() < 0.07) {
                    targetStat = 99;
                    prime99++;
                } else {
                    targetStat = Math.min(targetStat, 98);
                }
            } else if (overall >= 82) { // GOAT
                // Stats entre 76 e 95 normalmente
                targetStat = 76 + Math.random() * 19; // 76-95
                // 99 só se goat99==0 e chance muito rara
                if (goat99 === 0 && Math.random() < 0.03) {
                    targetStat = 99;
                    goat99++;
                } else if (goat90plus < 2 && targetStat > 90 && Math.random() < 0.15) {
                    goat90plus++;
                } else {
                    targetStat = Math.min(targetStat, 89);
                }
            } else if (overall >= 74) { // Médio
                // Stats entre 65 e 85
                targetStat = 65 + Math.random() * 20;
            } else if (overall >= 65) { // Bagre
                // Stats entre 50 e 70
                targetStat = 50 + Math.random() * 20;
            } else {
                // Overall muito baixo, stats entre 15 e 50
                targetStat = 15 + Math.random() * 35;
            }
            stats[stat] = Math.floor(targetStat);
            stats[stat] = Math.max(15, Math.min(99, stats[stat])); // Limitar entre 15 e 99
        }
    }

    return stats;
};

const getPositionRandomly = () => {
    const positions = ['GK', 'VL', 'PV'];
    return positions[Math.floor(Math.random() * positions.length)];
};

module.exports = {
    generateStats,
    getPositionRandomly
};
