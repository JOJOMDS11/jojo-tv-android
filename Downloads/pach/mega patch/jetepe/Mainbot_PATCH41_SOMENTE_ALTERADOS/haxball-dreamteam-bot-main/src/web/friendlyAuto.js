'use strict';
const crypto = require('node:crypto');
const {query, pool} = require('../database/connection');
const idle = require('../utils/idleProgression');
const guard = require('../utils/liveMatchGuard');
const tactics = require('./autoTactics');
let ready, timer, busy = false, clientRef, serviceRef, lastTickAt = null, lastWorkerError = null, cleanupAt = 0;
const ENABLED = () => process.env.DT_WEB_IDLE_FARM_ENABLED === 'true' && process.env.DT_WEB_V2_ACTIONS_ENABLED === 'true';
const isUserAllowed = id => String(process.env.DT_BRIDGE_ALLOWED_DISCORD_IDS || '').split(',').map(s => s.trim()).includes(String(id));
async function schema(){
 if(!ready)ready=(async()=>{
  await query(`CREATE TABLE IF NOT EXISTS dt_web_auto_friendlies (
   discord_id VARCHAR(32) PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE,
   next_run TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_job_id UUID, pending_key UUID,
   last_error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await query('ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS pending_key UUID');
  await query(`ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await query(`ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS session_started_at TIMESTAMPTZ`);
  await query('ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ');
  await query('ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS tower_run BOOLEAN NOT NULL DEFAULT FALSE');
  await query('ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS trigger_since TIMESTAMPTZ');
  await query('ALTER TABLE dt_web_auto_friendlies ADD COLUMN IF NOT EXISTS last_sponsor TEXT');
  await query(`CREATE TABLE IF NOT EXISTS dt_web_auto_friendly_runs (
   job_id UUID PRIMARY KEY, discord_id VARCHAR(32) NOT NULL,
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await query("ALTER TABLE dt_web_auto_friendly_runs ADD COLUMN IF NOT EXISTS kind VARCHAR(12) NOT NULL DEFAULT 'amistoso'");
  await query(`CREATE INDEX IF NOT EXISTS dt_auto_friendlies_runs_owner ON dt_web_auto_friendly_runs(discord_id, created_at DESC)`);
  await query(`CREATE TABLE IF NOT EXISTS dt_web_auto_sell_candidates (
    card_id BIGINT PRIMARY KEY, discord_id VARCHAR(32) NOT NULL, job_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), processed_at TIMESTAMPTZ, sold_at TIMESTAMPTZ)`);
  await query(`CREATE INDEX IF NOT EXISTS dt_auto_sell_owner_pending ON dt_web_auto_sell_candidates(discord_id,processed_at,created_at)`);
 })().catch(e=>{ready=null;throw e;});
 return ready;
}
function quotaState(used,limit,oldest,now=Date.now()){
 if(used<limit)return {remaining:Math.max(0,limit-used),delayMs:0};
 const delayMs=oldest?Math.max(1000,new Date(oldest).getTime()+60*60*1000-now+4000):60*60*1000;
 return {remaining:0,delayMs};
}
async function quota(uid){
 await idle.ensureSchema();
 let limit=10;const connection=await pool.getConnection();
 try{const progress=await idle.readProgress(connection,uid);limit=idle.friendLimit(progress);}
 finally{connection.release();}
 const rows=await query(`SELECT COUNT(*)::integer AS used, MIN(created_at) AS oldest
  FROM amistoso_match_history WHERE discord_id=? AND created_at>=NOW()-INTERVAL '60 minutes'
  AND reward_slot=TRUE AND status IN ('running','completed')`,[uid]);
 const used=Number(rows[0]?.used||0);
 return {...quotaState(used,limit,rows[0]?.oldest),used,limit};
}
async function status(uid){
 await schema();
 const [record]=await query('SELECT enabled,next_run,last_job_id,last_error,settings,session_started_at,resume_at,tower_run,last_sponsor FROM dt_web_auto_friendlies WHERE discord_id=?',[uid]);
 let tower=null;try{const life=require('./towerLifeStatus'),t=await life.current(uid);if(t){const progress=await idle.inventory(uid),next=await life.next(uid);tower={lives:Number(t.lives),maxLives:idle.capacity(progress.progress),floor:Number(t.current_floor),active:Boolean(t.match_active),...next};}}catch{}
 let q;try{q=await quota(uid);}catch(e){q={limit:null,used:null,remaining:null,delayMs:0};lastWorkerError=e.message;}
 let repair=null;
 const selectedRepair=record?.settings?.autoRepair;
 if(record?.settings?.tower===true&&selectedRepair?.enabled===true&&Array.isArray(selectedRepair.codes)){
  try{const [progress]=await query('SELECT equipped_relics FROM tower_progress WHERE discord_id=?',[uid]);
   const broken=progress?await require('../commands/torre').__test.listBrokenEquippedRelics(uid,progress):[];
   const candidates=broken.filter(r=>selectedRepair.codes.includes(r.code));
   repair={pending:candidates.length,eligible:candidates.filter(r=>Number(r.price)<=Number(selectedRepair.maxPerRelicPc)).length,maxPerRelicPc:Number(selectedRepair.maxPerRelicPc)};
  }catch(e){repair={error:'Não foi possível verificar o reparo configurado.'};}
 }
 let recent=[];
 try{recent=await query(`SELECT r.job_id AS id,j.status,j.created_at,j.last_payload FROM dt_web_auto_friendly_runs r
  LEFT JOIN dreamteam_web_jobs j ON j.id=r.job_id
  WHERE r.discord_id=? ORDER BY r.created_at DESC LIMIT 6`,[uid]);}catch{}
 return {available:ENABLED(),workerRunning:!!timer,botReady:!!clientRef?.isReady?.(),enabled:Boolean(record?.enabled) && ENABLED(),
  nextRun:record?.next_run||null,lastJobId:record?.last_job_id||null,lastError:record?.last_error||null,
  workerLastCheck:lastTickAt,workerError:lastWorkerError,quota:q,settings:record?.settings||{},
  resumeAt:record?.resume_at||null,towerRunning:Boolean(record?.tower_run),tower,repair,lastSponsor:record?.last_sponsor||null,
  recent:recent.map(r=>({id:String(r.id),status:String(r.status||'unknown'),at:r.created_at,
   view:r.status==='done'&&r.last_payload?r.last_payload:null}))};
}
async function setEnabled(uid,enabled){
 if(!ENABLED())throw Error('Farm automático ainda desativado no Render. Confira DT_WEB_IDLE_FARM_ENABLED e DT_WEB_V2_ACTIONS_ENABLED.');
 if(!isUserAllowed(uid))throw Error('Conta não autorizada para o Auto Farm.');
 await schema();
 const result=await query(`INSERT INTO dt_web_auto_friendlies(discord_id,enabled,next_run,last_error,session_started_at,trigger_since)
 VALUES(?,?,NOW(),NULL,CASE WHEN ? THEN NOW() ELSE NULL END,NOW()) ON CONFLICT(discord_id) DO UPDATE SET
 resume_at=NULL,tower_run=CASE WHEN EXCLUDED.enabled AND dt_web_auto_friendlies.enabled=FALSE THEN FALSE ELSE dt_web_auto_friendlies.tower_run END,
 trigger_since=CASE WHEN EXCLUDED.enabled AND dt_web_auto_friendlies.enabled=FALSE THEN NOW() ELSE dt_web_auto_friendlies.trigger_since END,
 enabled=EXCLUDED.enabled,next_run=CASE WHEN EXCLUDED.enabled THEN NOW() ELSE dt_web_auto_friendlies.next_run END,
 last_error=NULL,session_started_at=CASE WHEN EXCLUDED.enabled AND dt_web_auto_friendlies.enabled=FALSE THEN NOW() ELSE dt_web_auto_friendlies.session_started_at END,updated_at=NOW() RETURNING enabled`,[uid,Boolean(enabled),Boolean(enabled)]);
 if(enabled && clientRef && serviceRef)setImmediate(()=>void tick(clientRef,serviceRef));
 if(!result?.affectedRows)throw Error('Não foi possível salvar a configuração do farm.');
 return {ok:true,enabled:Boolean(enabled)};
}
function validateSettings(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Configuração inválida.');
 const friendly=raw.friendly===true,tower=raw.tower===true;
 if(!friendly&&!tower)throw Error('Ligue Amistoso automático, Torre automática ou os dois.');
 const minPc=Number(raw.minPc??0),maxGames=Number(raw.maxGames??0);
 if(!Number.isSafeInteger(minPc)||minPc<0||minPc>1e9||!Number.isSafeInteger(maxGames)||maxGames<0||maxGames>1000)throw Error('Saldo mínimo ou limite de partidas inválido.');
 const dropTrigger=String(raw.dropTrigger||'');if(!['','frasco'].includes(dropTrigger))throw Error('Gatilho inválido: Contrato de Farm não inicia a Torre.');
 if(dropTrigger&&!tower)throw Error('O gatilho de Frasco só vale com a Torre automática ligada.');
 const stopNoQuota=raw.stopNoQuota===true;
 // Escolhas mutuamente exclusivas, verificadas novamente pelo Mainbot no momento de agir.
 const actions=['keep','use','pc','fragmentos'];
 const improvements={};
 for(const code of Object.keys(idle.ITEMS||{})){
  const action=String(raw.improvements?.[code]||'keep');
  if(!actions.includes(action)||(code==='frasco'&&['pc','fragmentos'].includes(action)))throw Error('Preferência de melhoria inválida.');
  improvements[code]=action;
 }
 const autoSell={enabled:raw.autoSell?.enabled===true,protectCosmetics:raw.autoSell?.protectCosmetics!==false,rules:[]};
 const incoming=raw.autoSell?.rules||[];
 if(!Array.isArray(incoming)||incoming.length>8)throw Error('Use no máximo 8 filtros de autovenda.');
 const stats=['','posicionamento','saidaDeBola','defesa','drible','passe','finalizacao'];
 for(const r of incoming){
  if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Filtro de autovenda inválido.');
  const rarity=String(r.rarity||''),position=String(r.position||''),attribute=String(r.attribute||'');
  if(!['','Bagre','Médio','GOAT','Prime','Purple Prime'].includes(rarity)||!['','GK','VL','PV'].includes(position)||!stats.includes(attribute))throw Error('Raridade, posição ou atributo inválido.');
  const maxOvr=r.maxOvr==null||r.maxOvr===''?null:Number(r.maxOvr);
  const maxStat=!attribute?null:r.maxStat==null||r.maxStat===''?null:Number(r.maxStat);
  if(maxOvr!==null&&(!Number.isInteger(maxOvr)||maxOvr<0||maxOvr>99)||attribute&&maxStat!==null&&(!Number.isInteger(maxStat)||maxStat<0||maxStat>99)||attribute&&maxStat===null)throw Error('Defina o teto de valor para o atributo selecionado.');
  if(!rarity&&!position&&maxOvr===null&&!attribute)throw Error('Um filtro de autovenda não pode selecionar todas as cartas sem critérios.');
  autoSell.rules.push({rarity,position,maxOvr,attribute,maxStat});
 }
 if(autoSell.enabled&&!autoSell.rules.length)throw Error('Configure ao menos um filtro antes de ativar a autovenda.');
 const rawRepair=raw.autoRepair||{};
 const autoRepair={enabled:rawRepair.enabled===true,maxPerRelicPc:Number(rawRepair.maxPerRelicPc??800),codes:[]};
 if(!Number.isSafeInteger(autoRepair.maxPerRelicPc)||autoRepair.maxPerRelicPc<0||autoRepair.maxPerRelicPc>10000)throw Error('Limite de PC para reparar relíquias inválido.');
 if(rawRepair.codes!==undefined){
  if(!Array.isArray(rawRepair.codes)||rawRepair.codes.length>4||new Set(rawRepair.codes).size!==rawRepair.codes.length||rawRepair.codes.some(code=>typeof code!=='string'||!/^[a-z_]{2,50}$/.test(code)))throw Error('Seleção de reparo inválida.');
  if(rawRepair.codes.length){const catalog=require('../commands/torre').__test.TOWER_RELICS;
   if(rawRepair.codes.some(code=>!catalog[code]))throw Error('Relíquia de reparo inexistente.');}
  autoRepair.codes=[...rawRepair.codes];
 }
 if(autoRepair.enabled&&(!tower||!autoRepair.codes.length))throw Error('Para reparar automaticamente, ative a Torre e selecione relíquias equipadas.');
 // Prioridades são gravadas para uso futuro. Escolhas especiais permanecem manuais para evitar gastos incorretos.
 const priorities={};
 const hasPriorities=Boolean(raw.priorities?.buffs?.length||raw.priorities?.contracts?.length);
 const towerCatalog=hasPriorities?require('../commands/torre').__test:{TOWER_BUFFS:[],TOWER_CONTRACTS:{}};
 for(const [type,catalog] of [['buffs',towerCatalog.TOWER_BUFFS],['contracts',Object.values(towerCatalog.TOWER_CONTRACTS)]]){
  const order=raw.priorities?.[type]||[];if(!Array.isArray(order)||order.length>12||new Set(order).size!==order.length||order.some(code=>typeof code!=='string'||!catalog.some(x=>x.code===code)))throw Error('Prioridade de Torre inválida.');
  priorities[type]=order;
 }
 const {sponsor,presets}=tactics.validateSettings(raw);
 return {friendly,tower,minPc,maxGames,sponsor,presets,autoRepair,stopNoQuota,resumeOnQuota:stopNoQuota&&raw.resumeOnQuota===true,stopNoLives:raw.stopNoLives!==false,dropTrigger,improvements,autoSell,priorities};
}
async function setSettings(uid,raw){
 if(!ENABLED()||!isUserAllowed(uid))throw Error('Auto Farm não autorizado no Render.');
 const config=validateSettings(raw);await schema();
 const rows=await query(`INSERT INTO dt_web_auto_friendlies(discord_id,enabled,settings)
 VALUES(?,FALSE,?::jsonb) ON CONFLICT(discord_id) DO UPDATE SET settings=EXCLUDED.settings,updated_at=NOW()
 WHERE dt_web_auto_friendlies.enabled=FALSE RETURNING settings`,[uid,JSON.stringify(config)]);
 // O wrapper PostgreSQL de connection.js devolve {affectedRows,rowCount} para INSERT,
 // inclusive com RETURNING. Não é um array: verificar .length rejeitava todo
 // salvamento com falso 'Farm ativo', mesmo após gravar as regras no banco.
 if(!rows?.affectedRows)throw Error('Pare o Auto Farm antes de alterar suas regras.');
 return {ok:true,settings:config};
}
async function pause(uid,message,resumeAt=null){
 await query('UPDATE dt_web_auto_friendlies SET enabled=FALSE,last_error=?,resume_at=?,updated_at=NOW() WHERE discord_id=?',[String(message).slice(0,240),resumeAt,uid]);
}
// Sem vagas remuneradas o /amistoso oficial continua disponível sem recompensas;
// somente uma configuração explícita de parada pode bloquear o ciclo seguinte.
const canQueueFriendly=(q,settings={})=>Number(q?.remaining||0)>0||settings.stopNoQuota!==true;
// Modo efetivo: contas antigas sem configuração continuam jogando Amistosos.
const modes=settings=>({friendly:settings?.friendly!==false,tower:settings?.tower===true});
async function towerDecision(uid,settings,entry){
 // Retorna 'run' (jogar Torre agora), 'wait' (gatilho ainda não ocorreu), 'out' (sem vidas) ou 'blocked'.
 const trigger=String(settings.dropTrigger||'');
 let running=Boolean(entry.tower_run);
 if(trigger&&!running){
  const since=entry.trigger_since||entry.session_started_at||new Date(0);
  const rows=await query("SELECT COUNT(*)::integer AS n FROM dt_idle_drop_events WHERE discord_id=? AND created_at>? AND item_code LIKE ?",[uid,since,'%'+trigger+'%']);
  if(Number(rows?.[0]?.n||0)<1)return {state:'wait'};
  await query('UPDATE dt_web_auto_friendlies SET tower_run=TRUE,trigger_since=NOW(),updated_at=NOW() WHERE discord_id=?',[uid]);running=true;
 }
 const t=await require('./towerLifeStatus').current(uid);
 if(t&&t.pending_event)return {state:'blocked',reason:'A Torre aguarda uma escolha de evento. Resolva no site ou no Discord e ligue de novo.'};
 if(t&&Number(t.lives)<=0){
  if(trigger)await query('UPDATE dt_web_auto_friendlies SET tower_run=FALSE,trigger_since=NOW(),updated_at=NOW() WHERE discord_id=?',[uid]);
  return {state:'out'};
 }
 return {state:'run'};
}
function matchesSellRule(card,r){
 if(r.rarity&&r.rarity!==card.rarity||r.position&&r.position!==card.position)return false;
 if(r.maxOvr!==null&&Number(card.overall)>r.maxOvr)return false;
 if(r.attribute&&r.maxStat!==null&&Number(card.stats?.[r.attribute])>r.maxStat)return false;
 return true;
}
async function performSafeAutoActions(uid,settings){
 // Só fora de partida. Toda venda e toda melhoria passa pelos métodos transacionais oficiais.
 if(await guard.activeMode(uid))return;
 const choices=settings.improvements||{};
 if(Object.values(choices).some(action=>action!=='keep')){
  const inv=await idle.inventory(uid);
  for(const [code,action] of Object.entries(choices)){
   if(!idle.ITEMS[code]||!Number(inv.items?.[code]||0)||action==='keep')continue;
   if(action==='use'&&code!=='frasco'&&idle.level(inv.progress,code)>=idle.ITEMS[code].max)continue;
   try{
    const token=crypto.randomBytes(16).toString('hex');
    if(action==='use')await idle.consumeItem(uid,code,token);
    else if(idle.KEYS.includes(code)&&['pc','fragmentos'].includes(action))await idle.exchangeItem(uid,code,action,token);
    else continue;
    break; // Uma melhoria por ciclo para evitar explosão de operações.
   }catch(e){console.warn('[Auto Farm item]',uid,code,String(e.message).slice(0,120));}
  }
 }
}

// Pré-voo do andar: repara todas as relíquias quebradas, equipadas e selecionadas.
// Não cobre reparo quando o agendador está apenas jogando Amistosos/aguardando vidas.
async function repairConfiguredRelics(uid,settings,deps={}){
 const cfg=settings?.autoRepair||{};
 if(settings?.tower!==true||!cfg.enabled||!Array.isArray(cfg.codes)||!cfg.codes.length)return {repaired:0};
 const db=deps.query||query, tower=deps.tower||require('../commands/torre').__test;
 const [progress]=await db('SELECT equipped_relics,match_active FROM tower_progress WHERE discord_id=?',[uid]);
 if(!progress)throw Error('Não há progresso da Torre para reparar as relíquias configuradas.');
 if(progress.match_active)throw Error('Partida da Torre já em andamento: reparo automático não executado.');
 const damaged=await tower.listBrokenEquippedRelics(uid,progress);
 const chosen=damaged.filter(r=>cfg.codes.includes(r.code));
 if(!chosen.length)return {repaired:0};
 const max=Number(cfg.maxPerRelicPc);
 const expensive=chosen.filter(r=>!Number.isSafeInteger(max)||Number(r.price)>max);
 if(expensive.length)throw Error('Reparo automático aguardando: '+expensive.map(r=>r.name+' ('+r.price+' PC)').join(', ')+' ultrapassa o teto de PC por relíquia ('+max+').');
 const result=await tower.performRelicRepair(uid,chosen.map(r=>r.code));
 return {repaired:chosen.length,cost:Number(result.cost)||0};
}

// PROCESSAMENTO EXCLUSIVO DE DROPS ATRIBUÍDOS A JOBS DO AUTO FARM.
// Nunca varrer o inventário inteiro para escolher candidatos à venda.
async function sellAutoDrops(uid,settings,sessionStartedAt){
 const config=settings.autoSell||{};
 if(!config.enabled||!Array.isArray(config.rules)||!config.rules.length||
    process.env.DT_WEB_V22_SELL_ENABLED!=='true'||!sessionStartedAt)return;
 if(await guard.activeMode(uid))return;
 const eligible=await query(`SELECT c.card_id FROM dt_web_auto_sell_candidates c
  JOIN dt_web_auto_friendly_runs r ON r.job_id=c.job_id AND r.discord_id=c.discord_id
  JOIN dreamteam_web_jobs j ON j.id=c.job_id AND j.discord_id=c.discord_id
  WHERE c.discord_id=? AND c.processed_at IS NULL AND j.status='done'
  AND j.created_at>=? ORDER BY c.created_at,c.card_id LIMIT 20`,[uid,sessionStartedAt]);
 if(!eligible.length)return;
 const ids=eligible.map(row=>Number(row.card_id));
 const allowed=new Set(ids);
 const cards=(await require('./inventoryBridge').loadInventory({id:uid})).cards;
 const selected=cards.filter(c=>allowed.has(c.id)&&c.sellable&&c.sellPrice>0&&
  (!config.protectCosmetics||!c.hasCosmetic)&&config.rules.some(rule=>matchesSellRule(c,rule)));
 if(selected.length){
  const result=await require('../utils/cardSale').sellCards(uid,selected.map(c=>c.id),
   {web:true,expectedTotal:selected.reduce((sum,c)=>sum+c.sellPrice,0)});
  if(!result.ok){console.warn('[Auto Farm autovenda de drops]',uid,result.message);return;}
 }
 await query(`UPDATE dt_web_auto_sell_candidates SET processed_at=NOW(),
  sold_at=CASE WHEN card_id=ANY(?::bigint[]) THEN NOW() ELSE sold_at END
  WHERE discord_id=? AND card_id=ANY(?::bigint[]) AND processed_at IS NULL
  RETURNING card_id`,[selected.map(c=>c.id),uid,ids]);
}
async function schedule(uid,delayMs){
 const when=new Date(Date.now()+Math.max(10000,delayMs));
 await query('UPDATE dt_web_auto_friendlies SET next_run=?,updated_at=NOW() WHERE discord_id=?',[when,uid]);
}
async function tick(client,service){
 if(busy||!ENABLED()||!client?.isReady?.())return;
 busy=true;lastTickAt=new Date().toISOString();lastWorkerError=null;
 try{
  await schema();
  if(Date.now()-cleanupAt>24*60*60*1000){cleanupAt=Date.now();
   await query("DELETE FROM dt_web_auto_sell_candidates WHERE created_at<NOW()-INTERVAL '8 days'").catch(()=>{});
   await query("DELETE FROM dt_web_auto_friendly_runs WHERE created_at<NOW()-INTERVAL '7 days'").catch(()=>{});}
  await query(`UPDATE dt_web_auto_friendlies SET enabled=TRUE,next_run=NOW(),resume_at=NULL,last_error=NULL,
   session_started_at=COALESCE(session_started_at,NOW()),updated_at=NOW() WHERE enabled=FALSE AND resume_at IS NOT NULL AND resume_at<=NOW()`).catch(()=>{});
  const candidates=await query(`SELECT discord_id,settings,session_started_at,tower_run,trigger_since FROM dt_web_auto_friendlies WHERE enabled=TRUE AND next_run<=NOW()
   ORDER BY next_run LIMIT 5`);
  for(const entry of candidates){
   const uid=String(entry.discord_id);
   const settings=entry.settings&&typeof entry.settings==='object'?entry.settings:{};
   if(!isUserAllowed(uid)){await pause(uid,'Conta removida da lista de IDs autorizados.');continue;}
   const claimResult=await query(`UPDATE dt_web_auto_friendlies SET next_run=NOW()+INTERVAL '90 seconds',
    pending_key=COALESCE(pending_key,?::uuid),updated_at=NOW()
    WHERE discord_id=? AND enabled=TRUE AND next_run<=NOW() RETURNING discord_id,last_job_id,pending_key`,[crypto.randomUUID(),uid]);
   const claim=claimResult?.rows||[];
   if(!claim.length)continue;
   try{
    const team=await query('SELECT id FROM teams WHERE owner_discord_id=? LIMIT 1',[uid]);
    if(!team.length){await pause(uid,'Time não registrado. Farm desligado.');continue;}
    if(claim[0].last_job_id){
     const previous=await query('SELECT status,created_at FROM dreamteam_web_jobs WHERE id=?',[claim[0].last_job_id]);
     const job=previous[0];
     if(!job){await pause(uid,'Partida anterior não encontrada. Confira o histórico antes de reiniciar.');continue;}
     if(job.status==='failed'||job.status==='interrupted'){
      await pause(uid,'Última partida falhou ou foi interrompida. Farm pausado para evitar repetição.');continue;
     }
     if(job.status==='running'){
      if(Date.now()-new Date(job.created_at).getTime()>20*60*1000){
       await pause(uid,'Partida anterior permanece em execução há mais de 20 minutos. Farm pausado.');
      }else await schedule(uid,30000);
      continue;
     }
    }
    try{await sellAutoDrops(uid,settings,entry.session_started_at);}catch(e){console.warn('[Auto Farm venda de drops]',uid,e.message);}
   const minPc=Number(settings.minPc||0);
   if(minPc>0){const [account]=await query('SELECT purple_coins FROM players WHERE discord_id=?',[uid]);
    if(!account||Number(account.purple_coins)<minPc){await pause(uid,'Saldo abaixo do mínimo configurado.');continue;}}
   if(Number.isInteger(Number(settings.maxGames))&&Number(settings.maxGames)>0&&entry.session_started_at){
    const [games]=await query('SELECT COUNT(*)::integer AS n FROM dt_web_auto_friendly_runs WHERE discord_id=? AND created_at>=?',
      [uid,entry.session_started_at]);
    if(Number(games?.n||0)>=Number(settings.maxGames)){await pause(uid,'Limite de partidas da sessão atingido.');continue;}}

    const mode=modes(settings);
    let plan=null,towerOut=false;
    if(mode.tower){
     const decision=await towerDecision(uid,settings,entry);
     if(decision.state==='blocked'){await pause(uid,decision.reason);continue;}
     if(decision.state==='run')plan='torre';
     if(decision.state==='out'){
      towerOut=true;
      if(!mode.friendly&&settings.stopNoLives!==false){
       const next=await require('./towerLifeStatus').next(uid);
       await pause(uid,'Sem vidas na Torre. Retoma após a próxima janela de regeneração.',next.nextRegenAt);continue;}
     }
    }
    let q=null;
    if(!plan&&mode.friendly){
     q=await quota(uid);
     // Amistosos fora das vagas remuneradas continuam jogáveis no comando oficial.
     // Só aguardar uma nova vaga quando o jogador marcou explicitamente 'parar sem vagas'.
     if(canQueueFriendly(q,settings))plan='amistoso';
     else if(settings.stopNoQuota===true&&!(mode.tower&&!towerOut)){
      // Esgotar vagas pausa TEMPORARIAMENTE: nunca desligar permanentemente o idle.
       await pause(uid,settings.resumeOnQuota===true?'Sem vagas remuneradas. Retomada automática agendada.':'Sem vagas remuneradas. Farm pausado conforme configuração.',
       settings.resumeOnQuota===true?new Date(Date.now()+Math.max(10000,q.delayMs)):null);
      continue;
     }
    }
    if(!plan){await schedule(uid,Math.max(60000,q?.delayMs||0));continue;}
    const active=await guard.activeMode(uid);
    const existing=await query(`SELECT id FROM dreamteam_web_jobs WHERE discord_id=? AND kind=ANY(?) 
     AND status='running' AND created_at>NOW()-INTERVAL '20 minutes' LIMIT 1`,[uid,['amistoso','torre/entrar']]);
    if(active||existing.length){await schedule(uid,40000);continue;}
    // Aplica tática e renova somente entre partidas, sob validações oficiais.
    try{
     const [teamRow]=await query('SELECT id FROM teams WHERE owner_discord_id=? LIMIT 1',[uid]);
     const team={id:teamRow?.id};if(!team.id)throw Error('Time não encontrado para as táticas.');
     const note=await tactics.renewSponsor(uid,team,settings.sponsor);
     if(note)await query('UPDATE dt_web_auto_friendlies SET last_sponsor=?,updated_at=NOW() WHERE discord_id=?',[note,uid]);
     let kind='amistoso';
     if(plan==='torre'){
      const [progress]=await query('SELECT current_floor FROM tower_progress WHERE discord_id=?',[uid]);
      // Conta sem progresso: o próprio comando /torre entrar inicializa o primeiro andar.
      kind=progress&&Number(progress.current_floor)%5===0?'boss':'normal';
     }
     await tactics.applyPreset(uid,team.id,settings,kind);
    }catch(e){await pause(uid,'Tática ou patrocínio: '+String(e.message||e).slice(0,170));continue;}
    // Reparo acontece APÓS equipar o preset, para alcançar as relíquias selecionadas.
    try{await performSafeAutoActions(uid,settings);}catch(e){console.warn('[Auto Farm ações seguras]',uid,e.message);}
    if(plan==='torre'){
     try{await repairConfiguredRelics(uid,settings);}
     catch(e){await pause(uid,'Reparo da Torre: '+String(e.message||e).slice(0,175));continue;}
    }
    const body=plan==='torre'?{command:'torre',args:{subcommand:'entrar'}}:{command:'amistoso',args:{}};
    const jobId=await service.bridgeExecute({kind:'command',autoFarm:true,user:{id:uid,username:'Jogador'},client,body:{...body,idemKey:String(claim[0].pending_key)}});
    await query('INSERT INTO dt_web_auto_friendly_runs(job_id,discord_id,kind) VALUES(?::uuid,?,?) ON CONFLICT DO NOTHING RETURNING job_id',[jobId,uid,plan==='torre'?'torre':'amistoso']);
    await query('UPDATE dt_web_auto_friendlies SET last_job_id=?::uuid,pending_key=NULL,last_error=NULL,updated_at=NOW() WHERE discord_id=?',[jobId,uid]);
    await schedule(uid,45000);
   }catch(e){
    await pause(uid,'Falha ao agendar: '+String(e.message||e)).catch(()=>{});
    console.error('[Auto Farm]',uid,e.message);
   }
  }
 }catch(e){lastWorkerError=String(e.message||e);console.error('[Auto Farm scheduler]',lastWorkerError);}finally{busy=false;}
}
function start(client,service){
 clientRef=client;serviceRef=service;
 if(timer)return;
 timer=setInterval(()=>void tick(clientRef,serviceRef),30000);timer.unref?.();
 setTimeout(()=>void tick(clientRef,serviceRef),4500).unref?.();
}
module.exports={schema,status,setEnabled,setSettings,validateSettings,start,quotaState,__test:{tick,quotaState,enabled:ENABLED,isAllowed:isUserAllowed,matchesSellRule,performSafeAutoActions,sellAutoDrops,repairConfiguredRelics,canQueueFriendly}};
