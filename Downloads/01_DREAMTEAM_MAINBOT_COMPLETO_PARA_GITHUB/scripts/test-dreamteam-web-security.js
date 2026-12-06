'use strict';
// Executa sem dependências externas. Intercepta SOMENTE os imports do router
// para testar capacidades de ação, vínculo à identidade e replay.
const assert = require('node:assert/strict');
const Module = require('module');
const original = Module._load;
Module._load = function(request,parent,isMain){
  if(request==='express') return { Router: () => ({use(){},get(){},post(){}}) };
  if(request==='../database/connection') return { query:async()=>[] };
  if(request==='../utils/liveMatchGuard') return {blocksComponent:()=>false};
  if(request==='../database/models/team') return {getTeamByOwner:async()=>null};
  if(request==='../database/models/card') return {getCardById:async()=>null};
  if(request==='../database/models/player') return {getPlayerByDiscordId:async()=>null};
  return original.apply(this,arguments);
};
let tests;
try{tests=require('../src/web/webRoutes').__test;}finally{Module._load=original;}
const u='11111111111111111', v='22222222222222222';
const capability=tests.grant(u,`tower_event|${u}`,'merchant:pc');
assert.match(capability,/^[a-f0-9]{48}$/);
assert.equal(tests.consume(v,capability),null,'outro usuário não pode usar o token');
assert.equal(tests.consume(u,capability+'oops'),null,'token adulterado não pode ser aceito');
assert.equal(tests.consume(u,capability)?.value,'merchant:pc','o dono pode usar uma vez');
assert.equal(tests.consume(u,capability),null,'replay rejeitado');
const rendered=tests.normalizeView({content:'',embeds:[],components:[{type:'select',id:`tower_contract|${u}|5`,label:'Contratos',values:[{label:'Não comprar',value:'none'}]}]},u,'job-1');
const nested=rendered.components[0].options[0];
assert.equal(tests.consume(u,nested.token)?.value,'none');
assert.equal(tests.consume(u,nested.token),null);
console.log('✅ DreamTeam Web — capacidades: usuário, integridade, seleção e replay OK');
