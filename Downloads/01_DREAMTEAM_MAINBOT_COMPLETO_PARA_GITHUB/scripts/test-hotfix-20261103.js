#!/usr/bin/env node
'use strict';
// Regressões do HOTFIX: economia, RNG cosmético, troca de posição e missão.
// Sem Discord, Canvas ou conexão externa.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const Module=require('node:module');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const originalLoad=Module._load;
Module._load=function(request,parent,isMain){
 if(request==='../database/connection' && parent?.filename?.endsWith('/src/utils/purplePrimeVisual.js')) return {query:async()=>{throw Error('RNG visual não deve chamar DB real')}};
 return originalLoad.apply(this,arguments);
};
let visual;
try{visual=require('../src/utils/purplePrimeVisual')}finally{Module._load=originalLoad}
const {getCardSellPrice,RANGES}=require('../src/utils/cardPricing');
const {cardUsageBadges,cardUsageDetails}=require('../src/utils/cardBadges');
function sample(seed){let n=seed;return ()=>{n=(n*16807)%2147483647;return (n-1)/2147483646;}}
const rng=sample(37);const counts={fundo:0,borda:0,ambos:0,one:0,two:0};
for(let i=0;i<60000;i++){
 const v=visual.rollVisual(rng);counts[v.type]++;
 if(v.fundo) assert.ok(v.fundo.cor2,'Fundo Purple Prime deve ter sempre duas cores');
 for(const c of [v.borda])if(c){counts[c.cor2?'two':'one']++;
  for(const color of [c.cor1,c.cor2].filter(Boolean))assert.match(color,/^#[0-9A-F]{6}$/);
 }
 if(v.fundo && !v.fundo.cor2){
  const dist=(a,b)=>Math.hypot(...[1,3,5].map(n=>parseInt(a.slice(n,n+2),16)-parseInt(b.slice(n,n+2),16)));
  assert.ok(visual.RESERVED.every(c=>dist(c,v.fundo.cor1)>80),'Fundo sólido deve evitar cores de raridade');
 }
}
const close=(got,want,tol=0.014)=>assert.ok(Math.abs(got-want)<=tol,`Distribuição ${got} distante de ${want}`);
close(counts.fundo/60000,.4);close(counts.borda/60000,.4);close(counts.ambos/60000,.2);
close(counts.one/(counts.one+counts.two),.5);
(async()=>{
 const card={id:965,discord_id:'u1',rarity:'Prime Purple',custom_background:null,fundo_cor1:null,fundo_cor2:null,borda_id:null};
 const writes=[];
 const conn={query:async(sql,params=[])=>{
  writes.push([sql,params]);
  if(sql.startsWith('SELECT id,rarity'))return [[{...card}]];
  if(sql.startsWith('INSERT INTO borda_codes'))return [[{id:777}]];
  if(sql.startsWith('UPDATE user_cards SET fundo_cor1')){card.fundo_cor1=params[0];card.fundo_cor2=params[1];card.custom_background=params[2];return [{affectedRows:1}];}
  if(sql.startsWith('UPDATE user_cards SET borda_id')){card.borda_id=params[0];return [{affectedRows:1}];}
  throw Error(`SQL inesperado: ${sql}`);
 }};
 const first=await visual.applyPurplePrimeVisual(965,'u1',{conn,rng:()=>0.95});
 assert.equal(first.skipped,false);
 assert.ok(card.fundo_cor1,'sorteio de fundo não persistido');
 assert.equal(card.borda_id,777,'sorteio de borda não persistido');
 assert.ok(writes.some(([sql])=>sql.startsWith('INSERT INTO borda_codes')));
 const count=writes.length;
 assert.equal((await visual.applyPurplePrimeVisual(965,'u1',{conn})).skipped,true);
 assert.equal(writes.length,count+1,'não sobrescrever cosméticos existentes');
 // Todas as posições devem ser avaliadas com seus próprios quatro atributos.
 const same=(position,stats)=>getCardSellPrice({rarity:'GOAT',position,overall_rating:88,stats});
 assert.equal(same('GK',{posicionamento:80,saidaDeBola:80,defesa:80,drible:80}),
   same('VL',{defesa:80,drible:80,passe:80,finalizacao:80}));
 assert.equal(same('VL',{defesa:80,drible:80,passe:80,finalizacao:80}),
   same('PV',{posicionamento:80,drible:80,passe:80,finalizacao:80}));
 for(const [rarity,[lo,hi]] of Object.entries(RANGES)){
  for(const ovr of [20,70,80,90,98,99]){
   const amount=getCardSellPrice({rarity,position:'GK',overall_rating:ovr,stats:{posicionamento:90,saidaDeBola:90,defesa:90,drible:90}});
   assert.ok(amount>=lo&&amount<=hi,`Venda fora da faixa ${rarity}`);
  }
 }
 const spentUsage=cardUsageDetails({rarity:'Prime',orb_corruption_used:true,stats_rerolled:true,position_changed:true});
 assert.match(spentUsage,/Rolar stats:\*\* indisponível/);
 assert.match(spentUsage,/Trocar posição:\*\* indisponível/);
 assert.doesNotMatch(spentUsage,/Refino:|Wock:|Purple Orbe:|legado/);
 const purpleList=cardUsageBadges({rarity:'Prime Purple',position_changed:null});
 assert.match(purpleList,/Orbs: Refinho 🔒 Wock 🔒 Purple ◯/);
 assert.match(purpleList,/Ajustes: Stats◯ Posicao◯/);
 assert.doesNotMatch(purpleList,/🔄❔|▫️|indisponível/);
 const purpleAwakened=cardUsageDetails({rarity:'Prime Purple',stats_rerolled:false,purple_power:'wall'});
 assert.match(purpleAwakened,/Rolar stats:\*\* disponível/);
 assert.match(purpleAwakened,/Trocar posição:\*\* indisponível \(poder despertado\)/);
 const positionSource=fs.readFileSync(path.join(root,'src/commands/trocarposicao.js'),'utf8');
 const start=positionSource.indexOf('function calcularNovosStats('),end=positionSource.indexOf('function lerStats(',start);
 const calcular=vm.runInNewContext(positionSource.slice(start,end)+'\ncalcularNovosStats',{Math});
 for(const role of ['GK','VL','PV'])for(let i=0;i<200;i++){
  const v=calcular({overall_rating:98},role,rng);
  assert.equal(Object.keys(v).length,4);
  assert.ok(Object.values(v).every(x=>x>=85&&x<=99),'RNG OVR98 gerou atributo muito baixo');
 }
 const knk=fs.readFileSync(path.join(root,'scripts/repair-knk-965.js'),'utf8');
 assert.match(knk,/\b965\b/);
 assert.match(knk,/onlyIfEmpty:true/);
 assert.doesNotMatch(knk,/UPDATE user_cards SET.*WHERE rarity/i);
 const torre=fs.readFileSync(path.join(root,'src/commands/torre.js'),'utf8');
 assert.match(torre,/selected\.slice\('merchant:'\.length\)/);
 assert.match(torre,/code:'fragmentos'|code:'fragments'|kind:'fragments'/);
 assert.match(torre,/bonusCap:700/);
 assert.match(torre,/bussola_explorador/);
 assert.match(positionSource,/position_changed = TRUE/);
 console.log('HOTFIX_TESTS_OK: RNG Purple Prime 40/40/20, fundo sempre duas cores, borda 50/50, cosméticos persistentes, KNK seletiva, preços, 3 posições, histórico, mercador, bússola, investimento e RNG de posição.');
})().catch(e=>{console.error('HOTFIX_TESTS_FAILED',e);process.exit(1)});
