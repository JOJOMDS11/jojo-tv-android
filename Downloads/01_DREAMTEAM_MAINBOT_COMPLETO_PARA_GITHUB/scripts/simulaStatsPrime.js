// Simulação de 10 cartas PRIME para cada posição
const { generateStats } = require('../src/utils/stats');
const positions = ['GK', 'VL', 'PV'];
const results = {};
for (const pos of positions) {
    results[pos] = [];
    for (let i = 0; i < 10; i++) {
        // Simula PRIME (overall 95)
        results[pos].push({
            PRIME: generateStats(pos, 95)
        });
    }
}
console.log(JSON.stringify(results, null, 2));
