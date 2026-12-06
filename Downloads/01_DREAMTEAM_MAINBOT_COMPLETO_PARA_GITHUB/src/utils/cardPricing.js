// Revenda de cartas: atributos válidos por posição e desgaste de oportunidades usadas.
'use strict';
const RANGES={Bagre:[30,50,22,75],'Médio':[55,150,74,83],GOAT:[100,220,82,91],Prime:[160,350,90,99],'Prime Purple':[250,500,95,99]};
const ROLE_STATS={GK:['posicionamento','saidaDeBola','defesa','drible'],VL:['defesa','drible','passe','finalizacao'],PV:['posicionamento','drible','passe','finalizacao']};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Orbs indisponíveis pela raridade não penalizam a carta. Reroll e troca
// de posição compartilham uma única tentativa, logo nunca contam duas vezes.
const SELL_USE_DISCOUNTS=Object.freeze({refino:.04,wock:.10,purple:.04,reroll:.06});
const MAX_USE_DISCOUNT=.18; // Teto aprovado antes de elevar o peso do Wock.
function cardUseDiscount(card={}) {
 const uses=[];
 if(card.orb_chance_used===true || card.orb_chance_used===1)uses.push(['refino',SELL_USE_DISCOUNTS.refino]);
 if(card.orb_corruption_used===true || card.orb_corruption_used===1)uses.push(['wock',SELL_USE_DISCOUNTS.wock]);
 if(card.orb_exalted_used===true || card.orb_exalted_used===1 || Boolean(card.purple_power))uses.push(['purple',SELL_USE_DISCOUNTS.purple]);
 if(card.stats_rerolled===true || card.stats_rerolled===1 || card.position_changed===true || card.position_changed===1)uses.push(['reroll',SELL_USE_DISCOUNTS.reroll]);
 let factor=1;
 for(const [,rate] of uses) factor*=1-rate;
 return {uses:uses.map(([name])=>name),discount:Math.min(MAX_USE_DISCOUNT,1-factor),cap:MAX_USE_DISCOUNT};
}
function getCardSellPrice(card){
 if(!card)return 30;
 const rarity=String(card.rarity||'Bagre');
 const [lo,hi,minOvr,maxOvr]=RANGES[rarity]||RANGES.Bagre;
 let stats=card.stats||{};
 if(typeof stats==='string')try{stats=JSON.parse(stats)}catch(_){stats={}}
 const ovr=Number(card.overall_rating??card.overall??minOvr);
 if(!Number.isFinite(ovr))return lo;
 const position=String(card.position||card.posicao||'').toUpperCase();
 const keys=ROLE_STATS[position]||ROLE_STATS.VL;
 const values=keys.map(k=>Number(stats[k]??card[k])).filter(Number.isFinite);
 const avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:ovr;
 const quality=clamp((avg-(minOvr-12))/(maxOvr-(minOvr-12)||1),0,1);
 const overall=clamp((ovr-minOvr)/(maxOvr-minOvr||1),0,1);
 let base=lo+(hi-lo)*(quality*.60+overall*.40);
 if(String(card.habilidade_equipada||'').trim())base*=1.15;
 // O teto da raridade vale para a carta NOVA; a penalidade pode reduzir
 // o valor abaixo do piso da raridade, pois os direitos foram consumidos.
 const original=clamp(base,lo,hi);
 const result=Math.max(1,Math.round(original*(1-cardUseDiscount(card).discount)));
 // Valores legados inválidos (OVR/atributos não numéricos) não podem contaminar o saldo.
 if(!Number.isFinite(result))return lo;
 return result;
}
module.exports={getCardSellPrice,cardUseDiscount,SELL_USE_DISCOUNTS,MAX_USE_DISCOUNT,RANGES,ROLE_STATS};
