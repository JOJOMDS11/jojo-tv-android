const { query } = require('../connection');
const { pool } = require('../connection');
const { normalizeRarity } = require('../../utils/rarity');
const { notifyCardsChanged } = require('../../utils/cardEvents');

// Normalize a card row: parse stats JSON and expose numeric stats as top-level properties
const normalizeCard = (row) => {
    if (!row) return row;
    row.rarity = normalizeRarity(row.rarity);
    try {
        const statsRaw = row.stats;
        let statsObj = {};
        if (statsRaw) {
            if (typeof statsRaw === 'object') statsObj = statsRaw;
            else {
                try { statsObj = JSON.parse(statsRaw); } catch (e) { statsObj = {}; }
            }
        }

        // Numeric fields we may store inside stats JSON for legacy DBs
        const numericFields = ['games_played', 'goals', 'assists', 'goals_conceded', 'clean_sheets', 'own_goals'];
        for (const f of numericFields) {
            if (typeof row[f] === 'undefined' || row[f] === null) {
                const v = statsObj[f];
                if (typeof v !== 'undefined') row[f] = v;
                else row[f] = 0;
            }
        }

        // 🎨 Garantir que campos de borda estejam presentes
        row.borda_cor1 = row.borda_cor1 || null;
        row.borda_cor2 = row.borda_cor2 || null;
        row.custom_border = row.custom_border || null;
        
        // 🎨 Construir custom_background a partir de fundo_cor1 e fundo_cor2
        // APENAS se custom_background ainda não existir (compatibilidade com formato antigo)
        if (!row.custom_background) {
            if (row.fundo_cor1 && row.fundo_cor2) {
                row.custom_background = `${row.fundo_cor1}|${row.fundo_cor2}`;
            } else if (row.fundo_cor1) {
                row.custom_background = row.fundo_cor1;
            }
        }
        
        row.tier = row.tier || row.template_tier || 'comum';

        return row;
    } catch (e) {
        return row;
    }
};

// Criar nova carta
const createCard = async (cardData) => {
    try {
        const sql = `
            INSERT INTO user_cards (
                discord_id, template_id, player_name, position, 
                avatar, rarity, overall_rating, source, stats,
                posicionamento, saidaDeBola, defesa, drible, passe, finalizacao,
                goals_conceded, clean_sheets, own_goals, negociavel, colecao_id, position_changed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;

        cardData.rarity = normalizeRarity(cardData.rarity);
        const stats = cardData.stats || {};
        const values = [
            cardData.discord_id,
            cardData.template_id,
            cardData.player_name,
            cardData.position,
            cardData.avatar,
            cardData.rarity,
            cardData.overall_rating,
            cardData.source || 'pack',
            JSON.stringify(stats),
            stats.posicionamento || 0,
            stats.saidaDeBola || 0,
            stats.defesa || 0,
            stats.drible || 0,
            stats.passe || 0,
            stats.finalizacao || 0,
            cardData.goals_conceded || 0,
            cardData.clean_sheets || 0,
            cardData.own_goals || 0,
            typeof cardData.negociavel === 'boolean' ? cardData.negociavel : true,
            cardData.colecao_id || null,
            false
        ];

        const result = await query(sql, values);
        // MySQL2 retorna array [ResultSetHeader], então pegamos insertId do primeiro elemento
        const insertId = result.insertId || (Array.isArray(result) && result[0] ? result[0].insertId : null);
        
        if (!insertId) {
            console.error('⚠️ createCard: insertId não foi retornado!', { result });
            throw new Error('Falha ao obter ID da carta criada');
        }
        
        if (cardData.rarity === 'Prime') {
            const { rolarEAplicar, rolarFundoAlternativoPrime } = require('../../utils/primeEspecial');
            // Preserva os raríssimos cosméticos antigos nas rotas que já os sorteavam.
            // Toda Prime recém-criada, independentemente da origem, participa do novo
            // sorteio de 6% de FUNDO alternativo. Nunca é tratado como Prime Especial.
            const visual = cardData.rolarPrimeEspecial
                ? await rolarEAplicar(insertId, cardData.discord_id)
                : await rolarFundoAlternativoPrime(insertId, cardData.discord_id);
            if (visual) {
                if (visual.tipo === 'fundo_alternativo') cardData.fundoAlternativo = true;
                else cardData.primeEspecial = visual;
                if (visual.fundo) {
                    cardData.fundo_cor1 = visual.fundo.cor1;
                    cardData.fundo_cor2 = visual.fundo.cor2;
                    cardData.custom_background = visual.fundo.cor2
                        ? `${visual.fundo.cor1}|${visual.fundo.cor2}`
                        : visual.fundo.cor1;
                }
                if (visual.borda) {
                    cardData.borda_cor1 = visual.borda.cor1;
                    cardData.borda_cor2 = visual.borda.cor2;
                }
            }
        }

        if (cardData.rarity === 'Prime Purple') {
            try { await require('../../utils/purplePrimeVisual').applyPurplePrimeVisual(insertId,cardData.discord_id); }
            catch(err) { console.error(`[purplePrimeVisual] Carta ${insertId} criada, mas cosmético não foi salvo:`,err.message); }
        }
        notifyCardsChanged(cardData.discord_id);
        // Anúncio assíncrono: a obtenção da carta nunca depende da API do Discord.
        require('../../utils/mitadas').notifyCard(insertId,cardData.discord_id);
        return insertId;
    } catch (error) {
        console.error('Erro ao criar carta:', error);
        throw error;
    }
};

// Buscar cartas por jogador
const getCardsByPlayer = async (discordId) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.discord_id = ? 
            ORDER BY uc.overall_rating DESC, uc.created_at DESC
        `;

        const rows = await query(sql, [discordId]);
        return (rows || []).map(normalizeCard);
    } catch (error) {
        console.error('Erro ao buscar cartas do jogador:', error);
        throw error;
    }
};

// Alias para getUserCards (compatibilidade)
const getUserCards = getCardsByPlayer;

// Contar cartas do usuário
const getUserCardCount = async (discordId) => {
    try {
        const sql = `
            SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN rarity = 'Prime Purple' THEN 1 ELSE 0 END) as purpleprime,
                SUM(CASE WHEN rarity = 'Prime' THEN 1 ELSE 0 END) as prime,
                SUM(CASE WHEN rarity = 'GOAT' THEN 1 ELSE 0 END) as goat,
                SUM(CASE WHEN rarity = 'Médio' THEN 1 ELSE 0 END) as medio,
                SUM(CASE WHEN rarity = 'Bagre' THEN 1 ELSE 0 END) as bagre
            FROM user_cards 
            WHERE discord_id = ?
        `;
        const rows = await query(sql, [discordId]);
        return rows[0];
    } catch (error) {
        console.error('Erro ao contar cartas do usuário:', error);
        throw error;
    }
};

// Buscar cartas por raridade
const getCardsByRarity = async (discordId, rarity) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.discord_id = ? AND uc.rarity = ?
            ORDER BY uc.overall_rating DESC, uc.created_at DESC
        `;

        const rows = await query(sql, [discordId, rarity]);
        return (rows || []).map(normalizeCard);
    } catch (error) {
        console.error('Erro ao buscar cartas por raridade:', error);
        throw error;
    }
};

// Buscar cartas por nome do jogador
const getCardsByPlayerName = async (discordId, playerName) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.discord_id = ? AND uc.player_name LIKE ?
            ORDER BY uc.overall_rating DESC, uc.created_at DESC
        `;

        const rows = await query(sql, [discordId, `%${playerName}%`]);
        return (rows || []).map(normalizeCard);
    } catch (error) {
        console.error('Erro ao buscar cartas por nome:', error);
        throw error;
    }
};

const isCardInActiveAuction = async (cardId) => {
    try {
        const rows = await query(
            `SELECT auction_id FROM card_auctions WHERE card_id = ? AND status = 'active' LIMIT 1`,
            [cardId]
        );
        return Boolean(rows && rows.length);
    } catch (error) {
        // Compatibilidade enquanto a migração do leilão ainda não foi aplicada.
        if (error && error.code === '42P01') return false;
        throw error;
    }
};

const clearTeamSlots = async (cardIds) => {
    if (!cardIds || cardIds.length === 0) return;
    const marks = cardIds.map(() => '?').join(',');
    for (const slot of ['gk_card_id', 'vl_card_id', 'pv_card_id']) {
        try {
            await query(`UPDATE teams SET ${slot} = NULL WHERE ${slot} IN (${marks})`, cardIds);
        } catch (error) {
            console.warn('Aviso: não foi possível limpar o slot do time:', error && error.message ? error.message : error);
        }
    }
};

const deleteCard = async (cardId, discordId) => {
    try {
        if (await isCardInActiveAuction(cardId)) return false;
        const result = await query(
            'DELETE FROM user_cards WHERE id = ? AND discord_id = ?',
            [cardId, discordId]
        );
        const deleted = result.affectedRows > 0;
        if (deleted) {
            await clearTeamSlots([cardId]);
            notifyCardsChanged(discordId);
        }
        return deleted;
    } catch (error) {
        console.error('Erro ao deletar carta:', error);
        throw error;
    }
};

const deleteCardsByIds = async (cardIds, discordId) => {
    if (!cardIds || cardIds.length === 0) return 0;
    try {
        for (const cardId of cardIds) {
            if (await isCardInActiveAuction(cardId)) return 0;
        }
        const marks = cardIds.map(() => '?').join(',');
        const result = await query(
            `DELETE FROM user_cards WHERE id IN (${marks}) AND discord_id = ?`,
            [...cardIds, discordId]
        );
        const deleted = result.affectedRows || 0;
        if (deleted > 0) {
            await clearTeamSlots(cardIds);
            notifyCardsChanged(discordId);
        }
        return deleted;
    } catch (error) {
        console.error('Erro ao deletar cartas:', error);
        throw error;
    }
};

// Buscar carta específica
const getCardById = async (cardId, discordId) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.id as borda_id,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.id = ? AND uc.discord_id = ?
        `;

        const rows = await query(sql, [cardId, discordId]);
        return normalizeCard(rows[0] || null);
    } catch (error) {
        console.error('Erro ao buscar carta por ID:', error);
        throw error;
    }
};

// Alias para compatibilidade
const getUserCardById = getCardById;

// Transferir carta entre jogadores
const transferCard = async (cardId, fromDiscordId, toDiscordId) => {
    try {
        if (await isCardInActiveAuction(cardId)) return false;
        const sql = `
            UPDATE user_cards 
            SET discord_id = ?, updated_at = NOW()
            WHERE id = ? AND discord_id = ?
        `;

        const result = await query(sql, [toDiscordId, cardId, fromDiscordId]);
        if (result.affectedRows > 0) {
            await require('../../utils/primeEspecial').acompanharTransferencia(cardId, toDiscordId);
            notifyCardsChanged(fromDiscordId, toDiscordId);
        }
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Erro ao transferir carta:', error);
        throw error;
    }
};

// Verificar se carta pertence ao jogador
const cardBelongsToPlayer = async (cardId, discordId) => {
    try {
        const sql = `
            SELECT id FROM user_cards 
            WHERE id = ? AND discord_id = ?
        `;

        const rows = await query(sql, [cardId, discordId]);
        return rows.length > 0;
    } catch (error) {
        console.error('Erro ao verificar posse da carta:', error);
        throw error;
    }
};

// Buscar cartas por posição
const getCardsByPosition = async (discordId, position) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.discord_id = ? AND uc.position = ?
            ORDER BY uc.overall_rating DESC, uc.created_at DESC
        `;

        const rows = await query(sql, [discordId, position]);
        return (rows || []).map(normalizeCard);
    } catch (error) {
        console.error('Erro ao buscar cartas por posição:', error);
        throw error;
    }
};

// Contar cartas do jogador
const getPlayerCardCount = async (discordId) => {
    try {
        const sql = `
            SELECT 
                COUNT(*) as total,
                COUNT(CASE WHEN rarity = 'Bronze' THEN 1 END) as bronze,
                COUNT(CASE WHEN rarity = 'Prata' THEN 1 END) as silver,
                COUNT(CASE WHEN rarity = 'Ouro' THEN 1 END) as gold,
                COUNT(CASE WHEN rarity = 'Prime' THEN 1 END) as prime
            FROM user_cards 
            WHERE discord_id = ?
        `;

        const rows = await query(sql, [discordId]);
        return rows[0] || { total: 0, bronze: 0, silver: 0, gold: 0, prime: 0 };
    } catch (error) {
        console.error('Erro ao contar cartas:', error);
        throw error;
    }
};

// Atualizar stats da carta
const updateCardStats = async (cardId, newStats) => {
    try {
        const sql = `
            UPDATE user_cards 
            SET stats = ?, updated_at = NOW()
            WHERE id = ?
        `;

        const result = await query(sql, [JSON.stringify(newStats), cardId]);
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Erro ao atualizar stats da carta:', error);
        throw error;
    }
};

// Buscar cartas duplicadas (mesmo template)
const getDuplicateCards = async (discordId, templateId) => {
    try {
        const sql = `
            SELECT uc.*, 
                   pt.name as template_name,
                   pt.avatar as template_avatar,
                   pt.tier as template_tier,
                   pt.rarity as template_rarity,
                   col.nome as colecao_nome,
                   col.icone as colecao_icone,
                   col.cor as colecao_cor,
                   bc.cor1 as borda_cor1,
                   bc.cor2 as borda_cor2
            FROM user_cards uc 
            LEFT JOIN player_templates pt ON uc.template_id = pt.id 
            LEFT JOIN colecoes col ON uc.colecao_id = col.id
            LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
            WHERE uc.discord_id = ? AND uc.template_id = ?
            ORDER BY uc.overall_rating DESC
        `;

        const rows = await query(sql, [discordId, templateId]);
        return (rows || []).map(normalizeCard);
    } catch (error) {
        console.error('Erro ao buscar cartas duplicadas:', error);
        throw error;
    }
};

// module.exports will be defined after helper functions to avoid TDZ issues

// Incrementar stats numéricos da carta (games_played, goals, assists, goals_conceded, clean_sheets, own_goals)
const incrementCardStats = async (cardId, deltas = {}) => {
    try {
        // Campos numéricos suportados
        const allowed = ['games_played', 'goals', 'assists', 'goals_conceded', 'clean_sheets', 'own_goals'];
        const sets = [];
        const values = [];

        for (const field of allowed) {
            // accept zero or negative deltas; only skip when undefined or null
            if (typeof deltas[field] !== 'undefined' && deltas[field] !== null) {
                sets.push(`${field} = GREATEST(COALESCE(${field},0) + ?, 0)`);
                values.push(deltas[field]);
            }
        }

        if (sets.length === 0) return false;

        values.push(cardId);

        const sql = `UPDATE user_cards SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ?`;
        const result = await query(sql, values);
        return result.affectedRows > 0;
    } catch (error) {
        // If the DB doesn't have the numeric columns (legacy schema), fall back to storing/incrementing inside the `stats` JSON
        if (error && (error.code === 'ER_BAD_FIELD_ERROR' || (error.message && error.message.includes('Unknown column')))) {
            try {
                console.warn('incrementCardStats: numeric columns missing, falling back to JSON `stats` update for card', cardId);

                // Read current stats JSON
                const rows = await query('SELECT stats FROM user_cards WHERE id = ?', [cardId]);
                const currentStatsRaw = rows && rows[0] ? rows[0].stats : null;
                let statsObj = {};
                if (currentStatsRaw) {
                    try { statsObj = typeof currentStatsRaw === 'object' ? currentStatsRaw : JSON.parse(currentStatsRaw); } catch (e) { statsObj = {}; }
                }

                // Apply numeric deltas into statsObj
                const allowed = ['games_played', 'goals', 'assists', 'goals_conceded', 'clean_sheets', 'own_goals'];
                for (const field of allowed) {
                    if (typeof deltas[field] !== 'undefined' && deltas[field] !== null) {
                        const prev = Number(statsObj[field] || 0);
                        statsObj[field] = prev + Number(deltas[field]);
                    }
                }

                // Persist back into stats JSON
                await query('UPDATE user_cards SET stats = ?, updated_at = NOW() WHERE id = ?', [JSON.stringify(statsObj), cardId]);
                return true;
            } catch (innerErr) {
                console.error('Erro ao aplicar fallback JSON em incrementCardStats:', innerErr);
                throw innerErr;
            }
        }

        console.error('Erro ao incrementar stats da carta:', error);
        throw error;
    }
};

// Buscar múltiplas cartas por IDs com JOIN em player_templates (carrega template_name/avatar)
async function getCardsByIds(ids = [], ownerDiscordId = null) {
    if (!ids || !ids.length) return {};
    // proteger contra SQL injection ao construir placeholders
    const placeholders = ids.map(() => '?').join(',');
    const sql = `
        SELECT uc.*, 
               pt.name as template_name, 
               pt.avatar as template_avatar,
               pt.tier as template_tier,
               pt.rarity as template_rarity,
               col.nome as colecao_nome,
               col.icone as colecao_icone,
               col.cor as colecao_cor,
               bc.cor1 as borda_cor1,
               bc.cor2 as borda_cor2
        FROM user_cards uc
        LEFT JOIN player_templates pt ON pt.id = uc.template_id
        LEFT JOIN colecoes col ON uc.colecao_id = col.id
        LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
        WHERE uc.id IN (${placeholders})
    `;
    const params = [...ids];
    try {
        let rows;
        // Prefer pool.execute (mysql2). Se não disponível, cair para pool.query (mysql)
        if (typeof pool.execute === 'function') {
            const result = await pool.execute(sql, params);
            rows = result[0];
        } else if (typeof pool.query === 'function') {
            rows = await new Promise((resolve, reject) => {
                pool.query(sql, params, (err, results) => {
                    if (err) return reject(err);
                    resolve(results);
                });
            });
        } else {
            throw new Error('Database pool does not support execute or query');
        }

        // normalizar: map by id for convenience
        const map = {};
        for (const r of rows) {
            map[r.id] = r;
        }
        return map;
    } catch (err) {
        console.error('getCardsByIds error', err);
        throw err;
    }
}

// Criar tabela de cartas (se não existir)
async function createCardsTable() {
    const sql = `
        CREATE TABLE IF NOT EXISTS cards (
            id INT AUTO_INCREMENT PRIMARY KEY,
            owner_discord_id VARCHAR(255) NOT NULL,
            template_id INT,
            player_name VARCHAR(100),
            position VARCHAR(10),
            avatar TEXT,
            rarity VARCHAR(50),
            overall INT,
            pace INT,
            shooting INT,
            passing INT,
            dribbling INT,
            defending INT,
            physical INT,
            colecao_id INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (template_id) REFERENCES player_templates(id) ON DELETE SET NULL,
            FOREIGN KEY (colecao_id) REFERENCES colecoes(id) ON DELETE SET NULL
        )
    `;
    await query(sql);
}

// Atualizar coleção da carta
const updateCardColecao = async (cardId, ownerId, colecaoId) => {
    try {
        const sql = `
            UPDATE user_cards 
            SET colecao_id = ?, updated_at = NOW() 
            WHERE id = ? AND discord_id = ?
        `;

        const result = await query(sql, [colecaoId, cardId, ownerId]);
        return result.affectedRows > 0;
    } catch (error) {
        console.error('Erro ao atualizar coleção da carta:', error);
        throw error;
    }
};

module.exports = {
    createCard,
    getCardsByPlayer,
    getUserCards,
    getUserCardCount,
    getCardsByRarity,
    getCardsByPlayerName,
    deleteCard,
    deleteCardsByIds,
    getCardById,
    getUserCardById,
    transferCard,
    cardBelongsToPlayer,
    getCardsByPosition,
    getPlayerCardCount,
    updateCardStats,
    getDuplicateCards,
    incrementCardStats,
    getCardsByIds,
    createCardsTable,
    updateCardColecao
};
