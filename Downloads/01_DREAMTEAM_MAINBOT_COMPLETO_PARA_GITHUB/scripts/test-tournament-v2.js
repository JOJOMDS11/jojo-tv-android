'use strict';
const assert=require('node:assert/strict');
const Schedule=require('../src/utils/tournamentScheduleV2');
const entries=n=>Array.from({length:n},(_,i)=>({team_id:i+1,overall:65+i}));
function verify(){
 let count=0;
 for(let n=2;n<=32;n++){
  const teams=entries(n);
  for(const dbl of [false,true]){
    const fixture=Schedule.leagueSchedule(teams,{double:dbl});
    const totals=new Map(teams.map(t=>[t.team_id,0]));
    const pairCount=new Map();
    fixture.forEach(m=>{
      assert.notEqual(m.team1_id,m.team2_id);
      totals.set(m.team1_id,totals.get(m.team1_id)+1);
      totals.set(m.team2_id,totals.get(m.team2_id)+1);
      const key=[m.team1_id,m.team2_id].sort((a,b)=>a-b).join('-');pairCount.set(key,(pairCount.get(key)||0)+1);
    });
    assert.equal(new Set(totals.values()).size,1,`Liga ${n} dupla ${dbl} desbalanceada`);
    assert.equal([...totals.values()][0],(n-1)*(dbl?2:1));
    for(const val of pairCount.values())assert.equal(val,dbl?2:1);
    if(n%2===0){const partial=Schedule.leagueSchedule(teams,{double:dbl,gamesPerTeam:1});assert.equal(partial.length,n/2);}
    if(n%2&&n>2)assert.throws(()=>Schedule.leagueSchedule(teams,{double:dbl,gamesPerTeam:1}),/igualmente/);
  }
  const group=Schedule.groupSchedule(teams,()=>0.33);
  const flat=group.groups.flat();assert.equal(flat.length,n);assert.equal(new Set(flat).size,n);
  assert(group.fixtures.every(x=>x.team1_id!==x.team2_id));
  const ko=Schedule.knockoutStart(teams,()=>.5);
  const fixtureTeams=ko.matches.flatMap(x=>[x.team1_id,x.team2_id]);
  assert.equal(new Set([...fixtureTeams,...ko.waiting]).size,n);
  if(n===3){assert.equal(ko.phase,'mini_league');assert.equal(ko.matches.length,3);}
  else {assert.equal(fixtureTeams.length+ko.waiting.length,n);if(n!==Math.pow(2,Math.ceil(Math.log2(n))))assert.equal(ko.phase,'playin');}
  if(n===5){assert.equal(ko.waiting.length,3);assert(fixtureTeams.includes(1));assert(fixtureTeams.includes(2));}
  count++;
 }
 // Round-robin advancement: groups always rank by pts, SG, goals, not alphabetically.
 const data=[{team1_id:1,team2_id:2,status:'finished',score1:3,score2:0},{team1_id:2,team2_id:3,status:'finished',score1:1,score2:1},{team1_id:1,team2_id:3,status:'finished',score1:2,score2:2}];
 assert.deepEqual(Schedule.standings([1,2,3],data).map(x=>x.team_id),[1,3,2]);
 const groups={A:[1,2,3],B:[4,5,6]};
 const fixtures=[...data.map(d=>({...d,phase:'groups',group_code:'A'})),{team1_id:4,team2_id:5,status:'finished',score1:3,score2:2,phase:'groups',group_code:'B'},{team1_id:4,team2_id:6,status:'finished',score1:2,score2:2,phase:'groups',group_code:'B'},{team1_id:5,team2_id:6,status:'finished',score1:1,score2:2,phase:'groups',group_code:'B'}];
 assert.deepEqual(Schedule.qualifiers(groups,fixtures),[1,6,4,3]);
 console.log(`✅ Torneios V2: ${count} quantidades, liga/returno, play-in, grupos e critérios; mata-mata por Gol de Ouro.`);
}
verify();
