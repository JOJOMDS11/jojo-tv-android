const {SlashCommandBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,AttachmentBuilder}=require('discord.js');
const {query}=require('../database/connection');
const { getCardById } = require('../database/models/card');
const { generateSimpleCardImage } = require('../utils/simpleImageGenerator');
const { convertAvatarCode } = require('../utils/avatarConverter');
const orbs=require('../utils/orbs');

function buildInventoryText(counts){
 return `🎒 **Suas Orbs:**\n${Object.values(orbs.ORBS).map(o=>`${o.name}: **${counts[o.code]||0}**\n↳ Usa em **${o.useOn}** · ${o.effect}`).join('\n\n')}\n\n🧩 Compre com fragmentos em \`/torre lojaorbs\` ou encontre drops e ofertas do Mercador.`;
}

// A imagem segue o mesmo renderizador simples de /obter e /mostrarcarta.
// Os atributos e o poder são lidos DEPOIS de o uso da Orb ser confirmado no banco.
const STAT_FIELDS = {
  GK: [['posicionamento','📍 POS'], ['saidaDeBola','🧤 SAI'], ['defesa','🛡️ DEF'], ['drible','⚽ DRI']],
  VL: [['defesa','🛡️ DEF'], ['drible','⚽ DRI'], ['passe','🎯 PAS'], ['finalizacao','🥅 FIN']],
  PV: [['posicionamento','📍 POS'], ['drible','⚽ DRI'], ['passe','🎯 PAS'], ['finalizacao','🥅 FIN']]
};
function currentStatsText(card, outcome=null){
  const stats=orbs.parseStats(card);
  const previous=outcome?.statsBefore || {};
  const fields=STAT_FIELDS[String(card.position||'').toUpperCase()] || [];
  const values=fields.map(([key,label])=>{
    const value=Number(stats[key] ?? card[key]);
    if(!Number.isFinite(value)) return null;
    const oldValue=Number(previous[key]);
    if(outcome && Number.isFinite(oldValue) && value !== oldValue){
      const sign = value > oldValue ? '🟢 ↑' : '🔴 ↓';
      return `${label}: **${oldValue} → ${value}** ${sign}`;
    }
    return `${label}: **${value}**`;
  }).filter(Boolean);
  return values.length ? values.join('\n') : 'Atributos não disponíveis.';
}

async function buildOrbCardPreview(card,outcome=null){
  if(!card) return {};
  const rarityColors={'Bagre':0x6b7280,'Médio':0x3b82f6,'GOAT':0xf59e0b,'Prime':0x8b5cf6,'Prime Purple':0x9333ea};
  const embed = new EmbedBuilder()
    .setColor(rarityColors[card.rarity] || 0xfacc15)
    .setTitle(`🎴 ${card.player_name} · #${card.id}`)
    .setDescription([
      `📍 **Posição:** ${card.position}`,
      `💎 **Raridade:** ${card.rarity}`,
      `⭐ **OVR:** ${card.overall_rating}`
    ].join('\n'))
    .addFields(
      {name:'📊 Atributos atuais',value:currentStatsText(card,outcome),inline:false},
      {name:'🧪 Uso das Orbs',value:orbs.orbUsageSummary(card),inline:false}
    );
  const power=orbs.powerLine(card);
  if(power) embed.addFields({name:'💜 Poder Purple',value:power,inline:false});

  try{
    let customBackground=card.custom_background || null;
    if(card.fundo_cor1 && card.fundo_cor2) customBackground=`${card.fundo_cor1}|${card.fundo_cor2}`;
    else if(card.fundo_cor1) customBackground=card.fundo_cor1;
    const imageBuffer=await generateSimpleCardImage({
      player_name:card.player_name,
      avatar:convertAvatarCode(card.avatar || card.template_avatar),
      overall:card.overall_rating,
      rarity:card.rarity,
      borda_cor1:card.borda_cor1,
      borda_cor2:card.borda_cor2,
      custom_background:customBackground
    });
    if(imageBuffer){
      const safeName=String(card.player_name || 'carta').replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,50);
      const attachment=new AttachmentBuilder(imageBuffer,{name:`orb_${safeName}_${card.id}.png`});
      embed.setImage(`attachment://${attachment.name}`);
      return {embed,attachment};
    }
    console.warn(`[orb] O renderizador não retornou imagem da carta #${card.id}.`);
  }catch(imageError){
    // A Orb já foi consumida e confirmada. Nunca apresentar falha do uso por erro visual.
    console.warn(`[orb] Não foi possível gerar a imagem da carta #${card.id}:`,imageError?.message || imageError);
  }
  return {embed};
}

module.exports={
 data:new SlashCommandBuilder().setName('orb').setDescription('🧪 Inventário e uso único das Orbs.')
 .addSubcommand(s=>s.setName('inventario').setDescription('Ver suas Orbs guardadas.'))
 .addSubcommand(s=>s.setName('usar').setDescription('Usar uma Orb numa carta sua (uma tentativa por carta).')
   .addStringOption(o=>o.setName('orbe').setDescription('Orbe que deseja consumir').setRequired(true).addChoices(...Object.values(orbs.ORBS).map(x=>({name:orbs.orbChoiceName(x),value:x.code}))))
   .addIntegerOption(o=>o.setName('carta').setDescription('ID da carta que receberá a Orb').setRequired(true).setMinValue(1)))
 .addSubcommand(s=>s.setName('chances').setDescription('Ver chances e poderes das três Orbs.')),
 async execute(interaction){
  await interaction.deferReply({ephemeral:true});
  try{
   await orbs.ensureOrbSchema(); const sub=interaction.options.getSubcommand();
   if(sub==='inventario'){
     const counts=Object.fromEntries((await orbs.listInventory(interaction.user.id)).map(x=>[x.orb_code,Number(x.quantity)]));
     return interaction.editReply(buildInventoryText(counts));
   }
   if(sub==='chances'){
     return interaction.editReply({embeds:[new EmbedBuilder().setTitle('🧪 Guia das Orbs').setColor(0x9333ea)
       .setDescription('Cada tipo de Orb pode ser usado **uma vez por carta**, mesmo quando falha. O uso acompanha a carta após a venda.\n\n'+Object.values(orbs.ORBS).map(o=>`**${o.name}**\nUsa em: **${o.useOn}**\n${o.effect}`).join('\n\n')+'\n\nA Purple Orbe desperta um poder aleatório da posição. Após o despertar, a posição fica travada.')
       .addFields(...['GK','VL','PV'].map(role=>({name:role,value:Object.values(orbs.POWER).filter(p=>p.role===role).map(p=>`${p.name} — ${p.summary}`).join('\n'),inline:false})))]});
   }
   const cardId=interaction.options.getInteger('carta');
   const rows=await query('SELECT id,discord_id,player_name,position,rarity,overall_rating,purple_power,orb_chance_used,orb_corruption_used,orb_exalted_used FROM user_cards WHERE id=?',[cardId]);
   const card=rows[0];
   if(!card||String(card.discord_id)!==String(interaction.user.id))return interaction.editReply('❌ Essa carta não pertence a você.');
   const code=interaction.options.getString('orbe');const orb=orbs.ORBS[code];
   if(card[orb.flag])return interaction.editReply('❌ Essa Orb já foi utilizada nesta carta.');
   if(code==='purple'&&(!orbs.isPurple(card)||card.purple_power))return interaction.editReply('❌ A Purple Orbe só desperta uma Prime Purple sem poder.');
   if(code==='refino'&&orbs.isPurple(card))return interaction.editReply('❌ Uma Prime Purple não pode receber Refino.');
   if(code==='wock'&&String(card.rarity).toLowerCase()!=='prime')return interaction.editReply('❌ O Wock só pode ser usado em Prime comum.');
   const counts=await orbs.listInventory(interaction.user.id);
   if(!counts.some(x=>x.orb_code===code&&Number(x.quantity)>0))return interaction.editReply('❌ Você não tem essa Orb disponível.');
   const row=new ActionRowBuilder().addComponents(
     new ButtonBuilder().setCustomId(`orb_confirm|${interaction.user.id}|${cardId}|${code}`).setLabel('Consumir Orb — confirmar').setStyle(ButtonStyle.Danger),
     new ButtonBuilder().setCustomId(`orb_cancel|${interaction.user.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
   );
   return interaction.editReply({content:`⚠️ **Confirmação irreversível**\n${orb.name} · usa em **${orb.useOn}**\n${orb.effect}\n\nCarta: **${card.player_name}** (#${cardId}, ${card.rarity} ${card.overall_rating} OVR).\nA Orb e o direito de uso serão gastos mesmo que nada aconteça.`,components:[row]});
  }catch(e){console.error('[orb]',e);return interaction.editReply(`❌ ${e.message||'Falha ao consultar Orbs.'}`);}
 },
 async handleButton(interaction){
  const [act,userId,id,code]=interaction.customId.split('|');
  if(userId!==interaction.user.id)return interaction.reply({content:'❌ Confirmação de outro jogador.',ephemeral:true});
  await interaction.deferUpdate();
  if(act==='orb_cancel')return interaction.editReply({content:'❌ Utilização cancelada. Nenhuma Orb consumida.',components:[]});
  try{
   const result=await orbs.useOrb(userId,Number(id),code);
   const messages={nothing:'💨 Nada aconteceu.',upgraded:`⭐ Evoluiu para ${result.rarityAfter}!`,purple:'💜 SUA PRIME VIROU PURPLE PRIME!',penalty:'💔 Atributos reduzidos.',awakened:`💜 Poder despertado: **${orbs.POWER[result.power]?.name}** — ${orbs.POWER[result.power]?.summary}`};
   const baseText = `${orbs.ORBS[code].name} usada na carta #${id}.\n${messages[result.result]}\n**${result.rarityBefore} ${result.overallBefore} → ${result.rarityAfter} ${result.overallAfter} OVR**`;
   // Em qualquer resultado de Refino, Wock ou Purple, inclusive "nada aconteceu",
   // mostre a carta atualizada. Nunca tente consumir novamente se o preview falhar.
   let preview={};
   try{
      const updatedCard=await getCardById(Number(id),userId);
      preview=await buildOrbCardPreview(updatedCard,result);
   }catch(previewError){
      console.warn(`[orb] Uso confirmado, mas não foi possível consultar a carta #${id}:`,previewError?.message || previewError);
   }
   if (result.rarityAfter !== result.rarityBefore || result.result === 'upgraded') {
      require('../utils/mitadas').notifyCard(Number(id),userId,{eventKey:`orb:${id}:${code}`,guildId:interaction.guildId});
   }
   const publicPayload = {
      content:`<@${userId}> · ${baseText}`,
      embeds:preview.embed?[preview.embed]:[],
      files:preview.attachment?[preview.attachment]:[],
      allowedMentions:{users:[]}
   };
   try {
      if (!interaction.channel?.send) throw Error('Canal indisponível');
      await interaction.channel.send(publicPayload);
      return interaction.editReply({content:`✅ Orb consumida! **Saldo de ${orbs.ORBS[code].name}: ${result.remainingOrbs}**. Resultado publicado no canal.`,embeds:[],components:[]});
   } catch (publishError) {
      console.warn('[orb] Consumo confirmado, mas publicação pública falhou:',publishError?.message);
      return interaction.editReply({content:`⚠️ Orb consumida e carta atualizada, mas não consegui publicar no canal. **Saldo: ${result.remainingOrbs}**.\n${baseText}`,embeds:preview.embed?[preview.embed]:[],files:preview.attachment?[preview.attachment]:[],components:[]});
   }
  }catch(e){console.error('[orb confirm]',e);return interaction.editReply({content:`❌ ${e.message}`,components:[]});}
 }
};
