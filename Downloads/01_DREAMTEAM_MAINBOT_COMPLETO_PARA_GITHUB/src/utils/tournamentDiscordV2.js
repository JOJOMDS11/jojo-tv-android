'use strict';
const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,PermissionFlagsBits,AttachmentBuilder} = require('discord.js');
const service=require('../services/tournamentV2');
const {runMatchCore}=require('./matchSimulator');
const {applyTeamBonuses}=require('./matchBonuses');
const {generateMatchStartField}=require('./matchStartFieldGenerator');
const {generateGoalCelebration,generateOwnGoalCelebration}=require('./goalCelebrationGenerator');
const {createCommentator,summarizeMatch}=require('./amistosoCommentary');
const {buildDesafiarLiveEmbed}=require('../commands/desafiar');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const safe=v=>String(v||'').replace(/[@`]/g,'').slice(0,70);
const money=n=>Number(n||0).toLocaleString('pt-BR');
const ownerMention=id=> /^\d{15,32}$/.test(String(id))?`<@${id}>`:'jogador';
const labelPhase=x=>({league:'Liga',mini_league:'Triangular',groups:'Fase de grupos',playin:'Play-in',knockout:'Mata-mata',third:'Terceiro lugar',final:'Grande final',podium:'Pódio',finished:'Encerrado'})[x]||x;
const btn=(id,title,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(title.slice(0,80)).setStyle(style);
const actions = arr=>[new ActionRowBuilder().addComponents(...arr)];
const admin=i=>Boolean(i.memberPermissions?.has(PermissionFlagsBits.Administrator)||i.member?.permissions?.has(PermissionFlagsBits.Administrator));
function formatPrizes(t){return [1,2,3].map(place=>{const p=service.prizeByPlace(t,place);return `${['🥇','🥈','🥉'][place-1]} ${p.coins?`${money(p.coins)} PC`:''}${p.fragments?` · ${p.fragments} 🧩`:''}${Object.entries(p.orbs).map(([k,v])=>` · ${v} ${k==='purple'?'Purple Orbe':k==='wock'?'Wock':'Refino'}`).join('')}`;}).join('\n').slice(0,1024);}
async function channelFor(client,t){if(!t.channel_id)throw Error('Configure o ID do canal do torneio.');const c=await client.channels.fetch(String(t.channel_id));if(!c||typeof c.send!=='function')throw Error('Canal do torneio indisponível para o bot.');return c;}
async function editOrSend(channel,messageId,payload){if(messageId){try{const msg=await channel.messages.fetch(String(messageId));return await msg.edit(payload);}catch(e){console.warn('[torneio] mensagem antiga indisponível',e.message);}}return channel.send(payload);}
function registrationEmbed(t,n){return new EmbedBuilder().setColor(0x7951D6).setTitle(`🏆 TORNEIO #${t.id} — ${safe(t.name)}`).setDescription(`**Torneio de JojosTeamLegends**\n\n📋 Inscrições por botão · ⏰ Data/horário são informativos; o ADM inicia manualmente.`).addFields(
{name:'📅 Data · Hora',value:`${t.date||'A definir'} · ${t.time||'A definir'}`,inline:true},
{name:'⚽ Formato',value:(service.FORMATS[t.format]||t.format)==='groups'?'Grupos + Mata-mata':labelPhase(service.FORMATS[t.format]||t.format),inline:true},
{name:'👥 Inscritos',value:`${n}/${t.max_teams} times`,inline:true},
{name:'🎮 Duração simulada',value:`Grupos ${Math.floor(t.game_duration_group/60)}min · Mata-mata ${Math.floor(t.game_duration_ko/60)}min · Liga ${Math.floor(t.game_duration_league/60)}min`,inline:false},
{name:'💰 Entrada',value:Number(t.buy_in_pc)?`${money(t.buy_in_pc)} PC (cobrança ao inscrever)`:'Gratuita',inline:true},
{name:'🎁 Prêmios',value:formatPrizes(t),inline:true},
{name:'🚦 Situação',value:t.status==='upcoming'?'🟢 Inscrições abertas':t.status==='finished'?'🏆 Finalizado':'🔒 Inscrições encerradas',inline:false}
).setFooter({text:`DreamTeam • Torneio #${t.id} · Botões ativos mesmo após reiniciar`});}
function joinButtons(t){return actions([btn(`tv2:join:${t.id}`,'🎮 Inscrever meu time',ButtonStyle.Primary).setDisabled(t.status!=='upcoming'),btn(`tv2:list:${t.id}`,'👥 Participantes'),btn(`tv2:rules:${t.id}`,'📋 Regras')]);}
async function publishRegistration(client,t){const c=await channelFor(client,t);const r=await service.registrations(t.id);const msg=await editOrSend(c,t.announcement_message_id,{embeds:[registrationEmbed(t,r.length)],components:joinButtons(t),allowedMentions:{parse:[]}});if(String(msg.id)!==String(t.announcement_message_id))await service.setMessages(t.id,{announcement_message_id:msg.id});return msg;}
async function refreshRegistration(client,id){const t=await service.get(id);if(t?.announcement_message_id)return publishRegistration(client,t);return null;}
function entryMap(d){return new Map(d.entries.map(e=>[Number(e.team_id),e]));}
function showMatch(m,entryByTeam){const a=entryByTeam.get(Number(m.team1_id)),b=entryByTeam.get(Number(m.team2_id));const status=m.status==='finished'?`✅ ${m.score1} × ${m.score2}`:m.status==='running'?'🔴 AO VIVO':m.status==='ready_resume'?'⏯️ Retomar':'⏳';return `**#${m.match_no}** ${safe(a?.team_name||m.team1_id)} × ${safe(b?.team_name||m.team2_id)} · ${status}`;}
function stageStandings(d){const meta=service.parseJson(d.tournament.stage_meta);const entries=d.entries;const text=[];
if(d.tournament.stage_key==='groups'){
 for(const [code,ids] of Object.entries(meta.groups||{})){const s=require('./tournamentScheduleV2').standings(ids,d.matches.filter(m=>m.phase==='groups'&&m.group_code===code));text.push(`**Grupo ${code}**\n`+s.map((t,i)=>`${i+1}. ${safe(entries.find(e=>Number(e.team_id)===Number(t.team_id))?.team_name)} · ${t.pts} pts · SG ${t.sg>=0?'+':''}${t.sg}`).join('\n'));}
}else if(['league','mini_league'].includes(d.tournament.stage_key)){const s=require('./tournamentScheduleV2').standings(entries.map(e=>e.team_id),d.matches.filter(m=>m.phase===d.tournament.stage_key));text.push(s.map((t,i)=>`${i+1}. ${safe(entries.find(e=>Number(e.team_id)===Number(t.team_id))?.team_name)} · ${t.pts} pts · SG ${t.sg>=0?'+':''}${t.sg}`).join('\n'));}
return text.join('\n\n').slice(0,1024);
}
async function controlPayload(d){const t=d.tournament,em=entryMap(d);const remaining=d.matches.find(m=>m.status!=='finished');
 const embed=new EmbedBuilder().setColor(t.status==='finished'?0x2ECC71:0x7951D6).setTitle(`🏆 TORNEIO #${t.id} — ${safe(t.name)}`).setDescription(`**${labelPhase(t.stage_key)}** · ${d.matches.filter(m=>m.status==='finished').length}/${d.matches.length} partidas concluídas\n\n${remaining?`➡️ **PRÓXIMA:** ${showMatch(remaining,em)}`:'🏆 Campeonato concluído!'}`)
 .setFooter({text:`Controle permanente · Apenas a administração pode iniciar partidas`});
 const standings=stageStandings(d);if(standings)embed.addFields({name:'📊 Classificação',value:standings,inline:false});
 const recent=d.matches.slice(-10).map(m=>showMatch(m,em)).join('\n');if(recent)embed.addFields({name:'📋 Últimos confrontos',value:recent.slice(0,1024),inline:false});
 if(t.status==='finished'){
  const places=service.parseJson(t.stage_meta).podium||{};
  embed.addFields({name:'🏆 Pódio',value:[1,2,3].filter(p=>places[p]).map(p=>`${['','🥇','🥈','🥉'][p]} ${safe(em.get(Number(places[p]))?.team_name||places[p])}`).join('\n')||'Torneio finalizado'});
 }
 const buttons=t.status==='ongoing'&&remaining ? actions([btn(`tv2:play:${t.id}:${remaining.id}`,remaining.status==='ready_resume'?`⏯️ Retomar partida #${remaining.match_no}`:remaining.status==='running'?'🔴 Partida em andamento':`⚽ ${d.matches.some(m=>m.status==='finished')?'Próxima':'Iniciar'} partida #${remaining.match_no}`,ButtonStyle.Success).setDisabled(remaining.status==='running')]) : [];
 return {embeds:[embed],components:buttons,allowedMentions:{parse:[]}};
}
async function refreshControl(client,id){const d=await service.details(id);if(!d||d.tournament.status==='upcoming')return null;const c=await channelFor(client,d.tournament);const payload=await controlPayload(d);const msg=await editOrSend(c,d.tournament.control_message_id,payload);if(String(msg.id)!==String(d.tournament.control_message_id)){await service.setMessages(id,{control_message_id:msg.id});await msg.pin().catch(()=>{});}return msg;}
async function animateDraw(client,t){const c=await channelFor(client,t);const d=await service.details(t.id);const entries=entryMap(d);const all=d.matches.filter(m=>m.stage_no===1);const first=all.slice(0,25).map(m=>`#${m.match_no}: ${ownerMention(entries.get(Number(m.team1_id))?.owner_discord_id)} (${safe(entries.get(Number(m.team1_id))?.team_name)}) × ${ownerMention(entries.get(Number(m.team2_id))?.owner_discord_id)} (${safe(entries.get(Number(m.team2_id))?.team_name)})`);
 const msg=await editOrSend(c,t.draw_message_id,{content:'🔔 Participantes: '+d.entries.map(e=>ownerMention(e.owner_discord_id)).join(' '),embeds:[new EmbedBuilder().setColor(0x7935F0).setTitle(`🎰 SORTEIO — TORNEIO #${t.id}`).setDescription('🎲 Embaralhando os confrontos...')],allowedMentions:{users:d.entries.map(e=>e.owner_discord_id)}});
 if(String(msg.id)!==String(t.draw_message_id))await service.setMessages(t.id,{draw_message_id:msg.id});
 for(let i=0;i<Math.min(first.length,8);i++){
  await sleep(650);
  const visible=first.slice(0,i+1).join('\n');
  await msg.edit({embeds:[new EmbedBuilder().setColor(0x7935F0).setTitle(`🎰 SORTEIO OFICIAL · ${i+1}/${all.length}`).setDescription(visible.slice(0,3900))],allowedMentions:{parse:[]}});
 }
 const text=first.join('\n').slice(0,3900);
 await msg.edit({embeds:[new EmbedBuilder().setColor(0x7935F0).setTitle(`🎰 SORTEIO CONCLUÍDO — #${t.id}`).setDescription(text||'Confrontos definidos!').setFooter({text:`${all.length} confrontos nesta etapa · Nº da partida fixo`})],allowedMentions:{users:d.entries.map(e=>e.owner_discord_id)}});
 return msg;
}
async function notifyPlayers(client,t){const r=await service.registrations(t.id);for(const reg of r){try{const user=await client.users.fetch(String(reg.owner_discord_id));await user.send(`🏆 **Torneio #${t.id} iniciado!** ${safe(t.name)}\nAs inscrições encerraram e o sorteio está disponível em <#${t.channel_id}>. Boa sorte!`);}catch(e){console.warn('[torneio] DM não entregue para',reg.owner_discord_id);}}}
async function publishStarted(client,t){await refreshRegistration(client,t.id);await animateDraw(client,t);await refreshControl(client,t.id);await notifyPlayers(client,t);}
async function playMatch(client,id,matchId){
 const matchGuard = require('./liveMatchGuard');
 const detailsBefore = await service.details(id);
 const fixture = detailsBefore?.matches?.find(m=>Number(m.id)===Number(matchId));
 if(!fixture)throw Error('Partida do torneio não encontrada.');
 const sides = detailsBefore.entries.filter(e=>[Number(fixture.team1_id),Number(fixture.team2_id)].includes(Number(e.team_id)));
 if(sides.length!==2)throw Error('Participantes do confronto não encontrados.');
 const matchLease=await matchGuard.acquirePlayers(sides.map(e=>e.owner_discord_id),'Torneio',{ignoreTournamentMatchId:matchId});
 if(!matchLease)throw Error('Um participante já está em outra partida. Espere o término antes de iniciar.');
 let claimed=null;
 try {
 claimed=await service.claimMatch(id,matchId);
 const t=claimed.tournament;const detail=await service.details(id);const em=entryMap(detail),a=em.get(Number(claimed.team1_id)),b=em.get(Number(claimed.team2_id));if(!a||!b)throw Error('Escalações do sorteio não foram encontradas.');
 let snap=service.parseJson(claimed.snapshot,null);
 if(!snap){
  const teamA=await require('../database/models/team').getTeamById(a.team_id),teamB=await require('../database/models/team').getTeamById(b.team_id);
  const cards1=JSON.parse(JSON.stringify(a.lineup)),cards2=JSON.parse(JSON.stringify(b.lineup));
  const bonuses1=await applyTeamBonuses(cards1,teamA),bonuses2=await applyTeamBonuses(cards2,teamB);
  const duration = claimed.phase==='groups'?Number(t.game_duration_group):claimed.phase==='league'||claimed.phase==='mini_league'?Number(t.game_duration_league):Number(t.game_duration_ko);
  // Same core as /desafiar, including sponsor, coach, style and side randomization.
  const swapped=Math.random()<0.5;
  const sim1=swapped?cards2:cards1,sim2=swapped?cards1:cards2;
  const sbon1=swapped?bonuses2:bonuses1,sbon2=swapped?bonuses1:bonuses2;
  // Somente grupos e ligas admitem empate; eliminatórias seguem o gol de ouro de /desafiar.
  const allowDraw=['groups','league','mini_league'].includes(claimed.phase);
  const core=runMatchCore(sim1,sim2,swapped?b.team_name:a.team_name,swapped?a.team_name:b.team_name,{durationSeconds:duration,allowDraw,team1Bonus:sbon1.bonus,team2Bonus:sbon2.bonus,team1Sponsor:sbon1.sponsor,team2Sponsor:sbon2.sponsor});
  const {mapScore,mapEvent}=require('./matchSideMapping');
  const score=mapScore(core.score,swapped);
  const events=core.events.map(ev=>mapEvent(ev,swapped));
  const scoreAfter=core.scoreAfter.map(s=>mapScore(s,swapped));
  if(!allowDraw && score.team1===score.team2)throw Error('Mata-mata não pode empatar: gol de ouro não foi concluído.');
  snap={score1:Number(score.team1),score2:Number(score.team2),events,scoreAfter,cards1,cards2,bonuses1,bonuses2,duration,jojoActions:core.jojoActions};
  await service.saveSnapshot(matchId,snap);
 }
 // Não retomar snapshots legados de eliminatórias empatadas (antes resolvidas por disputa).
 if(!['groups','league','mini_league'].includes(claimed.phase)&&Number(snap.score1)===Number(snap.score2)){
  throw Error('Partida eliminatória antiga empatada. Consulte a limpeza opcional de snapshots pendentes e inicie a partida novamente com Gol de Ouro.');
 }
 await refreshControl(client,id);
 const c=await channelFor(client,t);
 const image=async()=>{try{return await generateMatchStartField(snap.cards1,snap.cards2);}catch(e){console.warn('[torneio] campo indisponível:',e.message);return null;}};
 const buffer=await image();
 const starter=new EmbedBuilder().setTitle(`⚽ TORNEIO #${id} · PARTIDA #${claimed.match_no}`).setDescription(`🔴 **${safe(a.team_name)}** 0 × 0 **${safe(b.team_name)}** 🔵\n\n🏟️ Escalações confirmadas · ${Math.round(snap.duration/60)} minutos simulados`).setColor(0x2ECC71);
 const payload={embeds:[starter],allowedMentions:{parse:[]}};
 if(buffer){starter.setImage('attachment://campo-torneio.png');payload.files=[new AttachmentBuilder(buffer,{name:'campo-torneio.png'})];}
 let live=await editOrSend(c,claimed.public_message_id,payload);if(String(live.id)!==String(claimed.public_message_id))await service.setMessagesMatch(matchId,live.id);
 const commentator=createCommentator({userCards:snap.cards1,botCards:snap.cards2,duration:snap.duration});
 const all=snap.events||[];
 let lastGoalGif=null;
 for(let i=0;i<all.length;i++){
  const ev=all[i],score=snap.scoreAfter[i]||{team1:0,team2:0};
  const update={index:i,event:ev,score,total:{events:all,score},totalEvents:all.length};
  try{commentator.narrate(update);}catch(e){console.warn('[torneio] narração:',e.message);}
  const embed=buildDesafiarLiveEmbed({homeName:a.team_name,awayName:b.team_name,score,lines:commentator.getLines(),stats:commentator.getStats(),summary:summarizeMatch(all.slice(0,i+1),snap.cards1,snap.cards2),teamInfo:{home:snap.bonuses1,away:snap.bonuses2},duration:snap.duration});
  embed.addFields({name:'⭐ Overall',value:`🔴 ${a.overall} OVR · 🔵 ${b.overall} OVR`,inline:false});
  embed.setFooter({text:`🏆 #${id} · ${labelPhase(claimed.phase)} · Partida #${claimed.match_no}`});
  const payload={embeds:[embed],attachments:[],files:[],allowedMentions:{parse:[]}};
  if(['goal','own_goal'].includes(ev.type)&&ev.scorerId){
    const scorer=[...Object.values(snap.cards1),...Object.values(snap.cards2)].find(card=>card?.id!=null&&String(card.id)===String(ev.scorerId));
    const primeSpecial=scorer&&String(scorer.rarity||scorer.tier).toLowerCase()==='prime'&&Boolean(scorer.custom_border||scorer.borda_cor1||scorer.custom_background||scorer.fundo_cor1);
    if(primeSpecial){
      try{const gif=ev.type==='own_goal'?await generateOwnGoalCelebration(scorer):await generateGoalCelebration(scorer,'goal');
        if(gif){lastGoalGif=gif;payload.files=[new AttachmentBuilder(gif,{name:'gol-torneio.gif'})];embed.setImage('attachment://gol-torneio.gif');}
      }catch(e){console.warn('[torneio] GIF especial indisponível:',e.message);}
    }
  }
  try{await live.edit(payload);}catch(e){console.warn('[torneio] edição ao vivo:',e.message);}

  await sleep(1500);
 }
 const winnerTeam=Number(snap.score1)>Number(snap.score2)?a:Number(snap.score1)<Number(snap.score2)?b:null;
 const goldenGoal=Boolean(winnerTeam && !['groups','league','mini_league'].includes(claimed.phase) && all.some(ev=>Number(ev.time)>Number(snap.duration) && ['goal','own_goal'].includes(ev.type)));
 const jojo=require('./jojoscore');
 const jojoResult=jojo.buildRatings(snap.cards1,snap.cards2,all,{team1:snap.score1,team2:snap.score2},snap.jojoActions,{durationSeconds:snap.duration});
 const final=buildDesafiarLiveEmbed({homeName:a.team_name,awayName:b.team_name,score:{team1:snap.score1,team2:snap.score2},lines:commentator.getLines(),stats:commentator.getStats(),summary:summarizeMatch(all,snap.cards1,snap.cards2),teamInfo:{home:snap.bonuses1,away:snap.bonuses2},duration:snap.duration,finished:true,winnerName:winnerTeam?.team_name||null});
 final.addFields({name:'🌟 JOJOSCORE · NOTAS FINAIS',value:jojo.formatRatings(jojoResult,{team1:a.team_name,team2:b.team_name}),inline:false});
 final.addFields({name:'⭐ Overall',value:`🔴 ${a.overall} OVR · 🔵 ${b.overall} OVR`,inline:false});
 final.setFooter({text:`🏆 #${id} · Partida #${claimed.match_no}${goldenGoal?' · GOL DE OURO 🥇':''}`});
 const finalPayload={embeds:[final],attachments:[],files:[],allowedMentions:{parse:[]}};
 if(lastGoalGif){finalPayload.files=[new AttachmentBuilder(lastGoalGif,{name:'gol-final-torneio.gif'})];final.setImage('attachment://gol-final-torneio.gif');}
 try{await live.edit(finalPayload);}catch(e){console.warn('[torneio] final:',e.message);}
 const saved=await service.finishMatch(id,matchId);
 require('./mitadas').notifyPerformance({matchKey:`torneio:${matchId}`,mode:'torneio',guildId:t.guild_id||c.guildId,entries:jojoResult.entries,owners:{team1:a.owner_discord_id,team2:b.owner_discord_id}});
 await refreshControl(client,id);await refreshRegistration(client,id);
 const updated=await service.details(id),next=updated.matches.find(m=>m.status!=='finished');
 const result=new EmbedBuilder().setTitle(`✅ RESULTADO · PARTIDA #${claimed.match_no}`).setDescription(`🔴 **${safe(a.team_name)}** ${snap.score1} × ${snap.score2} **${safe(b.team_name)}** 🔵\n${goldenGoal?'🥇 **GOL DE OURO!**\n':''}${winnerTeam?`🏆 Vencedor: **${safe(winnerTeam.team_name)}**`:'🤝 Empate no tempo normal'}`).setColor(0x7C3AED);
 result.addFields({name:'🌟 JOJOSCORE · MVP',value:jojoResult.mvp?`🏆 **${jojoResult.mvp.name} (${jojoResult.mvp.position}) — ${jojoResult.mvp.rating.toFixed(1)}**`:'—',inline:false});
 if(saved.advance?.finished)result.addFields({name:'🏆 Torneio encerrado!',value:'Premiações registradas e creditadas no PostgreSQL.'});
 await c.send({embeds:[result],components:next?actions([btn(`tv2:play:${id}:${next.id}`,`➡️ Próxima partida #${next.match_no}`,ButtonStyle.Success)]):[],allowedMentions:{parse:[]}});
 return saved;
 } catch(e) {if(claimed)await service.pauseMatch(claimed.id,claimed.claimToken).catch(err=>console.error('[torneio] falha ao pausar:',err));throw e;}
 finally {matchLease.release();}
}
async function handleButton(interaction){const parts=interaction.customId.split(':');if(parts[0]!=='tv2')return false;const [,op,rawId,rawMatch]=parts;
 try{
  if(op==='join'){
   if(await require('./liveMatchGuard').denyIfPlaying(interaction))return true;
   await interaction.deferReply({ephemeral:true});const r=await service.register(Number(rawId),interaction.user.id);await interaction.editReply(`✅ **Inscrição confirmada!** ${safe(r.team.name)} · Torneio #${rawId}${r.cost?` · Buy-in: ${money(r.cost)} PC`:''}`);await refreshRegistration(interaction.client,rawId);return true;
  }
  if(op==='list'){
   const regs=await service.registrations(rawId);await interaction.reply({content:regs.length?`👥 **Participantes #${rawId}**\n`+regs.map((r,i)=>`${i+1}. ${ownerMention(r.owner_discord_id)} · ${safe(r.team_name)}`).join('\n'):'Nenhum inscrito ainda.',ephemeral:true});return true;
  }
  if(op==='rules'){
   const t=await service.get(rawId);if(!t)throw Error('Torneio inexistente.');await interaction.reply({content:`🏆 **Torneio #${rawId}**\n• GK, VL e PV reais e escalados.\n• Buy-in: ${money(t.buy_in_pc)} PC, cobrado na inscrição.\n• Liga: 3 pontos vitória, 1 empate; desempate por saldo e gols.\n• Mata-mata empatado: Gol de Ouro (quem marcar primeiro vence).\n• Partidas e premiações persistidas.\n• Administração controla o início de cada partida.`,ephemeral:true});return true;
  }
  if(op==='play'){
   if(!admin(interaction))return interaction.reply({content:'🔒 Só a administração pode iniciar/avançar partidas.',ephemeral:true});
   await interaction.deferReply({ephemeral:true});await interaction.editReply(`🏆 Iniciando a partida... O placar será exibido em <#${(await service.get(rawId)).channel_id}>.`);
   try{await playMatch(interaction.client,Number(rawId),Number(rawMatch));}catch(e){console.error('[torneio] partida:',e);try{await refreshControl(interaction.client,rawId);}catch(_){ }try{await interaction.followUp({content:`❌ ${String(e.message).slice(0,1600)}`,ephemeral:true});}catch(_){ }}return true;
  }
  throw Error('Botão de torneio desconhecido.');
 }catch(e){console.error('[torneio] interação:',e);if(interaction.deferred||interaction.replied)await interaction.editReply({content:`❌ ${String(e.message).slice(0,1500)}`}).catch(()=>{});else await interaction.reply({content:`❌ ${String(e.message).slice(0,1500)}`,ephemeral:true}).catch(()=>{});return true;}
}
async function recovery(client){try{const recovered=await service.resumeCrashed();if(recovered.affectedRows)console.log(`[torneio] ${recovered.affectedRows} partidas restauráveis após restart`);const active=await service.list(100);for(const t of active.filter(t=>t.status==='ongoing')){try{await refreshControl(client,t.id);}catch(e){console.warn('[torneio] recuperar painel:',e.message);}}}catch(e){console.error('[torneio] recuperação requer SQL 20261103_torneios_v2:',e.message);}}
module.exports={handleButton,registrationEmbed,joinButtons,publishRegistration,refreshRegistration,refreshControl,publishStarted,playMatch,recovery,controlPayload,stageStandings};
