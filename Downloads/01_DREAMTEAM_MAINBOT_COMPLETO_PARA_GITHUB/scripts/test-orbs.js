#!/usr/bin/env node
// Testes de regras puras, transação de inventário, efeitos na simulação, sem conexão externa.
'use strict';
const assert = require('assert/strict');
const Module = require('module');
const originalLoad = Module._load;
const state = {
  cards: new Map(), inventory: new Map(), histories: [], transactions: [], committed: 0, rollbacks: 0
};
const fakeConn = {
  beginTransaction: async()=>{},
  commit: async()=>{state.committed++},
  rollback: async()=>{state.rollbacks++},
  release: ()=>{},
  query: async (sql, params=[])=>{
    if (/^SELECT \* FROM user_cards/i.test(sql)) return [[state.cards.get(Number(params[0]))].filter(Boolean)];
    if (/^SELECT auction_id FROM card_auctions/i.test(sql)) return [[]];
    if (/^SELECT id FROM teams/i.test(sql)) return [[]];
    if (/^UPDATE orb_inventory/i.test(sql)) {
      const key=`${params[0]}:${params[1]}`;
      const qty=state.inventory.get(key)||0;
      if(qty<=0)return [{affectedRows:0}];
      state.inventory.set(key,qty-1);
      return [{affectedRows:1}];
    }
    if (/^SELECT quantity FROM orb_inventory/i.test(sql)) {
      return [[{quantity:state.inventory.get(`${params[0]}:${params[1]}`)||0}]];
    }
    if (/^INSERT INTO orb_inventory/i.test(sql)) {
      const key=`${params[0]}:${params[1]}`;
      state.inventory.set(key,(state.inventory.get(key)||0)+params[2]);
      return [{affectedRows:1}];
    }
    if (/^UPDATE user_cards/i.test(sql)) {
      const card = state.cards.get(Number(params[10]));
      if(card) {
        card.rarity=params[0];card.overall_rating=params[1];card.stats=JSON.parse(params[2]);
        const flag=sql.match(/(orb_(?:chance|corruption|exalted)_used)=TRUE/i)?.[1];
        card[flag]=true;
        if(params[9])card.purple_power=params[9];
      }
      return [{affectedRows:card?1:0}];
    }
    if (/^INSERT INTO orb_usage_history/i.test(sql)) {
      state.histories.push(params);
      return [{affectedRows:1,insertId:state.histories.length}];
    }
    return [{affectedRows:1}];
  }
};
const fakeDb={query:async()=>({affectedRows:1}),pool:{getConnection:async()=>fakeConn}};
Module._load=function(req,parent,isMain){
  if(req==='../database/connection'&&parent?.filename?.endsWith('/src/utils/orbs.js'))return fakeDb;
  if(req==='./cardEvents'&&parent?.filename?.endsWith('/src/utils/orbs.js'))return {notifyCardsChanged:()=>{}};
  return originalLoad.apply(this,arguments);
};
const orbs=require('../src/utils/orbs');
const {runMatchCore}=require('../src/utils/matchSimulator');
Module._load=originalLoad;

const stats={posicionamento:80,saidaDeBola:80,defesa:80,drible:80,passe:80,finalizacao:80};
const card=(rarity,ovr=90,position='GK')=>({id:100,discord_id:'u1',rarity,overall_rating:ovr,position,stats:{...stats},...stats});
const near=(actual,expected,eps=1e-12)=>assert.ok(Math.abs(actual-expected)<eps,`${actual} != ${expected}`);

(async()=>{
  assert.equal(Object.keys(orbs.ORBS).length,3);
  assert.equal(Object.keys(orbs.POWER).length,12);
  for(const r of ['GK','VL','PV'])assert.equal(Object.values(orbs.POWER).filter(p=>p.role===r).length,4);
  for(const [rarity,table] of Object.entries(orbs.REFINE_TABLE))near(table.reduce((a,entry)=>a+entry[1],0),100);
  assert.equal(orbs.chooseRefine('Bagre',()=>0.699),'none');
  assert.equal(orbs.chooseRefine('Bagre',()=>0.70),'Médio');
  assert.equal(orbs.chooseRefine('Bagre',()=>0.995),'Prime Purple');
  assert.equal(orbs.chooseRefine('Prime',()=>0.98),'Prime Purple');
  const before={...stats};
  const upgrade=orbs.generateOrbOutcome('refino',card('Bagre',68),()=>0.9999);
  assert.equal(upgrade.rarityAfter,'Prime Purple');
  assert.ok(upgrade.overallAfter>=95);
  for(const [attr,was] of Object.entries(before))assert.ok(upgrade.statsAfter[attr]>=was,`Refino reduziu ${attr}`);
  const purple=orbs.generateOrbOutcome('wock',card('Prime',90),()=>0);
  assert.equal(purple.overallAfter,95);
  assert.equal(purple.power,null);
  const penalty=orbs.generateOrbOutcome('wock',card('Prime',90),()=>0.9999);
  assert.equal(penalty.overallAfter,90);
  for(const attr of orbs.STATS_BY_ROLE.GK)assert.ok(penalty.statsAfter[attr]<stats[attr]);
  for(const role of ['GK','VL','PV']) {
    const result=orbs.generateOrbOutcome('purple',card('Prime Purple',96,role),()=>0.1);
    assert.equal(result.result,'awakened');
    assert.equal(orbs.POWER[result.power].role,role);
    assert.ok(!orbs.powerLine({...card('Prime Purple',96,role),purple_power:result.power}).includes('p.p.'));
  }
  // Nova tabela: 12–20 Refino, 3–6 Wock e Purple raro por Torre completa.
  near(orbs.dropRates(1,0).refino,25);
  near(orbs.dropRates(20,0).refino,55);
  near(orbs.dropRates(20,0).wock,30);
  near(orbs.dropRates(35,0).purple,12);
  near(orbs.dropRates(50,0).purple,18);
  near(orbs.dropRates(50,4).purple,19.44);
  near(orbs.dropRates(50,4,true).purple,14.58);
  near(orbs.dropRates(1,4,true).refino,20.25);
  assert.equal(orbs.dropRates(19,4).purple,0);
  // Garantia dos chefes 10/30: 100% na primeira vitória e 75% ao repetir,
  // sem ultrapassar 100% na Ascensão 4.
  for(const asc of [0,1,2,3,4]){
    near(orbs.dropRates(10,asc).refino,100);
    near(orbs.dropRates(30,asc).wock,100);
    near(orbs.dropRates(10,asc,true).refino,75);
    near(orbs.dropRates(30,asc,true).wock,75);
    for(let floor=1;floor<=50;floor++){
      const rates=orbs.dropRates(floor,asc);
      assert.ok(Object.values(rates).reduce((sum,v)=>sum+v,0)<=100+1e-9,
        `Soma de drops excedeu 100%: andar ${floor}, Ascensão ${asc}`);
    }
  }
  assert.equal(orbs.rollDrop(10,4,false,()=>0.9999),'refino');
  assert.equal(orbs.rollDrop(30,4,false,()=>0.9999),'wock');
  assert.equal(orbs.rollDrop(10,4,true,()=>0.74),'refino');
  assert.equal(orbs.rollDrop(10,4,true,()=>0.76),null);
  assert.equal(orbs.rollDrop(30,0,true,()=>0.74),'wock');
  assert.equal(orbs.rollDrop(30,0,true,()=>0.76),null);
  assert.equal(orbs.rollDrop(50,0,false,()=>0.99),null);
  assert.equal(orbs.rollDrop(50,0,false,()=>0.01),'refino');
  assert.equal(orbs.rollDrop(50,0,false,()=>0.45),'wock');
  assert.equal(orbs.rollDrop(50,0,false,()=>0.75),'purple');
  // Cada vitória só pode entregar UMA Orb; totais médios teóricos por 50 andares.
  const expected=asc=>Array.from({length:50},(_,i)=>orbs.dropRates(i+1,asc)).reduce((sum,rates)=>{
    for(const code of Object.keys(orbs.ORBS))sum[code]+=rates[code]/100;
    return sum;
  },{refino:0,wock:0,purple:0});
  const base=expected(0),max=expected(4);
  near(base.refino,15.20);near(base.wock,5.05);near(base.purple,0.66);
  near(max.refino,16.336);near(max.wock,5.374);near(max.purple,0.7128);
  // Inventário atômico: permite uma tentativa por carta, inclusive resultado sem efeito.
  state.cards.set(100,card('Prime',90));
  state.inventory.set('u1:refino',1);
  const realRandom=Math.random;Math.random=()=>0.5;
  try{await orbs.useOrb('u1',100,'refino');}finally{Math.random=realRandom;}
  assert.equal(state.inventory.get('u1:refino'),0);
  assert.equal(state.cards.get(100).orb_chance_used,true);
  assert.equal(state.histories.length,1);
  await assert.rejects(()=>orbs.useOrb('u1',100,'refino'),/já utilizou/);
  await assert.rejects(()=>orbs.useOrb('another',100,'wock'),/não pertence/);
  await assert.rejects(()=>orbs.spendOrb(fakeConn,'u1','refino'),/debitar exatamente uma Orbe/);
  // Regressão: Purple Orbe 10 -> 9 (uma vez, sem duplicar o desconto).
  state.cards.set(101,{...card('Prime Purple',97,'PV'),id:101});
  state.inventory.set('u1:purple',10);
  const awakened=await orbs.useOrb('u1',101,'purple');
  assert.equal(awakened.result,'awakened');
  assert.equal(awakened.remainingOrbs,9);
  assert.equal(state.inventory.get('u1:purple'),9,'Purple Orbe não descontou exatamente uma unidade');
  assert.equal(state.cards.get(101).orb_exalted_used,true);
  assert.ok(state.cards.get(101).purple_power,'poder Purple não foi persistido');
  await assert.rejects(()=>orbs.useOrb('u1',101,'purple'),/já utilizou/);
  assert.equal(state.inventory.get('u1:purple'),9,'tentativa repetida não deve descontar');
  assert.equal(state.committed,2);
  // Regressão do grantOrb com o wrapper VERDADEIRO do Postgres.
  // pg é simulado apenas na conexão (não há necessidade de Supabase no teste).
  const pgQueries=[];
  const mockPg={
    types:{setTypeParser:()=>{}},
    Pool:class {
      on(){}
      async connect(){return {
        async query(sql,params=[]){
          pgQueries.push({sql,params});
          if(/\bRETURNING\s+id\b/i.test(sql))throw Error('column "id" does not exist');
          return {rows:[{discord_id:'u-db'}],rowCount:1,fields:[]};
        },
        release(){}
      };}
    }
  };
  Module._load=function(request,parent,isMain){
    if(request==='pg'&&parent?.filename?.endsWith('/src/database/connection.js'))return mockPg;
    return originalLoad.apply(this,arguments);
  };
  let realDb;
  try { realDb=require('../src/database/connection'); }
  finally { Module._load=originalLoad; }
  const realConn=await realDb.pool.getConnection();
  try {
    await realConn.beginTransaction();
    await orbs.grantOrb(realConn,'u-db','refino',2);
    await realConn.commit();
  } finally {realConn.release();}
  const sql=pgQueries.find(item=>item.sql.startsWith('INSERT INTO orb_inventory'));
  assert.ok(sql,'grantOrb não executou INSERT pelo wrapper real');
  assert.match(sql.sql,/\bRETURNING discord_id\b/i);
  assert.doesNotMatch(sql.sql,/\bRETURNING id\b/i);
  assert.match(sql.sql,/VALUES\(\$1,\$2,\$3\)/);
  assert.deepEqual(sql.params,['u-db','refino',2]);
  // Motor real, 12 poderes e modos de jogo compartilham o mesmo motor.
  const makeTeam=(role,power)=>{
    const make=(pos,id)=>({id,role:pos,position:pos.toUpperCase(),rarity:'Prime Purple',purple_power:pos===role?power:null,
      player_name:`Jogador ${pos}`,overall_rating:96,def:88,pos:88,sai:88,drible:88,passe:88,finalizacao:88,...stats});
    return {gk:make('gk',1001),vl:make('vl',1002),pv:make('pv',1003)};
  };
  let seed=7;
  const rng=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
  for(const [code,power] of Object.entries(orbs.POWER)){
    const team1=makeTeam(power.role.toLowerCase(),code);
    const team2=makeTeam('pv','mira_roxa');
    const result=runMatchCore(team1,team2,'Dream','Rival',{durationSeconds:60,rng});
    assert.ok(result && typeof result==='object',`Simulador falhou com ${code}`);
  }
  console.log('ORBS_TESTS_OK: nova tabela, garantias, repetição, Ascensão, OVR, uso único, wrapper real do grantOrb e 12 poderes.');
})().catch(e=>{console.error('ORBS_TESTS_FAILED',e);process.exit(1)});
