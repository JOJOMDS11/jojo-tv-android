'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

function loadRouter(relative, dependencies) {
    const code = fs.readFileSync(path.join(root, relative), 'utf8');
    const handlers = [];
    const router = {
        use(fn) { handlers.push(fn); },
        get() {}, post() {}, put() {}, delete() {}
    };
    const imports = {
        express: { Router: () => router },
        cors: () => () => {},
        '../database/models/player': { getPlayersWithStats: async () => [] },
        '../database/models/team': { getTeamsWithStats: async () => [] },
        '../database/connection': { query: async () => [] },
        '../database/models/colecao': {},
        crypto: require('node:crypto'),
        ...dependencies
    };
    const module = { exports: {} };
    vm.runInNewContext(code, {
        module, exports: module.exports,
        require(name) { if (!(name in imports)) throw Error('Unexpected require ' + name); return imports[name]; },
        process: { env: { ADMIN_API_KEY: 'x'.repeat(48) } },
        Date, Math, console,
        setInterval: () => ({ unref() {} })
    }, { filename: relative });
    assert.equal(module.exports, router);
    return handlers;
}

function call(middleware, ip, forwardedHeader, token) {
    const req = {
        ip, socket: { remoteAddress: '127.0.0.1' },
        headers: { 'x-forwarded-for': forwardedHeader },
        get(name) { return name.toLowerCase() === 'authorization' ? (token ? `Bearer ${token}` : '') : ''; }
    };
    const res = {
        code: null, headers: {}, body: null,
        set(name, value) { this.headers[name] = value; return this; },
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; }
    };
    let next = false;
    middleware(req, res, () => { next = true; });
    return { res, next };
}

const { safeComponentError } = require('../src/utils/safeComponentError');
async function testInteractionResponses() {
    const expired = { replied: false, deferred: false, reply: async () => { const error=Error('Unknown interaction'); error.code=10062; throw error; } };
    await safeComponentError(expired, 'erro'); // not allowed to reject
    const acknowledged = { replied: false, deferred: true, reply: () => { throw Error('must not call reply'); },
        followUp: async payload => { assert.equal(payload.flags, 64); assert.equal(payload.content, 'erro'); } };
    await safeComponentError(acknowledged, 'erro');
    let gotReply=false;
    await safeComponentError({ replied:false, deferred:false, reply:async payload => {
        gotReply=true;assert.equal(payload.flags,64);
    }}, 'erro');
    assert(gotReply);
}

const publicMw = loadRouter('src/api/routes.js')[1];
for (let n = 0; n < 30; n++) {
    assert(call(publicMw, '198.51.100.5', `spoof${n}, 198.51.100.5`).next,
        'Client cannot evade rate limit by changing first XFF address');
}
const blocked = call(publicMw, '198.51.100.5', 'totally-different, 198.51.100.5');
assert.equal(blocked.res.code, 429);
assert(call(publicMw, '203.0.113.6', 'spoof0').next, 'Another genuine client IP should not be blocked');

const adminMw = loadRouter('src/routes/adminRoutes.js')[0];
for (let n = 0; n < 11; n++) {
    const result = call(adminMw, '198.51.100.4', `fake${n}`, 'wrong');
    assert.equal(result.res.code, n === 10 ? 429 : 401);
}
assert.equal(call(adminMw, '203.0.113.4', 'sameHeader', 'wrong').res.code, 401,
    'Admin auth failures should be isolated by real client IP');
assert(call(adminMw, '203.0.113.4', 'sameHeader', 'x'.repeat(48)).next,
    'A valid admin key should authorize the legitimate panel');

const bot = fs.readFileSync(path.join(root, 'src/bot.js'), 'utf8');
assert(bot.indexOf("app.set('trust proxy', 1)") < bot.indexOf("app.use('/api', apiRouter)"));
assert(!bot.includes('token.substring('));
assert(bot.includes('await safeComponentError(interaction'), 'Cards and tournament buttons should use guarded responses');
assert(bot.includes("[torneio V2] Falha no botão:"));
assert(bot.includes("[torneio legado] Falha no botão:"));
assert(!fs.readFileSync(path.join(root, 'src/index.js'), 'utf8').includes('autoSetupDatabase'),
    'Legacy index must no longer run its old MySQL initializer');
const simpleImage = fs.readFileSync(path.join(root, 'src/utils/simpleImageGenerator.js'), 'utf8');
assert(!simpleImage.includes("require('canvas')"));
const match = fs.readFileSync(path.join(root, 'src/utils/matchSimulator.js'), 'utf8');
assert(match.includes('15, 1800'), 'Engine should still clamp duration to 1800 seconds');
const nix = fs.readFileSync(path.join(root, 'nixpacks.toml'), 'utf8');
assert(!nix.includes('rebuild canvas'));
assert(!fs.readFileSync(path.join(root, 'render.yaml'), 'utf8').includes('apt-get'));
testInteractionResponses().then(() => console.log('✅ Segurança: XFF falso não burla limite, IP admin isolado, token protegido, interações expiradas protegidas, build limpo.')).catch(error => { console.error(error); process.exitCode=1; });
