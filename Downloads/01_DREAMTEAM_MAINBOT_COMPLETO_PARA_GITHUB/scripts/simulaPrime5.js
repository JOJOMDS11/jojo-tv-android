// Simulação de 5 cartas PRIME para cada posição, mostrando o overall
const { generateStats } = require('../src/utils/stats');
const positions = ['GK', 'VL', 'PV'];
const results = {};
for (const pos of positions) {
    results[pos] = [];
    for (let i = 0; i < 5; i++) {
        const overall = 95 + Math.floor(Math.random() * 5); // PRIME: 95-99
        results[pos].push({
            overall,
            stats: generateStats(pos, overall)
        });
    }
}
console.log(JSON.stringify(results, null, 2));
