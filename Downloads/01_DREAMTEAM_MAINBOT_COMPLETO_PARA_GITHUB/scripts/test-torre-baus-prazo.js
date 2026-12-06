#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const original = Module._load;
class Builder { setName(){return this;} setDescription(){return this;} addSubcommand(fn){fn(this);return this;} addIntegerOption(fn){fn(this);return this;} addStringOption(fn){fn(this);return this;} setRequired(){return this;} addChoices(){return this;} setMinValue(){return this;} setMaxValue(){return this;} }
const packages = {normal:{nome:'Normal',probabilidades:{medio:1}},super:{nome:'Super',preco:1000,probabilidades:{medio:1},extra:[]}};
Module._load = function(req, parent, isMain) {
 if(req==='discord.js')return { SlashCommandBuilder:Builder, EmbedBuilder:Builder };
 if(req==='../database/connection')return { query: async()=>[], pool:{getConnection:async()=>({})} };
 if(req==='../database/models/team')return { getTeamByOwner:async()=>null };
 if(req==='../database/models/card')return { getCardById:async()=>null };
 if(req==='../database/models/playerTemplate')return { getAllTemplates:async()=>[] };
 if(req==='../utils/matchSimulator')return { simulateMatchRealtime:async()=>({}),calculateTeamOverall:()=>80 };
 if(req==='../utils/cardGenerator')return { generateCard:async()=>null,generateUpgradeCard:async()=>null };
 if(req==='../utils/amistosoCommentary')return { createCommentator:()=>({}),buildLiveParts:()=>({}),getAmistosoStepMs:()=>100,progressBar:()=>'' };
 if(req==='./treinador')return { TREINADORES:{} };
 if(req==='./comprarpacote')return { PACOTES:packages };
 if(req==='./amistoso')return {__test:{}};
 if(req==='../utils/primeEspecial')return { rolarEAplicar:async()=>{} };
 return original.call(this,req,parent,isMain);
};
const tower = require(path.join(__dirname,'../src/commands/torre.js')).__test;
Module._load = original;
const started = '2026-11-02T15:00:00.000Z';
const chest = {type:'tesouro_escolhido',floor:5,createdAt:started,options:['alfa','beta','gama']};
assert(tower.isTimedTowerChest(chest));
assert.equal(tower.getChestExpiration(chest), Date.parse(started)+300000);
assert.equal(tower.isChestExpired(chest,Date.parse(started)+299999),false);
assert.equal(tower.isChestExpired(chest,Date.parse(started)+300000),true);
assert.equal(tower.chooseAutomaticChestOption(chest,()=>0.5),'choose_relic:beta');
assert.equal(tower.chooseAutomaticChestOption({type:'tesouro_surpresa'}),'relic');
assert.equal(tower.isTimedTowerChest({type:'medico'}),false);
assert.equal(tower.isChestExpired({type:'tesouro_escolhido',createdAt:'',options:[]}),false);
console.log('TORRE_BAUS_PRAZO_OK (2 min menção / 5 min escolha automática)');
