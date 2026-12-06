'use strict';
const {PermissionsBitField} = require('discord.js');
const svc=require('../services/tournamentV2');
const ui=require('./tournamentDiscordV2');
const admin=interaction => Boolean(interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)||interaction.member?.permissions?.has(PermissionsBitField.Flags.Administrator));
async function respondError(interaction,e){console.error('[torneio V2]',e);const payload={content:`❌ ${String(e.message||e).slice(0,1750)}`,ephemeral:true};if(interaction.deferred||interaction.replied)await interaction.editReply(payload).catch(()=>{});else await interaction.reply(payload).catch(()=>{});}
function option(i,method,name,defaultValue=null){return i.options?.[method]?.(name)??defaultValue;}
function parsePrizeJson(value){if(!value)return {};try{const data=JSON.parse(value);if(!data||typeof data!=='object'||Array.isArray(data))throw Error();return data;}catch(_){throw Error('Prêmios JSON inválidos. Exemplo: {"1":{"coins":1000,"fragments":5,"orbs":{"refino":1}}}');}}
function configFromOptions(interaction,legacy=false){
 const o=(method,name,defaultValue=null)=>option(interaction,method,name,defaultValue);
 const format=o('getString','formato','knockout');
 const name=o('getString','nome','Copa DreamTeam');
 const channel=o('getChannel','canal');
 let date=o('getString','data')||null;
 if(date&&/^\d{2}\/\d{2}\/\d{4}$/.test(date))date=date.split('/').reverse().join('-');
 const coins=[1,2,3].map((p,i)=>o('getInteger',`premio_${p}`,[1000,500,250][i]));
 const prizes=parsePrizeJson(o('getString','premios_json'));
 for(let i=0;i<3;i++){const n=String(i+1);if(prizes[n]?.coins==null)prizes[n]={...prizes[n],coins:coins[i]};}
 return {name,date,time:o('getString','horario'),format,max_teams:o('getInteger','max_times',8),channel_id:channel?.id||interaction.channelId,guild_id:interaction.guildId,
 game_duration_group:o('getInteger','minutos_grupos',3)*60,game_duration_ko:o('getInteger','minutos_mata',6)*60,game_duration_league:o('getInteger','minutos_liga',6)*60,
 double_round: Boolean(o('getBoolean','returno',false)),games_per_team:o('getInteger','jogos_por_time'),buy_in_pc:o('getInteger','buyin',0),prizes_json:prizes,
 prize_1st:coins[0],prize_2nd:coins[1],prize_3rd:coins[2]};
}
async function create(interaction){if(!admin(interaction))return interaction.reply({content:'🔒 Apenas administradores podem criar torneios.',ephemeral:true});await interaction.deferReply({ephemeral:true});try{
 const input=configFromOptions(interaction);const t=await svc.create(input);try{await ui.publishRegistration(interaction.client,t);}catch(e){return interaction.editReply({content:`✅ Torneio **#${t.id}** foi criado no banco, mas não consegui publicar em <#${t.channel_id}>: ${e.message}. Use /torneio publicar com ID ${t.id} depois de corrigir as permissões.`});}
 return interaction.editReply({content:`✅ **Torneio #${t.id}** criado! Inscrições em <#${t.channel_id}>.\nFormato: **${t.format}** · Buy-in: **${t.buy_in_pc} PC**.\nQuando quiser iniciar, use **/torneio iniciar id:${t.id}**.`});
}catch(e){return respondError(interaction,e);}}
async function start(interaction){if(!admin(interaction))return interaction.reply({content:'🔒 Apenas administradores podem iniciar torneios.',ephemeral:true});await interaction.deferReply({ephemeral:true});try{
 const id=option(interaction,'getInteger','id');const t=await svc.start(id);await interaction.editReply({content:`✅ **Torneio #${t.id} iniciado!** Sorteio e controle das partidas serão publicados no canal. Todos os inscritos serão avisados por DM quando possível.`});
 try{await ui.publishStarted(interaction.client,t);}catch(e){console.error('[torneio] publicação após início:',e);await interaction.followUp({content:`⚠️ Torneio iniciado no banco, mas houve erro de publicação: ${e.message}. Use **/torneio retomar id:${id}** para restaurar o controle.`,ephemeral:true});}
}catch(e){return respondError(interaction,e);}}
async function show(interaction){await interaction.deferReply({ephemeral:true});try{const id=option(interaction,'getInteger','id');const d=await svc.details(id);if(!d)return interaction.editReply('❌ Torneio não encontrado.');const t=d.tournament;return interaction.editReply({content:`🏆 **Torneio #${t.id} — ${t.name}**\n**Status:** ${t.status} · **Formato:** ${t.format}\n**Inscritos:** ${d.registrations.length}/${t.max_teams}\n**Partidas concluídas:** ${d.matches.filter(m=>m.status==='finished').length}/${d.matches.length}\n**Canal:** ${t.channel_id?`<#${t.channel_id}>`:'não configurado'}`});}catch(e){return respondError(interaction,e);}}
async function publish(interaction){if(!admin(interaction))return interaction.reply({content:'🔒 Apenas administradores.',ephemeral:true});await interaction.deferReply({ephemeral:true});try{const id=option(interaction,'getInteger','id');const t=await svc.get(id);if(!t)throw Error('Torneio não encontrado.');await ui.publishRegistration(interaction.client,t);return interaction.editReply(`✅ Embed de inscrições #${id} atualizado em <#${t.channel_id}>.`);}catch(e){return respondError(interaction,e);}}
async function restore(interaction){if(!admin(interaction))return interaction.reply({content:'🔒 Apenas administradores.',ephemeral:true});await interaction.deferReply({ephemeral:true});try{const id=option(interaction,'getInteger','id');const t=await svc.get(id);if(!t)throw Error('Torneio inexistente.');await ui.refreshControl(interaction.client,id);await ui.refreshRegistration(interaction.client,id);return interaction.editReply(`✅ Painel de controle do torneio #${id} restaurado. Se uma partida foi interrompida pelo Render, o botão **Retomar** aparecerá no canal.`);}catch(e){return respondError(interaction,e);}}
module.exports={admin,option,parsePrizeJson,configFromOptions,create,start,show,publish,restore};
