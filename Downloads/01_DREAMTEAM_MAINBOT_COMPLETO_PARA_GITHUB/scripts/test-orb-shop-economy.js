#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const Module=require('node:module');
const root=path.join(__dirname,'..');
const torre=fs.readFileSync(path.join(root,'src/commands/torre.js'),'utf8');
const orbsSource=fs.readFileSync(path.join(root,'src/utils/orbs.js'),'utf8');
const imageSource=fs.readFileSync(path.join(root,'src/utils/simpleImageGenerator.js'),'utf8');
const botSource=fs.readFileSync(path.join(root,'src/bot.js'),'utf8');
const codeStart=torre.indexOf('function orbShopPayload(');
const codeEnd=torre.indexOf('async function handleResetRequest(',codeStart);
assert.ok(codeStart>=0 && codeEnd>codeStart);
class Builder{
 constructor(){this.data={fields:[]};this.options=[];this.components=[]}
 setTitle(x){this.data.title=x;return this}
 setColor(x){this.data.color=x;return this}
 setDescription(x){this.data.description=x;return this}
 setCustomId(x){this.data.customId=x;return this}
 setPlaceholder(x){this.data.placeholder=x;return this}
 setLabel(x){this.data.label=x;return this}
 setStyle(x){this.data.style=x;return this}
 setEmoji(x){this.data.emoji=x;return this}
 addFields(xs){this.data.fields.push(...xs);return this}
 addOptions(xs){this.options.push(...xs);return this}
 addComponents(...xs){this.components.push(...xs);return this}
}
let fragments=200;
const purchased=[];
const purchaseTokens=new Set();
const events=[];
const orbs={
 refino:{code:'refino',name:'🟡 Orbe do Refino',fragments:15,useOn:'Bagre/Médio/GOAT/Prime',effect:'Evolui a raridade'},
 wock:{code:'wock',name:'🔴 Orbe do Wock',fragments:35,useOn:'Prime comum',effect:'Pode melhorar ou prejudicar a Prime'},
 purple:{code:'purple',name:'🟣 Purple Orbe',fragments:75,useOn:'Prime Purple sem poder',effect:'Desperta poder Purple'}
};
const ORB_SYSTEM={ORBS:orbs,orbChoiceName:orb=>({refino:'🟡 Refino — evoluir carta',wock:'🔴 Wock — arriscar Prime',purple:'🟣 Purple — despertar poder'})[orb.code],grantOrb:async(_,uid,code)=>purchased.push({uid,code})};
const pool={getConnection:async()=>{
 let oldBalance, oldTokens, oldLength;
 return {
  beginTransaction:async()=>{oldBalance=fragments;oldTokens=new Set(purchaseTokens);oldLength=purchased.length},
  commit:async()=>events.push('commit'),
  rollback:async()=>{fragments=oldBalance;purchaseTokens.clear();for(const t of oldTokens)purchaseTokens.add(t);purchased.length=oldLength;events.push('rollback')},
  release:()=>{},
  query:async(sql,params)=>{
   if(sql.startsWith('SELECT relic_fragments'))return [[{relic_fragments:fragments}]];
   if(sql.startsWith('INSERT INTO tower_orb_purchases')){
    const token=params[0];if(purchaseTokens.has(token))return [{affectedRows:0}];purchaseTokens.add(token);return [{affectedRows:1}];
   }
   if(sql.startsWith('UPDATE tower_progress')){fragments-=params[0];return [{affectedRows:1}]}
   throw Error(`Unexpected query: ${sql}`);
  }
 }
}};
const context={ORB_SYSTEM,ButtonBuilder:Builder,ActionRowBuilder:Builder,EmbedBuilder:Builder,StringSelectMenuBuilder:Builder,ButtonStyle:{Success:3,Secondary:2},
 crypto:{randomUUID:()=>('12345678-1234-1234-1234-123456789012')},
 pool,auditTowerFragments:async()=>{},ensureProgressRow:async()=>({relic_fragments:fragments}),console:{...console,error:()=>{}}};
const shopFunctions=vm.runInNewContext(`${torre.slice(codeStart,codeEnd)}\n({orbShopPayload,handleOrbFragmentShop,handleOrbShopSelect,handleOrbShopButton})`,context);
function interaction(customId='',values=[]){
 return {user:{id:'u1'},customId,values, edits:[],deferReply:async()=>{},deferUpdate:async()=>{},reply:async()=>{},editReply:async function(x){this.edits.push(x);return x}};
}
(async()=>{
 let view=shopFunctions.orbShopPayload('u1',fragments);
 assert.equal(view.embeds[0].data.fields.length,3);
 assert.match(view.embeds[0].data.description,/200/);
 assert.match(view.embeds[0].data.fields[2].name,/75/);
 assert.equal(view.components[0].components[0].options.length,3);
 for(const x of view.components[0].components[0].options)assert.ok(x.label.length<50);
 const i1=interaction('tower_orb_select|u1',['purple']);
 await shopFunctions.handleOrbShopSelect(i1);
 const btns=i1.edits[0].components[0].components;
 assert.equal(btns.length,2);
 const token=btns[0].data.customId;
 const i2=interaction(token);
 await shopFunctions.handleOrbShopButton(i2);
 assert.equal(fragments,125);
 assert.equal(purchased.length,1);
 assert.equal(purchased[0].code,'purple');
 assert.equal(i2.edits[0].embeds[0].data.fields.length,3);
 const i3=interaction(token);
 await shopFunctions.handleOrbShopButton(i3);
 assert.equal(fragments,125,'Idempotência da compra em dois cliques');
 assert.equal(purchased.length,1);
 assert.match(i3.edits[0].content,/já foi processada/);
 fragments=3;
 const i4=interaction('tower_orb_select|u1',['refino']);
 await shopFunctions.handleOrbShopSelect(i4);
 assert.match(i4.edits[0].embeds[0].data.description,/Faltam/);
 assert.equal(purchased.length,1);
 const ledger=torre.slice(torre.indexOf('async function ensureTowerTables'),torre.indexOf('async function ensureProgressRow'));
 assert.match(ledger,/CREATE TABLE IF NOT EXISTS tower_challenge_rewards/);
 assert.match(ledger,/CREATE TABLE IF NOT EXISTS tower_orb_purchases/);
 assert.match(torre,/ASCENDANT_CHALLENGE_24H_LIMIT = 2/);
 assert.match(torre,/ASCENDANT_CHALLENGE_RUN_LIMIT = 2/);
 assert.match(torre,/INSERT INTO tower_challenge_rewards/);
 assert.match(torre,/Math\.floor\(challengePrize\.fragments \* \.75\)/);
 const dupLine=torre.match(/const DUPLICATE_RELIC_FRAGMENT_RATES = \{[^\n]+/)[0];
 const getter=torre.slice(torre.indexOf('function getDuplicateRelicFragmentReward('),torre.indexOf('const RELIC_WEAR_MIN_ATTEMPTS ='));
 const reward=vm.runInNewContext(`${dupLine}\n${getter}\ngetDuplicateRelicFragmentReward`,{TOWER_RELICS:{l:{rarity:'lendaria'},e:{rarity:'epica'}},RELIC_CRAFT_COSTS:{lendaria:{fragments:60},epica:{fragments:25}}});
 assert.equal(reward('l'),12);
 assert.equal(reward('e'),10);
 assert.match(imageSource,/['"]Prime Purple['"]:\s*['"]#6D28D9/);
 assert.doesNotMatch(imageSource,/if \(false && cardData\.rarity === 'Prime Purple'/);
 assert.match(botSource,/tower_orb_select\|/);
 assert.match(botSource,/tower_orb_buy\|/);
 assert.match(orbsSource,/fragments:75/);
 // Renderizador real com Canvas simulado: fundo/borda Purple e personalizações preservadas.
 const drawings=[];
 const ctx={
   createLinearGradient:()=>({stops:[],addColorStop(at,color){this.stops.push([at,color])}}),
   fillRect(){drawings.push({type:'fill',style:this.fillStyle})},
   strokeRect(){drawings.push({type:'stroke',style:this.strokeStyle})},
   beginPath(){},arc(){},fill(){},stroke(){},drawImage(){},fillText(){},
   measureText:()=>({width:40})
 };
 const originalLoad=Module._load;
 Module._load=function(request,parent){
   if(parent?.filename?.endsWith('/src/utils/simpleImageGenerator.js')){
     if(request==='@napi-rs/canvas')return {createCanvas:()=>({getContext:()=>ctx,toBuffer:()=>Buffer.from('png')}),registerFont:()=>{},loadImage:async()=>({})};
     if(request==='./logger')return {debug(){},warn(){}};
     if(request==='twemoji')return {};
   }
   return originalLoad.apply(this,arguments);
 };
 let gen;
 try{gen=require('../src/utils/simpleImageGenerator').generateSimpleCardImage;}finally{Module._load=originalLoad}
 drawings.length=0;
 assert.ok(await gen({player_name:'Teste',rarity:'Prime Purple',overall_rating:98}));
 assert.deepEqual(drawings.find(x=>x.type==='fill').style.stops.map(x=>x[1]),['#A855F7','#3B0764']);
 assert.ok(!drawings.some(x=>x.type==='stroke' && x.style?.stops),'sem borda especial, contorno não deve virar gradiente roxo por padrão');
 drawings.length=0;
 assert.ok(await gen({player_name:'Teste',rarity:'Prime Purple',overall_rating:98,custom_background:'#112233|#334455',borda_cor1:'#AA0000',borda_cor2:'#00BB00'}));
 assert.deepEqual(drawings.find(x=>x.type==='fill').style.stops.map(x=>x[1]),['#112233','#334455']);
 assert.ok(drawings.some(x=>x.type==='stroke' && x.style?.stops?.some(stop=>stop[1]==='#AA0000')));
 console.log('ORB_SHOP_ECONOMY_TEST_OK: menu, saldo, Purple 75, compra idempotente, conversão duplicata, quotas e visual Purple com personalizações.');
})().catch(e=>{console.error(e);process.exitCode=1});
