const { query } = require('../connection');

/**
 * Atualiza stats de vários cards em lote usando UPDATE com CASE.
 * @param {Array} increments - Array de objetos { id, games_played, goals, assists, ... }
 * @returns {Promise}
 */
async function updateCardStatsBatch(increments) {
    if (!Array.isArray(increments) || increments.length === 0) {
        console.warn('updateCardStatsBatch: No increments provided or invalid format');
        return;
    }

    try {
        for (const increment of increments) {
            const {
                cardId,
                games_played = 0,
                goals = 0,
                assists = 0,
                goals_conceded = 0,
                clean_sheets = 0,
                own_goals = 0
            } = increment;

            if (!cardId) {
                console.warn('updateCardStatsBatch: Invalid cardId in increment:', increment);
                continue;
            }

            // Atualizar stats da carta (inclui gols sofridos e clean sheets para GK)
            const sql = `
                UPDATE user_cards
                SET
                    games_played = COALESCE(games_played, 0) + ?,
                    goals = COALESCE(goals, 0) + ?,
                    assists = COALESCE(assists, 0) + ?,
                    goals_conceded = COALESCE(goals_conceded, 0) + ?,
                    clean_sheets = COALESCE(clean_sheets, 0) + ?,
                    own_goals = COALESCE(own_goals, 0) + ?
                WHERE id = ?
            `;

            await query(sql, [games_played, goals, assists, goals_conceded, clean_sheets, own_goals, cardId]);
        }

        console.log(`updateCardStatsBatch: Updated stats for ${increments.length} cards`);
    } catch (error) {
        console.error('updateCardStatsBatch: Failed to update card stats:', error);
        throw error;
    }
}

module.exports = { updateCardStatsBatch };
