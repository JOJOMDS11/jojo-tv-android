'use strict';
const assert=require('node:assert/strict');
const {buildRatings,formatRatings,recordOfficialInTransaction,statsForCards}=require('../src/utils/jojoscore');
const {runMatchCore}=require('../src/utils/matchSimulator');
function cards(seed){return {
 gk:{id:seed+1,player_name:'GK '+seed,overall_rating:93,pos:93,sai:93,def:93,drible:93},
 vl:{id:seed+2,player_name:'VL '+seed,overall_rating:93,def:93,pos:93,passe:93,drible:93,finalizacao:93},
 pv:{id:seed+3,player_name:'PV '+seed,overall_rating:93,pos:93,passe:93,drible:93,finalizacao:93}
};}
async function run(){
 const a=cards(10),b=cards(20);
 const events=[
  {team:'team1',type:'goal',scorerId:13,assisterId:12},
  {team:'team1',type:'goal',scorerId:13,assisterId:12},
  {team:'team2',type:'shot',scorerId:23},
  {team:'team1',type:'blocked',scorerId:13},
  {team:'team1',type:'miss',scorerId:13}
 ];
 const scores={team1:2,team2:0};
 const r=buildRatings(a,b,events,scores,{'12':{passes:2},'13':{dribbles:2}});
 assert.equal(r.entries.length,6);assert.equal(r.mvp.cardId,13);
 assert.equal(r.entries.find(e=>e.cardId===21).saves,0);
 assert.equal(r.entries.find(e=>e.cardId===11).saves,1);
 assert.equal(r.entries.find(e=>e.cardId===22).blocks,1);
 assert.equal(r.entries.find(e=>e.cardId===12).assists,2);
 assert(r.entries.every(e=>e.rating>=0&&e.rating<=10));
 assert(formatRatings(r).includes('MVP'));assert(!formatRatings(r).includes('NaN'));
 // CS raro: +1,0 completo independentemente da duração (180 ou 360s).
 const clean3=buildRatings(a,b,[],{team1:0,team2:1},{},{durationSeconds:180});
 const clean6=buildRatings(a,b,[],{team1:0,team2:1},{},{durationSeconds:360});
 const compare3=buildRatings(a,b,[],{team1:1,team2:1},{},{durationSeconds:180});
 const compare6=buildRatings(a,b,[],{team1:1,team2:1},{},{durationSeconds:360});
 const goalkeeper = result => result.entries.find(e=>e.cardId===21);
 assert.equal(goalkeeper(clean3).cleanSheet,true);
 assert.equal(goalkeeper(clean6).cleanSheet,true);
 assert(goalkeeper(clean3).rating-goalkeeper(compare3).rating >= 1 && goalkeeper(clean3).rating-goalkeeper(compare3).rating <= 1.3);
 assert(goalkeeper(clean6).rating-goalkeeper(compare6).rating >= 1 && goalkeeper(clean6).rating-goalkeeper(compare6).rating <= 1.3);
 assert.equal(goalkeeper(clean3).rating,7.0);
 // Não premiar CS quando o placar registra gol sofrido, mesmo se evento sumiu.
 assert.equal(goalkeeper(compare3).cleanSheet,false);
 // Mesmas ações, maior duração regulamentar => pontuação normalizada, sem favorecer 6 minutos.
 const pv3=buildRatings(a,b,events,scores,{'13':{dribbles:3}},{durationSeconds:180}).entries.find(e=>e.cardId===13);
 const pv6=buildRatings(a,b,events,scores,{'13':{dribbles:3}},{durationSeconds:360}).entries.find(e=>e.cardId===13);
 assert(pv3.rating>pv6.rating);

 const eventsCopy=JSON.stringify(events),actionsCopy=JSON.stringify({'12':{passes:2}});
 buildRatings(a,b,events,scores,{'12':{passes:2}});
 assert.equal(JSON.stringify(events),eventsCopy);assert.equal(JSON.stringify({'12':{passes:2}}),actionsCopy);
 const sim=runMatchCore(a,b,'Mesmo Nome','Mesmo Nome',{durationSeconds:60,allowDraw:true,rng:(()=>{let s=1234;return ()=>((s=(Math.imul(s,1664525)+1013904223)|0)>>>0)/4294967296;})()});
 assert.equal(typeof sim.jojoActions,'object');
 const calc=buildRatings(a,b,sim.events,sim.score,sim.jojoActions);
 assert.equal(calc.entries.length,6);
 assert(calc.mvp.rating<=10);
 // Vitória: mesmo se o goleiro derrotado tiver nota maior, MVP sai do vencedor.
 const defensiveEvents=[{team:'team1',type:'goal',scorerId:13},...Array.from({length:20},()=>({team:'team1',type:'shot',scorerId:13}))];
 const win=buildRatings(a,b,defensiveEvents,{team1:1,team2:0});
 const losingGk=win.entries.find(e=>e.cardId===21);
 assert(losingGk.rating>Math.max(...win.entries.filter(e=>e.side==='team1').map(e=>e.rating)),
   'Cenário deve dar nota maior a um jogador derrotado');
 assert.equal(win.mvp.side,'team1','MVP deve ser do vencedor mesmo com nota menor');
 assert.equal(win.entries.filter(e=>e.isMvp).length,1);
 const reverse=buildRatings(a,b,Array.from({length:20},()=>({team:'team2',type:'shot',scorerId:23})),{team1:0,team2:1});
 assert.equal(reverse.mvp.side,'team2','MVP deve ser do vencedor team2');
 // Empate de grupos/liga: maior nota dos seis, sem filtrar um vencedor inexistente.
 const draw=buildRatings(a,b,defensiveEvents,{team1:1,team2:1});
 assert.equal(draw.mvp.cardId,21,'Empate deve premiar o maior JOJOSCORE geral');
 assert.equal(draw.entries.filter(e=>e.isMvp).length,1);
 assert(formatRatings(draw).includes('MVP: GK 20'));
 // Mesmo tournament match repetido: não replica notas, stats ou vitórias.
 let recorded=false;const statements=[];
 const conn={query:async(sql,params)=>{
  statements.push({sql,params});
  if(sql.includes('INSERT INTO jojo_official_matches')){if(recorded)return [{affectedRows:0}];recorded=true;return [{affectedRows:1}];}
  return [{affectedRows:1}];
 }};
 const opt={matchKey:'torneio:999',kind:'torneio',cards1:a,cards2:b,events,score:scores,teamIds:{team1:111,team2:222},updateTournamentStats:true};
 const first=await recordOfficialInTransaction(conn,opt);
 assert(first.recorded);const count=statements.length;
 assert.equal(statements.filter(s=>s.sql.includes('UPDATE user_cards')).length,6);
 assert.equal(statements.filter(s=>s.sql.includes('UPDATE teams')).length,2);
 const inserts=statements.filter(s=>s.sql.includes('INSERT INTO jojo_card_ratings'));
 assert.equal(inserts.length,6,'Uma nota por carta');
 assert(inserts.every(s=>s.sql.includes('is_mvp')),'Persistência precisa incluir marcador de MVP');
 assert.equal(inserts.filter(s=>s.params.at(-1)===true).length,1,'Um MVP por partida oficial');
 assert.equal(inserts.find(s=>s.params.at(-1)===true).params[1],13);
 const second=await recordOfficialInTransaction(conn,opt);
 assert.equal(second.recorded,false);assert.equal(statements.length,count+1);
 const challenge=await recordOfficialInTransaction({query:async(sql)=>[{affectedRows:1}]},{...opt,matchKey:'desafio:123',kind:'desafio',updateTournamentStats:false});
 assert(challenge.recorded);
 // Com banco simulado, consulta de médias retorna a contagem de MVPs da mesma tabela oficial.
 const connectionPath=require.resolve('../src/database/connection');
 const cached=require.cache[connectionPath];
 try{
  require.cache[connectionPath]={id:connectionPath,filename:connectionPath,loaded:true,exports:{query:async(sql,params)=>{
   assert(sql.includes('FILTER (WHERE is_mvp)'),'Ranking deve consultar MVPs oficiais');
   assert.deepEqual(params,[13]);
   return [{card_id:13,games:2,average:'8.40',best:'9.4',mvps:1}];
  }}};
  const totals=await statsForCards([13]);
  assert.equal(totals[13].mvps,1);
 }finally{if(cached)require.cache[connectionPath]=cached;else delete require.cache[connectionPath];}
 const migration=require('node:fs').readFileSync(require('node:path').join(__dirname,'../supabase/migrations/20261103_jojoscore_mvp_v2.sql'),'utf8');
 assert(migration.includes('ADD COLUMN IF NOT EXISTS is_mvp'));
 assert(migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS'));
 console.log('✅ JOJOSCORE MVP V2: vencedor obrigatório, empate melhor geral, MVP único persistido, ranking e migração.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
