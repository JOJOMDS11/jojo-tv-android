#!/usr/bin/env node
'use strict';
// Regressão do resultado visual de todas as Orbs, sem Supabase, Discord ou Canvas.
const assert=require('node:assert/strict');
const Module=require('node:module');
const path=require('node:path');
const fs=require('node:fs');
const root=path.resolve(__dirname,'..');
const originalLoad=Module._load;
let activeCard=null;
let mockResult=null;
let imageFailure=false;
let cardReadFailure=false;
let imageCalls=[];
let consumed=[];
let warnings=[];

class SlashBuilder{
 setName(){return this} setDescription(){return this} setRequired(){return this}
 setMinValue(){return this} addChoices(){return this}
 addSubcommand(fn){fn(new SlashBuilder());return this}
 addStringOption(fn){fn(new SlashBuilder());return this}
 addIntegerOption(fn){fn(new SlashBuilder());return this}
}
class EmbedBuilder{
 constructor(){this.data={fields:[]}}
 setTitle(s){this.data.title=s;return this}
 setDescription(s){this.data.description=s;return this}
 setColor(n){this.data.color=n;return this}
 addFields(...fields){this.data.fields.push(...fields);return this}
 setImage(s){this.data.image={url:s};return this}
}
class AttachmentBuilder{
 constructor(buffer,{name}){this.attachment=buffer;this.name=name}
}
const FakeDiscord={SlashCommandBuilder:SlashBuilder,ActionRowBuilder:SlashBuilder,ButtonBuilder:SlashBuilder,ButtonStyle:{Danger:4,Secondary:2},EmbedBuilder,AttachmentBuilder};
const fakeDb={query:async()=>[],pool:{getConnection:async()=>{throw Error('DB não deve ser acessado no preview')}}};
let actualOrbs;
const fakeCardModel={getCardById:async()=>{
 if(cardReadFailure)throw Error('consulta indisponível');
 return activeCard;
}};
const fakeImages={generateSimpleCardImage:async payload=>{
 imageCalls.push(payload);
 if(imageFailure)throw Error('falha no Canvas');
 return Buffer.from('imagem simulada');
}};
Module._load=function(request,parent,isMain){
 const file=parent?.filename||'';
 if(request==='discord.js' && file.endsWith('/src/commands/orb.js'))return FakeDiscord;
 if(request==='../database/connection' && (file.endsWith('/src/commands/orb.js')||file.endsWith('/src/utils/orbs.js')))return fakeDb;
 if(request==='./cardEvents' && file.endsWith('/src/utils/orbs.js'))return {notifyCardsChanged:()=>{}};
 if(request==='../database/models/card' && file.endsWith('/src/commands/orb.js'))return fakeCardModel;
 if(request==='../utils/simpleImageGenerator' && file.endsWith('/src/commands/orb.js'))return fakeImages;
 if(request==='../utils/avatarConverter' && file.endsWith('/src/commands/orb.js'))return {convertAvatarCode:v=>`avatar:${v}`};
 return originalLoad.apply(this,arguments);
};
let cmd;
try{
 actualOrbs=require('../src/utils/orbs');
 cmd=require('../src/commands/orb');
} finally {Module._load=originalLoad}
actualOrbs.useOrb=async (user,card,code)=>{
 consumed.push({user,card,code});
 return mockResult;
};

function scenario(code,result,role,rarity,over,power=null){
 const stats={posicionamento:93,saidaDeBola:89,defesa:84,drible:88,passe:91,finalizacao:95};
 activeCard={id:799,discord_id:'u1',player_name:'pray O',position:role,rarity,
  overall_rating:over,stats,avatar:'🐐',fundo_cor1:'#111111',fundo_cor2:'#222222',
  orb_chance_used:code==='refino',orb_corruption_used:code==='wock',orb_exalted_used:code==='purple',purple_power:power};
 mockResult={result,rarityBefore:code==='refino'?'Bagre':'Prime',rarityAfter:rarity,overallBefore:code==='refino'?75:95,overallAfter:over,power,remainingOrbs:9};
}
async function runTest(code,expectedResult,expectedRole,expectedRarity,expectedOvr,expectedPower=null){
 scenario(code,expectedResult,expectedRole,expectedRarity,expectedOvr,expectedPower);
 const edits=[],published=[];
 const interaction={customId:`orb_confirm|u1|799|${code}`,user:{id:'u1'},channel:{send:async data=>{published.push(data);return data}},deferUpdate:async()=>{},editReply:async data=>{edits.push(data);return data}};
 await cmd.handleButton(interaction);
 assert.equal(edits.length,1,'deve editar a resposta apenas uma vez');
 assert.equal(published.length,1,'o resultado da Orb deve ser público');
 const reply=published[0];
 assert.equal(edits[0].components.length,0,'remove os botões de confirmação');
 assert.match(edits[0].content,/Saldo/);
 assert.equal(reply.files.length,1,`${code}/${expectedResult} deve enviar imagem`);
 assert.equal(reply.embeds.length,1,'deve enviar o embed');
 assert.ok(reply.embeds[0].data.image.url.startsWith('attachment://orb_'));
 assert.match(reply.embeds[0].data.description, new RegExp(`\\*\\*OVR:\\*\\* ${expectedOvr}`));
 assert.match(reply.embeds[0].data.description, new RegExp(expectedRarity));
 const attributes=reply.embeds[0].data.fields.find(f=>f.name.includes('Atributos'));
 assert.ok(attributes,'deve incluir os atributos atualizados');
 if(expectedRole==='GK')assert.match(attributes.value,/SAI.*89/);
 if(expectedRole==='VL')assert.match(attributes.value,/PAS.*91/);
 if(expectedRole==='PV')assert.match(attributes.value,/FIN.*95/);
 const use=reply.embeds[0].data.fields.find(f=>f.name.includes('Orbs'));
 assert.ok(use.value.includes(`${actualOrbs.ORBS[code].short}: usada`) || use.value.includes('Purple: despertada'));
 if(expectedPower){
  const pv=reply.embeds[0].data.fields.find(f=>f.name.includes('Poder Purple'));
  assert.match(pv.value,/Mira Roxa/);
  assert.match(pv.value,/Tem mais facilidade/);
 }
 assert.equal(imageCalls[imageCalls.length-1].overall,expectedOvr,'imagem deve refletir OVR atualizado');
 assert.equal(imageCalls[imageCalls.length-1].rarity,expectedRarity);
 assert.equal(imageCalls[imageCalls.length-1].custom_background,'#111111|#222222');
 assert.equal(consumed[consumed.length-1].code,code);
 assert.doesNotMatch(reply.content,/\/orb historico/);
}
(async()=>{
 const originalWarn=console.warn;
 console.warn=(...args)=>{warnings.push(args.join(' '))};
 try{
  // Todos os tipos, incluindo resultado sem efeito e penalidade com novos stats.
  await runTest('refino','upgraded','VL','Médio',76);
  await runTest('refino','nothing','VL','Bagre',75);
  await runTest('wock','penalty','PV','Prime',92);
  await runTest('wock','nothing','GK','Prime',95);
  await runTest('wock','purple','GK','Prime Purple',96);
  await runTest('purple','awakened','PV','Prime Purple',98,'mira_roxa');
  assert.equal(consumed.length,6);
  // Variações nas estatísticas são exibidas com os valores antes/depois e setas.
  scenario('refino','upgraded','VL','Médio',76);
  mockResult.statsBefore={...activeCard.stats,defesa:80,passe:89};
  let changed;
  await cmd.handleButton({customId:'orb_confirm|u1|799|refino',user:{id:'u1'},channel:{send:async msg=>{changed=msg}},deferUpdate:async()=>{},editReply:async()=>{}});
  let changedText=changed.embeds[0].data.fields.find(f=>f.name.includes('Atributos')).value;
  assert.match(changedText,/80 → 84.*🟢 ↑/);
  assert.match(changedText,/89 → 91.*🟢 ↑/);
  scenario('wock','penalty','PV','Prime',92);
  mockResult.statsBefore={...activeCard.stats,finalizacao:98};
  await cmd.handleButton({customId:'orb_confirm|u1|799|wock',user:{id:'u1'},channel:{send:async msg=>{changed=msg}},deferUpdate:async()=>{},editReply:async()=>{}});
  changedText=changed.embeds[0].data.fields.find(f=>f.name.includes('Atributos')).value;
  assert.match(changedText,/98 → 95.*🔴 ↓/);
  // O comando /orb chances não expõe probabilidades; opções têm nomes curtos.
  for(const o of Object.values(actualOrbs.ORBS)) assert.ok(actualOrbs.orbChoiceName(o).length<45);
  let chances;
  await cmd.execute({user:{id:'u1'},options:{getSubcommand:()=> 'chances'},deferReply:async()=>{},editReply:async msg=>{chances=msg}});
  assert.doesNotMatch(chances.embeds[0].data.description,/\d+(?:[.,]\d+)?%/);
  // Erro de geração de imagem nunca deve sinalizar falha de uso nem repetir consumo.
  scenario('wock','penalty','PV','Prime',90);
  imageFailure=true;
  let answer;
  await cmd.handleButton({customId:'orb_confirm|u1|799|wock',user:{id:'u1'},channel:{send:async msg=>{answer=msg}},deferUpdate:async()=>{},editReply:async()=>{}});
  assert.match(answer.content,/Atributos reduzidos/);
  assert.equal(answer.embeds.length,1,'mesmo sem imagem os atributos devem aparecer');
  assert.equal(answer.files.length,0);
  assert.equal(consumed.length,9);
  imageFailure=false;
  // Se uma consulta posterior falhar, o usuário ainda deve receber resultado de sucesso.
  cardReadFailure=true;
  await cmd.handleButton({customId:'orb_confirm|u1|799|wock',user:{id:'u1'},channel:{send:async msg=>{answer=msg}},deferUpdate:async()=>{},editReply:async()=>{}});
  assert.match(answer.content,/Orbe do Wock usada/);
  assert.doesNotMatch(answer.content,/❌/);
  assert.equal(consumed.length,10);
  assert.ok(warnings.length>=2);
  // O comando historico foi removido também das instruções do projeto.
  for(const name of ['src/commands/orb.js','README_ORBS_SUPABASE_INSTALACAO.md']){
   assert.doesNotMatch(fs.readFileSync(path.join(root,name),'utf8'),/\/orb historico/i);
  }
  console.log('✅ Resultados com imagem: Refino sucesso/sem efeito, Wock perda/sem efeito/Purple, Purple despertar.');
  console.log('✅ Stats e poder pós-uso, histórico removido, fallback de falha visual e falha de consulta.');
 } finally {console.warn=originalWarn}
})().catch(e=>{console.error(e);process.exitCode=1});
