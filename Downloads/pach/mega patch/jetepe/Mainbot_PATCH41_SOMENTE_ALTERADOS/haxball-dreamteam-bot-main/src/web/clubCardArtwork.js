'use strict';
const {query}=require('../database/connection');
async function renderPublicClubCard(owner,cardId,deps={}){
 if(!/^\d{15,22}$/.test(String(owner))||!/^[1-9]\d{0,9}$/.test(String(cardId)))return null;
 const q=deps.query||query;
 const rows=await q(`SELECT uc.* FROM teams t JOIN user_cards uc
  ON uc.discord_id=t.owner_discord_id AND uc.id IN (t.gk_card_id,t.vl_card_id,t.pv_card_id)
  WHERE t.owner_discord_id=? AND uc.id=? LIMIT 1`,[owner,Number(cardId)]);
 if(!rows.length)return null;
 const render=deps.render||require('../utils/simpleImageGenerator').generateSimpleCardImage;
 const build=deps.build||require('../utils/cardImage').buildCardImageData;
 const image=await render(build(rows[0]));
 return Buffer.isBuffer(image)&&image.length>50&&image.length<=2_000_000?image:null;
}
module.exports={renderPublicClubCard};
