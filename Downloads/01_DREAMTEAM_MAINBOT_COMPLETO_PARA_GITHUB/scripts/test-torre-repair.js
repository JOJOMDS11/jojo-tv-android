#!/usr/bin/env node
// Testa os preços, o menu e a transação de reparo sem depender do Discord/Supabase.
'use strict';
const assert = require('assert');
const Module = require('module');
const path = require('path');
const originalLoad = Module._load;
class Builder {
  constructor() { this.data = {}; this.options=[]; this.components=[]; }
  setName(v){this.data.name=v;return this;}
  setDescription(v){this.data.description=v;return this;}
  setTitle(v){this.data.title=v;return this;}
  setColor(v){this.data.color=v;return this;}
  setCustomId(v){this.data.customId=v;return this;}
  setPlaceholder(v){this.data.placeholder=v;return this;}
  setMinValues(v){this.data.minValues=v;return this;}
  setMaxValues(v){this.data.maxValues=v;return this;}
  setLabel(v){this.data.label=v;return this;}
  setStyle(v){this.data.style=v;return this;}
  setDisabled(v){this.data.disabled=v;return this;}
  addOptions(v){this.options.push(...v);return this;}
  addComponents(...v){this.components.push(...v);return this;}
  addSubcommand(fn){fn(new Builder());return this;}
  addStringOption(fn){fn(new Builder());return this;}
  addIntegerOption(fn){fn(new Builder());return this;}
  setMinValue(){return this;}
  setMaxValue(){return this;}
  setRequired(){return this;}
  addChoices(){return this;}
}
const fakeDiscord={SlashCommandBuilder:Builder,EmbedBuilder:Builder,ActionRowBuilder:Builder,StringSelectMenuBuilder:Builder,ButtonBuilder:Builder,ButtonStyle:{Success:3,Secondary:2}};
const fakePkgs={normal:{nome:'Normal'},purple:{nome:'Purple'},superpurple:{nome:'Super Purple'},purplesupremo:{nome:'Purple Supremo'}};
const state={
  equipped:['kit_medico','aposta_ascendente','fenix','trono_ascendente'],
  damaged:new Set(['kit_medico','aposta_ascendente','fenix','trono_ascendente']),
  relicState:{},
  coins:1500,
  matchActive:false,
  committed:0,rolledBack:0,charges:[],tx:[],
};
const conn={
  async beginTransaction(){state.tx.push('begin');},
  async commit(){state.committed++;state.tx.push('commit');},
  async rollback(){state.rolledBack++;state.tx.push('rollback');},
  release(){},
  async query(sql,args){
    if(sql.includes('SELECT equipped_relics'))return [[{equipped_relics:state.equipped, relic_state:state.relicState,match_active:state.matchActive}]];
    if(sql.includes('SELECT relic_code') && sql.includes('FOR UPDATE'))return [args.slice(1).filter(c=>state.damaged.has(c)).map(c=>({relic_code:c}))];
    if(sql.includes('SELECT purple_coins'))return [[{purple_coins:state.coins,username:'Tester'}]];
    if(sql.startsWith('UPDATE players SET purple_coins')){state.coins=args[0];state.charges.push(args[0]);return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE tower_relic_inventory')){args.slice(1).forEach(c=>state.damaged.delete(c));return [{affectedRows:args.length-1}];}
    if(sql.startsWith('UPDATE tower_progress SET relic_state')){state.relicState=JSON.parse(args[0]);return [{affectedRows:1}];}
    if(sql.includes('INSERT INTO player_transactions'))return [[{id:101}]];
    throw new Error(`Unexpected SQL ${sql}`);
  }
};
Module._load=function(request,parent,isMain){
  if(request==='discord.js')return fakeDiscord;
  if(request==='../database/connection')return {query:async (sql,args)=>{
    if(sql.includes('SELECT relic_code FROM tower_relic_inventory'))return args.slice(1).filter(c=>state.damaged.has(c)).map(c=>({relic_code:c}));
    throw new Error('Unexpected global SQL');
  },pool:{getConnection:async()=>conn}};
  if(request==='../database/models/team')return {getTeamByOwner:async()=>null};
  if(request==='../database/models/card')return {getCardById:async()=>null};
  if(request==='../database/models/playerTemplate')return {getAllTemplates:async()=>[]};
  if(request==='../utils/matchSimulator')return {simulateMatchRealtime:async()=>({}),calculateTeamOverall:()=>50};
  if(request==='../utils/cardGenerator')return {generateCard:async()=>null,generateUpgradeCard:async()=>null};
  if(request==='../utils/amistosoCommentary')return {createCommentator:()=>({}),buildLiveParts:()=>[],getAmistosoStepMs:()=>100,progressBar:()=>''};
  if(request==='./treinador')return {TREINADORES:{}};
  if(request==='./comprarpacote')return {PACOTES:fakePkgs};
  if(request==='./amistoso')return {__test:{}};
  if(request==='../utils/primeEspecial')return {rolarEAplicar:async()=>{}};
  return originalLoad.call(this,request,parent,isMain);
};
const towerPath=path.join(__dirname,'..','src','commands','torre.js');
const t=require(towerPath).__test;
Module._load=originalLoad;
(async()=>{
  assert.equal(t.getRelicRepairCost('kit_medico'),80);
  assert.equal(t.getRelicRepairCost('aposta_ascendente'),180);
  assert.equal(t.getRelicRepairCost('fenix'),520);
  assert.equal(t.getRelicRepairCost('trono_ascendente'),800);
  const broken=await t.listBrokenEquippedRelics('123',{equipped_relics:state.equipped});
  assert.equal(broken.length,4);
  assert.deepStrictEqual(broken.map(x=>x.price),[80,180,520,800]);
  const payload=t.renderRelicRepairMenu('123','t0',broken,1500);
  assert.equal(payload.components[0].components[0].options.length,4);
  assert.ok(payload.embeds[0].data.description.includes('520 PC'));
  assert.equal(payload.components[0].components[0].data.maxValues,4);
  const pay=await t.performRelicRepair('123',['kit_medico','fenix']);
  assert.deepStrictEqual([pay.count,pay.cost,pay.balance],[2,600,900]);
  assert.equal(state.committed,1);
  assert.equal(state.coins,900);
  assert.ok(!state.damaged.has('kit_medico') && !state.damaged.has('fenix'));
  assert.ok(state.relicState.relicDurability.kit_medico.limit>=7 && state.relicState.relicDurability.kit_medico.limit<=14);
  await assert.rejects(()=>t.performRelicRepair('123',['kit_medico']),/já foi reparada/);
  assert.equal(state.coins,900);
  assert.equal(state.rolledBack,1);
  await assert.rejects(()=>t.performRelicRepair('123',['trono_ascendente','aposta_ascendente']),/Saldo insuficiente/);
  assert.equal(state.coins,900);
  assert.equal(state.committed,1);
  await assert.rejects(()=>t.performRelicRepair('123',['aposta_ascendente'],31),/O andar mudou/);
  assert.equal(state.coins,900);
  state.matchActive=true;
  await assert.rejects(()=>t.performRelicRepair('123',['aposta_ascendente']),/durante uma partida/);
  state.matchActive=false;
  assert.equal(state.coins,900);
  console.log('TOWER_REPAIR_TESTS_OK — preços, opções, confirmação, transação, reparo duplicado, saldo e partida ativa');
})().catch(e=>{console.error('TOWER_REPAIR_TEST_FAILED',e);process.exitCode=1;});
