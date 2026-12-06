'use strict';
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags }=require('discord.js');
const {getConfig,setConfig}=require('../utils/guildConfig');
module.exports={
 data:new SlashCommandBuilder().setName('canalmitadas').setDescription('🚨 [ADM] Configure o canal de cartas incríveis e atuações 9,2+.')
  .setDMPermission(false).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption(o=>o.setName('canal').setDescription('Canal de anúncios (vazio = consultar)').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement).setRequired(false))
  .addBooleanOption(o=>o.setName('remover').setDescription('Desativar os anúncios deste servidor').setRequired(false)),
 async execute(interaction){
  if(!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
   return interaction.reply({content:'🔒 Somente administradores com Gerenciar Servidor podem configurar as mitadas.',flags:MessageFlags.Ephemeral});
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  try {
   if(interaction.options.getBoolean('remover')) {
    await setConfig(interaction.guildId,'canal_mitadas',null);
    return interaction.editReply('✅ Alertas de mitadas desativados neste servidor.');
   }
   const ch=interaction.options.getChannel('canal');
   if(!ch){const current=await getConfig(interaction.guildId,'canal_mitadas');
    return interaction.editReply(current?`🚨 Canal atual: <#${current}>. Mostro cartas Purple Prime ou com 2 atributos 97+, e JOJOSCORE 9,2+ em Torre, Desafio e Torneio.`:'🚨 Nenhum canal definido. Use `/canalmitadas canal:#seu-canal`.');}
   const me=interaction.guild.members.me || await interaction.guild.members.fetchMe();
   const perms=ch.permissionsFor(me);
   if(!perms?.has(['ViewChannel','SendMessages','EmbedLinks','AttachFiles']))
    return interaction.editReply('❌ Preciso de Ver Canal, Enviar Mensagens, Incorporar Links e Anexar Arquivos nesse canal.');
   await setConfig(interaction.guildId,'canal_mitadas',ch.id);
   return interaction.editReply(`✅ Canal das mitadas configurado: ${ch}. Só marcamos o dono da carta; não marcamos @everyone.`);
  } catch(e){ console.error('[canalmitadas]',e);return interaction.editReply('❌ Não foi possível salvar o canal. Confira as permissões e o banco.'); }
 }
};
