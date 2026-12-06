// Simulação de 10 cartas para cada posição (GOAT, Médio, Bagre)
const { generateStats } = require('../src/utils/stats');
const positions = ['GK', 'VL', 'PV'];
const results = {};
for (const pos of positions) {
    results[pos] = [];
    for (let i = 0; i < 10; i++) {
        results[pos].push({
            GOAT: generateStats(pos, 85),
            Medio: generateStats(pos, 78),
            Bagre: generateStats(pos, 70)
        });
    }
}
console.log(JSON.stringify(results, null, 2));
