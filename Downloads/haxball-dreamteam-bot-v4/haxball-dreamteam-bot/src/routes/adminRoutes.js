const express = require('express');
const router = express.Router();
const { query } = require('../database/connection');
const Colecao = require('../database/models/colecao');

// ===== COLEÇÕES =====

router.get('/colecoes', async (req, res) => {
    try {
        const colecoes = await Colecao.getAllColecoes();
        res.json(colecoes);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/colecoes', async (req, res) => {
    try {
        const { nome, descricao, cor, icone } = req.body;
        const id = await Colecao.createColecao(nome, descricao, cor, icone);
        res.json({ id, nome, descricao, cor, icone });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.put('/colecoes/:id', async (req, res) => {
    try {
        await Colecao.updateColecao(req.params.id, req.body);
        res.json({ message: 'Coleção atualizada' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/colecoes/:id', async (req, res) => {
    try {
        await Colecao.deleteColecao(req.params.id);
        res.json({ message: 'Coleção deletada' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ===== NOVA SEASON (COM SENHA) =====

router.post('/nova-season', async (req, res) => {
    try {
        const { senha } = req.body;
        
        if (senha !== 'confirmar123') {
            return res.status(403).json({ error: 'Senha incorreta!' });
        }
        
        // Resetar purple coins e stats
        await query('UPDATE players SET purple_coins = 0, points = 0');
        await query('UPDATE cards SET overall = 50, pace = 50, shooting = 50, passing = 50, dribbling = 50, defending = 50, physical = 50');
        await query('UPDATE teams SET wins = 0, draws = 0, losses = 0, goals_for = 0, goals_against = 0, points = 0');
        
        res.json({ message: 'Season resetada com sucesso!' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ===== RANKING =====

router.get('/ranking', async (req, res) => {
    try {
        const topPontos = await query('SELECT * FROM players ORDER BY points DESC LIMIT 10');
        const topGols = await query(`
            SELECT owner_discord_id, SUM(shooting) as total_gols 
            FROM cards 
            GROUP BY owner_discord_id 
            ORDER BY total_gols DESC 
            LIMIT 10
        `);
        const topGolsSofridos = await query(`
            SELECT owner_discord_id, SUM(defending) as total_def
            FROM cards 
            GROUP BY owner_discord_id 
            ORDER BY total_def ASC 
            LIMIT 10
        `);
        
        res.json({ topPontos, topGols, topGolsSofridos });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ===== ATUALIZAR COLEÇÃO DE CARTA =====

router.put('/cards/:id/colecao', async (req, res) => {
    try {
        const { colecao_id, owner_discord_id } = req.body;
        await query('UPDATE cards SET colecao_id = ? WHERE id = ? AND owner_discord_id = ?', 
            [colecao_id, req.params.id, owner_discord_id]);
        res.json({ message: 'Coleção da carta atualizada' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
