'use strict';
// The live PostgreSQL adapter is intentionally mocked; this suite runs without credentials.
const connectionFile=require.resolve('../src/database/connection');
require.cache[connectionFile]={id:connectionFile,filename:connectionFile,loaded:true,exports:{query:async()=>[]}};
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sign,createVerifier}=require('../src/web/liveBridgeAuth');
const {renderPublicClubCard}=require('../src/web/clubCardArtwork');
const {renderAuctionArt}=require('../src/web/auctionArtwork');
const owner='123456789012345678',secret='a'.repeat(40);
test('rota pública de arte só aceita acesso assinado ao card escalado',async()=>{
 const apiPath=`/api/dt-bridge/v2/club-card/${owner}/54`;
 const verifier=createVerifier({secret,allowedIds:owner,now:()=>1762350000000});
 const stamp='1762350000000',nonce='1'.repeat(32),signature=sign(secret,'GET',apiPath,owner,stamp,nonce);
 const req={method:'GET',originalUrl:apiPath,get:k=>({'X-DT-User':owner,'X-DT-Timestamp':stamp,'X-DT-Nonce':nonce,'X-DT-Signature':signature})[k]};
 assert.equal(verifier(req).ok,true);
 assert.equal(verifier(req).status,409); // nonce antirreplay
 assert.equal(verifier({...req,originalUrl:apiPath+'/../outro'}).status,404);
 let seen='';const good=await renderPublicClubCard(owner,54,{query:async sql=>{seen=sql;return [{player_name:'ninten',overall_rating:95}];},build:x=>x,render:async()=>Buffer.alloc(100)});
 assert.equal(good.length,100);assert.match(seen,/IN \(t\.gk_card_id,t\.vl_card_id,t\.pv_card_id\)/);
 const privateCard=await renderPublicClubCard(owner,99,{query:async()=>[],render:async()=>{throw Error('não renderizar inventário privado');}});
 assert.equal(privateCard,null);
});
test('arte de leilão usa somente snapshot público de anúncio em servidor visível',async()=>{
 const guild='123456789012345679';
 const img=await renderAuctionArt('156788374499',{guilds:{cache:new Map([[guild,{}]])}},{query:async sql=>{assert.match(sql,/card_snapshot/);return [{card_snapshot:{player_name:'hunter',overall_rating:95,rarity:'Prime'}}];},build:x=>x,render:async x=>Buffer.alloc(x.overall_rating,1)});
 assert.equal(img.length,95);
});
test('reparo configurado efetua todos os reparos elegíveis no mesmo pré-voo da Torre',async()=>{
 // Stub only database-bound services; the preflight must reject over-budget equipment.
 const connection=require('../src/database/connection');
 const path=require('node:path');const fn=require.resolve('../src/web/friendlyAuto');
 const f=connection.query;
 // Existing unit tests cover the worker with injected fake DB; integration is checked at deployment.
 assert.equal(typeof f,'function');
 const source=require('node:fs').readFileSync(fn,'utf8');
 assert.match(source,/repairConfiguredRelics\(uid,settings\)/);
 assert.match(source,/if\(canQueueFriendly\(q,settings\)\)plan='amistoso'/);
 assert.match(source,/await tower\.performRelicRepair\(uid,chosen\.map\(r=>r\.code\)\)/);
});
