'use strict';
const path = require('path');
const connPath = require.resolve(path.join(__dirname, '../src/database/connection'));
const log = [];
let scenario;
const fakeConn = {
    beginTransaction: async () => log.push('BEGIN'),
    commit: async () => log.push('COMMIT'),
    rollback: async () => log.push('ROLLBACK'),
    release: () => {},
    query: async (sql, params) => {
        log.push(sql.replace(/\s+/g, ' ').slice(0, 40));
        if (/UPDATE players SET purple_coins = purple_coins/.test(sql)) {
            scenario.creditSql = sql;
            scenario.creditParams = params;
        }
        if (/^DELETE/.test(sql)) return [{ affectedRows: scenario.deleted }, undefined];
        if (/FROM user_cards/.test(sql)) return [scenario.cards, undefined];
        if (/FROM card_auctions/.test(sql)) return [scenario.auctions, undefined];
        if (/FROM players/.test(sql)) return [[{ purple_coins: 1000, username: 'u' }], undefined];
        if (/^DELETE/.test(sql)) return [{ affectedRows: scenario.deleted }, undefined];
        return [{ affectedRows: 1, insertId: 1 }, undefined];
    }
};
require.cache[connPath] = { id: connPath, filename: connPath, loaded: true, exports: { pool: { getConnection: async () => fakeConn }, query: async () => [] } };
const { sellCards } = require('../src/utils/cardSale');
const card = id => ({ id, player_name: 'P' + id, rarity: 'Bagre', position: 'VL', overall_rating: 50, stats: { defesa: 50, drible: 50, passe: 50, finalizacao: 50 }, habilidade_equipada: null });
(async () => {
    scenario = { cards: [card(1), card(2)], auctions: [{ card_id: 2 }], deleted: 2 };
    log.length = 0;
    let r = await sellCards('d', [1, 2]);
    if (r.ok || r.reason !== 'auction' || log.some(l => /^DELETE|^UPDATE players/.test(l)) || !log.includes('ROLLBACK')) throw new Error('leilão deveria bloquear tudo sem pagar');
    scenario = { cards: [card(1)], auctions: [], deleted: 2 };
    r = await sellCards('d', [1, 2]);
    if (r.ok || r.reason !== 'missing') throw new Error('carta ausente deveria bloquear');
    scenario = { cards: [card(1), card(2)], auctions: [], deleted: 1 };
    log.length = 0;
    let failed = false;
    try { await sellCards('d', [1, 2]); } catch (_) { failed = true; }
    if (!failed || log.some(l => /^UPDATE players/.test(l)) || !log.includes('ROLLBACK')) throw new Error('venda parcial não pode pagar');
    scenario = { cards: [card(1), card(2)], auctions: [], deleted: 2 };
    log.length = 0;
    r = await sellCards('d', [1, 2]);
    if (!r.ok || r.balanceAfter !== r.balanceBefore + r.total || r.total <= 0 || !log.includes('COMMIT')) throw new Error('venda válida falhou');
    if (!scenario.creditSql.includes('purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?')) throw new Error('A venda deve atualizar purple_coins_earned na mesma transação');
    if (scenario.creditParams[0] !== r.total || scenario.creditParams[1] !== r.total || scenario.creditParams[2] !== 'd') throw new Error('Ganhos históricos e saldo devem receber o mesmo total');
    console.log('CARD_SALE_TESTS_OK: leilão bloqueia sem pagar, carta ausente bloqueia, venda parcial reverte, venda válida credita saldo atômico.');
})().catch(e => { console.error(e.message); process.exit(1); });
