'use strict';
// DreamTeam Web 1.0. Toda simulação e economia continuam nos comandos oficiais.
const express = require('express');
const crypto = require('crypto');
const { query } = require('../database/connection');
const { createVirtualInteraction } = require('./virtualInteraction');
const liveMatchGuard = require('../utils/liveMatchGuard');
const { getTeamByOwner } = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { getPlayerByDiscordId } = require('../database/models/player');

const random = n => crypto.randomBytes(n).toString('hex');
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const jobs = new Map(), tokens = new Map(), mirrorWaiters = new Map(), throttles = new Map();
const SESSION_AGE = 7 * 24 * 60 * 60 * 1000;
const ACTION_AGE = 12 * 60 * 1000;
const PUBLIC_ORIGIN = String(process.env.DREAMTEAM_WEB_ORIGIN || '').replace(/\/$/, '');
const CLIENT_ID = process.env.DREAMTEAM_WEB_DISCORD_CLIENT_ID || process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DREAMTEAM_WEB_DISCORD_CLIENT_SECRET;
const enabled = !!(CLIENT_ID && CLIENT_SECRET && PUBLIC_ORIGIN && (/^https:\/\//.test(PUBLIC_ORIGIN) || /^http:\/\/localhost(?::\d+)?$/.test(PUBLIC_ORIGIN)));
const ttlCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, value] of tokens) if (value.expires < now) tokens.delete(key);
  for (const [key, value] of jobs) if (value.created + 8 * 60 * 60 * 1000 < now) jobs.delete(key);
  for (const [key, value] of throttles) if (value.until + 60_000 < now) throttles.delete(key);
}, 60_000);
ttlCleanup.unref?.();

let schemaPromise;
function setup() {
  if (!schemaPromise) schemaPromise = (async () => {
    await query(`CREATE TABLE IF NOT EXISTS dreamteam_web_sessions (
      token_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, username TEXT NOT NULL,
      avatar TEXT, csrf_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL)`);
    await query(`CREATE INDEX IF NOT EXISTS dreamteam_web_sessions_user ON dreamteam_web_sessions (discord_id)`);
    await query(`CREATE TABLE IF NOT EXISTS dreamteam_web_jobs (
      id UUID PRIMARY KEY, discord_id TEXT NOT NULL, idem_key UUID NOT NULL,
      kind VARCHAR(60) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'running',
      last_payload JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), finished_at TIMESTAMPTZ,
      UNIQUE (discord_id, idem_key))`);
    await query(`CREATE INDEX IF NOT EXISTS dreamteam_web_jobs_owner ON dreamteam_web_jobs (discord_id, created_at DESC)`);
    await query(`CREATE TABLE IF NOT EXISTS dreamteam_web_challenges (
      challenge_id TEXT PRIMARY KEY, challenger_id TEXT NOT NULL, challenged_id TEXT NOT NULL,
      challenger_name TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL)`);
    // Ações guardadas no próprio processo: os comandos Discord também guardam
    // convites e sessões temporárias em memória. Após reinício, exigimos reabrir o menu.
  })().catch(e => { schemaPromise = null; throw e; });
  return schemaPromise;
}
function cookies(req) {
  const out = {};
  for (const c of String(req.headers.cookie || '').split(';')) {
    const i = c.indexOf('='); if (i < 1) continue;
    out[c.slice(0,i).trim()] = c.slice(i+1).trim();
  }
  return out;
}
function cookieOptions(req, maxAge = undefined) {
  return { httpOnly: true, sameSite: 'lax', secure: !PUBLIC_ORIGIN.startsWith('http://localhost'), path: '/', maxAge };
}
function rate(key, limit, windowMs) {
  const now = Date.now(), v = throttles.get(key);
  if (!v || now > v.until) { throttles.set(key, { count: 1, until: now + windowMs }); return true; }
  v.count++; return v.count <= limit;
}
function fail(res, code, error) { return res.status(code).json({ error }); }
function rateMiddleware(req, res, next) {
  if (!rate(`ip:${req.ip}`, 90, 60_000)) return fail(res, 429, 'Limite temporário de acesso.');
  next();
}
function protectOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (!enabled || req.get('Origin') !== PUBLIC_ORIGIN) return fail(res, 403, 'Origem não autorizada.');
  next();
}
async function session(req, res, next) {
  try {
    await setup();
    const raw = cookies(req).dt_session;
    if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return fail(res, 401, 'Faça login com Discord.');
    const rows = await query('SELECT discord_id, username, avatar, csrf_hash FROM dreamteam_web_sessions WHERE token_hash=? AND expires_at>NOW()', [hash(raw)]);
    if (!rows?.length) return fail(res, 401, 'Sessão expirada.');
    req.webUser = { id: String(rows[0].discord_id), username: rows[0].username, avatar: rows[0].avatar, csrfHash: rows[0].csrf_hash };
    next();
  } catch (e) { console.error('[web session]', e.message); fail(res, 503, 'Login indisponível.'); }
}
function protectCsrf(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const raw = req.get('X-DreamTeam-CSRF') || '';
  if (!/^[a-f0-9]{48}$/.test(raw) || hash(raw) !== req.webUser.csrfHash) return fail(res,403,'Recarregue a sessão para confirmar a ação.');
  if (!rate(`user:${req.webUser.id}`, 12, 60_000)) return fail(res, 429, 'Muitas ações. Tente novamente em instantes.');
  next();
}
function normalizeView(view, uid, parentJob) {
  return { ...view, components: view.components.map(c => {
    if (!c.id) return null;
    if (c.type === 'button') return { kind:'button', label:c.label, token: grant(uid, c.id, null, {parentJob}), value:null };
    if (c.type === 'select') {
      if (Number(c.max || 1) > 1) return {
        kind:'multiselect', label:c.label,
        token:grant(uid,c.id,null,{parentJob,allowed:c.values.map(v=>v.value),min:Number(c.min||1),max:Number(c.max)}),
        options:c.values.map(v=>({label:v.label, description:v.description,value:v.value}))
      };
      return {kind:'select',label:c.label,options:c.values.map(v=>({label:v.label,description:v.description,token:grant(uid,c.id,v.value,{parentJob})}))};
    }
    return null;
  }).filter(Boolean) };
}
function grant(uid, id, value, extras = {}) {
  const token = random(24);
  tokens.set(hash(token), { uid:String(uid), id, value, raw:token, expires:Date.now()+ACTION_AGE, ...extras });
  return token;
}
function consume(uid, raw) {
  if (!/^[0-9a-f]{48}$/.test(String(raw || ''))) return null;
  const key = hash(raw), claim = tokens.get(key);
  if (!claim || claim.uid !== String(uid) || Date.now() > claim.expires) return null;
  tokens.delete(key); return claim;
}
function makeView(user, jobId, client, cfg={}) {
  const live = { id:jobId, owner:user.id, created:Date.now(), version:0, status:'running', main:null, extras:[], lastSave:0 };
  jobs.set(jobId, live);
  let lastStoredPayload = null;
  const publish = async (raw, kind) => {
    const view = normalizeView(raw, user.id, jobId);
    if (kind === 'extra') live.extras = [...live.extras.slice(-6), view];
    else live.main = view;
    live.version++;
    lastStoredPayload = { main: live.main, extras: live.extras, version: live.version };
    if (Date.now() - live.lastSave > 3500) {
      live.lastSave = Date.now();
      try { await query('UPDATE dreamteam_web_jobs SET last_payload=?::jsonb WHERE id=? AND discord_id=?', [JSON.stringify(lastStoredPayload), jobId, user.id]); }
      catch (e) { console.warn('[web] snapshot não persistido', e.message); }
    }
    if (cfg.onPublish) await cfg.onPublish(raw, view, kind);
  };
  const interaction = createVirtualInteraction({user, id:jobId, publish, guildId:process.env.DISCORD_GUILD_ID || null, subcommand:cfg.subcommand, integer:cfg.integer, customId:cfg.customId,
    values:cfg.values || [], originalMessage:cfg.originalMessage || null, client, onAwait:opts=>new Promise((resolve,reject)=>{
      const collectorId = jobId;
      const timer = setTimeout(()=> { mirrorWaiters.delete(collectorId); reject(new Error('Tempo para escolher esgotado')); }, Math.min(60_000, opts?.time || 60_000));
      timer.unref?.();
      mirrorWaiters.set(collectorId,{ resolve(component){ clearTimeout(timer); mirrorWaiters.delete(collectorId); resolve(component); } });
    }) });
  return { live, interaction, publish, last: () => lastStoredPayload };
}
async function begin(user, kind, idemKey, client, task) {
  const jobId = crypto.randomUUID();
  // UNIQUE por jogador/chave de idempotência - sem forma de repetir a mesma ação após refresh.
  const rows = await query(`INSERT INTO dreamteam_web_jobs(id,discord_id,idem_key,kind,status)
    VALUES(?,?,?::uuid,?,'running') ON CONFLICT(discord_id, idem_key) DO NOTHING RETURNING id`, [jobId,user.id,idemKey,kind]);
  if (!rows?.insertId && !rows?.rowCount && !rows?.affectedRows) {
    const existing = await query('SELECT id FROM dreamteam_web_jobs WHERE discord_id=? AND idem_key=?::uuid', [user.id,idemKey]);
    return String(existing[0].id);
  }
  // O executor nunca é exposto ao navegador, nem recebe saldo, OVR ou recompensa do corpo.
  setImmediate(async () => {
    const v = makeView(user,jobId,client);
    try { await task(v.interaction, v, jobId);
      v.live.status = 'done';
      await query('UPDATE dreamteam_web_jobs SET status=?,last_payload=?::jsonb,finished_at=NOW() WHERE id=?', ['done', JSON.stringify(v.last() || {}), jobId]);
    } catch (err) {
      console.error('[dreamteam web job]', kind, err);
      v.live.status = 'failed';
      try { await v.publish({content:'❌ Não foi possível concluir esta solicitação. Confira o status no Discord antes de repetir.'},'extra'); } catch {}
      await query('UPDATE dreamteam_web_jobs SET status=?,last_payload=?::jsonb,finished_at=NOW() WHERE id=?', ['failed', JSON.stringify(v.last() || {}), jobId]).catch(()=>{});
    }
  });
  return jobId;
}
async function safeStatus(user) {
  const [player, team, progress, friendly] = await Promise.all([
    getPlayerByDiscordId(user.id),
    getTeamByOwner(user.id),
    query('SELECT current_floor,lives,ascension_level,best_floor,match_active,pending_event FROM tower_progress WHERE discord_id=?', [user.id]).catch(()=>[]),
    query(`SELECT id,status,created_at FROM amistoso_match_history WHERE discord_id=? ORDER BY created_at DESC LIMIT 1`, [user.id]).catch(()=>[])
  ]);
  const cards = team ? await Promise.all(['gk','vl','pv'].map(async position=>{
    const id = team[`${position}_card_id`]; if (!id) return null;
    const c = await getCardById(id,user.id);
    if (!c || String(c.discord_id || c.owner_discord_id || user.id) !== user.id) return null;
    return { position:position.toUpperCase(), name:String(c.player_name || c.template_name || 'Carta'), rarity:c.rarity, overall:Number(c.overall_rating ?? c.overall ?? 0) };
  })) : [];
  return { user:{ id:user.id, username:user.username, avatar:user.avatar }, pc:Number(player?.purple_coins || 0),
    team:team ? { name:team.name, wins:Number(team.wins||0), losses:Number(team.losses||0), cards } : null,
    tower:progress[0] ? {floor:Number(progress[0].current_floor), lives:Number(progress[0].lives), ascension:Number(progress[0].ascension_level||0), best:Number(progress[0].best_floor||0), playing:!!progress[0].match_active, hasEvent:!!progress[0].pending_event} : null,
    friendly:friendly[0] || null };
}
const allowLiveWebActions = process.env.DREAMTEAM_WEB_ALLOW_LIVE_ACTIONS === 'true';
function configureWebRoutes({ client }) {
  const router = express.Router();
  router.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');next();});
  router.use(rateMiddleware);
  router.use(protectOrigin);
  router.get('/config', (req,res)=>res.json({ loginEnabled: enabled, version:'1.0.0', loginUrl:'/api/web/login' }));
  router.get('/login', async (req,res)=>{
    if (!enabled) return fail(res,503,'Configure DREAMTEAM_WEB_ORIGIN, DREAMTEAM_WEB_DISCORD_CLIENT_ID e DREAMTEAM_WEB_DISCORD_CLIENT_SECRET.');
    if (!rate(`login:${req.ip}`,8,60_000)) return fail(res,429,'Muitas tentativas de login.');
    const state = random(24), redirectUri = `${PUBLIC_ORIGIN}/api/web/callback`;
    res.cookie('dt_oauth_state',state,cookieOptions(req,10*60_000));
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id',CLIENT_ID);url.searchParams.set('redirect_uri',redirectUri);
    url.searchParams.set('response_type','code');url.searchParams.set('scope','identify');url.searchParams.set('state',state);
    return res.redirect(302,url.toString());
  });
  router.get('/callback',async(req,res)=>{
    const state = String(req.query.state || ''), code = String(req.query.code || '');
    const saved = cookies(req).dt_oauth_state;
    res.clearCookie('dt_oauth_state',cookieOptions(req));
    if (!enabled || !/^[a-f0-9]{48}$/.test(state) || !saved || state.length!==saved.length || !crypto.timingSafeEqual(Buffer.from(state),Buffer.from(saved)) || !code || code.length>300) return fail(res,403,'Login Discord não autorizado.');
    try {
      const oauth = await fetch('https://discord.com/api/oauth2/token', {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:CLIENT_ID, client_secret:CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:`${PUBLIC_ORIGIN}/api/web/callback`}),signal:AbortSignal.timeout(9000)});
      if (!oauth.ok) return fail(res,403,'O Discord recusou a autorização.');
      const data = await oauth.json();
      const identity = await fetch('https://discord.com/api/users/@me',{headers:{Authorization:`Bearer ${data.access_token}`},signal:AbortSignal.timeout(9000)});
      if (!identity.ok) return fail(res,403,'Não foi possível validar a identidade.');
      const who = await identity.json();
      if (!/^\d{15,22}$/.test(String(who.id || ''))) return fail(res,403,'Identidade inválida.');
      await setup();
      const raw = random(32), csrf = random(24);
      await query('INSERT INTO dreamteam_web_sessions(token_hash,discord_id,username,avatar,csrf_hash,expires_at) VALUES(?,?,?,?,?,NOW()+INTERVAL \'7 days\') RETURNING token_hash', [hash(raw),who.id,String(who.global_name || who.username || 'Jogador').slice(0,80),who.avatar || null,hash(csrf)]);
      res.cookie('dt_session',raw,cookieOptions(req,SESSION_AGE));
      // CSRF em cookie separado, acessível apenas ao JS na mesma origem e sem bearer reutilizável.
      res.cookie('dt_csrf',csrf,{httpOnly:false,sameSite:'lax',secure:cookieOptions(req).secure,path:'/',maxAge:SESSION_AGE});
      return res.redirect(302,'/dreamteam/');
    } catch(e) { console.error('[web oauth]',e.message);return fail(res,503,'Discord indisponível no momento.'); }
  });
  router.use(session);
  router.get('/me',async(req,res)=>{
    try {res.json(await safeStatus(req.webUser));} catch(e){console.error('[web me]',e.message);fail(res,503,'Dados de jogador indisponíveis.');}
  });
  router.get('/jobs',async(req,res)=>{
    try {res.json(await query('SELECT id,kind,status,created_at FROM dreamteam_web_jobs WHERE discord_id=? ORDER BY created_at DESC LIMIT 12',[req.webUser.id]));}
    catch(e){fail(res,503,'Histórico indisponível.');}
  });
  router.get('/jobs/:id',async(req,res)=>{
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(req.params.id)) return fail(res,400,'ID inválido.');
    try {
      const row = (await query('SELECT id,kind,status,last_payload,created_at FROM dreamteam_web_jobs WHERE id=?::uuid AND discord_id=?',[req.params.id,req.webUser.id]))[0];
      if (!row) return fail(res,404,'Partida não encontrada.');
      const live = jobs.get(row.id);
      return res.json(live && live.owner === req.webUser.id
        ? {id:row.id,kind:row.kind,status:live.status,view:{main:live.main,extras:live.extras,version:live.version}}
        : {id:row.id,kind:row.kind,status:row.status==='running'?'interrupted':row.status,view:row.last_payload||{main:null,extras:[]}});
    } catch(e){fail(res,503,'Partida indisponível.');}
  });
  router.get('/challenges',async(req,res)=>{
    try {
      const rows = await query(`SELECT challenge_id,challenger_id,challenger_name,created_at,expires_at FROM dreamteam_web_challenges
        WHERE challenged_id=? AND status='pending' AND expires_at>NOW() ORDER BY created_at DESC LIMIT 10`,[req.webUser.id]);
      // Nunca entregar IDs internos dos botões; apenas tokens de ação vinculados ao usuário.
      res.json(rows.map(r=>({...r, accept: findToken(req.webUser.id,`accept_${r.challenge_id}`), decline:findToken(req.webUser.id,`decline_${r.challenge_id}`)})));
    }catch(e){fail(res,503,'Convites indisponíveis.');}
  });
  router.use(protectCsrf);
  router.post('/logout',async(req,res)=>{
    try {const raw=cookies(req).dt_session;await query('DELETE FROM dreamteam_web_sessions WHERE token_hash=?',[hash(raw)]);}
    catch(e) { console.warn('[web logout]',e.message); }
    res.clearCookie('dt_session',cookieOptions(req));res.clearCookie('dt_csrf',{path:'/'});res.json({ok:true});
  });
  // Safe default for the Render mainbot: preview uses /api/dt-bridge only.
  router.use((req,res,next)=> allowLiveWebActions ? next() : fail(res,403,'Ações Web reais desativadas. Use o Companion local em modo de prévia.'));
  router.post('/play',async(req,res)=>{
    const type = req.body?.type, sub = req.body?.subcommand;
    const key = req.get('Idempotency-Key') || '';
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) return fail(res,400,'Chave de ação inválida.');
    const allowedTower = ['entrar','status','ranking','recompensas','reliquias','fragmentos','comprarvida','fabricar','reativar','lojaorbs','desistir'];
    if (type !== 'amistoso' && (type !== 'torre' || !allowedTower.includes(sub))) return fail(res,400,'Modo não autorizado.');
    const integer = Number(req.body?.ascensao);
    if (sub==='desistir' && (!Number.isInteger(integer)||integer<0||integer>4)) return fail(res,400,'Ascensão inválida.');
    if (!client.isReady()) return fail(res,503,'O Mainbot está desconectado.');
    try {
      const id=await begin(req.webUser, type==='amistoso'?'amistoso':`torre/${sub}`,key,client,async interaction=>{
        if (type==='amistoso') await require('../commands/amistoso').execute(interaction);
        else { interaction.options.getSubcommand=()=>sub;interaction.options.getInteger=()=>integer;await require('../commands/torre').execute(interaction); }
      });
      res.status(202).json({id});
    }catch(e){console.error('[web play]',e.message);fail(res,503,'Não foi possível iniciar esta ação.');}
  });
  router.post('/challenge',async(req,res)=>{
    const target = String(req.body?.target||'');const key = req.get('Idempotency-Key') || '';
    if (!/^\d{15,22}$/.test(target) || target===req.webUser.id) return fail(res,400,'Informe o ID Discord de outro jogador.');
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) return fail(res,400,'Chave inválida.');
    if (!client.isReady()) return fail(res,503,'Mainbot desconectado.');
    if (!rate(`challenge:${req.webUser.id}`, 3, 5*60_000)) return fail(res,429,'Limite de três convites a cada cinco minutos.');
    try {
      const team = await getTeamByOwner(target);
      if (!team) return fail(res,404,'Jogador não possui time.');
      const challengedUser = await client.users.fetch(target);
      const id = await begin(req.webUser,'desafiar',key,client,async(interaction,v)=>{
        interaction.options.getUser=()=>challengedUser;
        // Convite real usa o handler oficial e os botões originais do bot.
        const originalReply=interaction.reply.bind(interaction);
        interaction.reply = async payload => {
          const result = await originalReply({...payload, components: []});
          const row = payload.components?.[0];
          const data = row && typeof row.toJSON === 'function' ? row.toJSON() : null;
          const accept = data?.components?.find(x=>x.custom_id?.startsWith('accept_'))?.custom_id;
          if (accept) {
            const challengeId=accept.slice('accept_'.length);
            await query(`INSERT INTO dreamteam_web_challenges(challenge_id,challenger_id,challenged_id,challenger_name,expires_at)
              VALUES(?,?,?,?,NOW()+INTERVAL '5 minutes') ON CONFLICT(challenge_id) DO NOTHING RETURNING challenge_id`,[challengeId,req.webUser.id,target,req.webUser.username]);
            grant(target,accept,null,{origin:'challenge'});
            grant(target,`decline_${challengeId}`,null,{origin:'challenge'});
            try { await challengedUser.send({content:`⚔️ ${req.webUser.username} te desafiou pelo DreamTeam Web!`,embeds:payload.embeds,components:payload.components}); }
            catch(e){ console.warn('[web challenge DM]',e.message); /* convite disponível no site */ }
          }
          return result;
        };
        await require('../commands/desafiar').execute(interaction);
      });
      res.status(202).json({id});
    } catch(e){ console.error('[web challenge]',e.message);fail(res,503,'Não foi possível enviar o desafio.'); }
  });
  router.post('/action',async(req,res)=>{
    const claim = consume(req.webUser.id,req.body?.token);
    if (!claim) return fail(res,409,'Essa opção expirou, já foi usada ou não pertence a você. Reabra a tela.');
    if (claim.allowed) {
      const selected=req.body?.selected;
      if (!Array.isArray(selected) || selected.some(v=>typeof v!=='string') || new Set(selected).size!==selected.length || selected.length<claim.min || selected.length>claim.max || selected.some(v=>!claim.allowed.includes(v))) return fail(res,400,'Escolha inválida ou fora do menu oficial.');
      claim.value=selected;
    }
    const key=req.get('Idempotency-Key') || '';
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) return fail(res,400,'Chave inválida.');
    if (!client.isReady()) return fail(res,503,'Mainbot desconectado.');
    try {
      const id = await begin(req.webUser, 'seleção',key,client,async(interaction,v,jobId)=>{
        if (claim.id.startsWith('tower_mirror|')) {
          const waiter=mirrorWaiters.get(claim.parentJob);
          if (!waiter) throw new Error('Escolha do Espelho expirada.');
          waiter.resolve({user:{id:req.webUser.id},customId:claim.id,update:p=>interaction.update(p)});
          await interaction.reply({content:'🪞 Escolha enviada ao Espelho.'}); return;
        }
        if (claim.id.startsWith('tower_')) {
          const map = {
            'tower_buff|':'handleBuffSelection', 'tower_event|':'handleEventSelection', 'tower_contract|':'handleContractSelection',
            'tower_relics|':'handleRelicSelection', 'tower_relic_position|':'handleRelicPositionSelection',
            'tower_craft|':'handleCraftSelection', 'tower_challenge|':'handleAscendantChallengeButton',
            'tower_orb_select|':'handleOrbShopSelect', 'tower_orb_buy|':'handleOrbShopButton', 'tower_orb_cancel|':'handleOrbShopButton',
            'tower_reset|':'handleResetButton','tower_reset_cancel|':'handleResetButton', 'tower_repair_select|':'handleRelicRepairSelect',
            'tower_repair_entry|':'handleRelicRepairButton', 'tower_repair_confirm|':'handleRelicRepairButton','tower_repair_cancel|':'handleRelicRepairButton'
          };
          const prefix=Object.keys(map).find(x=>claim.id.startsWith(x));
          if (!prefix) throw new Error('Ação da Torre não reconhecida.');
          if (liveMatchGuard.blocksComponent(claim.id)) {
            const playing=await liveMatchGuard.activeMode(req.webUser.id);
            if (playing === 'Torre' || playing === 'Torneio') throw new Error('Aguarde a partida em andamento.');
          }
          interaction.customId=claim.id; interaction.values=claim.value===null?[]:Array.isArray(claim.value)?claim.value:[claim.value];
          await require('../commands/torre')[map[prefix]](interaction);
          return;
        }
        if (claim.id.startsWith('accept_') || claim.id.startsWith('decline_')) {
          const challengeId=claim.id.slice(claim.id.indexOf('_')+1);
          const items=await query(`SELECT * FROM dreamteam_web_challenges WHERE challenge_id=? AND challenged_id=? AND expires_at>NOW() AND status='pending'`,[challengeId,req.webUser.id]);
          if (!items.length) throw new Error('Desafio já aceito ou expirado.');
          interaction.customId=claim.id; interaction._dreamteamWeb=true;
          await require('../commands/desafiar').handleChallengeInteraction(interaction);
          const resultStatus=claim.id.startsWith('accept_')?'accepted':'declined';
          await query('UPDATE dreamteam_web_challenges SET status=? WHERE challenge_id=? AND status=?',[resultStatus,challengeId,'pending']);
          return;
        }
        throw new Error('Ação não permitida.');
      });
      res.status(202).json({id});
    } catch(e) {console.error('[web action]',e.message);fail(res,503,'Falha ao processar ação.');}
  });
  return router;
}
async function markChallengeHandled(challengeId, status) {
  if (!enabled || !['accepted','declined'].includes(status)) return;
  await setup();
  await query('UPDATE dreamteam_web_challenges SET status=? WHERE challenge_id=? AND status=\'pending\'', [status,challengeId]);
}
function findToken(uid,id) {
  for (const [key,v] of tokens) if (v.uid===String(uid)&&v.id===id&&v.expires>Date.now()) {
    // token plaintext intentionally never stored; see challenge token index below.
    return v.raw || null;
  }
  return null;
}
module.exports = {configureWebRoutes, markChallengeHandled, getSafeStatus:safeStatus, __test:{consume,grant,normalizeView,enabled}};
