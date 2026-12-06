// Manual, idempotent one-card repair. Execute only after your admin checks KNK #965.
require('dotenv').config();
const {connectDB,query,pool}=require('../src/database/connection');
const {applyPurplePrimeVisual}=require('../src/utils/purplePrimeVisual');
(async()=>{await connectDB();const conn=await pool.getConnection();try{
 await conn.beginTransaction();
 const [rows]=await conn.query('SELECT id,discord_id,player_name,rarity,custom_background,fundo_cor1,fundo_cor2,borda_id FROM user_cards WHERE id=? FOR UPDATE',[965]);
 const card=rows?.[0];
 if(!card||!String(card.player_name).toLowerCase().includes('knk')||String(card.rarity).toLowerCase()!=='prime purple')throw Error('KNK #965 não encontrada com raridade Purple Prime; nenhuma alteração.');
 const result=await applyPurplePrimeVisual(965,card.discord_id,{conn,onlyIfEmpty:true});
 await conn.commit();console.log(result.skipped?'KNK #965 já possui cosméticos; nenhuma alteração.':'KNK #965 recebeu apenas o cosmético faltante:',result);
 }catch(e){await conn.rollback();throw e}finally{conn.release();}
})().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1)});
