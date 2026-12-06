// Simulação de 10 cartas de cada raridade para cada posição
const { generateStats } = require('../src/utils/stats');
const positions = ['GK', 'VL', 'PV'];
const results = {};
for (const pos of positions) {
    results[pos] = [];
    for (let i = 0; i < 10; i++) {
        results[pos].push({
            PRIME: generateStats(pos, 95),
            GOAT: generateStats(pos, 85),
            Medio: generateStats(pos, 78),
            Bagre: generateStats(pos, 70)
        });
    }
}
console.log(JSON.stringify(results, null, 2));
