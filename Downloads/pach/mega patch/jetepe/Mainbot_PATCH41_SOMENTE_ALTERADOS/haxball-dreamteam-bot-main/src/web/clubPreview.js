'use strict';
// Exibe somente titulares e estatísticas públicas; nunca o inventário privado.
const {query}=require('../database/connection');
const valid=id=>/^\d{15,22}$/.test(String(id||''));
const powers=require('../utils/orbs').POWER;
async function load(id){
 if(!valid(id)){const e=Error('ID do jogador inválido.');e.httpStatus=400;throw e;}
 const teams=await query('SELECT name,owner_discord_id,wins,losses,goals_for,goals_against,gk_card_id,vl_card_id,pv_card_id FROM teams WHERE owner_discord_id=? LIMIT 1',[id]);
 if(!teams.length){const e=Error('Este jogador não tem clube escalado.');e.httpStatus=404;throw e;}
 const t=teams[0],ids=[t.gk_card_id,t.vl_card_id,t.pv_card_id].filter(x=>Number(x)>0);
 const cards=ids.length?await query(`SELECT id,player_name,position,rarity,overall_rating,stats,posicionamento,saidaDeBola,defesa,drible,passe,finalizacao,games_played,goals,assists,goals_conceded,clean_sheets,purple_power,habilidade_equipada FROM user_cards WHERE discord_id=? AND id IN (${ids.map(()=>'?').join(',')})`,[id,...ids]):[];
 const players=await query('SELECT discord_id,username FROM players WHERE discord_id=? LIMIT 1',[id]);
 const readStats=c=>{let s=c.stats||{};if(typeof s==='string')try{s=JSON.parse(s);}catch{s={};}return Object.fromEntries(['posicionamento','saidaDeBola','defesa','drible','passe','finalizacao'].map(k=>[k,Math.max(0,Math.min(99,Number(c[k]??s[k])||0))]));};
 return {id:String(id),name:String(players[0]?.username||'Jogador').slice(0,80),team:{name:String(t.name||'Clube').slice(0,90),wins:Number(t.wins)||0,losses:Number(t.losses)||0,goalsFor:Number(t.goals_for)||0,goalsAgainst:Number(t.goals_against)||0},cards:cards.map(c=>({id:Number(c.id),name:String(c.player_name||'Carta').slice(0,80),position:c.position,rarity:c.rarity,overall:Number(c.overall_rating),stats:readStats(c),performance:{games:Number(c.games_played)||0,goals:Number(c.goals)||0,assists:Number(c.assists)||0,goalsConceded:Number(c.goals_conceded)||0,cleanSheets:Number(c.clean_sheets)||0},ability:String(c.habilidade_equipada||'').slice(0,100),power:c.purple_power&&powers[c.purple_power]?{name:powers[c.purple_power].name,summary:powers[c.purple_power].summary}:null}))};
}
module.exports={load};
