const express = require('express');
const cors = require('cors');
const { getPlayersWithStats } = require('../database/models/player');
const { getTeamsWithStats } = require('../database/models/team');
const { query } = require('../database/connection');

// Criar router para APIs locais
const apiRouter = express.Router();

// Middleware CORS
apiRouter.use(cors());

// ---- Proteção do banco: rate limit por IP + cache em memória ----
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = parseInt(process.env.API_RATE_MAX || '30', 10);
const rateHits = new Map();

apiRouter.use((req, res, next) => {
    // Express calcula req.ip a partir do proxy confiável configurado no app.
    // Nunca ler o header X-Forwarded-For diretamente: o cliente pode forjá-lo.
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const hit = rateHits.get(ip);
    if (!hit || now - hit.start > RATE_WINDOW_MS) {
        rateHits.set(ip, { start: now, count: 1 });
        return next();
    }
    hit.count += 1;
    if (hit.count > RATE_MAX) {
        res.set('Retry-After', '60');
        return res.status(429).json({ error: 'Muitas requisições. Tente novamente em instantes.' });
    }
    next();
});
setInterval(() => {
    const now = Date.now();
    for (const [ip, hit] of rateHits) if (now - hit.start > RATE_WINDOW_MS) rateHits.delete(ip);
}, RATE_WINDOW_MS).unref();

const apiCache = new Map(); // key -> { at, promise }
const API_CACHE_TTL_MS = parseInt(process.env.API_CACHE_TTL_MS || '60000', 10);
function cached(key, loader, ttl = API_CACHE_TTL_MS) {
    const hit = apiCache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.promise;
    const promise = Promise.resolve().then(loader);
    const entry = { at: Date.now(), promise };
    apiCache.set(key, entry);
    promise.catch(() => { if (apiCache.get(key) === entry) apiCache.delete(key); });
    return promise;
}


// API para buscar todos os players com estatísticas completas
apiRouter.get('/players', async (req, res) => {
    try {
        const players = await cached('players', () => getPlayersWithStats());
        res.json(players);
    } catch (error) {
        console.error('Erro ao buscar players:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para buscar todos os times com informações dos donos
apiRouter.get('/teams', async (req, res) => {
    try {
        const teams = await cached('teams', () => getTeamsWithStats());
        res.json(teams);
    } catch (error) {
        console.error('Erro ao buscar teams:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para buscar torneios
apiRouter.get('/tournaments', async (req, res) => {
    try {
        const tournaments = await require('../services/tournamentV2').list(30);
        // Apenas informações públicas; inscrições/saldos só no endpoint /admin/torneios.
        res.json(tournaments.map(t => ({ id:t.id, name:t.name, format:t.format, max_teams:t.max_teams, status:t.status, channel_id:t.channel_id, date:t.date, time:t.time, started_at:t.started_at, finished_at:t.finished_at })));
    } catch (error) {
        console.error('Erro ao buscar torneios:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para buscar templates de jogadores
apiRouter.get('/templates', async (req, res) => {
    try {
        const { getAllTemplates } = require('../database/models/template');
        const templates = await cached('templates', () => getAllTemplates());
        res.json(templates);
    } catch (error) {
        console.error('Erro ao buscar templates:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para buscar template específico por ID
apiRouter.get('/templates/:id', async (req, res) => {
    try {
        const { getTemplateById } = require('../database/models/template');
        const template = await getTemplateById(req.params.id);

        if (!template) {
            return res.status(404).json({ error: 'Template não encontrado' });
        }

        res.json(template);
    } catch (error) {
        console.error('Erro ao buscar template:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para buscar time específico por ID
apiRouter.get('/teams/:id', async (req, res) => {
    try {
        const { getTeamById } = require('../database/models/team');
        const team = await getTeamById(req.params.id);

        if (!team) {
            return res.status(404).json({ error: 'Time não encontrado' });
        }

        res.json(team);
    } catch (error) {
        console.error('Erro ao buscar time:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

// API para estatísticas gerais
apiRouter.get('/stats', async (req, res) => {
    try {
        const stats = await cached('stats', async () => {
            const rows = await query(`
                SELECT
                    (SELECT COUNT(*) FROM players) AS total_players,
                    (SELECT COUNT(*) FROM teams) AS total_teams,
                    (SELECT COALESCE(SUM(purple_coins), 0) FROM players) AS total_purple_coins,
                    (SELECT COUNT(*) FROM user_cards) AS total_cards,
                    (SELECT COUNT(*) FROM players WHERE team_name IS NOT NULL AND team_name <> 'Sem time') AS players_with_teams
            `);
            const r = (rows && rows[0]) || {};
            return {
                total_players: Number(r.total_players) || 0,
                total_teams: Number(r.total_teams) || 0,
                total_purple_coins: Number(r.total_purple_coins) || 0,
                total_cards: Number(r.total_cards) || 0,
                players_with_teams: Number(r.players_with_teams) || 0
            };
        });
        res.json(stats);
    } catch (error) {
        console.error('Erro ao buscar estatísticas:', error);
        res.status(500).json({
            error: 'Erro interno do servidor'
        });
    }
});

module.exports = apiRouter;
