'use strict';
const {SlashCommandBuilder,EmbedBuilder}=require('discord.js');
const {query}=require('../database/connection');
const TOP=5;
const medals=['🥇','🥈','🥉','4️⃣','5️⃣'];
module.exports={
 data:new SlashCommandBuilder().setName('jojoscore').setDescription('🌟 Top 5 das maiores médias oficiais por posição (GK, VL, PV)'),
 async execute(interaction){
  await interaction.deferReply();
  try{
   const embed=new EmbedBuilder().setTitle('🌟 JOJOSCORE — TOP 5 OFICIAL').setColor(0x8B5CF6)
     .setDescription('Médias de **Desafios e Torneios**, por posição. Amistosos e Torre não entram no ranking.');
   for(const pos of ['GK','VL','PV']){
    const rows=await query(`SELECT card_id,MAX(card_name) AS card_name,ROUND(AVG(rating)::numeric,2) AS average,
        COUNT(*)::int AS games,MAX(rating) AS best, COUNT(*) FILTER (WHERE is_mvp)::int AS mvps FROM jojo_card_ratings WHERE position=?
        GROUP BY card_id ORDER BY AVG(rating) DESC,COUNT(*) DESC,card_id ASC LIMIT ?`,[pos,TOP]);
    const text=rows.length?rows.map((r,i)=>`${medals[i]} **${String(r.card_name).slice(0,35)}** · #${r.card_id} — **${Number(r.average).toFixed(2)}**/10 (${r.games} ${r.games===1?'jogo':'jogos'} · 🏆 ${Number(r.mvps)||0} MVPs)`).join('\n'):'Ainda não há notas oficiais nesta posição.';
    embed.addFields({name:`${pos==='GK'?'🧤':pos==='VL'?'🛡️':'⚽'} ${pos} · Top ${TOP}`,value:text.slice(0,1024),inline:false});
   }
   embed.setFooter({text:'JOJOSCORE v1 · Média por carta; a amostra é mostrada ao lado de cada nota.'});
   return interaction.editReply({embeds:[embed]});
  }catch(e){console.error('[jojoscore] comando:',e);return interaction.editReply('❌ Não foi possível consultar o JOJOSCORE. Confira a migração SQL de 20261103.');}
 }
};
