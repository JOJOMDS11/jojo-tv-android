'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const originalLoad = Module._load;
// O guard é testado sem Discord nem PostgreSQL reais: as consultas recebem fixtures.
Module._load = function(request, parent, isMain) {
  if (request === '../database/connection' && parent?.filename?.endsWith('liveMatchGuard.js')) return { query: async () => [] };
  return originalLoad.apply(this, arguments);
};
const guard = require('../src/utils/liveMatchGuard');
Module._load = originalLoad;
let database = { tower: new Set(), friendly: new Set(), tournament: new Map() };
let calls = [];
guard.__test.setQuery(async (sql, values = []) => {
  calls.push(sql);
  if (sql.includes('to_regclass')) return [{tower:'tower_progress',friendly:'amistoso_match_history',tournament_matches:'dt_tournament_matches',tournament_entries:'dt_tournament_entries'}];
  if (sql.includes('tower_progress')) return database.tower.has(values[0]) ? [{exists: 1}] : [];
  if (sql.includes('amistoso_match_history')) return database.friendly.has(values[0]) ? [{exists: 1}] : [];
  if (sql.includes('dt_tournament_matches')) {
    const match = database.tournament.get(values[0]);
    return (match && (!sql.includes('m.id <> ?') || match !== values[1])) ? [{exists:1}] : [];
  }
  throw Error('SQL inesperado: '+sql);
});
async function replyFor(id) {
  const messages=[];
  return { user:{id}, messages, replied:false, deferred:false,
    async reply(payload) {messages.push(payload); this.replied=true;},
    async followUp(payload) {messages.push(payload);} };
}
async function main() {
  assert.equal(await guard.activeMode('1'), null, 'Nenhum modo deve bloquear fora de jogo');
  for (const [source, mode] of [['tower','Torre'],['friendly','Amistoso']]) {
    database[source].add('1');
    assert.equal(await guard.activeMode('1'), mode, `Modo persistido ${mode}`);
    const coexist = await guard.acquirePlayers(['1'],'Desafio');
    assert(coexist, 'Desafio pode coexistir com Torre/Amistoso'); coexist.release();
    database[source].delete('1');
  }
  database.tournament.set('2', 98);
  assert.equal(await guard.activeMode('2'), 'Torneio', 'Torneio em narração/retomada bloqueia');
  // Na retomada do próprio jogo, a partida de id 98 não bloqueia o botão.
  const resumed = await guard.acquirePlayers(['2'],'Torneio',{ignoreTournamentMatchId:98});
  assert(resumed, 'Pode retomar o próprio match');
  assert.equal((await replyFor('2')).replied, false);
  assert.equal(await guard.acquirePlayers(['2'],'Desafio'), null, 'Lock local protege confronto em andamento');
  resumed.release();
  database.tournament.delete('2');
  const duel = await guard.acquirePlayers(['3','4'],'Desafio');
  assert(duel, 'Ambos participantes reservados');
  assert.equal(await guard.activeMode('3'),'Desafio');
  assert.equal(await guard.activeMode('4'),'Desafio');
  const friendlyLease=await guard.acquirePlayers(['4','5'],'Amistoso');
  assert(friendlyLease,'Amistoso pode coexistir com Desafio');
  assert.equal(await guard.acquirePlayers(['4'],'Amistoso'),null,'Não pode iniciar 2 amistosos');
  const towerLease=await guard.acquirePlayers(['4'],'Torre');
  assert(towerLease,'Torre pode coexistir'); towerLease.release();
  friendlyLease.release();
  assert.equal(await guard.activeMode('5'),null,'Finalização do amistoso libera o segundo jogador');
  assert.equal(await guard.acquirePlayers(['3','4'],'Desafio'),null,'Clique duplicado bloqueado');
  const otherOnly=await replyFor('4');
  assert.equal(await guard.denyIfPlaying(otherOnly,{onlyModes:['Torre','Torneio']}),false,
    'Escolhas pré-luta da Torre seguem livres quando só Desafio está ativo');
  const i=await replyFor('4');
  assert.equal(await guard.denyIfPlaying(i),true,'Comandos mutáveis são negados');
  assert(i.messages[0].ephemeral && i.messages[0].content.includes('Desafio'));
  duel.release();
  assert.equal(await guard.activeMode('3'),null,'Final da partida libera ambos');
  assert.equal(await guard.activeMode('4'),null,'Final da partida libera ambos');
  for (const command of ['vender','multisell','escalar','trocarjogadores','rolarstats','trocarposicao','orb','estilo','treinador','patrocinio','equiparhabilidade','equiparborda','equiparfundo','leilao']) {
    assert.equal(guard.blocksCommand(command,null),true, `Comando mutável ${command} deve bloquear`);
  }
  for (const command of ['meutime','minhascartas','mostrarcarta','jojoscore','leiloes']) {
    assert.equal(guard.blocksCommand(command,null),false, `Consulta ${command} deve permanecer acessível`);
  }
  assert.equal(guard.blocksCommand('torre','status'),false);
  assert.equal(guard.blocksCommand('torre','entrar'),false);
  assert.equal(guard.blocksCommand('torre','reativar'),true);
  assert.equal(guard.blocksCommand('amistoso'),false);
  assert.equal(guard.blocksCommand('desafiar'),false);
  assert.equal(guard.blocksCommand('estilos','lista'),false);
  for (const id of ['orb_confirm|1','reroll_confirm|2','trocapos_99','upgrade_1','tower_relics|1','tower_contract|1']) assert(guard.blocksComponent(id),id);
  for (const id of ['cards_1','mc_next','reroll_cancel|2','orb_cancel|2']) assert(!guard.blocksComponent(id),id);
  // Falha na consulta bloqueia de maneira conservadora, em vez de permitir a mutação.
  guard.__test.setQuery(async ()=>{throw Error('Banco indisponível');});
  const failure = await replyFor('6');
  assert.equal(await guard.denyIfPlaying(failure),true);
  assert.match(failure.messages[0].content,/Não consegui verificar/);
  guard.__test.resetQuery();
  console.log('✅ Proteção de partida: 4 modos, desafio com 2 pessoas, retomada, comandos, botões e falha de banco.');
}
main().catch(err=>{console.error(err);process.exitCode=1});
