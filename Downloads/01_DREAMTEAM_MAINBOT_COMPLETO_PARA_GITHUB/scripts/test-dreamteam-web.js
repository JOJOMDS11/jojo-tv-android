'use strict';
// Testes isolados do adaptador de interface: não chamam Discord nem banco.
const assert = require('assert').strict;
const { createVirtualInteraction, sanitizePayload } = require('../src/web/virtualInteraction');
(async () => {
  const writes=[];
  const bot=createVirtualInteraction({
    id:'web-job-unique-1',user:{id:'12345678901234567',username:'JOJO'},guildId:'12345678901234567',
    publish:async(view,type)=>writes.push({view,type})
  });
  assert.equal(bot.id,'web-job-unique-1');
  assert.equal(bot.user.id,'12345678901234567');
  assert.equal(bot.options.getSubcommand(),null);
  await bot.deferReply();assert.equal(bot.deferred,true);
  await bot.editReply({embeds:[{toJSON(){return {title:'⚽ Partida',description:'0 × 0',fields:[{name:'Lances',value:'Começou'}]};}}]});
  assert.equal(writes.length,1);assert.equal(writes[0].type,'main');
  assert.equal(writes[0].view.embeds[0].title,'⚽ Partida');
  const latest=await bot.fetchReply();
  await latest.edit({embeds:[{title:'🏁 Final',description:'1 × 0'}]});
  assert.equal(writes.length,2);
  await bot.followUp({content:'💜 +100 PC',ephemeral:true,components:[{toJSON(){return {components:[{type:3,custom_id:'tower_event|12345678901234567',options:[{label:'Pegar',value:'take'}]}]};}}]});
  assert.equal(writes[2].type,'extra');
  assert.deepEqual(writes[2].view.components[0].values[0],{label:'Pegar',value:'take',description:''});
  assert.equal(sanitizePayload({files:[{data:'secret'}],embeds:[{title:'safe'}]}).files,undefined);
  assert.equal(sanitizePayload({components:[{components:[{type:2,label:'Click',custom_id:'a'}]}]}).components[0].type,'button');
  assert.equal(sanitizePayload({components:[{components:[{type:4,custom_id:'textInput'}]}]}).components.length,0);
  await bot.deleteReply();assert.equal(writes.at(-1).view.components.length,0);
  console.log('✅ DreamTeam Web — adaptador, embeds, menus, notificações e filtragem OK');
})().catch(e=>{console.error(e);process.exit(1);});
