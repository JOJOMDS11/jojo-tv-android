'use strict';
const assert=require('node:assert/strict');
const Module=require('node:module');
const original=Module._load;
const sent=[];const keys=new Set();const guildId='guild1',owner='user1';
const sample={id:965,discord_id:owner,player_name:'KNK',position:'VL',rarity:'Prime Purple',overall_rating:97,
 stats:{defesa:98,drible:97,passe:94,finalizacao:96},avatar:'K'};
const query=async (sql,params=[])=>{
 if(sql.includes('SELECT * FROM user_cards'))return Number(params[0])===965&&params[1]===owner?[sample]:[];
 if(sql.includes('INSERT INTO mitadas_announcements')){
  const key=params.join(':');if(keys.has(key))return {affectedRows:0}; keys.add(key);return {affectedRows:1};
 }
 if(sql.includes('DELETE FROM mitadas_announcements')){keys.delete(params.join(':'));return {affectedRows:1};}
 if(sql.includes('SELECT guild_id,valor FROM guild_config'))return [{guild_id:guildId,valor:'channel1'}];
 throw Error('SQL desconhecido: '+sql);
};
class FakeEmbed {
 constructor(){this.data={};} setTitle(v){this.data.title=v;return this;}setColor(v){this.data.color=v;return this;}
 setDescription(v){this.data.description=v;return this;}addFields(...v){this.data.fields=v;return this;}
 setImage(v){this.data.image=v;return this;}
}
class FakeAttachment {constructor(bytes,options){this.bytes=bytes;this.name=options.name;}}
Module._load=function(request,parent,isMain){
 if(request==='../database/connection'&&parent?.filename?.endsWith('/utils/mitadas.js'))return {query};
 if(request==='discord.js'&&parent?.filename?.endsWith('/utils/mitadas.js'))return {EmbedBuilder:FakeEmbed,AttachmentBuilder:FakeAttachment};
 if(request==='./guildConfig'&&parent?.filename?.endsWith('/utils/mitadas.js'))return {getConfig:async()=> 'channel1'};
 if(request==='./simpleImageGenerator'&&parent?.filename?.endsWith('/utils/mitadas.js'))return {generateSimpleCardImage:async()=>Buffer.from('imagem')};
 return original.apply(this,arguments);
};
const mitadas=require('../src/utils/mitadas');
const channel={guildId,async send(payload){sent.push(payload);}};
const guild={id:guildId,members:{async fetch(id){assert.equal(id,owner);return {id};}}};
const client={guilds:{cache:new Map([[guildId,guild]])},channels:{async fetch(id){assert.equal(id,'channel1');return channel;}}};
async function run(){
 mitadas.setClient(client);
 assert.deepEqual(mitadas.cardReasons(sample),['💎 Purple Prime','✨ Dois atributos 97+']);
 assert.deepEqual(mitadas.cardReasons({...sample,rarity:'Prime',stats:{defesa:99,drible:99,passe:50,finalizacao:50}}),['🔥 Dois atributos 99']);
 assert.deepEqual(mitadas.cardReasons({...sample,rarity:'Prime',stats:{defesa:90,drible:90,passe:50,finalizacao:50}}),[]);
 assert.equal(mitadas.ratingReasons({rating:9.19}),false);assert.equal(mitadas.ratingReasons({rating:9.2}),true);
 assert.equal(await mitadas.announceCard(965,owner),1);
 assert.equal(sent.length,1);assert(sent[0].content.includes(`<@${owner}>`));assert.equal(sent[0].allowedMentions.users[0],owner);
 assert(sent[0].files[0].bytes.length>0);
 assert.equal(await mitadas.announceCard(965,owner),0,'Sem anúncio duplicado da mesma carta');
 const entry={side:'team1',cardId:965,name:'KNK',position:'VL',rating:9.2,isMvp:true,goals:2,assists:1,passes:3,dribbles:5,shots:4,blocks:2};
 const options={matchKey:'desafio:111',mode:'desafio',guildId,entries:[entry,{...entry,side:'team2',cardId:45,rating:9.8}],owners:{team1:owner}};
 assert.equal(await mitadas.announcePerformance(options),1,'Só anuncia a carta humana');
 assert.equal(await mitadas.announcePerformance(options),0,'Não duplica ao repetir o fim');
 assert(sent[1].embeds[0].data.description.includes('9.2'));
 assert.equal(await mitadas.announcePerformance({...options,matchKey:'torre:123',mode:'torre'}),1);
 assert.equal(await mitadas.announcePerformance({...options,matchKey:'torneio:123',mode:'torneio'}),1);
 assert.equal(await mitadas.announcePerformance({...options,matchKey:'amistoso:123',mode:'amistoso'}),0,'Amistosos não anunciam nota histórica');
 assert.equal(sent.length,4);
 console.log('✅ Canalmitadas: condições das cartas, imagem, 9,2+, dono correto, modos e idempotência.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{Module._load=original;});
