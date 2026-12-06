const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { query } = require('../database/connection');
const Colecao = require('../database/models/colecao');

// Todas as rotas /admin exigem uma chave privada enviada no header:
// Authorization: Bearer <ADMIN_API_KEY>
// A chave deve existir somente no ambiente do servidor (Render), nunca no frontend.
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const authFailures = new Map();
const MAX_TRACKED_IPS = 10000;
let warnedMissingAdminKey = false;

function pruneAuthFailures(now = Date.now()) {
    for (const [ip, entry] of authFailures) {
        if (now - entry.startedAt >= AUTH_WINDOW_MS) authFailures.delete(ip);
    }
    // Limita a memória em caso de ataque de múltiplos endereços IP.
    while (authFailures.size > MAX_TRACKED_IPS) {
        authFailures.delete(authFailures.keys().next().value);
    }
}
const authCleanup = setInterval(pruneAuthFailures, AUTH_WINDOW_MS);
authCleanup.unref?.();

function getClientKey(req) {
    return req.ip || req.socket?.remoteAddress || 'unknown';
}

function registerAuthFailure(clientKey) {
    const now = Date.now();
    const current = authFailures.get(clientKey);

    if (!current || now - current.startedAt >= AUTH_WINDOW_MS) {
        authFailures.set(clientKey, { startedAt: now, count: 1 });
        if (authFailures.size > MAX_TRACKED_IPS) pruneAuthFailures(now);
        return { blocked: false, remaining: AUTH_MAX_FAILURES - 1 };
    }

    current.count += 1;
    authFailures.set(clientKey, current);

    const retryAfterSeconds = Math.max(1, Math.ceil((AUTH_WINDOW_MS - (now - current.startedAt)) / 1000));
    return {
        blocked: current.count > AUTH_MAX_FAILURES,
        remaining: Math.max(0, AUTH_MAX_FAILURES - current.count),
        retryAfterSeconds
    };
}

function safeTokenEquals(provided, expected) {
    // Hashes possuem sempre o mesmo tamanho, permitindo comparação constante.
    const providedHash = crypto.createHash('sha256').update(provided || '').digest();
    const expectedHash = crypto.createHash('sha256').update(expected || '').digest();
    const hashesMatch = crypto.timingSafeEqual(providedHash, expectedHash);
    return hashesMatch && Boolean(provided) && provided.length === expected.length;
}

function requireAdminApiKey(req, res, next) {
    const expected = process.env.ADMIN_API_KEY;

    // Falha fechada: sem segredo configurado, nenhuma rota administrativa funciona.
    if (!expected || expected.length < 32) {
        if (!warnedMissingAdminKey) {
            console.error('🔒 [ADMIN] ADMIN_API_KEY ausente ou fraca. Rotas administrativas bloqueadas. Configure uma chave aleatória de pelo menos 32 caracteres no Render.');
            warnedMissingAdminKey = true;
        }
        return res.status(503).json({ error: 'Rotas administrativas temporariamente indisponíveis.' });
    }

    const authHeader = req.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const provided = match ? match[1].trim() : '';

    if (!safeTokenEquals(provided, expected)) {
        const clientKey = getClientKey(req);
        const failure = registerAuthFailure(clientKey);
        res.set('Cache-Control', 'no-store');

        if (failure.blocked) {
            res.set('Retry-After', String(failure.retryAfterSeconds));
            return res.status(429).json({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
        }

        return res.status(401).json({ error: 'Não autorizado.' });
    }

    authFailures.delete(getClientKey(req));
    res.set('Cache-Control', 'no-store');
    return next();
}

// Protege TODAS as rotas deste router, inclusive GETs administrativos.
router.use(requireAdminApiKey);

function sendInternalError(res, label, error) {
    console.error(`❌ [ADMIN] ${label}:`, error);
    return res.status(500).json({ error: 'Erro interno ao processar a operação.' });
}

// ===== COLEÇÕES =====

router.get('/colecoes', async (req, res) => {
    try {
        const colecoes = await Colecao.getAllColecoes();
        return res.json(colecoes);
    } catch (error) {
        return sendInternalError(res, 'listar coleções', error);
    }
});

router.post('/colecoes', async (req, res) => {
    try {
        const { nome, descricao, cor, icone } = req.body || {};
        if (typeof nome !== 'string' || !nome.trim()) {
            return res.status(400).json({ error: 'Informe um nome válido para a coleção.' });
        }

        const id = await Colecao.createColecao(
            nome.trim(),
            typeof descricao === 'string' ? descricao : '',
            typeof cor === 'string' ? cor : null,
            typeof icone === 'string' ? icone : null
        );
        return res.status(201).json({ id, nome: nome.trim(), descricao, cor, icone });
    } catch (error) {
        return sendInternalError(res, 'criar coleção', error);
    }
});

router.put('/colecoes/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'ID de coleção inválido.' });
        }
        await Colecao.updateColecao(id, req.body || {});
        return res.json({ message: 'Coleção atualizada.' });
    } catch (error) {
        return sendInternalError(res, 'atualizar coleção', error);
    }
});

router.delete('/colecoes/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'ID de coleção inválido.' });
        }
        await Colecao.deleteColecao(id);
        return res.json({ message: 'Coleção deletada.' });
    } catch (error) {
        return sendInternalError(res, 'excluir coleção', error);
    }
});

// ===== NOVA TEMPORADA =====
// Proteção dupla: chave administrativa + feature flag + confirmação explícita.
// Deixe ENABLE_SEASON_RESET=false (ou ausente) no Render no uso normal.
router.post('/nova-season', async (req, res) => {
    if (process.env.ENABLE_SEASON_RESET !== 'true') {
        return res.status(404).json({ error: 'Operação indisponível.' });
    }

    if (req.body?.confirmacao !== 'RESETAR_TEMPORADA') {
        return res.status(400).json({ error: 'Confirmação ausente. Envie confirmacao: RESETAR_TEMPORADA.' });
    }

    try {
        // Operação destrutiva mantida, mas agora exige autorização e confirmação.
        await query('UPDATE players SET purple_coins = 0, points = 0');
        await query('UPDATE cards SET overall = 50, pace = 50, shooting = 50, passing = 50, dribbling = 50, defending = 50, physical = 50');
        await query('UPDATE teams SET wins = 0, draws = 0, losses = 0, goals_for = 0, goals_against = 0, points = 0');

        console.warn(`⚠️ [ADMIN] Temporada resetada por solicitação autenticada. IP=${getClientKey(req)}`);
        return res.json({ message: 'Temporada resetada com sucesso.' });
    } catch (error) {
        return sendInternalError(res, 'resetar temporada', error);
    }
});

// ===== RANKING ADMINISTRATIVO =====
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

        return res.json({ topPontos, topGols, topGolsSofridos });
    } catch (error) {
        return sendInternalError(res, 'consultar ranking', error);
    }
});

// ===== ATUALIZAR COLEÇÃO DE CARTA =====
router.put('/cards/:id/colecao', async (req, res) => {
    try {
        const cardId = Number(req.params.id);
        const { colecao_id, owner_discord_id } = req.body || {};

        if (!Number.isSafeInteger(cardId) || cardId <= 0) {
            return res.status(400).json({ error: 'ID de carta inválido.' });
        }
        if (!owner_discord_id || typeof owner_discord_id !== 'string') {
            return res.status(400).json({ error: 'owner_discord_id é obrigatório.' });
        }
        if (colecao_id !== null && colecao_id !== undefined && (!Number.isSafeInteger(Number(colecao_id)) || Number(colecao_id) <= 0)) {
            return res.status(400).json({ error: 'colecao_id inválido.' });
        }

        await query(
            'UPDATE cards SET colecao_id = ? WHERE id = ? AND owner_discord_id = ?',
            [colecao_id ?? null, cardId, owner_discord_id]
        );
        return res.json({ message: 'Coleção da carta atualizada.' });
    } catch (error) {
        return sendInternalError(res, 'atualizar coleção da carta', error);
    }
});



// ===== TORNEIOS V2 (exclusivo para backend administrativo autenticado) =====
router.get('/torneios', async (req,res) => {
    try { return res.json(await require('../services/tournamentV2').list()); }
    catch(e) { return sendInternalError(res,'listar torneios',e); }
});
router.get('/torneios/:id', async (req,res) => {
    try { const found=await require('../services/tournamentV2').details(req.params.id);return found?res.json(found):res.status(404).json({error:'Torneio não encontrado.'}); }
    catch(e) { return res.status(400).json({error:e.message}); }
});
router.post('/torneios', async (req,res) => {
    try {
      const svc=require('../services/tournamentV2');const ui=require('../utils/tournamentDiscordV2');
      const input=req.body||{};
      const t=await svc.create(input);
      const client=req.app.locals.discordClient;
      if(!client) return res.status(201).json({tournament:t,published:false,warning:'Bot do Discord ainda não conectado; publique pelo comando /torneio publicar.'});
      try { await ui.publishRegistration(client,t);return res.status(201).json({tournament:await svc.get(t.id),published:true}); }
      catch(e) { return res.status(201).json({tournament:t,published:false,warning:e.message}); }
    }catch(e){ return res.status(400).json({error:e.message}); }
});
router.post('/torneios/:id/publicar',async(req,res)=>{
    try{const svc=require('../services/tournamentV2'),ui=require('../utils/tournamentDiscordV2');const t=await svc.get(req.params.id);if(!t)return res.status(404).json({error:'Torneio inexistente.'});
        await ui.publishRegistration(req.app.locals.discordClient,t);return res.json({success:true,tournament_id:t.id});
    }catch(e){return res.status(400).json({error:e.message});}
});
router.post('/torneios/:id/iniciar',async(req,res)=>{
    try{const svc=require('../services/tournamentV2'),ui=require('../utils/tournamentDiscordV2');const t=await svc.start(req.params.id);try{await ui.publishStarted(req.app.locals.discordClient,t);return res.json({success:true,tournament_id:t.id});}
       catch(e){return res.json({success:true,tournament_id:t.id,published:false,warning:e.message});}
    }catch(e){return res.status(400).json({error:e.message});}
});
router.post('/torneios/:id/retomar',async(req,res)=>{
    try{await require('../utils/tournamentDiscordV2').refreshControl(req.app.locals.discordClient,req.params.id);return res.json({success:true});}
    catch(e){return res.status(400).json({error:e.message});}
});

module.exports = router;
