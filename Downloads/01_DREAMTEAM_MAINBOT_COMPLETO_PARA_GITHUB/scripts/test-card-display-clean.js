#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {cardUsageBadges, cardUsageDetails, LIST_LEGEND} = require('../src/utils/cardBadges');
const {addCardFields} = require('../src/utils/cardFields');
const root=path.join(__dirname,'..');

const knk={id:965,rarity:'Prime Purple',position:'VL',purple_power:'invisible_wall',
  orb_exalted_used:true,stats_rerolled:false,position_changed:null};
const knkDetail=cardUsageDetails(knk);
assert.match(knkDetail,/🎲 \*\*Rolar stats:\*\* disponível/);
assert.match(knkDetail,/🔄 \*\*Trocar posição:\*\* indisponível \(poder despertado\)/);
assert.doesNotMatch(knkDetail,/Refino|Wock|Purple Orbe|legado|histórico|▫️|❔/);
assert.equal(knkDetail.split('\n').length,2);
const knkList=cardUsageBadges(knk);
assert.equal(knkList,'\n   Orbs: Refinho 🔒 Wock 🔒 Purple ✅\n   Ajustes: Stats◯ Posicao🔒');
assert.match(LIST_LEGEND,/✅ usado · ◯ disponível · 🔒 bloqueado/);

const ninten={id:54,rarity:'Prime Purple',position:'PV',stats_rerolled:false,position_changed:null};
const nintenList=cardUsageBadges(ninten);
assert.equal(nintenList,'\n   Orbs: Refinho 🔒 Wock 🔒 Purple ◯\n   Ajustes: Stats◯ Posicao◯');
const prime={id:42,rarity:'Prime',position:'VL',stats_rerolled:false};
assert.equal(cardUsageBadges(prime),'\n   Orbs: Refinho ◯ Wock ◯ Purple 🔒\n   Ajustes: Stats◯ Posicao◯');

const spent={rarity:'Prime',stats_rerolled:true,position_changed:true,orb_corruption_used:true};
assert.match(cardUsageDetails(spent),/Rolar stats:\*\* indisponível/);
assert.match(cardUsageDetails(spent),/Trocar posição:\*\* indisponível/);
assert.equal(cardUsageBadges(spent),'\n   Orbs: Refinho ◯ Wock ✅ Purple 🔒\n   Ajustes: Stats🔒 Posicao✅');
assert.match(cardUsageDetails({rarity:'Médio',habilidade_equipada:'chute',stats_rerolled:false}),/Trocar posição:\*\* indisponível \(habilidade equipada\)/);
assert.equal(cardUsageBadges(null),'');
assert.equal(cardUsageDetails(null),'');

// Os dois comandos paginados devem chamar a mesma formatação na página inicial e navegação.
for(const cmd of ['minhascartas.js','mostrarcartas.js']){
  const source=fs.readFileSync(path.join(root,'src/commands',cmd),'utf8');
  const count=(source.match(/\$\{cardUsageBadges\(card\)\}/g)||[]).length;
  assert.ok(count >= (cmd==='minhascartas.js'?1:2),`${cmd}: formatador não utilizado em todas as opções`);
  assert.doesNotMatch(source,/\`#\$\{card.id\}\` \$\{cardUsageBadges\(card\)\}/);
}
const show=fs.readFileSync(path.join(root,'src/commands/mostrarcarta.js'),'utf8');
assert.match(show,/cardUsageDetails\(card\)/);
assert.match(show,/orbUsageSummary\(card\)/);
const auction=fs.readFileSync(path.join(root,'src/commands/leilao.js'),'utf8');
assert.match(auction,/cardUsageDetails\(card\)/);

// 8 cartas por página ainda cabem sem ultrapassar 1.024 caracteres por campo do Discord.
const fields=[];
const embed={addFields(x){fields.push(x)}};
const long=Array.from({length:8},(_,i)=>`[PV] 💎 ninten - 99 OVR \`#${54+i}\` POS:98 DRI:90 PAS:99 FIN:90${nintenList}`);
addCardFields(embed,'💎 Purple Prime (8)',long);
assert.ok(fields.length<=10,'Número excessivo de campos para 8 cartas');
assert.ok(fields.every(f=>f.value.length<=1024 && f.value.length>0),'Campo acima de 1024 caracteres');
assert.ok(fields.every(f=>{const starts=(f.value.match(/\[PV\] 💎/g)||[]).length;const statuses=(f.value.match(/Orbs: Refinho/g)||[]).length;return starts===statuses;}),'Nenhuma carta pode ser cortada entre as linhas de identificação e status');
console.log('CARD_DISPLAY_CLEAN_OK: detalhe sem Orbs repetidas, listas legíveis, status de posição/reroll, páginas Discord.');
