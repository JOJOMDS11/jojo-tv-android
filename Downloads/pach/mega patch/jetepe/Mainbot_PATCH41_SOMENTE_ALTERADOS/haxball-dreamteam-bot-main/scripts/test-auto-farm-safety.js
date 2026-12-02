'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const uid='123456789012345678';
const registry=new Map();
function mock(mod,object){const filename=require.resolve(path.join(root,mod));registry.set(filename,require.cache[filename]);require.cache[filename]={id:filename,filename,loaded:true,exports:object};}
let candidates=[],sold=[],inventory=[];
const fakeQuery=async(sql,args)=>{
 if(sql.includes('SELECT c.card_id'))return candidates;
 if(sql.includes('UPDATE dt_web_auto_sell_candidates'))return {affectedRows:args[2].length};
 throw Error('SQL inesperado: '+sql.slice(0,90));
};
mock('src/database/connection.js',{query:fakeQuery,pool:{}});
mock('src/utils/idleProgression.js',{ITEMS:{},KEYS:[]});
mock('src/utils/liveMatchGuard.js',{activeMode:async()=>null});
mock('src/web/autoTactics.js',{});
mock('src/web/inventoryBridge.js',{loadInventory:async()=>({cards:inventory})});
mock('src/utils/cardSale.js',{sellCards:async(_uid,ids,options)=>{sold.push({ids,options});return {ok:true};}});
const auto=require('../src/web/friendlyAuto');
const guard=require('../src/web/autoDropGuard');
const feed=require('../src/web/officialFeed');
const settings={autoSell:{enabled:true,protectCosmetics:true,rules:[{rarity:'Bagre',position:'',maxOvr:null,attribute:'',maxStat:null}]}};
const sellable=(id,rarity,hasCosmetic=false)=>({id,rarity,position:'PV',overall:70,stats:{},sellable:true,sellPrice:40,hasCosmetic});
test('aquisições fora de um job automático nunca viram candidatas',async()=>{
 const queries=[],q=async(sql,args)=>{queries.push({sql,args});return {affectedRows:1};};
 const row={id:99,player_name:'PK',position:'PV',rarity:'Bagre',overall_rating:60};
 await feed.recordCardReceipt(q,uid,row,'torre');
 assert.equal(queries.length,1);
 await guard.withAutoJob(uid,'12345678-1234-4123-8123-123456789000',async()=>feed.recordCardReceipt(q,uid,{...row,id:100},'tower_reward'));
 assert.equal(queries.length,3);
 assert.match(queries[2].sql,/INSERT INTO dt_web_auto_sell_candidates/);
 assert.equal(queries[2].args[0],100);
 await guard.withAutoJob('999999999999999999','12345678-1234-4123-8123-123456789000',async()=>feed.recordCardReceipt(q,uid,{...row,id:101},'tower_reward'));
 assert.equal(queries.length,4);
});
test('autovenda ignora cartas antigas mesmo quando correspondem ao filtro',async()=>{
 process.env.DT_WEB_V22_SELL_ENABLED='true';candidates=[{card_id:100},{card_id:102}];sold=[];
 inventory=[sellable(1,'Bagre'),sellable(100,'Bagre'),sellable(102,'Bagre',true),sellable(103,'Bagre')];
 await auto.__test.sellAutoDrops(uid,settings,new Date(0));
 assert.equal(sold.length,1);
 assert.deepEqual(sold[0].ids,[100]);
 assert.equal(sold[0].options.expectedTotal,40);
});
test('sem registro oficial de drop não vende nada',async()=>{
 candidates=[];sold=[];
 await auto.__test.sellAutoDrops(uid,settings,new Date(0));
 assert.equal(sold.length,0);
});

test('vagas esgotadas não impedem amistosos sem recompensa quando parada está desligada',()=>{
 assert.equal(auto.__test.canQueueFriendly({remaining:0},{stopNoQuota:false}),true);
 assert.equal(auto.__test.canQueueFriendly({remaining:0},{stopNoQuota:true}),false);
 assert.equal(auto.__test.canQueueFriendly({remaining:2},{stopNoQuota:true}),true);
});
test('reparo antes da Torre cobre todas as relíquias selecionadas e respeita teto oficial',async()=>{
 const calls=[];
 const tower={listBrokenEquippedRelics:async()=>[{code:'r1',name:'Rara 1',price:600},{code:'r2',name:'Lendária 2',price:950}],performRelicRepair:async(uid,codes)=>{calls.push([uid,codes]);return {cost:1550};}};
 const q=async()=>[{equipped_relics:['r1','r2'],match_active:false}];
 const settings={tower:true,autoRepair:{enabled:true,codes:['r1','r2'],maxPerRelicPc:1000}};
 const result=await auto.__test.repairConfiguredRelics(uid,settings,{query:q,tower});
 assert.equal(result.repaired,2);assert.equal(result.cost,1550);assert.deepEqual(calls[0],[uid,['r1','r2']]);
 await assert.rejects(auto.__test.repairConfiguredRelics(uid,{...settings,autoRepair:{...settings.autoRepair,maxPerRelicPc:800}},{query:q,tower}),/teto de PC/);
 assert.equal(calls.length,1,'não pode gastar fora do limite configurado');
 assert.deepEqual(await auto.__test.repairConfiguredRelics(uid,{tower:false,autoRepair:settings.autoRepair},{query:()=>{throw Error('não executar');}}),{repaired:0});
});
