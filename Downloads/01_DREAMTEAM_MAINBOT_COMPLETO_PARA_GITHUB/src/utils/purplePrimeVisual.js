'use strict';
// RNG exclusivo para a raridade Purple Prime: 40% fundo, 40% borda, 20% ambos.
// Fundo presente: SEMPRE 2 cores. Borda presente: 50% 1 cor / 50% 2 cores.
// Restrição de cores de raridade continua válida se algum fundo sólido for gerado por outro fluxo.
const {query}=require('../database/connection');
const RESERVED=['#6B7280','#3B82F6','#F59E0B','#8B5CF6','#9333EA','#EAB308','#DC2626','#6D28D9','#6B21A8','#A855F7','#3B0764'];
function dist(a,b){return Math.hypot(...[1,3,5].map(n=>parseInt(a.slice(n,n+2),16)-parseInt(b.slice(n,n+2),16)));}
function randomColor(rng=Math.random){return '#'+Math.floor(rng()*16777216).toString(16).padStart(6,'0').toUpperCase();}
function secondColor(first,rng){for(let i=0;i<30;i++){const next=randomColor(rng);if(dist(first,next)>95)return next;}return dist(first,'#00FF77')>95?'#00FF77':'#FF0088';}
function pickSolidBackground(rng){for(let i=0;i<100;i++){const color=randomColor(rng);if(RESERVED.every(other=>dist(color,other)>80))return color;}return '#11C6A0';}
function rollVisual(rng=Math.random){
 const p=rng();const type=p<.4?'fundo':p<.8?'borda':'ambos';
 const part=(kind)=>{
    const two=kind==='fundo'||rng()<.5;
    const c1=(kind==='fundo'&&!two)?pickSolidBackground(rng):randomColor(rng);
    const c2=two?secondColor(c1,rng):null;
    return {cor1:c1,cor2:c2};
 };
 return {type,fundo:type!=='borda'?part('fundo'):null,borda:type!=='fundo'?part('borda'):null};
}
async function execute(conn,sql,params=[]){return conn?(await conn.query(sql,params))[0]:query(sql,params);}
async function applyPurplePrimeVisual(cardId,discordId,{conn=null,rng=Math.random,onlyIfEmpty=true}={}){
 const rows=await execute(conn,'SELECT id,rarity,custom_background,fundo_cor1,fundo_cor2,borda_id FROM user_cards WHERE id=?',[cardId]);
 const card=rows?.[0];
 if(!card||String(card.rarity).trim().toLowerCase()!=='prime purple')throw Error('A carta não é Purple Prime.');
 if(onlyIfEmpty&&(card.borda_id||card.fundo_cor1||card.fundo_cor2||card.custom_background))return {skipped:true,reason:'Carta já tem cosméticos salvos.'};
 const visual=rollVisual(rng);
 if(visual.fundo){
   const {cor1,cor2}=visual.fundo;
   await execute(conn,'UPDATE user_cards SET fundo_cor1=?,fundo_cor2=?,custom_background=? WHERE id=?',[cor1,cor2,cor2?`${cor1}|${cor2}`:cor1,cardId]);
 }
 if(visual.borda){
   const {cor1,cor2}=visual.borda;
   // Bordas com uma cor ficam em cor1 E cor2 para o renderer antigo; a cor continua única.
   const stored2=cor2||cor1;
   const code=`PP-${cardId}-${Math.floor(rng()*1679616).toString(36).toUpperCase()}-${Date.now().toString(36)}`;
   const insert=await execute(conn,'INSERT INTO borda_codes(code,cor1,cor2,valor,usado,usado_por_discord_id,data_uso,exclusivo_card_id) VALUES(?,?,?,0,TRUE,?,NOW(),?) RETURNING id',[code,cor1,stored2,discordId,cardId]);
   const borderId=Array.isArray(insert)?insert[0]?.id:insert?.insertId;
   if(!borderId)throw Error('Falha ao gerar código da borda Purple Prime.');
   await execute(conn,'UPDATE user_cards SET borda_id=? WHERE id=?',[borderId,cardId]);
 }
 return {skipped:false,...visual};
}
module.exports={rollVisual,randomColor,secondColor,pickSolidBackground,applyPurplePrimeVisual,RESERVED};
