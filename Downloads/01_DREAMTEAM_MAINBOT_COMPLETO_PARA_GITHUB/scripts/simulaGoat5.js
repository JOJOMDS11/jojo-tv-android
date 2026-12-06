// Simulação de 5 cartas GOAT para cada posição
const { generateStats } = require('../src/utils/stats');
const positions = ['GK', 'VL', 'PV'];
const results = {};
for (const pos of positions) {
    results[pos] = [];
    for (let i = 0; i < 5; i++) {
        results[pos].push(generateStats(pos, 85));
    }
}
console.log(JSON.stringify(results, null, 2));
