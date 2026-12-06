/**
 * Script para gerar código de borda de TESTE
 * Execute: node gerar-codigo-teste.js
 */

const { v4: uuidv4 } = require('uuid');

// Gerar código único
const code = 'BORDA-' + uuidv4().toUpperCase().substring(0, 10);

console.log('');
console.log('========================================');
console.log('🎨 CÓDIGO DE BORDA DE TESTE GERADO!');
console.log('========================================');
console.log('');
console.log('📝 Código:', code);
console.log('');
console.log('🎨 Cores de Exemplo:');
console.log('   Cor 1: #FF0000 (Vermelho Intenso)');
console.log('   Cor 2: #FFD700 (Dourado)');
console.log('');
console.log('========================================');
console.log('PASSO 1: Execute este SQL no banco PIX');
console.log('========================================');
console.log('');
console.log(`INSERT INTO borda_codes (code, cor1, cor2, valor, usado) VALUES ('${code}', '#FF0000', '#FFD700', 2.99, 0);`);
console.log('');
console.log('========================================');
console.log('PASSO 2: Teste no Discord');
console.log('========================================');
console.log('');
console.log(`/resgatarborda ${code}`);
console.log('');
console.log('========================================');
console.log('PASSO 3: Equipe em uma carta');
console.log('========================================');
console.log('');
console.log('/minhascartas  (veja o ID da carta)');
console.log('/equiparborda <ID_DA_CARTA>');
console.log('');
console.log('========================================');
console.log('✅ DONE! Sua carta terá borda vermelha');
console.log('   com gradiente dourado + 5% de bônus!');
console.log('========================================');
console.log('');
