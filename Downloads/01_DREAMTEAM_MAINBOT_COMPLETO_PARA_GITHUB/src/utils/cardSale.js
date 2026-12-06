'use strict';
const { pool } = require('../database/connection');
const { getCardSellPrice } = require('./cardPricing');
const { normalizeRarity } = require('./rarity');
const { notifyCardsChanged } = require('./cardEvents');

const TEAM_SLOTS = ['gk_card_id', 'vl_card_id', 'pv_card_id'];

function priceOf(row) {
    return getCardSellPrice({
        rarity: normalizeRarity(row.rarity),
        position: row.position,
        overall: row.overall_rating,
        stats: row.stats,
        habilidade_equipada: row.habilidade_equipada,
        orb_chance_used: row.orb_chance_used,
        orb_corruption_used: row.orb_corruption_used,
        orb_exalted_used: row.orb_exalted_used,
        purple_power: row.purple_power,
        stats_rerolled: row.stats_rerolled,
        position_changed: row.position_changed
    });
}

async function sellCards(discordId, rawIds) {
    const ids = [...new Set((rawIds || []).map(Number).filter(Number.isInteger))];
    if (!ids.length) return { ok: false, reason: 'empty', message: 'Nenhuma carta informada.' };
    const marks = ids.map(() => '?').join(',');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [cards] = await conn.query(
            `SELECT * FROM user_cards WHERE id IN (${marks}) AND discord_id = ? FOR UPDATE`,
            [...ids, discordId]
        );
        if (cards.length !== ids.length) {
            await conn.rollback();
            return { ok: false, reason: 'missing', message: 'Uma ou mais cartas não existem mais ou não são suas. Nada foi vendido.' };
        }
        const [auctions] = await conn.query(
            `SELECT card_id FROM card_auctions WHERE card_id IN (${marks}) AND status = 'active'`,
            ids
        );
        if (auctions.length) {
            await conn.rollback();
            const blocked = auctions.map(a => `#${a.card_id}`).join(', ');
            return { ok: false, reason: 'auction', message: `A carta ${blocked} está em leilão ativo e não pode ser vendida. Nada foi vendido.` };
        }
        const [players] = await conn.query(
            'SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE',
            [discordId]
        );
        const player = players[0];
        if (!player) {
            await conn.rollback();
            return { ok: false, reason: 'player', message: 'Jogador não encontrado.' };
        }
        const prices = cards.map(row => ({ id: Number(row.id), name: row.player_name, rarity: normalizeRarity(row.rarity), price: priceOf(row) }));
        const total = prices.reduce((sum, item) => sum + item.price, 0);
        if (!Number.isSafeInteger(total) || total <= 0) {
            throw new Error('Valor de venda inválido: operação cancelada sem alterar saldo ou cartas.');
        }
        const [deleted] = await conn.query(
            `DELETE FROM user_cards WHERE id IN (${marks}) AND discord_id = ?`,
            [...ids, discordId]
        );
        if (Number(deleted.affectedRows) !== ids.length) throw new Error('Falha ao remover as cartas da venda.');
        for (const slot of TEAM_SLOTS) {
            await conn.query(`UPDATE teams SET ${slot} = NULL WHERE ${slot} IN (${marks})`, ids);
        }
        const before = Number(player.purple_coins) || 0;
        const after = before + total;
        await conn.query(
            `UPDATE players SET purple_coins = purple_coins + ?,
                purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?,
                updated_at = NOW() WHERE discord_id = ?`,
            [total, total, discordId]
        );
        await conn.query(
            `INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata) VALUES (?,?,'GAIN','card_sale',?,?,?,?,?) RETURNING id`,
            [discordId, player.username || player.name || null, `${ids.length} carta(s) vendida(s)`, total, before, after, JSON.stringify({ source: 'card_sale', card_ids: ids })]
        );
        await conn.commit();
        notifyCardsChanged(discordId);
        return { ok: true, total, prices, balanceBefore: before, balanceAfter: after };
    } catch (error) {
        try { await conn.rollback(); } catch (_) {}
        throw error;
    } finally {
        conn.release();
    }
}

module.exports = { sellCards, priceOf };
