'use strict';
const { query, pool } = require('../database/connection');
const { notifyCardsChanged } = require('./cardEvents');
const ORBS = Object.freeze({
  refino: { code:'refino', name:'🟡 Orbe do Refino', short:'Refino', fragments:15, merchant:10000, auctionMin:5000, minFloor:1, flag:'orb_chance_used', useOn:'Bagre, Médio, GOAT ou Prime', effect:'Tenta evoluir a raridade de uma carta, podendo chegar até Prime Purple.' },
  wock: { code:'wock', name:'🔴 Orbe do Wock', short:'Wock', fragments:35, merchant:25000, auctionMin:12500, minFloor:20, flag:'orb_corruption_used', useOn:'Prime comum', effect:'Arrisca uma Prime para tentar virar Prime Purple, mas pode reduzir atributos.' },
  purple: { code:'purple', name:'🟣 Purple Orbe', short:'Purple', fragments:75, merchant:50000, auctionMin:25000, minFloor:35, flag:'orb_exalted_used', useOn:'Prime Purple sem poder', effect:'Desperta um poder Purple exclusivo na carta.' }
});
const POWER = Object.freeze({
  motivador: {role:'GK',name:'📣 Motivador',summary:'Defende melhor quando seu time está perdendo.'},
  aqui_nao: {role:'GK',name:'🧤 Aqui não.',summary:'Tem mais segurança contra as finalizações rivais.'},
  coringa: {role:'GK',name:'🃏 Coringa!',summary:'Ajuda a criar ataques quando participa das jogadas.'},
  to_aqui: {role:'GK',name:'🙌 TO AQUI!',summary:'Após defender, fortalece a próxima jogada ofensiva.'},
  invisible_wall: {role:'VL',name:'🧱 Invisible Wall',summary:'Dificulta a criação de jogadas do adversário.'},
  visao_aguia: {role:'VL',name:'🦅 Visão de Águia',summary:'Cria mais oportunidades quando participa da finalização.'},
  corte_seco: {role:'VL',name:'✂️ Corte Seco',summary:'Prejudica a pontaria dos volantes e atacantes rivais.'},
  magic: {role:'VL',name:'🪄 Magic',summary:'Após um bloqueio, fortalece a próxima jogada ofensiva.'},
  mira_roxa: {role:'PV',name:'🎯 Mira Roxa',summary:'Tem mais facilidade para acertar o alvo.'},
  nao_desisto: {role:'PV',name:'🔥 Não desisto',summary:'Finaliza melhor quando seu time está perdendo.'},
  eu_resolvo: {role:'PV',name:'👑 Eu resolvo!',summary:'Cria mais oportunidades quando conduz o ataque.'},
  uma_hora_vai: {role:'PV',name:'⏳ Uma hora vai',summary:'Melhora a pontaria a cada defesa rival, até seu time marcar.'}
});
const STATS_BY_ROLE = { GK:['posicionamento','saidaDeBola','defesa','drible'], VL:['defesa','passe','finalizacao','drible'], PV:['finalizacao','posicionamento','drible','passe']};
const REFINE_TABLE = {
  'bagre':[['none',70],['Médio',20],['GOAT',6],['Prime',3],['Prime Purple',1]],
  'médio':[['none',72.5],['GOAT',20],['Prime',6],['Prime Purple',1.5]],
  'goat':[['none',82],['Prime',16],['Prime Purple',2]],
  'prime':[['none',97],['Prime Purple',3]]
};
// Chances em porcentagem por vitória na Torre (exclusivas: no máximo 1 Orb).
// Os chefes 10 e 30 garantem Refino/Wock na primeira vitória premiada.
const BASE_DROPS = [
  {min:1,max:19, rates:{refino:25,wock:0,purple:0}},
  {min:20,max:34,rates:{refino:25,wock:10,purple:0}},
  {min:35,max:49,rates:{refino:25,wock:10,purple:1}}
];
const BOSS_DROPS=[
  {min:5,max:5,rates:{refino:60,wock:0,purple:0}},
  {min:10,max:10,rates:{refino:100,wock:0,purple:0}},
  {min:15,max:15,rates:{refino:60,wock:0,purple:0}},
  {min:20,max:25,rates:{refino:55,wock:30,purple:0}},
  {min:30,max:30,rates:{refino:0,wock:100,purple:0}},
  {min:35,max:45,rates:{refino:50,wock:25,purple:12}},
  {min:50,max:50,rates:{refino:40,wock:30,purple:18}}
];
const randomInt = (a,b,rng=Math.random)=>a+Math.floor(rng()*(b-a+1));
function isPurple(card) { return String(card?.rarity||'').toLowerCase().includes('purple'); }
function powerLine(card, brief=false) {
  if (!isPurple(card)) return '';
  const p=POWER[card.purple_power];
  return p ? `💜 **${p.name}**${brief?'':` — ${p.summary}`}` : '💜 **Poder Purple:** Não despertado';
}

function describeOrb(codeOrOrb, includePrice=false) {
  const orb = typeof codeOrOrb === 'string' ? ORBS[codeOrOrb] : codeOrOrb;
  if (!orb) return '';
  const parts = [`${orb.name}`, `• usa em **${orb.useOn}**`, `• ${orb.effect}`];
  if (includePrice) parts.push(`• ${orb.fragments} fragmentos`);
  return parts.join(' ');
}
function orbChoiceName(codeOrOrb){
  const orb = typeof codeOrOrb === 'string' ? ORBS[codeOrOrb] : codeOrOrb;
  if(!orb)return '';
  return ({refino:'🟡 Refino — Evoluir raridade',wock:'🔴 Wock — Arriscar Prime',purple:'🟣 Purple Orbe — Despertar poder'})[orb.code]||orb.name;
}
function orbUsageSummary(card, brief=false){
  if(!card) return '';
  const rarity = String(card.rarity || '').toLowerCase();
  const purple = isPurple(card);
  const lines = [];
  const refinoState = card.orb_chance_used ? 'usada' : (purple ? 'indisponível' : 'disponível');
  let wockState = 'indisponível';
  if (rarity === 'prime') wockState = card.orb_corruption_used ? 'usada' : 'disponível';
  else if (purple) wockState = card.orb_corruption_used ? 'usada' : 'não usada';
  let purpleState = 'indisponível';
  if (purple) {
    if (card.purple_power) purpleState = 'despertada';
    else if (card.orb_exalted_used) purpleState = 'usada';
    else purpleState = 'disponível';
  }
  lines.push(`🟡 Refino: ${refinoState}`);
  lines.push(`🔴 Wock: ${wockState}`);
  lines.push(`🟣 Purple: ${purpleState}`);
  return brief ? lines.join(' · ') : lines.join('\n');
}

function parseStats(card) {
  let stats = card.stats;
  if (typeof stats==='string') try {stats=JSON.parse(stats);} catch (_) {stats={};}
  return { ...(stats && typeof stats==='object' ? stats : {}) };
}
function chooseRefine(rarity, rng=Math.random) {
  const key=String(rarity||'').toLowerCase();
  const table=REFINE_TABLE[key]; if(!table)return null;
  let roll=rng()*100;
  for(const [name,chance] of table){roll-=chance;if(roll<0)return name;}
  return 'none';
}
const RARITY_ORDER=['bagre','médio','goat','prime','prime purple'];
// Ganho mínimo de atributos por degrau de raridade atravessado (mesmo que o OVR suba pouco)
// e teto "normal" de atributo de cada raridade (igual às faixas do gerador de cartas).
const TIER_MIN_GAIN={'médio':5,goat:5,prime:5,'prime purple':4};
// Teto "normal" por raridade + chance, por atributo, de estourar esse teto (até 'max').
// Assim o Refino também pode produzir atributos 95-99 em GOAT/Prime, como nas cartas geradas.
const RARITY_STAT_CAP={
  'médio':{base:85,overChance:.15,max:92},
  goat:{base:90,overChance:.35,max:99},
  prime:{base:98,overChance:.25,max:99},
  'prime purple':{base:99,overChance:0,max:99}
};
function upgradedStats(card, nextRarity, rng=Math.random, ovrDelta=0) {
  const previous=parseStats(card), keys=STATS_BY_ROLE[String(card.position||'').toUpperCase()]||[];
  const floors={'Médio':65,GOAT:76,Prime:81,'Prime Purple':82};
  const target=floors[nextRarity]||65;
  const purpleFloors={
    GK:{posicionamento:87,saidaDeBola:85,defesa:88,drible:84},
    VL:{defesa:88,passe:87,drible:85,finalizacao:84},
    PV:{finalizacao:88,posicionamento:87,drible:86,passe:85}
  };
  const local=nextRarity==='Prime Purple' ? (purpleFloors[String(card.position||'').toUpperCase()]||{}) : {};
  // Ganho base = quanto o OVR subiu, com um mínimo por degrau de raridade atravessado.
  const from=RARITY_ORDER.indexOf(String(card.rarity||'').toLowerCase());
  const to=RARITY_ORDER.indexOf(String(nextRarity||'').toLowerCase());
  let tierGain=0;
  for(let i=Math.max(0,from)+1;i<=to;i++)tierGain+=TIER_MIN_GAIN[RARITY_ORDER[i]]||0;
  const baseGain=Math.max(Number(ovrDelta)||0,tierGain);
  const capCfg=RARITY_STAT_CAP[String(nextRarity||'').toLowerCase()]||{base:99,overChance:0,max:99};
  for(const key of keys){
    const before=Number(previous[key]??card[key]??50);
    // Cada atributo rola seu próprio teto: normalmente o base, mas com chance de ir até o máximo.
    const cap=(capCfg.overChance>0&&rng()<capCfg.overChance&&capCfg.max>capCfg.base)
      ? randomInt(capCfg.base+1,capCfg.max,rng) : capCfg.base;
    // Bônus normal de 0 a 2; 25% de chance de "roll alto" (+3 a +9 extra) por atributo.
    const bonus=randomInt(0,2,rng)+(rng()<.25?randomInt(3,9,rng):0);
    const raised=before+baseGain+bonus;
    // Sobe com o OVR (limitado ao teto da raridade), respeita o piso e nunca perde atributo.
    const value=Math.max(before,local[key]??target,Math.min(cap,raised));
    previous[key]=Math.min(99,value);
  }
  return previous;
}
function damagedStats(card,special=false,rng=Math.random){
  const result=parseStats(card),keys=STATS_BY_ROLE[String(card.position||'').toUpperCase()]||[];
  const selected=special?keys[randomInt(0,keys.length-1,rng)]:null;
  for(const key of keys){const old=Number(result[key]??card[key]??50);result[key]=Math.max(1,old-randomInt(key===selected?3:1,key===selected?5:3,rng));}
  return result;
}
function generateOrbOutcome(orb,card,rng=Math.random){
  const rarity=String(card.rarity||''); const originalOVR=Number(card.overall_rating)||50;
  const before=parseStats(card); let nextRarity=rarity, nextOVR=originalOVR, nextStats={...before}, power=null;
  let result='nothing';
  if(orb==='refino'){
    const chosen=chooseRefine(rarity,rng);
    if(!chosen)throw Error('O Refino exige carta Bagre, Médio, GOAT ou Prime comum.');
    if(chosen!=='none'){
      result='upgraded';nextRarity=chosen;
      const minOvr={Médio:74,GOAT:82,Prime:90,'Prime Purple':95}[chosen];
      // Guarda OVR antigo e sobe à nova faixa com ganho mínimo, sem ultrapassar 99.
      nextOVR=Math.min(99,Math.max(minOvr,originalOVR+randomInt(1,2,rng)));
      nextStats=upgradedStats(card,chosen,rng,nextOVR-originalOVR);
    }
  }else if(orb==='wock'){
    if(rarity.toLowerCase()!=='prime')throw Error('O Wock exige uma carta Prime comum.');
    const roll=rng()*100;
    if(roll<5){result='purple';nextRarity='Prime Purple';nextOVR=Math.max(95,originalOVR);nextStats=upgradedStats(card,'Prime Purple',rng,nextOVR-originalOVR);}
    else if(roll>=65){result='penalty';nextOVR=Math.max(90,originalOVR-randomInt(1,3,rng));nextStats=damagedStats(card,rng()<.15,rng);}
  }else if(orb==='purple'){
    if(!isPurple(card)||card.purple_power)throw Error('Purple Orbe exige uma Prime Purple sem poder.');
    const choices=Object.entries(POWER).filter(([,p])=>p.role===String(card.position||'').toUpperCase());
    if(!choices.length)throw Error('Posição inválida para despertar.');
    power=choices[randomInt(0,choices.length-1,rng)][0]; result='awakened';
  }else throw Error('Orbe desconhecida.');
  // A habilidade normal usa um snapshot pré-equipamento para mostrar sua diferença.
  // Quando uma Orb melhora ou prejudica stats, aplica a mesma variação ao snapshot
  // para que /mostrarcarta não exiba diferenças antigas/incoerentes.
  if (nextStats._last_pre_habilidade && before._last_pre_habilidade && typeof nextStats._last_pre_habilidade === 'object') {
    const last = {...nextStats._last_pre_habilidade};
    for (const stat of STATS_BY_ROLE[String(card.position || '').toUpperCase()] || []) {
      const delta = Number(nextStats[stat] ?? 0) - Number(before[stat] ?? 0);
      if (Number.isFinite(delta) && Number.isFinite(Number(last[stat]))) {
        last[stat] = Math.max(1, Math.min(99, Number(last[stat]) + delta));
      }
    }
    nextStats._last_pre_habilidade = last;
  }
  return {result,rarityBefore:rarity,rarityAfter:nextRarity,overallBefore:originalOVR,overallAfter:nextOVR,statsBefore:before,statsAfter:nextStats,power};
}
// Chamar antes de comandos econômicos. Também existe uma migração SQL entregue no pacote.
let ready;
async function ensureOrbSchema(){
  if(!ready)ready=(async()=>{
    for(const sql of [
      `ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS purple_power VARCHAR(40)`,
      `ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_chance_used BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_corruption_used BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS orb_exalted_used BOOLEAN NOT NULL DEFAULT FALSE`,
      `CREATE TABLE IF NOT EXISTS orb_inventory(discord_id VARCHAR(32) NOT NULL,orb_code VARCHAR(16) NOT NULL,quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0), PRIMARY KEY(discord_id,orb_code))`,
      `CREATE TABLE IF NOT EXISTS orb_usage_history(id BIGSERIAL PRIMARY KEY,card_id BIGINT NOT NULL,discord_id VARCHAR(32) NOT NULL,orb_code VARCHAR(16) NOT NULL,result VARCHAR(32) NOT NULL,rarity_before VARCHAR(40),rarity_after VARCHAR(40),overall_before INTEGER,overall_after INTEGER,stats_before JSONB,stats_after JSONB,purple_power VARCHAR(40),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(card_id,orb_code))`,
      `CREATE INDEX IF NOT EXISTS idx_orb_usage_card ON orb_usage_history(card_id,created_at)`
    ]) await query(sql);
  })().catch(err=>{ready=null;throw err;});
  return ready;
}
async function grantOrb(conn,userId,code,quantity=1){
  if(!ORBS[code]||!Number.isInteger(quantity)||quantity<1)throw Error('Orbe inválida.');
  // orb_inventory não possui coluna id: o wrapper Postgres exige RETURNING explícito.
  await conn.query(`INSERT INTO orb_inventory(discord_id,orb_code,quantity) VALUES(?,?,?) ON CONFLICT (discord_id,orb_code) DO UPDATE SET quantity=orb_inventory.quantity+EXCLUDED.quantity RETURNING discord_id`,[userId,code,quantity]);
}
async function spendOrb(conn,userId,code){
  const [debit]=await conn.query('UPDATE orb_inventory SET quantity=quantity-1 WHERE discord_id=? AND orb_code=? AND quantity>0',[userId,code]);
  if(Number(debit?.affectedRows)!==1)throw Error('Não foi possível debitar exatamente uma Orbe.');
  // O SELECT usa a MESMA transação e a mesma linha bloqueada.
  const [rows]=await conn.query('SELECT quantity FROM orb_inventory WHERE discord_id=? AND orb_code=?',[userId,code]);
  if(!rows?.length)throw Error('Saldo de Orbs não pôde ser conferido.');
  return Number(rows[0].quantity);
}
async function listInventory(userId){await ensureOrbSchema();return query('SELECT orb_code,quantity FROM orb_inventory WHERE discord_id=? AND quantity>0 ORDER BY orb_code',[userId]);}
async function useOrb(userId,cardId,code){
  if(!ORBS[code])throw Error('Orbe não reconhecida.'); await ensureOrbSchema();
  const conn=await pool.getConnection(); let outcome;
  try{
    await conn.beginTransaction();
    const [cards]=await conn.query('SELECT * FROM user_cards WHERE id=? FOR UPDATE',[cardId]);
    const card=cards?.[0];
    if(!card||String(card.discord_id)!==String(userId))throw Error('Essa carta não pertence a você.');
    if(card[ORBS[code].flag])throw Error('Essa carta já utilizou essa Orbe. O limite é permanente, mesmo após venda.');
    const [auction]=await conn.query("SELECT auction_id FROM card_auctions WHERE card_id=? AND status='active' LIMIT 1",[cardId]);
    if(auction.length)throw Error('A carta está em leilão e não pode receber Orbes.');
    const [teams]=await conn.query('SELECT id FROM teams WHERE gk_card_id=? OR vl_card_id=? OR pv_card_id=? LIMIT 1',[cardId,cardId,cardId]);
    if(teams.length)throw Error('Retire a carta da escalação antes de usar a Orbe.');
    outcome=generateOrbOutcome(code,card);
    outcome.remainingOrbs = await spendOrb(conn,userId,code);
    const stats=outcome.statsAfter;
    await conn.query(`UPDATE user_cards SET rarity=?,overall_rating=?,stats=?::jsonb,posicionamento=?,saidaDeBola=?,defesa=?,drible=?,passe=?,finalizacao=?,purple_power=COALESCE(?,purple_power),${ORBS[code].flag}=TRUE,updated_at=NOW() WHERE id=? AND discord_id=?`,[
      outcome.rarityAfter,outcome.overallAfter,JSON.stringify(stats),Number(stats.posicionamento??card.posicionamento??0),Number(stats.saidaDeBola??card.saidaDeBola??0),Number(stats.defesa??card.defesa??0),Number(stats.drible??card.drible??0),Number(stats.passe??card.passe??0),Number(stats.finalizacao??card.finalizacao??0),outcome.power,cardId,userId
    ]);
    if (outcome.rarityAfter==='Prime Purple' && outcome.rarityBefore!=='Prime Purple') {
      outcome.visual=await require('./purplePrimeVisual').applyPurplePrimeVisual(cardId,userId,{conn});
    }
    await conn.query('INSERT INTO orb_usage_history(card_id,discord_id,orb_code,result,rarity_before,rarity_after,overall_before,overall_after,stats_before,stats_after,purple_power) VALUES(?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,?) RETURNING id',[cardId,userId,code,outcome.result,outcome.rarityBefore,outcome.rarityAfter,outcome.overallBefore,outcome.overallAfter,JSON.stringify(outcome.statsBefore),JSON.stringify(outcome.statsAfter),outcome.power]);
    await conn.commit();
  }catch(error){try{await conn.rollback();}catch(_){}throw error;}finally{conn.release();}
  try{notifyCardsChanged(userId);}catch(_){}
  return outcome;
}
function dropRates(floor,ascension=0,repeat=false){
  const boss=Number(floor)%5===0;
  const band=(boss?BOSS_DROPS:BASE_DROPS).find(b=>floor>=b.min&&floor<=b.max);
  const ascensionBonus=1+Math.max(0,Math.min(4,Number(ascension)||0))*.02;
  const repeatFactor=repeat?.75:1;
  return Object.fromEntries(Object.keys(ORBS).map(code=>{
    const base=band?.rates[code]||0;
    // As garantias de chefe ficam em 100%, sem bônus de Ascensão.
    // Ao repetir o mesmo andar/Ascensão/temporada, caem para 75%.
    return [code,base===100?100*repeatFactor:base*ascensionBonus*repeatFactor];
  }));
}
function rollDrop(floor,ascension=0,repeat=false,rng=Math.random){
  const rates=dropRates(floor,ascension,repeat);let roll=rng()*100;
  for(const code of Object.keys(ORBS)){roll-=rates[code];if(roll<0)return code;}
  return null;
}
module.exports={ORBS,POWER,STATS_BY_ROLE,REFINE_TABLE,BASE_DROPS,BOSS_DROPS,describeOrb,orbChoiceName,orbUsageSummary,powerLine,isPurple,parseStats,chooseRefine,upgradedStats,damagedStats,generateOrbOutcome,ensureOrbSchema,grantOrb,spendOrb,listInventory,useOrb,dropRates,rollDrop};
