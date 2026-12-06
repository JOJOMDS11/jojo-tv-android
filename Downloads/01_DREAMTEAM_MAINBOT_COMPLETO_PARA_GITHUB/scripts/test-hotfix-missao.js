#!/usr/bin/env node
'use strict';
// Controle de conclusão, DM, resgate único e troca de missão em transação simulada.
const assert=require('node:assert/strict');
const Module=require('node:module');
const orig=Module._load;
let mission={discord_id:'u1',missao_key:'obter_normal',progresso:1,recompensa_resgatada:false,created_at:new Date(Date.now()-100000)};
let coins=100,coinsEarned=0,dmCount=0,commitCount=0,rollbackCount=0,rewardLogs=0;
const mockDb={
 query:async(sql,params)=>{
  if(sql.startsWith('UPDATE missao_player SET progresso=LEAST')){
   if(mission && mission.missao_key===params[3] && mission.progresso<params[4]){
    mission.progresso=Math.min(params[0],mission.progresso+params[1]);return {rows:[{progresso:mission.progresso}],affectedRows:1};
   }
   return {rows:[],affectedRows:0};
  }
  throw Error('Consulta de progresso inesperada: '+sql);
 },
 pool:{getConnection:async()=>({
  beginTransaction:async()=>{},commit:async()=>{commitCount++},rollback:async()=>{rollbackCount++},release:()=>{},
  query:async(sql,params=[])=>{
   if(sql.startsWith('SELECT * FROM missao_player'))return [[mission?{...mission}:null].filter(Boolean)];
   if(sql.startsWith('SELECT purple_coins'))return [[{purple_coins:coins,username:'Testador'}]];
   if(sql.startsWith('UPDATE players SET purple_coins')){coins+=params[0];coinsEarned+=params[1];return [{affectedRows:1}]}
   if(sql.startsWith('INSERT INTO player_transactions')){rewardLogs++;return [{insertId:rewardLogs,affectedRows:1}]}
   if(sql.startsWith('DELETE FROM missao_player')){mission=null;return [{affectedRows:1}]}
   if(sql.startsWith('INSERT INTO missao_player')){mission={discord_id:params[0],missao_key:params[1],progresso:0,recompensa_resgatada:false,created_at:new Date(Date.now()+5000)};return [{affectedRows:1}]}
   throw Error('Consulta de transação inesperada: '+sql);
  }
 })}
};
let model;
Module._load=function(req,parent,isMain){
 if(req==='../connection'&&parent?.filename?.endsWith('/src/database/models/mission.js'))return mockDb;
 if(req==='discord.js'&&parent?.filename?.endsWith('/src/database/models/mission.js'))return {ActionRowBuilder:class{addComponents(){return this}},ButtonBuilder:class{setCustomId(){return this}setLabel(){return this}setStyle(){return this}setEmoji(){return this}},ButtonStyle:{Success:3}};
 return orig.apply(this,arguments);
};
model=require('../src/database/models/mission');
global.__dreamteamClient={users:{fetch:async()=>({send:async()=>{dmCount++}})}};
const definitions=[{key:'obter_normal',base:'obter',tier:'normal',goal:2,rewardAmount:600,name:'Obter cartas',emoji:'🎯'},{key:'ganhar_normal',base:'ganhar',tier:'normal',goal:3,rewardAmount:300,name:'Ganhar',emoji:'🏆'}];
(async()=>{
 // A conclusão informa por DM uma só vez, sem resgatar automaticamente.
 await model.incrementPlayerMission('u1','obter_normal',1,2);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(mission.progresso,2);
 assert.equal(dmCount,1);
 assert.equal(coins,100);
 await model.incrementPlayerMission('u1','obter_normal',1,2);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(dmCount,1);
 const stamp=Date.now();
 const result=await model.claimAndAdvanceMission('u1','obter_normal',stamp,definitions);
 assert.equal(result.reward,600);
 assert.equal(coins,700);assert.equal(coinsEarned,600);assert.equal(rewardLogs,1);assert.equal(commitCount,1);
 assert.ok(mission && mission.progresso===0);
 await assert.rejects(()=>model.claimAndAdvanceMission('u1','obter_normal',stamp,definitions),/missão antiga|não está mais ativa/i);
 assert.equal(coins,700);assert.equal(rewardLogs,1);
 Module._load=orig;
 console.log('HOTFIX_MISSION_TEST_OK: DM única após conclusão, botão resgata +600 PC e ativa outra missão uma vez, botão velho não duplica recompensa.');
})().catch(e=>{console.error('HOTFIX_MISSION_TESTS_FAILED',e);process.exit(1)});
