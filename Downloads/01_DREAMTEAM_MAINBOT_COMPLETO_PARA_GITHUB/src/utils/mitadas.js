'use strict';
/** Canal de grandes cartas e partidas com JOJOSCORE 9,2+, opt-in por servidor.
 * Falha no anúncio nunca interfere em partidas, premiações ou inventários.
 */
// Carregamento tardio: não força uma conexão/driver ao importar comandos.
const db = () => require('../database/connection');
let client = null;
const setClient = value => { client = value; };
const ROLES = {
    GK: [['POS','posicionamento'],['SAI','saidaDeBola'],['DEF','defesa'],['DRI','drible']],
    VL: [['DEF','defesa'],['DRI','drible'],['PAS','passe'],['FIN','finalizacao']],
    PV: [['POS','posicionamento'],['DRI','drible'],['PAS','passe'],['FIN','finalizacao']]
};
const parseStats = raw => {
    if (raw && typeof raw === 'object') return raw;
    try { return JSON.parse(raw || '{}') || {}; } catch { return {}; }
};
function cardStats(card) {
    const stats = parseStats(card.stats);
    return (ROLES[String(card.position||'').toUpperCase()] || ROLES.VL)
        .map(([name,field]) => ({name,value:Number(stats[field] ?? card[field] ?? 0)}));
}
function cardReasons(card) {
    const stats = cardStats(card);
    const over97 = stats.filter(a => a.value >= 97).length;
    const over99 = stats.filter(a => a.value === 99).length;
    const reasons = [];
    if (['prime purple','purple prime','prime_purple'].includes(String(card.rarity||'').toLowerCase())) reasons.push('💎 Purple Prime');
    if (over99 >= 2) reasons.push('🔥 Dois atributos 99');
    else if (over97 >= 2) reasons.push('✨ Dois atributos 97+');
    return reasons;
}
function ratingReasons(entry) {
    return Number.isFinite(Number(entry.rating)) && Number(entry.rating) >= 9.2;
}
async function configuredTargets(guildId, ownerId) {
    if (!client) return [];
    let configs = [];
    try {
        if (guildId) {
            const { getConfig } = require('./guildConfig');
            const ch = await getConfig(String(guildId), 'canal_mitadas');
            if (ch) configs = [{guild_id:String(guildId),valor:ch}];
        } else {
            configs = await db().query("SELECT guild_id,valor FROM guild_config WHERE chave='canal_mitadas' AND valor IS NOT NULL");
        }
    } catch (err) { console.warn('[mitadas] configuração indisponível:', err.message); return []; }
    const targets = [];
    for (const cfg of configs) {
        const guild = client.guilds.cache.get(String(cfg.guild_id));
        if (!guild) continue;
        // Uma carta só deve ser anunciada em servidores dos quais o dono participa.
        if (!guildId) {
            try { await guild.members.fetch(String(ownerId)); }
            catch { continue; }
        }
        try {
            const channel = await client.channels.fetch(String(cfg.valor));
            if (channel?.send && String(channel.guildId)===String(guild.id)) targets.push({guild,channel});
        } catch (err) { console.warn('[mitadas] canal indisponível:',err.message); }
    }
    return targets;
}
async function sendOnce(guildId,eventKey,channel,payload) {
    const rows = await db().query(`INSERT INTO mitadas_announcements(guild_id,event_key)
      VALUES(?,?) ON CONFLICT (guild_id,event_key) DO NOTHING RETURNING event_key`,[guildId,eventKey]);
    if (Number(rows?.affectedRows ?? rows?.rowCount ?? 0) !== 1) return false;
    try { await channel.send(payload); return true; }
    catch (err) {
        await db().query('DELETE FROM mitadas_announcements WHERE guild_id=? AND event_key=?',[guildId,eventKey]).catch(()=>{});
        throw err;
    }
}
async function announceCard(cardId,ownerId,{eventKey,guildId}={}) {
    if (!client || !cardId || !ownerId) return 0;
    const rows=await db().query('SELECT * FROM user_cards WHERE id=? AND discord_id=?',[Number(cardId),String(ownerId)]);
    const card=rows[0]; if(!card)return 0;
    const reasons=cardReasons(card);if(!reasons.length)return 0;
    const targets=await configuredTargets(guildId,ownerId);
    if(!targets.length)return 0;
    const { EmbedBuilder, AttachmentBuilder }=require('discord.js');
    const embed=new EmbedBuilder().setTitle('🚨 CARTA MONSTRUOSA ENCONTRADA!')
        .setColor(0x8B5CF6).setDescription(`🎴 **${String(card.player_name||'Carta').slice(0,90)}** · **#${card.id}**\n`+
        `📍 ${card.position} · 💎 ${card.rarity} · ⭐ ${card.overall_rating} OVR\n`+reasons.join(' · '))
        .addFields({name:'📊 Atributos',value:cardStats(card).map(s=>`**${s.name}** ${s.value}`).join(' · ')});
    let picture=null;
    try {
        const {generateSimpleCardImage}=require('./simpleImageGenerator');
        const bytes=await generateSimpleCardImage({...card,overall:Number(card.overall_rating)});
        if(bytes){picture=new AttachmentBuilder(bytes,{name:`mitada-${card.id}.png`});embed.setImage(`attachment://mitada-${card.id}.png`);}
    } catch (err) {console.warn('[mitadas] imagem da carta indisponível:',err.message);}
    let total=0;
    for(const {guild,channel} of targets) {
        try {if(await sendOnce(guild.id,String(eventKey||`carta:${cardId}`).slice(0,160),channel,
            {content:`<@${ownerId}>`,embeds:[embed],...(picture?{files:[picture]}:{}),allowedMentions:{users:[String(ownerId)]}}))total++;}
        catch(err){console.warn('[mitadas] carta não anunciada:',err.message);}
    }
    return total;
}
async function announcePerformance({matchKey,mode,guildId,entries,owners}) {
    if(!client || !matchKey || !entries || !owners || !['torre','desafio','torneio'].includes(mode)) return 0;
    const chosen=entries.filter(e=>ratingReasons(e)&&owners[e.side]&&Number(e.cardId)>0);
    if(!chosen.length)return 0;
    const {EmbedBuilder}=require('discord.js');
    let total=0;
    for(const e of chosen) {
        const ownerId=String(owners[e.side]);
        const targets=await configuredTargets(guildId,ownerId);
        const lines=[['⚽ Gols',e.goals],['🎯 Assistências',e.assists],['🅿️ Passes',e.passes],['🌀 Dribles',e.dribbles],
            ['🧤 Defesas',e.saves],['🛡️ Bloqueios',e.blocks],['🥅 Finalizações',e.shots],['❌ Chutes para fora',e.misses]]
            .filter(([,n])=>Number(n)>0).map(([label,n])=>`${label}: **${n}**`);
        const embed=new EmbedBuilder().setTitle('🌟 ATUAÇÃO DE LUXO!')
            .setColor(0xEAB308)
            .setDescription(`🎴 **${String(e.name||'Jogador').slice(0,75)}** · ${e.position} · Carta #${e.cardId}\n`+
             `⭐ **JOJOSCORE ${Number(e.rating).toFixed(1)} / 10**${e.isMvp?' 🏆 MVP':''}\n`+
             `🏟️ ${ {desafio:'Desafio oficial',torneio:'Torneio',torre:'Torre',amistoso:'Amistoso'}[mode]||mode}`)
            .addFields({name:'📊 Desempenho',value:(lines.join('\n')||'Atuação consistente e decisiva.').slice(0,1024)});
        for(const {guild,channel} of targets) {
            try {if(await sendOnce(guild.id,`jojo:${matchKey}:${e.cardId}`.slice(0,160),channel,
                {content:`<@${ownerId}>`,embeds:[embed],allowedMentions:{users:[ownerId]}}))total++;}
            catch(err){console.warn('[mitadas] atuação não anunciada:',err.message);}
        }
    }
    return total;
}
const notifyCard = (id,owner,opts) => {Promise.resolve().then(()=>announceCard(id,owner,opts)).catch(err=>console.warn('[mitadas] carta:',err.message));};
const notifyPerformance=(params)=>{Promise.resolve().then(()=>announcePerformance(params)).catch(err=>console.warn('[mitadas] performance:',err.message));};
module.exports={setClient,cardStats,cardReasons,ratingReasons,announceCard,announcePerformance,notifyCard,notifyPerformance};
