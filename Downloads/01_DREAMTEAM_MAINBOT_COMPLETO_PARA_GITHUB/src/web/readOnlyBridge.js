'use strict';
// Read-only bridge for the local DreamTeam Companion developer preview.
// This module NEVER executes game commands or writes to the database.
const express = require('express');
const { createVerifier, hmac, PATH } = require('./bridgeAuth');
function createReadOnlyBridge({ loadStatus } = {}) {
  const router = express.Router();
  const verify = createVerifier({ secret: process.env.DT_BRIDGE_KEY, allowedIds: process.env.DT_BRIDGE_ALLOWED_DISCORD_IDS });
  const statusLoader = loadStatus || (async user => require('./webRoutes').getSafeStatus(user));
  const limits = new Map();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Content-Type-Options', 'nosniff'); next(); });
  router.get('/me', async (req, res) => {
    const result = verify(req);
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    const stamp = Date.now();
    const bucket = limits.get(result.uid);
    if (!bucket || bucket.until < stamp) limits.set(result.uid, { count: 1, until: stamp + 60_000 });
    else if (++bucket.count > 60) return res.status(429).json({ error: 'Limite de consultas atingido.' });
    try {
      // Name/avatar are returned by the local Discord OAuth session, not supplied by the client to Render.
      const status = await statusLoader({ id: result.uid, username: 'Jogador', avatar: null });
      return res.json({ ...status, user: { id: result.uid }, bridge: { readOnly: true, official: true } });
    } catch (err) {
      console.error('[dt bridge] Consulta indisponível:', err.message);
      return res.status(503).json({ error: 'Consulta indisponível.' });
    }
  });
  router.all('*', (_req, res) => res.status(405).json({ error: 'Bridge somente leitura.' }));
  return router;
}
module.exports = { createReadOnlyBridge, createVerifier, hmac, PATH };
