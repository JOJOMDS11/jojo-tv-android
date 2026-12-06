'use strict';
const {query, getConnection} = require('../database/connection');
const {randomUUID} = require('crypto');
const {getTeamById, getTeamByOwner} = require('../database/models/team');
const {getCardById} = require('../database/models/card');
const {grantOrb} = require('../utils/orbs');
const schedule = require('../utils/tournamentScheduleV2');
const FORMATS = { 'Mata-mata':'knockout', 'mata-mata':'knockout', knockout:'knockout', groups:'groups', 'Grupos':'groups', 'Grupos + Mata-mata':'groups', league:'league', 'Liga':'league', 'Pontos Corridos':'league' };
const LIMIT = 1_000_000_000;
const parseJson = (x, fallback={}) => typeof x === 'string' ? (() => {try {return JSON.parse(x);}catch(_){return fallback;}})() : (x && typeof x==='object' ? x : fallback);
const numeric = (x, label, min=0, max=LIMIT) => {const n=Number(x);if(!Number.isSafeInteger(n)||n<min||n>max)throw new Error(`${label} deve estar entre ${min} e ${max}.`);return n;};
const tournamentId = x => numeric(x,'ID do torneio',1,2147483647);
const fmt = x => FORMATS[String(x)] || null;
async function select(conn,sql,params=[]) { if(conn){const [result]=await conn.query(sql,params);return result;}return query(sql,params); }
async function statement(conn,sql,params=[]) { if(conn){const [result]=await conn.query(sql,params);return result;}return query(sql,params); }
async function transaction(fn) { const conn=await getConnection();try{await conn.beginTransaction();const result=await fn(conn);await conn.commit();return result;}catch(e){await conn.rollback();throw e;}finally{conn.release();}}
const safeName = s=>String(s||'').trim().slice(0,72);
function validateConfig(input) {
 const format=fmt(input.format||'knockout');if(!format)throw Error('Formato inválido. Escolha knockout, groups ou league.');
 const max_teams=numeric(input.max_teams??8,'Máximo de times',2,32);
 const groupTime=numeric(input.game_duration_group??180,'Duração dos grupos',60,1800);
 const koTime=numeric(input.game_duration_ko??360,'Duração do mata-mata',60,1800);
 const leagueTime=numeric(input.game_duration_league??360,'Duração da liga',60,1800);
 const buyIn=numeric(input.buy_in_pc??0,'Buy-in',0,10000000);
 const awards=parseJson(input.prizes_json);
 for(const place of ['1','2','3']){
  const award=awards[place]||{};
  for (const key of ['coins','fragments']) if (award[key]!=null) numeric(award[key],`Prêmio ${place} ${key}`,0,LIMIT);
  for(const [code,count] of Object.entries(award.orbs||{})){if(!['refino','wock','purple'].includes(code))throw Error('Tipo de Orb inválido no prêmio.');numeric(count,'Quantidade de Orbs',0,1000);}
 }
 const gamesPerTeam = input.games_per_team === ''||input.games_per_team==null ? null : numeric(input.games_per_team,'Jogos por time',1,62);
 const name=safeName(input.name)||'Copa DreamTeam';
 const ids = {channel_id:String(input.channel_id||''),guild_id:String(input.guild_id||'')};
 for(const [k,v] of Object.entries(ids)) if (v && !/^\d{15,32}$/.test(v)) throw Error(`ID inválido: ${k}`);
 return { name,format,max_teams,buy_in_pc:buyIn,prizes_json:awards,game_duration_group:groupTime,game_duration_ko:koTime,game_duration_league:leagueTime,double_round: Boolean(input.double_round),games_per_team:gamesPerTeam,...ids,
 date:input.date||null,time:input.time||null,prize_1st:numeric(input.prize_1st??awards['1']?.coins??0,'1º lugar'),prize_2nd:numeric(input.prize_2nd??awards['2']?.coins??0,'2º lugar'),prize_3rd:numeric(input.prize_3rd??awards['3']?.coins??0,'3º lugar')};
}
async function create(input){const v=validateConfig(input);const r=await statement(null,`INSERT INTO tournaments(name,date,time,format,max_teams,prize_1st,prize_2nd,prize_3rd,status,guild_id,channel_id,game_duration_group,game_duration_ko,game_duration_league,double_round,games_per_team,buy_in_pc,prizes_json) VALUES(?,?,?,?,?,?,?,?, 'upcoming',?,?,?,?,?,?,?,?,?::jsonb) RETURNING id`,[v.name,v.date,v.time,v.format,v.max_teams,v.prize_1st,v.prize_2nd,v.prize_3rd,v.guild_id||null,v.channel_id||null,v.game_duration_group,v.game_duration_ko,v.game_duration_league,v.double_round,v.games_per_team,v.buy_in_pc,JSON.stringify(v.prizes_json)]);if(!r.insertId)throw Error('Torneio não pôde ser criado.');return get(r.insertId);}
async function get(id,conn=null,lock=false){const a=await select(conn,`SELECT * FROM tournaments WHERE id=?${lock?' FOR UPDATE':''}`,[tournamentId(id)]);return a[0]||null;}
async function list(limit=50){return query('SELECT * FROM tournaments ORDER BY id DESC LIMIT ?',[numeric(limit,'Limite',1,100)]);}
async function entries(id,conn=null){return select(conn,'SELECT * FROM dt_tournament_entries WHERE tournament_id=? ORDER BY team_id',[tournamentId(id)]);}
async function registrations(id,conn=null){return select(conn,'SELECT r.*, t.name AS team_name FROM tournament_registrations r LEFT JOIN teams t ON t.id=r.team_id WHERE r.tournament_id=? ORDER BY r.id ASC',[tournamentId(id)]);}
async function matches(id,conn=null){return select(conn,'SELECT * FROM dt_tournament_matches WHERE tournament_id=? ORDER BY match_no ASC',[tournamentId(id)]);}
async function loadLineup(team){
 const ids=[team?.gk_card_id,team?.vl_card_id,team?.pv_card_id];if(ids.some(x=>!x))throw Error(`Time ${team?.name||'?'} não tem GK, VL e PV.`);
 const cards=await require('../commands/desafiar').buildCards(team);
 if(Object.values(cards).some(c=>!c.id||!c.player_name||/gen[eé]rico/i.test(c.player_name)))throw Error(`Time ${team.name} contém jogador genérico ou carta ausente.`);
 return {cards,overall:Math.round(Object.values(cards).reduce((s,c)=>s+Number(c.overall_rating||0),0)/3)};
}
async function register(id,owner){
 const team=await getTeamByOwner(String(owner));if(!team)throw Error('Você precisa ter um time registrado.');
 await loadLineup(team); // verify before entering an economic transaction
 return transaction(async conn=>{
  const t=await get(id,conn,true);if(!t)throw Error('Torneio não encontrado.');if(t.status!=='upcoming')throw Error('Inscrições encerradas.');
  const existing=await select(conn,'SELECT id FROM tournament_registrations WHERE tournament_id=? AND (team_id=? OR owner_discord_id=?)',[id,team.id,String(owner)]);
  if(existing.length)throw Error('Você já está inscrito neste torneio.');
  const count=await select(conn,'SELECT COUNT(*)::int AS n FROM tournament_registrations WHERE tournament_id=?',[id]);
  if(Number(count[0].n)>=Number(t.max_teams))throw Error('Vagas esgotadas.');
  const cost=Number(t.buy_in_pc||0);
  const players=await select(conn,'SELECT purple_coins FROM players WHERE discord_id=? FOR UPDATE',[String(owner)]);
  if(cost && (!players.length||Number(players[0].purple_coins)<cost))throw Error(`Você precisa de ${cost.toLocaleString('pt-BR')} PC para se inscrever.`);
  await statement(conn,'INSERT INTO tournament_registrations(tournament_id,team_id,owner_discord_id) VALUES(?,?,?) RETURNING id',[id,team.id,String(owner)]);
  if(cost){
   const debited=await statement(conn,'UPDATE players SET purple_coins=purple_coins-?,updated_at=NOW() WHERE discord_id=? AND purple_coins>=?',[cost,String(owner),cost]);
   if(Number(debited.affectedRows)!==1)throw Error('Falha ao reservar o buy-in.');
   const before=Number(players[0].purple_coins);
   await statement(conn,'INSERT INTO dt_tournament_buyins(tournament_id,owner_discord_id,team_id,amount,balance_before,balance_after) VALUES(?,?,?,?,?,?) RETURNING tournament_id',[id,String(owner),team.id,cost,before,before-cost]);
  }
  return {tournament:t,team,cost};
 });
}
async function setMessages(id,fields){const allowed=['announcement_message_id','control_message_id','draw_message_id','channel_id','guild_id'];for(const [key,value] of Object.entries(fields)){if(!allowed.includes(key))throw Error('Campo inválido.');await statement(null,`UPDATE tournaments SET ${key}=? WHERE id=?`,[value,id]);}}
function groupMap(groups){return Object.fromEntries(groups.map((group,i)=>[String.fromCharCode(65+i),group]));}
async function insertFixtures(conn,t,fixtures,stageNo,startingNo){let n=startingNo;for(const m of fixtures){n++;await statement(conn,'INSERT INTO dt_tournament_matches(tournament_id,match_no,stage_no,phase,round_no,group_code,team1_id,team2_id) VALUES(?,?,?,?,?,?,?,?) RETURNING id',[t.id,n,stageNo,m.phase,m.round_no,m.group_code||null,m.team1_id,m.team2_id]);}return n;}
async function start(id){
 const t=await get(id);if(!t)throw Error('Torneio inexistente.');if(t.status!=='upcoming')throw Error('Torneio já iniciado.');
 const regs=await registrations(id);if(regs.length<2)throw Error('São necessários pelo menos 2 inscritos.');
 const prepared=[];
 for(const reg of regs){const team=await getTeamById(reg.team_id);if(!team)throw Error('Time inscrito foi excluído.');const lineup=await loadLineup(team);prepared.push({team_id:Number(team.id),team_name:team.name,owner_discord_id:String(reg.owner_discord_id),overall:lineup.overall,lineup:lineup.cards});}
 return transaction(async conn=>{
  const locked=await get(id,conn,true);if(locked.status!=='upcoming')throw Error('Torneio já iniciado por outra administração.');
  if((await registrations(id,conn)).length!==prepared.length)throw Error('Inscrições alteradas durante o início. Tente novamente.');
  for(const x of prepared)await statement(conn,'INSERT INTO dt_tournament_entries(tournament_id,team_id,owner_discord_id,team_name,overall,lineup) VALUES(?,?,?,?,?,?::jsonb) RETURNING tournament_id',[id,x.team_id,x.owner_discord_id,x.team_name,x.overall,JSON.stringify(x.lineup)]);
  const format=fmt(locked.format);if(!format)throw Error(`Formato antigo '${locked.format}' incompatível: configure novamente.`);
  let fixture=[],phase,meta={};
  if(format==='league'){fixture=schedule.leagueSchedule(prepared,{double:locked.double_round,gamesPerTeam:locked.games_per_team});phase='league';}
  else if(format==='groups'){const result=schedule.groupSchedule(prepared);fixture=result.fixtures;meta.groups=groupMap(result.groups);phase='groups';}
  else {const result=schedule.knockoutStart(prepared);fixture=result.matches;phase=result.phase;meta.waiting=result.waiting;}
  if(!fixture.length)throw Error('Não foi possível formar partidas.');
  await insertFixtures(conn,locked,fixture,1,0);
  await statement(conn,'UPDATE tournaments SET status=?,stage_no=1,stage_key=?,stage_meta=?::jsonb,started_at=NOW() WHERE id=?',['ongoing',phase,JSON.stringify(meta),id]);
  return {...locked,status:'ongoing',stage_no:1,stage_key:phase,stage_meta:meta,entries:prepared,fixture};
 });
}
async function nextMatch(id){const all=await matches(id);return all.find(m=>['pending','running','ready_resume'].includes(m.status))||null;}
async function claimMatch(id,matchId){return transaction(async conn=>{
 const t=await get(id,conn,true);if(!t||t.status!=='ongoing')throw Error('Torneio não está em andamento.');
 const m=await select(conn,'SELECT * FROM dt_tournament_matches WHERE tournament_id=? AND id=? FOR UPDATE',[id,matchId]);if(!m.length)throw Error('Partida não encontrada.');
 const first=await select(conn,"SELECT id,status FROM dt_tournament_matches WHERE tournament_id=? AND status<>'finished' ORDER BY match_no ASC LIMIT 1",[id]);
 if(!first.length||Number(first[0].id)!==Number(matchId))throw Error('Esta não é a próxima partida.');
 const claimToken=randomUUID();
 if(m[0].status==='pending')await statement(conn,"UPDATE dt_tournament_matches SET status='running',started_at=NOW(),runner_token=? WHERE id=?",[claimToken,matchId]);
 else if(m[0].status==='ready_resume')await statement(conn,"UPDATE dt_tournament_matches SET status='running',runner_token=? WHERE id=?",[claimToken,matchId]);
 else throw Error('Partida já está sendo narrada.');
 return {...m[0],status:'running',tournament:t,claimToken};
});}
async function saveSnapshot(matchId,snapshot){const r=await statement(null,"UPDATE dt_tournament_matches SET snapshot=?::jsonb WHERE id=? AND status='running' AND snapshot IS NULL",[JSON.stringify(snapshot),matchId]);if(r.affectedRows!==1)throw Error('O resultado desta partida já foi salvo.');}
async function pauseMatch(matchId,claimToken){return statement(null,"UPDATE dt_tournament_matches SET status='ready_resume',runner_token=NULL WHERE id=? AND runner_token=? AND status='running'",[matchId,claimToken]);}
async function setMessagesMatch(matchId,messageId){return statement(null,'UPDATE dt_tournament_matches SET public_message_id=? WHERE id=?',[String(messageId),numeric(matchId,'Partida',1)]);}
async function resumeCrashed(){// May run on every process start: no auto-replay; admin explicitly resumes saved outcome.
 return query("UPDATE dt_tournament_matches SET status='ready_resume' WHERE status='running' RETURNING id,tournament_id");
}
const safeScore=x=>numeric(x,'Placar',0,999);
function winnerFromSnapshot(match,snap){
 const s1=safeScore(snap.score1),s2=safeScore(snap.score2);
 if(s1===s2)return null; // Empate permitido apenas em ligas/grupos; eliminatórias são rejeitadas por finishMatch.
 return s1>s2?Number(match.team1_id):Number(match.team2_id);
}
function prizeByPlace(t,place){const data=parseJson(t.prizes_json);const override=data[String(place)]||{};const legacy=Number(t[`prize_${['1st','2nd','3rd'][place-1]}`]||0);return {coins:Number(override.coins??legacy),fragments:Number(override.fragments||0),orbs:override.orbs||{}};}
async function payAwards(conn,t,places,entryMap){
 for(const [pos,teamId] of Object.entries(places)){
  if(!teamId)continue;const owner=entryMap.get(Number(teamId))?.owner_discord_id;if(!owner)throw Error('Dono do premiado não encontrado.');const prize=prizeByPlace(t,Number(pos));
  const rewards=[['coins',prize.coins],['fragments',prize.fragments],...Object.entries(prize.orbs).map(([k,n])=>[`orb:${k}`,n])];
  for(const [code,raw] of rewards){const amount=numeric(raw,'Prêmio',0,LIMIT);if(!amount)continue;
   const inserted=await statement(conn,'INSERT INTO dt_tournament_awards(tournament_id,placement,reward_code,owner_discord_id,quantity) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING tournament_id',[t.id,Number(pos),code,owner,amount]);
   if(Number(inserted.affectedRows)!==1)continue;
   if(code==='coins'){
    const result=await statement(conn,'UPDATE players SET purple_coins=COALESCE(purple_coins,0)+?,purple_coins_earned=COALESCE(purple_coins_earned,0)+?,updated_at=NOW() WHERE discord_id=?',[amount,amount,owner]);if(result.affectedRows!==1)throw Error('Jogador premiado sem saldo PC.');
   }else if(code==='fragments'){
    await statement(conn,"INSERT INTO tower_progress(discord_id,season_key,lives_reset_date) VALUES(?,to_char(NOW() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM'),CURRENT_DATE) ON CONFLICT (discord_id) DO NOTHING RETURNING discord_id",[owner]);
    const result=await statement(conn,'UPDATE tower_progress SET relic_fragments=COALESCE(relic_fragments,0)+?,updated_at=NOW() WHERE discord_id=?',[amount,owner]);if(result.affectedRows!==1)throw Error('Não foi possível creditar fragmentos.');
   } else if(code.startsWith('orb:')) await grantOrb(conn,owner,code.slice(4),amount);
  }
 }
}
async function advanceStage(conn,t){
 const stage=Number(t.stage_no),curr=await select(conn,'SELECT * FROM dt_tournament_matches WHERE tournament_id=? AND stage_no=? ORDER BY match_no',[t.id,stage]);
 if(!curr.length||curr.some(m=>m.status!=='finished'))return {advanced:false,finished:false};
 const all=await matches(t.id,conn),members=await entries(t.id,conn),em=new Map(members.map(m=>[Number(m.team_id),m]));
 const meta=parseJson(t.stage_meta);const phase=String(t.stage_key||'');const oldMax=all.reduce((s,m)=>Math.max(s,Number(m.match_no)),0);
 let fixtures=[],nextPhase='knockout',newMeta={...meta};let podium=null;
 if(phase==='league'){const ranking=schedule.standings(members.map(m=>m.team_id),all);podium={1:ranking[0]?.team_id,2:ranking[1]?.team_id,3:ranking[2]?.team_id};}
 else if(phase==='groups'){
  const qualifiers=schedule.qualifiers(meta.groups||{},all);
  if(qualifiers.length===2)fixtures=schedule.pair(qualifiers,'final',1),nextPhase='final';
  else if(qualifiers.length>2&& (qualifiers.length&(qualifiers.length-1))===0) fixtures=schedule.pair(qualifiers,'knockout',1);
  else if(qualifiers.length>2){const start=schedule.knockoutStart(qualifiers.map(team_id=>({team_id,overall:em.get(Number(team_id))?.overall||0})));fixtures=start.matches;nextPhase=start.phase;newMeta.waiting=start.waiting;}
  else throw Error('Classificados insuficientes.');
 } else if(phase==='mini_league'){
  const ranking=schedule.standings(members.map(x=>x.team_id),curr);
  newMeta.mini_third=ranking[2]?.team_id;fixtures=schedule.pair([ranking[0].team_id,ranking[1].team_id],'final',1);nextPhase='final';
 } else if(phase==='playin'){
  const qualify=[...(meta.waiting||[]),...curr.map(m=>Number(m.winner_id))];
  fixtures=schedule.pair(schedule.shuffle(qualify),'knockout',1);nextPhase='knockout';newMeta.waiting=[];
 } else if(phase==='knockout'){
  const qualify=curr.map(m=>Number(m.winner_id));
  if(qualify.length===1){const f=curr[0];podium={1:f.winner_id,2:Number(f.winner_id)===Number(f.team1_id)?f.team2_id:f.team1_id,3:meta.mini_third};}
  else if(qualify.length===2){const losers=curr.map(m=>Number(m.team1_id)===Number(m.winner_id)?Number(m.team2_id):Number(m.team1_id));
   fixtures=[...schedule.pair(losers,'third',1),...schedule.pair(qualify,'final',1)];nextPhase='podium';
  }else fixtures=schedule.pair(qualify,'knockout',Number(curr[0].round_no)+1);
 }else if(phase==='final'){
  const f=curr[0];podium={1:f.winner_id,2:Number(f.winner_id)===Number(f.team1_id)?f.team2_id:f.team1_id,3:meta.mini_third};
 }else if(phase==='podium'){
  const f=curr.find(m=>m.phase==='final'),b=curr.find(m=>m.phase==='third');podium={1:f.winner_id,2:Number(f.winner_id)===Number(f.team1_id)?f.team2_id:f.team1_id,3:b?.winner_id};
 }
 if(podium){
  await payAwards(conn,t,podium,em);
  await statement(conn,"UPDATE tournaments SET status='finished',finished_at=NOW(),stage_key='finished',stage_meta=?::jsonb WHERE id=?",[JSON.stringify({...newMeta,podium}),t.id]);return {advanced:true,finished:true,podium};
 }
 if(!fixtures.length)throw Error('Não foi possível gerar a próxima fase.');
 await insertFixtures(conn,t,fixtures,stage+1,oldMax);
 await statement(conn,'UPDATE tournaments SET stage_no=?,stage_key=?,stage_meta=?::jsonb WHERE id=?',[stage+1,nextPhase,JSON.stringify(newMeta),t.id]);
 return {advanced:true,finished:false,phase:nextPhase};
}
async function finishMatch(id,matchId){return transaction(async conn=>{
 const t=await get(id,conn,true);const data=await select(conn,'SELECT * FROM dt_tournament_matches WHERE tournament_id=? AND id=? FOR UPDATE',[id,matchId]);const m=data[0];if(!m)throw Error('Partida inexistente.');
 if(m.status==='finished')return {alreadyFinished:true,tournament:t};
 if(m.status!=='running'||!m.snapshot)throw Error('Partida não possui resultado confirmado.');
 const snap=parseJson(m.snapshot),winner=winnerFromSnapshot(m,snap);if(['final','third','playin','knockout'].includes(m.phase)&&!winner)throw Error('Mata-mata exige vencedor por Gol de Ouro (sem pênaltis).');
 await require('../utils/jojoscore').recordOfficialInTransaction(conn,{matchKey:`torneio:${matchId}`,kind:'torneio',cards1:snap.cards1,cards2:snap.cards2,events:snap.events||[],score:{team1:safeScore(snap.score1),team2:safeScore(snap.score2)},actions:snap.jojoActions||{},durationSeconds:snap.duration,teamIds:{team1:m.team1_id,team2:m.team2_id},updateTournamentStats:true});
 await statement(conn,"UPDATE dt_tournament_matches SET status='finished',score1=?,score2=?,winner_id=?,finished_at=NOW() WHERE id=?",[safeScore(snap.score1),safeScore(snap.score2),winner,matchId]);
 return {alreadyFinished:false,advance:await advanceStage(conn,t),tournament:t};
});}
async function details(id){const t=await get(id);if(!t)return null;return {tournament:t,registrations:await registrations(id),entries:await entries(id),matches:await matches(id)};}
module.exports={FORMATS,parseJson,validateConfig,create,get,list,entries,registrations,matches,loadLineup,register,setMessages,setMessagesMatch,start,nextMatch,claimMatch,saveSnapshot,pauseMatch,resumeCrashed,finishMatch,details,advanceStage,transaction,prizeByPlace};
