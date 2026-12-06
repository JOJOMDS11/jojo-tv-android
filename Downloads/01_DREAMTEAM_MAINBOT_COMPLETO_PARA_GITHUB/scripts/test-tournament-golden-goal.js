'use strict';
// Regressão do mesmo motor usado por /desafiar: grupos/liga aceitam empate,
// eliminatórias são decididas por gol de ouro. Sem pênaltis.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runMatchCore} = require('../src/utils/matchSimulator');

function team(id, ovr = 93) {
  return {
    gk: {id:id*10+1, player_name:`Goleiro ${id}`, overall_rating:ovr, pos:ovr, sai:ovr, def:ovr, drible:ovr},
    vl: {id:id*10+2, player_name:`Defensor ${id}`, overall_rating:ovr, def:ovr, drible:ovr, passe:ovr, finalizacao:ovr},
    pv: {id:id*10+3, player_name:`Atacante ${id}`, overall_rating:ovr, pos:ovr, drible:ovr, passe:ovr, finalizacao:ovr}
  };
}
function rng(seed) {
  let state = seed | 0;
  return () => ((state = (Math.imul(1664525,state) + 1013904223)|0) >>> 0) / 4294967296;
}
function verify() {
  const a = team(1), b = team(2);
  let draws = 0, goldenGoals = 0;
  for (let seed=30; seed<130; seed++) {
    const common = {durationSeconds:60};
    const group = runMatchCore(a,b,'Jojos','Drank',{...common,allowDraw:true,rng:rng(seed)});
    assert.equal(group.regulationEnd,60);
    assert(group.events.every(ev => Number(ev.time)<=60),'Grupos/liga não podem passar do tempo normal');
    if (group.score.team1===group.score.team2) draws++;

    const ko = runMatchCore(a,b,'Jojos','Drank',{...common,rng:rng(seed)});
    assert.notEqual(ko.score.team1,ko.score.team2,'Mata-mata não pode terminar empatado');
    assert.equal(ko.scoreAfter.at(-1)?.team1??0,ko.score.team1);
    assert.equal(ko.scoreAfter.at(-1)?.team2??0,ko.score.team2);
    assert(ko.events.every(ev => ev.type!=='penalty'),'Nunca produzir pênaltis');
    if (group.score.team1===group.score.team2) {
      const decidingGoals = ko.events.filter(ev => Number(ev.time)>60 && ['goal','own_goal'].includes(ev.type));
      assert.equal(decidingGoals.length,1,'Gol de ouro encerra a partida no primeiro gol');
      assert(ko.events.at(-1).time>=60);
      goldenGoals++;
    }
  }
  assert(draws>=10,'Fase de grupos tem que poder empatar em amostra controlada');
  assert(goldenGoals>=10,'Mata-mata deve produzir gols de ouro em amostra controlada');
  const discord=fs.readFileSync(path.join(__dirname,'../src/utils/tournamentDiscordV2.js'),'utf8');
  assert(discord.includes('allowDraw'),'Torneios precisam configurar a permissão de empate');
  assert(!discord.includes('simulatePenalties')&&!discord.includes('snap.penalties'),'Proibido chamar disputa de pênaltis no torneio');
  console.log(`✅ Gol de Ouro: 100 partidas de grupo e 100 mata-mata; ${draws} empates normais e ${goldenGoals} gols de ouro. Sem pênaltis.`);
}
verify();
