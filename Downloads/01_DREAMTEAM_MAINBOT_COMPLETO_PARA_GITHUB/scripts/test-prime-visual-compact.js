#!/usr/bin/env node
'use strict';
// Testes isolados de visual Prime comum (6%, 65/35), Purple Prime e lista compacta.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const root=path.resolve(__dirname,'..');
const writes=[];
let existingBackground=false;
const fakeQuery=async(sql,params=[])=>{
  writes.push([sql,params]);
  if(sql.includes('UPDATE user_cards')) return {affectedRows:existingBackground?0:1};
  return {insertId:1,affectedRows:1};
};
const load=Module._load;
Module._load=function(request,parent,isMain){
  if(request==='../database/connection' &&
     /\/src\/utils\/(primeEspecial|purplePrimeVisual)\.js$/.test(parent?.filename||'')){
    return {query:fakeQuery};
  }
  return load.apply(this,arguments);
};
let prime, purple;
try {
  purple=require('../src/utils/purplePrimeVisual');
  prime=require('../src/utils/primeEspecial');
} finally { Module._load=load; }
function rng(seed){let n=seed;return ()=>{n=(n*16807)%2147483647;return (n-1)/2147483646;};}
function close(actual,expected,tol,context){
  assert.ok(Math.abs(actual-expected)<=tol,`${context}: encontrado ${actual}, esperado ${expected}`);
}
(async()=>{
  assert.equal(prime.CHANCE_FUNDO_ALTERNATIVO_PRIME,.06);
  assert.equal(prime.CHANCE_FUNDO_SOLIDO_PRIME,.65);
  const draw=rng(7919);
  const total=120000;
  let received=0,one=0,two=0;
  for(let i=0;i<total;i++){
    const bg=prime.sortearFundoAlternativoPrime(draw);
    if(!bg)continue;
    received++;
    if(bg.cor2){
      two++;
      assert.match(bg.cor1,/^#[0-9A-F]{6}$/);
      assert.match(bg.cor2,/^#[0-9A-F]{6}$/);
      assert.notEqual(bg.cor1,bg.cor2,'Gradiente não deve repetir a cor');
    }else{
      one++;
      assert.ok(purple.RESERVED.every(c=>Math.hypot(...[1,3,5].map(n=>parseInt(bg.cor1.slice(n,n+2),16)-parseInt(c.slice(n,n+2),16)))>80),
        'Fundo sólido Prime não pode reproduzir cor de raridade');
    }
  }
  close(received/total,.06,.004,'Sorteio de fundo da Prime comum');
  close(one/received,.65,.025,'Prime: fundos de 1 cor');
  close(two/received,.35,.025,'Prime: fundos de 2 cores');
  assert.ok(writes.length===0,'Sortear as probabilidades não pode acessar banco');
  // Contabilização separada: resultados especiais existentes seguem intactos.
  assert.equal(prime.sortearPrimeEspecial(()=>0.0001),'ambos');
  assert.equal(prime.sortearPrimeEspecial(()=>0.003),'fundo');
  assert.equal(prime.sortearPrimeEspecial(()=>0.01),null);
  const selected=[.003,.3,.2]; let ix=0;
  const applied=await prime.rolarFundoAlternativoPrime(42,'discord',()=>selected[ix++]??.4);
  assert.equal(applied.tipo,'fundo_alternativo');
  assert.ok(applied.fundo.cor1 && !applied.fundo.cor2);
  assert.ok(writes.some(([sql])=>sql.includes("WHERE id=? AND rarity='Prime'") && sql.includes('AND borda_id IS NULL')),
    'Atualização precisa impedir sobrescrever cosméticos Prime já existentes');
  existingBackground=true;
  const rejected=await prime.rolarFundoAlternativoPrime(43,'discord',()=>.01);
  assert.equal(rejected,null,'Deve respeitar cosmético existente');
  existingBackground=false;
  const fallbackSeq=[.5,.01,.7,.05,.95];ix=0;
  const fromOriginal=await prime.rolarEAplicar(44,'discord',()=>fallbackSeq[ix++]??.4);
  assert.equal(fromOriginal.tipo,'fundo_alternativo');
  // 40% só fundo, 40% só borda, 20% ambos, fundo sempre com gradiente.
  let counts={fundo:0,borda:0,ambos:0,borderOne:0,borderTwo:0};
  const purpleRng=rng(12345);
  for(let i=0;i<30000;i++){
    const v=purple.rollVisual(purpleRng);
    counts[v.type]++;
    if(v.fundo)assert.ok(v.fundo.cor2,'Purple Prime com fundo deve ter sempre duas cores');
    if(v.borda)counts[v.borda.cor2?'borderTwo':'borderOne']++;
  }
  close(counts.fundo/30000,.4,.02,'Purple: só fundo');
  close(counts.borda/30000,.4,.02,'Purple: só borda');
  close(counts.ambos/30000,.2,.02,'Purple: ambos');
  close(counts.borderOne/(counts.borderOne+counts.borderTwo),.5,.02,'Borda Purple com 1 cor');
  const cardSrc=fs.readFileSync(path.join(root,'src/database/models/card.js'),'utf8');
  const towerSrc=fs.readFileSync(path.join(root,'src/commands/torre.js'),'utf8');
  assert.match(cardSrc,/cardData\.rarity === 'Prime'/);
  assert.match(cardSrc,/rolarFundoAlternativoPrime\(insertId/);
  assert.match(towerSrc,/await rolarEAplicar\(cardId, discordId\)/);
  for(const name of ['minhascartas.js','mostrarcartas.js']){
    const file=fs.readFileSync(path.join(root,'src/commands',name),'utf8');
    // A versão atual do usuário preserva uma linha opcional com o poder Purple Prime.
    assert.match(file,/cardUsageBadges\(card\)/);
    assert.match(file,/powerLine\(card,true\)/,'O poder despertado deve continuar consultável na listagem');
  }
  console.log(`PRIME_VISUAL_COMPACT_OK: ${total} sorteios Prime (6%: 65/35), 30000 sorteios Purple Prime (40/40/20, fundo 2 cores, borda 50/50), proteção de cosméticos, listas com indicadores e poderes opcionais.`);
})().catch(e=>{console.error(e);process.exitCode=1});
