'use strict';
const crypto = require('node:crypto');
const PATH = '/api/dt-bridge/v1/me';
const NONCE_TTL = 90_000;
const seen = new Map();
const allowedId = id => /^\d{15,22}$/.test(String(id || ''));
const parseIds = s => new Set(String(s || '').split(',').map(x => x.trim()).filter(allowedId));
const hmac = (key, method, path, userId, timestamp, nonce) => crypto.createHmac('sha256', key)
  .update([method, path, userId, timestamp, nonce].join('\n')).digest('hex');
const safeEq = (a, b) => /^[0-9a-f]{64}$/.test(a) && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
function createVerifier({ secret, allowedIds, now = () => Date.now(), used = seen } = {}) {
  const allow = parseIds(allowedIds);
  const enabled = typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32 && allow.size > 0;
  return function verify(req) {
    if (!enabled) return { ok: false, status: 503, error: 'Bridge desabilitada.' };
    if (req.method !== 'GET' || req.originalUrl !== PATH) return { ok: false, status: 404, error: 'Rota não disponível.' };
    const uid = String(req.get('X-DT-User') || '');
    const ts = String(req.get('X-DT-Timestamp') || '');
    const nonce = String(req.get('X-DT-Nonce') || '');
    const sig = String(req.get('X-DT-Signature') || '');
    if (!allow.has(uid) || !/^\d{13}$/.test(ts) || !/^[a-f0-9]{32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig))
      return { ok: false, status: 403, error: 'Credenciais inválidas.' };
    if (Math.abs(now() - Number(ts)) > 60_000) return { ok: false, status: 403, error: 'Assinatura expirada.' };
    const expected = hmac(secret, 'GET', PATH, uid, ts, nonce);
    if (!safeEq(expected, sig)) return { ok: false, status: 403, error: 'Assinatura inválida.' };
    for (const [key, until] of used) if (until < now()) used.delete(key);
    const nonceKey = uid + ':' + nonce;
    if (used.has(nonceKey)) return { ok: false, status: 409, error: 'Requisição repetida.' };
    used.set(nonceKey, now() + NONCE_TTL);
    return { ok: true, uid };
  };
}
module.exports = { createVerifier, hmac, PATH };
