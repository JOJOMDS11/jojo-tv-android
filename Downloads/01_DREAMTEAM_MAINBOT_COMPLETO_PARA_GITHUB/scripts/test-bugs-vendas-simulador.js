'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const originalLoad = Module._load;
const patrocinio = require('../src/utils/patrocinioV2');
const simulator = require('../src/utils/matchSimulator');
const mapping = require('../src/utils/matchSideMapping');
const { getCardSellPrice, RANGES } = require('../src/utils/cardPricing');

function rng(seed) {
 let n = seed >>> 0;
 return () => { n ^= n << 13; n ^= n >>> 17; n ^= n << 5; return (n >>> 0) / 4294967296; };
}
function team(prefix) {
 const out = {};
 for (const role of ['gk','vl','pv']) {
   const stats = { posicionamento:90,saidaDeBola:90,defesa:90,drible:90,passe:90,finalizacao:90 };
   out[role] = { id:`${prefix}_${role}`,player_name:`${prefix} ${role}`,role,position:role.toUpperCase(),overall_rating:90,
     ...stats, pos:90,sai:90,def:90,stats:{...stats},baseStats:{...stats} };
 }
 return out;
}

async function testMain() {
 // Sem NaN nem risco de saldo inválido, mesmo se vier OVR inesperado do banco.
 for (const ovr of ['not a number', NaN, Infinity, undefined]) {
   if (ovr === undefined) continue; // NULL usa o piso e é comportamento válido
   const price = getCardSellPrice({rarity:'Prime',overall_rating:ovr,position:'GK',stats:{}});
   assert.equal(price,RANGES.Prime[0]);
 }
 // Patrocínio e bônus precisam sobreviver a ambos os tipos de cópia comuns.
 const a = team('A'), b = team('B');
 patrocinio.applySponsorToCards(a,'monstro');
 assert.deepEqual(Object.keys(a),['gk','vl','pv'],'Metadados não podem virar falsas cartas');
 const clones = [{...a}, structuredClone(a), JSON.parse(JSON.stringify(a))];
 const options = seed => ({rng:rng(seed),tempo:1,durationSeconds:120});
 const reference = simulator.runMatchCore(a,b,'A','B',options(12));
 for (const copy of clones) {
   assert.deepEqual(Object.keys(copy),['gk','vl','pv']);
   assert.equal(copy.gk.matchSponsorCode,'monstro');
   assert.deepEqual(copy.gk.matchTeamBonus,{attack:1.5,defense:1});
   const game = simulator.runMatchCore(copy,b,'A','B',options(12));
   assert.deepEqual(game.score,reference.score,'Cópia alterou placar por perder patrocínio');
   assert.deepEqual(game.sponsorMetrics,reference.sponsorMetrics,'Cópia alterou ativações do patrocinador');
   assert.deepEqual(game.events,reference.events,'Cópia alterou sequência de lances');
 }
 // Espelhamento patrocinador × mesmo patrocinador continua permitido.
 const idx = patrocinio.SPONSORS.findIndex(s => s.code === 'monstro');
 assert.equal(patrocinio.chooseRandomAiSponsor('monstro',()=>idx/patrocinio.SPONSORS.length+.0001).code,'monstro');
 // Não permitir milhões de voltas caso duração venha por opção externa.
 assert.equal(simulator.runMatchCore(team('C'),team('D'),'A','B',{rng:rng(13),durationSeconds:1e10}).regulationEnd,1800);
 assert.equal(simulator.runMatchCore(team('C'),team('D'),'A','B',{rng:rng(13),durationSeconds:Infinity}).regulationEnd,360);
 // Time homônimo: lados isolados e associação preservada na inversão do /desafiar.
 const same = await simulator.simulateMatchRealtime(team('HOME'),team('AWAY'),'Clube','Clube',null,
   {rng:rng(143),getStepMs:()=>0,initialDelay:-1,durationSeconds:90,tempo:1});
 assert.equal(Object.keys(same.statsByTeam).length,2,'Nomes iguais não podem sobrescrever estatísticas');
 assert.ok(same.statsBySide.team1 && same.statsBySide.team2);
 const sum = (obj,field) => Object.values(obj).reduce((n,c)=>n+(c[field]||0),0);
 // Gol contra é registrado no lado do jogador que marcou contra o próprio time.
 assert.equal(sum(same.statsBySide.team1,'goals')+sum(same.statsBySide.team2,'ownGoals'),same.score.team1);
 assert.equal(sum(same.statsBySide.team2,'goals')+sum(same.statsBySide.team1,'ownGoals'),same.score.team2);
 const swapped = mapping.mapMatchSimulationResult(same,true);
 assert.equal(swapped.statsBySide.team1,same.statsBySide.team2);
 assert.equal(swapped.statsBySide.team2,same.statsBySide.team1);
 // Zina: o +4 p.p. afeta a criação ofensiva de VL/PV, além do especial.
 // Com mesma semente, comparamos 800 jogos com e sem os 4 p.p. para evitar RNG de um jogo só.
 const zina = patrocinio.getSponsor('zina');
 const original = zina.fixed.dribbleSuccess;
 let createsWithout=0, createsWith=0;
 try {
   for(let i=1;i<=800;i++) {
     zina.fixed.dribbleSuccess=0;
     let x=simulator.runMatchCore(team('Z'),team('R'),'A','B',{rng:rng(i*97),durationSeconds:120,team1Sponsor:'zina'});
     createsWithout+=x.events.filter(e=>e.team==='team1' && ['goal','miss','shot'].includes(e.type)).length;
     zina.fixed.dribbleSuccess=original;
     x=simulator.runMatchCore(team('Z'),team('R'),'A','B',{rng:rng(i*97),durationSeconds:120,team1Sponsor:'zina'});
     createsWith+=x.events.filter(e=>e.team==='team1' && ['goal','miss','shot'].includes(e.type)).length;
   }
 } finally { zina.fixed.dribbleSuccess=original; }
 assert.ok(createsWith > createsWithout,`Zina dribbleSuccess não aumentou finalizações (${createsWith} <= ${createsWithout})`);
 console.log(`MOTOR_BUGFIX_OK: cópias preservam patrocínio, espelhamento, nomes homônimos, duração limitada e Zina ${createsWithout} -> ${createsWith} finalizações.`);
 await testPersistentTeamsSameName();
 await testVenderFailedReply();
}

async function testPersistentTeamsSameName() {
 const writes=[];
 const teams = new Map([[111,{id:111}],[222,{id:222}]]);
 Module._load = function(request,parent,isMain) {
   if(parent?.filename?.endsWith('/src/utils/matchSimulator.js') && request === '../database/models/team')
      return {getTeamById:async id=>teams.get(id),getTeamByName:async()=>{throw Error('Busca por nome ambíguo')} };
   if(parent?.filename?.endsWith('/src/utils/matchSimulator.js') && request === '../database/connection')
      return {query:async(sql,params)=>{
        if(sql.startsWith('SHOW COLUMNS'))return [{Field:'matches_played'},{Field:'wins'},{Field:'assists'}];
        writes.push({sql,params});return {affectedRows:1};
      }};
   return originalLoad.apply(this,arguments);
 };
 try {
   await simulator.updatePersistentTeamStats('Nome igual',{'a':{goals:2,assists:1}},{win:true},111);
   await simulator.updatePersistentTeamStats('Nome igual',{'b':{goals:0,assists:0}},{win:false},222);
 } finally { Module._load=originalLoad; }
 assert.deepEqual(writes.map(w=>w.params.at(-1)),[111,222]);
 console.log('PERSISTENT_STATS_OK: nomes iguais atualizam IDs diferentes no banco.');
}

async function testVenderFailedReply() {
 // Simula a confirmação no Discord com venda rejeitada pelo banco.
 class Builder {
   setName(){return this;} setDescription(){return this;} addIntegerOption(cb){cb(new Builder());return this;}
   setRequired(){return this;} setTitle(){return this;} addFields(){return this;}
   setColor(){return this;} setTimestamp(){return this;} setFooter(){return this;}
   setCustomId(){return this;} setLabel(){return this;} setStyle(){return this;}
   addComponents(){return this;}
 }
 const card = {id:38,player_name:'Jojo',overall_rating:90,position:'VL',rarity:'Prime',stats:{defesa:90,drible:90,passe:90,finalizacao:90}};
 const stubs = new Map([
   ['discord.js',{SlashCommandBuilder:Builder,EmbedBuilder:Builder,ActionRowBuilder:Builder,ButtonBuilder:Builder,AttachmentBuilder:Builder,ButtonStyle:{Success:3,Danger:4}}],
   ['../database/models/card',{getCardById:async()=>card}],
   ['../utils/cardSale',{sellCards:async()=>({ok:false,message:'A carta está em leilão.'})}],
   ['../database/models/player',{getPlayerByDiscordId:async()=>({purple_coins:100}),createPlayer:async()=>{}}],
   ['../utils/simpleImageGenerator',{generateSimpleCardImage:async()=>null}],
   ['../utils/avatarConverter',{convertAvatarCode:x=>x}],
   ['../utils/logger',{debug:()=>{},error:()=>{},transaction:()=>{}}]
 ]);
 Module._load = function(request,parent,isMain) {
   if (parent?.filename?.endsWith('/src/commands/vender.js') && stubs.has(request)) return stubs.get(request);
   return originalLoad.apply(this,arguments);
 };
 let command;
 try {
   const path = require.resolve('../src/commands/vender');
   delete require.cache[path];
   command = require(path);
 } finally { Module._load = originalLoad; }
 const listeners={};const replies=[];const originalReplies=[];
 const interaction = {
   options:{getInteger:()=>38},user:{id:'123',username:'U',tag:'U'},
   channel:{createMessageComponentCollector:()=>({on:(name,cb)=>{listeners[name]=cb;}})},
   reply:async p=>originalReplies.push(p),editReply:async()=>{},
   replied:false,deferred:false
 };
 await command.execute(interaction);
 assert.equal(originalReplies.length,1,'Confirmação inicial não apareceu');
 assert.equal(typeof listeners.collect,'function');
 const button = {customId:'confirm_sell_38',user:{id:'123'},createdTimestamp:Date.now(),replied:false,deferred:false,
    reply:async p=>{replies.push(p);},followUp:async()=>{throw Error('followUp sem resposta');}};
 await listeners.collect(button);
 assert.equal(replies.length,1,'Erro da venda deveria responder diretamente ao botão');
 assert.match(replies[0].content,/leilão/);
 console.log('VENDER_BUGFIX_OK: venda recusada responde via i.reply, sem followUp indevido.');
}

testMain().catch(e=>{console.error(e);process.exitCode=1;});
