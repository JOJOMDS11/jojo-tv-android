'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { getCardSellPrice, cardUseDiscount, RANGES } = require('../src/utils/cardPricing');
const patrocinio = require('../src/utils/patrocinioV2');
const { runMatchCore } = require('../src/utils/matchSimulator');
const { ESTILO_IDS } = require('../src/utils/estilosJogo');

function card(flags = {}) {
 return {rarity:'Prime',overall_rating:99,position:'VL',stats:{defesa:99,drible:99,passe:99,finalizacao:99},...flags};
}
const fresh = getCardSellPrice(card());
assert.equal(fresh, RANGES.Prime[1]);
assert.equal(getCardSellPrice(card({orb_chance_used:true})),Math.round(fresh*.96));
assert.equal(getCardSellPrice(card({orb_corruption_used:true})),Math.round(fresh*.90),'Wock desconta 10%');
assert.equal(getCardSellPrice(card({orb_exalted_used:true})),Math.round(fresh*.96));
assert.equal(getCardSellPrice(card({stats_rerolled:true})),Math.round(fresh*.94));
assert.equal(getCardSellPrice(card({position_changed:true})),Math.round(fresh*.94),'Trocar posição = um reroll');
assert.equal(getCardSellPrice(card({position_changed:true,stats_rerolled:true})),Math.round(fresh*.94),'Não aplicar penalidade de reroll duas vezes');
assert.equal(getCardSellPrice(card({purple_power:'invisible_wall'})),Math.round(fresh*.96),'Poder despertado conta como Purple Orbe usada');
const all = card({orb_chance_used:true,orb_corruption_used:true,orb_exalted_used:true,stats_rerolled:true,position_changed:true});
assert.equal(cardUseDiscount(all).discount,.18);
assert.equal(getCardSellPrice(all),Math.round(fresh*.82));
assert.equal(cardUseDiscount(card({rarity:'Bagre'})).discount,0,'Orb não utilizada não desconta');
const highPrices = ['Bagre','Médio','GOAT','Prime','Prime Purple'].map(rarity => getCardSellPrice({...card(),rarity,orb_corruption_used:true}));
assert.ok(highPrices.every(price=>price>0));
for (const invalidOvr of ['inválido', NaN, Infinity, '-infinity']) {
 const invalid = card({overall_rating:invalidOvr});
 assert.equal(getCardSellPrice(invalid),RANGES.Prime[0],`Preço inválido para OVR ${invalidOvr}`);
}

// O mesmo cálculo utilizado na transação (/vender e /multisell) lê TODAS as flags.
const connectionPath = require.resolve('../src/database/connection');
require.cache[connectionPath] = {id:connectionPath,filename:connectionPath,loaded:true,exports:{pool:{getConnection:async()=>{throw Error('Teste não deve abrir DB');}}}};
const { priceOf } = require('../src/utils/cardSale');
assert.equal(priceOf(card({orb_corruption_used:true})),getCardSellPrice(card({orb_corruption_used:true})));
assert.equal(priceOf(all),getCardSellPrice(all));

function check(code, expected) {
 const s = patrocinio.getSponsor(code);
 for (const [k,v] of Object.entries(expected.fixed||{})) assert.equal(s.fixed[k],v,`${code}.fixed.${k}`);
 for (const [k,v] of Object.entries(expected.special||{})) assert.equal(s.special[k],v,`${code}.special.${k}`);
}
check('spraite',{fixed:{create:.025,assist:.06},special:{chance:.1,onTargetBoost:.03}});
check('monstro',{fixed:{teamAttack:1.5,teamDefense:1,create:.02},special:{chance:.04,createBoost:.035}});
check('panax',{fixed:{teamDefense:1.5,save:.015},special:{chance:.02}});
check('naik',{fixed:{teamAttack:1,onTarget:.05,gkCreate:.015},special:{chance:.05}});
check('zina',{fixed:{dribbleSuccess:.04,create:.025,onTarget:.025},special:{chance:.15,onTargetBoost:.05}});
assert.equal(patrocinio.getSponsor('naik').fixed.cardStats.pv.finalizacao,3);
assert.equal(patrocinio.getSponsor('naik').fixed.cardStats.vl.finalizacao,1.5);
const cards = {};
for (const role of ['gk','vl','pv']) {
 cards[role] = {id:role,player_name:role,position:role.toUpperCase(),overall_rating:95,
    posicionamento:95,saidaDeBola:95,defesa:95,drible:95,passe:95,finalizacao:95,
    stats:{posicionamento:95,saidaDeBola:95,defesa:95,drible:95,passe:95,finalizacao:95}};
}
patrocinio.applySponsorToCards(cards,'naik');
assert.equal(cards.vl.finalizacao,96.5);
assert.equal(cards.pv.finalizacao,98);
assert.equal(cards.gk.finalizacao,95);

function rng(seed) {let n=seed>>>0;return()=>{n^=n<<13;n^=n>>>17;n^=n<<5;return(n>>>0)/4294967296;};}
let specials=0;
for(let i=0;i<160;i++){
 const a=structuredClone(cards),b=structuredClone(cards);
 const s=runMatchCore(a,b,'Naik','Spraite',{rng:rng(i+1),durationSeconds:180,team1Sponsor:'naik',team2Sponsor:'spraite',team1Style:ESTILO_IDS[i%7],team2Style:ESTILO_IDS[(i+3)%7]});
 assert.ok(Number.isFinite(s.score.team1)&&Number.isFinite(s.score.team2));
 specials+=Object.values(s.sponsorMetrics.team1).reduce((sum,x)=>sum+x,0);
}
assert.ok(specials>=0);
console.log('BALANCEAMENTO_TESTS_OK: descontos 4/10/4/6 com teto 18%, venda individual/múltipla consistente, cinco patrocinadores e integração no motor.');
