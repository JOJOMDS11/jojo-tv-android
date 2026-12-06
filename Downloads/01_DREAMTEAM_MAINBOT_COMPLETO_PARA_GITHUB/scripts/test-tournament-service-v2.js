'use strict';
/** Teste do serviço com PostgreSQL simulado; não substitui integração real. */
const assert=require('node:assert/strict');
const Module=require('node:module');
const original=Module._load;
const seedTeams=Array.from({length:8},(_,i)=>({id:i+1,name:`Time ${i+1}`,owner_discord_id:`10000000000000000${String(i).padStart(2,'0')}`,gk_card_id:i*3+1,vl_card_id:i*3+2,pv_card_id:i*3+3}));
let state;
let jojoMatches;
function reset(n=4,format='knockout',buyIn=0){
  jojoMatches=new Set();
  state={tournaments:[{id:1,name:'Copa Teste',format,max_teams:32,buy_in_pc:buyIn,status:'upcoming',stage_no:0,stage_meta:{},game_duration_group:180,game_duration_league:360,game_duration_ko:360,double_round:false,prizes_json:{1:{coins:1000,fragments:5,orbs:{refino:1}},2:{coins:500},3:{coins:250}}}],registrations:[],entries:[],matches:[],awards:[],buyins:[],players:Object.fromEntries(seedTeams.map(x=>[x.owner_discord_id,{purple_coins:3000,purple_coins_earned:0}])),fragments:{},orbs:{}};
  for(let i=0;i<n;i++)state.registrations.push({id:i+1,tournament_id:1,team_id:i+1,owner_discord_id:seedTeams[i].owner_discord_id});
}
function output(data){if(Array.isArray(data))return data;return {affectedRows:Number(data||0),insertId:0};}
function exec(text,params=[]){
  const sql=text.replace(/\s+/g,' ').trim();
  const t=state.tournaments[0];
  if(/^SELECT \* FROM tournaments WHERE id=/.test(sql))return params[0]===t.id?[t]:[];
  if(/^SELECT \* FROM tournaments ORDER/.test(sql))return state.tournaments;
  if(/^SELECT \* FROM dt_tournament_entries /.test(sql))return state.entries.filter(x=>x.tournament_id===params[0]);
  if(/^SELECT r\.\*, t\.name AS team_name FROM tournament_registrations /.test(sql))return state.registrations.filter(x=>x.tournament_id===params[0]).map(x=>({...x,team_name:seedTeams.find(team=>team.id===x.team_id)?.name}));
  if(/^SELECT COUNT\(\*\)::int AS n FROM tournament_registrations/.test(sql))return [{n:state.registrations.filter(x=>x.tournament_id===params[0]).length}];
  if(/^SELECT id FROM tournament_registrations /.test(sql))return state.registrations.filter(x=>x.tournament_id===params[0]&&(x.team_id===params[1]||x.owner_discord_id===params[2]));
  if(/^SELECT purple_coins FROM players /.test(sql))return state.players[params[0]]?[state.players[params[0]]]:[];
  if(/^SELECT \* FROM dt_tournament_matches WHERE tournament_id=\? AND stage_no=/.test(sql))return state.matches.filter(m=>m.tournament_id===params[0]&&m.stage_no===params[1]).sort((a,b)=>a.match_no-b.match_no);
  if(/^SELECT \* FROM dt_tournament_matches WHERE tournament_id=\? AND id=/.test(sql))return state.matches.filter(m=>m.tournament_id===params[0]&&m.id===params[1]);
  if(/^SELECT id,status FROM dt_tournament_matches/.test(sql))return state.matches.filter(m=>m.tournament_id===params[0]&&m.status!=='finished').sort((a,b)=>a.match_no-b.match_no).slice(0,1);
  if(/^SELECT \* FROM dt_tournament_matches WHERE tournament_id=/.test(sql))return state.matches.filter(m=>m.tournament_id===params[0]).sort((a,b)=>a.match_no-b.match_no);
  if(/^INSERT INTO jojo_official_matches/.test(sql)){if(jojoMatches.has(params[0]))return output(0);jojoMatches.add(params[0]);return output(1);}
  if(/^INSERT INTO jojo_card_ratings/.test(sql))return output(1);
  if(/^UPDATE user_cards SET games_played=/.test(sql)){state.cardOfficialStats=(state.cardOfficialStats||0)+1;return output(1);}
  if(/^UPDATE teams SET matches_played=/.test(sql))return output(1);
  if(/^UPDATE players SET gols=/.test(sql))return output(1);
  if(/^INSERT INTO dt_tournament_entries/.test(sql)){state.entries.push({tournament_id:params[0],team_id:params[1],owner_discord_id:params[2],team_name:params[3],overall:params[4],lineup:JSON.parse(params[5])});return output(1);}
  if(/^INSERT INTO dt_tournament_matches/.test(sql)){const id=state.matches.length+1;state.matches.push({id,tournament_id:params[0],match_no:params[1],stage_no:params[2],phase:params[3],round_no:params[4],group_code:params[5],team1_id:params[6],team2_id:params[7],status:'pending',snapshot:null});return {affectedRows:1,insertId:id};}
  if(/^INSERT INTO tournament_registrations/.test(sql)){state.registrations.push({id:state.registrations.length+1,tournament_id:params[0],team_id:params[1],owner_discord_id:params[2]});return output(1);}
  if(/^INSERT INTO dt_tournament_buyins/.test(sql)){state.buyins.push({tournament_id:params[0],owner_discord_id:params[1],team_id:params[2],amount:params[3]});return output(1);}
  if(/^UPDATE players SET purple_coins=purple_coins-/.test(sql)){const p=state.players[params[1]];if(!p||p.purple_coins<params[2])return output(0);p.purple_coins-=params[0];return output(1);}
  if(/^UPDATE players SET purple_coins=COALESCE/.test(sql)){const p=state.players[params[2]];if(!p)return output(0);p.purple_coins+=params[0];p.purple_coins_earned+=params[1];return output(1);}
  if(/^INSERT INTO dt_tournament_awards/.test(sql)){if(state.awards.some(a=>a.place===params[1]&&a.code===params[2]))return output(0);state.awards.push({place:params[1],code:params[2],amount:params[4]});return output(1);}
  if(/^INSERT INTO tower_progress/.test(sql)){state.fragments[params[0]]??=0;return output(1);}
  if(/^UPDATE tower_progress/.test(sql)){state.fragments[params[1]]=(state.fragments[params[1]]||0)+params[0];return output(1);}
  if(/^UPDATE tournaments SET status=\?,stage_no=1/.test(sql)){t.status=params[0];t.stage_no=1;t.stage_key=params[1];t.stage_meta=JSON.parse(params[2]);return output(1);}
  if(/^UPDATE tournaments SET stage_no=/.test(sql)){t.stage_no=params[0];t.stage_key=params[1];t.stage_meta=JSON.parse(params[2]);return output(1);}
  if(/^UPDATE tournaments SET status='finished'/.test(sql)){t.status='finished';t.stage_key='finished';t.stage_meta=JSON.parse(params[0]);return output(1);}
  if(/^UPDATE dt_tournament_matches SET status='running'/.test(sql)){const m=state.matches.find(m=>m.id===params[params.length-1]);m.status='running';m.runner_token=params[0];return output(1);}
  if(/^UPDATE dt_tournament_matches SET status='ready_resume'/.test(sql)){const m=state.matches.find(m=>m.id===params[0]);if(m?.runner_token!==params[1])return output(0);m.status='ready_resume';m.runner_token=null;return output(1);}
  if(/^UPDATE dt_tournament_matches SET snapshot=/.test(sql)){const m=state.matches.find(m=>m.id===params[1]);if(m.status!=='running'||m.snapshot)return output(0);m.snapshot=JSON.parse(params[0]);return output(1);}
  if(/^UPDATE dt_tournament_matches SET status='finished'/.test(sql)){const m=state.matches.find(m=>m.id===params[3]);Object.assign(m,{status:'finished',score1:params[0],score2:params[1],winner_id:params[2]});return output(1);}
  throw Error('SQL mock desconhecido: '+sql);
}
const db={query:async(sql,params)=>exec(sql,params),getConnection:async()=>({query:async(sql,params)=>[exec(sql,params),[]],beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{}})};
Module._load=function(request,parent,isMain){
 if(parent?.filename?.endsWith('/services/tournamentV2.js')){
  if(request==='../database/connection')return db;
  if(request==='../database/models/team')return {getTeamByOwner:async id=>seedTeams.find(t=>t.owner_discord_id===id),getTeamById:async id=>seedTeams.find(t=>t.id===Number(id))};
  if(request==='../database/models/card')return {getCardById:async id=>({id})};
  if(request==='../utils/orbs')return {grantOrb:async(_,owner,code,count)=>{state.orbs[`${owner}:${code}`]=(state.orbs[`${owner}:${code}`]||0)+count;}};
 }
 if(request==='../commands/desafiar'&&parent?.filename?.endsWith('/services/tournamentV2.js'))return {buildCards:team=>({gk:{id:team.gk_card_id,player_name:'GK',overall_rating:90},vl:{id:team.vl_card_id,player_name:'VL',overall_rating:90},pv:{id:team.pv_card_id,player_name:'PV',overall_rating:90}})};
 return original.call(this,request,parent,isMain);
};
const service=require('../src/services/tournamentV2');
async function test(){
 assert.equal(service.validateConfig({format:'groups',max_teams:8}).game_duration_group,180);
 assert.throws(()=>service.validateConfig({format:'league',max_teams:42}),/Máximo/);
 assert.throws(()=>service.validateConfig({format:'knockout',prizes_json:{'1':{orbs:{fraude:1}}}}),/Orb inválido/);
 reset(2,'knockout',500);
 const owner=seedTeams[2].owner_discord_id;
 const res=await service.register(1,owner);
 assert.equal(res.cost,500);assert.equal(state.players[owner].purple_coins,2500);assert.equal(state.registrations.length,3);assert.equal(state.buyins.length,1);
 await assert.rejects(()=>service.register(1,owner),/já está inscrito/);assert.equal(state.players[owner].purple_coins,2500);
 // 4-team semifinal stage => third place & final => exactly-once awards.
 reset(4);const started=await service.start(1);assert.equal(started.stage_key,'knockout');assert.equal(state.matches.length,2);assert.equal(state.entries.length,4);
 for(const m of [...state.matches]){const claimed=await service.claimMatch(1,m.id);await service.saveSnapshot(m.id,{score1:2,score2:0});
  await service.finishMatch(1,m.id);if(m.id===1)await assert.rejects(()=>service.claimMatch(1,m.id),/próxima/);
 }
 assert.equal(state.tournaments[0].stage_key,'podium');assert.equal(state.matches.length,4);
 for(const m of state.matches.slice(2)){await service.claimMatch(1,m.id);await service.saveSnapshot(m.id,{score1:1,score2:0});await service.finishMatch(1,m.id);}
 assert.equal(state.tournaments[0].status,'finished');assert.equal(state.awards.length,5);assert.equal(Object.values(state.orbs).reduce((a,b)=>a+b,0),1);
 assert.equal(jojoMatches.size,4,'Cada confronto conta como uma partida oficial única');
 const champion=state.entries.find(e=>e.team_id===state.tournaments[0].stage_meta.podium['1']);
 assert.equal(state.players[champion.owner_discord_id].purple_coins,4000);
 assert.equal(state.fragments[champion.owner_discord_id],5);
 assert.equal((await service.finishMatch(1,4)).alreadyFinished,true);assert.equal(state.awards.length,5);
 // Resume with same snapshot and prevent duplicate simultaneous claims.
 reset(2);await service.start(1);const m=state.matches[0];const first=await service.claimMatch(1,m.id);
 await assert.rejects(()=>service.claimMatch(1,m.id),/já está sendo narrada/);
 await service.saveSnapshot(m.id,{score1:1,score2:0,goldenGoal:true});
 await service.pauseMatch(m.id,first.claimToken);
 const second=await service.claimMatch(1,m.id);assert.equal(second.snapshot.score1,1);
 await service.finishMatch(1,m.id);assert.equal(state.tournaments[0].status,'finished');
 // Empate em eliminação não pode ser resolvido por pênalti nem mesmo com snapshot legado.
 reset(2);await service.start(1);const elim=state.matches[0];await service.claimMatch(1,elim.id);await service.saveSnapshot(elim.id,{score1:0,score2:0,pens_winner_id:elim.team2_id});
 await assert.rejects(()=>service.finishMatch(1,elim.id),/Gol de Ouro/);
 // O snapshot com seis cartas incrementa seis estatísticas oficiais apenas uma vez.
 reset(2);await service.start(1);const official=state.matches[0];await service.claimMatch(1,official.id);
 const cd=seed=>({gk:{id:seed+1,player_name:'GK',overall_rating:95},vl:{id:seed+2,player_name:'VL',overall_rating:95},pv:{id:seed+3,player_name:'PV',overall_rating:95}});
 await service.saveSnapshot(official.id,{score1:1,score2:0,cards1:cd(0),cards2:cd(3),events:[{team:'team1',type:'goal',scorerId:3,assisterId:2}]});
 await service.finishMatch(1,official.id);assert.equal(state.cardOfficialStats,6);
 await service.finishMatch(1,official.id);assert.equal(state.cardOfficialStats,6);
 // Odd 5 play-in for 4-team bracket, no direct final.
 reset(5);await service.start(1);assert.equal(state.tournaments[0].stage_key,'playin');assert.equal(state.matches.length,1);
 const playin=state.matches[0];await service.claimMatch(1,playin.id);await service.saveSnapshot(playin.id,{score1:0,score2:1});await service.finishMatch(1,playin.id);
 assert.equal(state.tournaments[0].stage_key,'knockout');assert.equal(state.matches.length,3);
 console.log('✅ Torneio V2 serviço: inscrição/buy-in, início, semis/3º/final, pagamento único PC/fragmentos/Orb, retomar placar e play-in.');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{Module._load=original;});
