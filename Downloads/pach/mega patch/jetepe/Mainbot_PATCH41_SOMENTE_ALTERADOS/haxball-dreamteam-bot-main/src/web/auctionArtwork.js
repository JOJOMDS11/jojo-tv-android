'use strict';
// Anúncio público: imagem derivada somente do snapshot público do leilão,
// sem consultar inventário de outro usuário.
const {query}=require('../database/connection');
async function renderAuctionArt(id,client,deps={}){
 if(!/^\d{8,22}$/.test(String(id)))return null;
 const guilds=require('./auctionTarget').visibleAuctionGuilds(client);
 if(!guilds.length)return null;
 const q=deps.query||query;
 const rows=await q(`SELECT card_snapshot,image_url FROM card_auctions WHERE auction_id=?
  AND status='active' AND ends_at>NOW() AND item_type<>'orb'
  AND (guild_id=ANY(?::text[]) OR guild_id IS NULL) LIMIT 1`,[id,guilds]);
 if(!rows.length)return null;
 let snap=rows[0].card_snapshot||{};if(typeof snap==='string')try{snap=JSON.parse(snap);}catch{snap={};}
 if(!snap.player_name||!snap.overall_rating)return null;
 const render=deps.render||require('../utils/simpleImageGenerator').generateSimpleCardImage;
 const build=deps.build||require('../utils/cardImage').buildCardImageData;
 try{const output=await render(build(snap));
  if(Buffer.isBuffer(output)&&output.length>=50&&output.length<=2_000_000)return output;
 }catch(e){console.warn('[Auction image regeneration]',String(e.message||e).slice(0,150));}
 // Never fetch arbitrary URLs supplied by the browser. Image URL is stored by the official Discord auction publisher.
 const link=String(rows[0].image_url||'');
 if(/^https:\/\/cdn\.discordapp\.com\/attachments\/[0-9]+\/[0-9]+\/[^?#]+(?:\?[^#]*)?$/.test(link)){
  const fetcher=deps.fetch||globalThis.fetch;
  if(typeof fetcher==='function')try{
   const response=await fetcher(link,{signal:AbortSignal.timeout(5000),redirect:'error'});
   if(response.ok&&String(response.headers.get('content-type')||'').startsWith('image/png')&&Number(response.headers.get('content-length')||0)<=2_000_000){
    const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>=50&&bytes.length<=2_000_000)return bytes;
   }
  }catch(e){console.warn('[Auction official Discord image]',String(e.message||e).slice(0,100));}
 }
 return null;
}
module.exports={renderAuctionArt};
