// Nunca truncar uma carta no meio de um campo Discord (limite: 1024 chars por campo).
'use strict';
function addCardFields(embed,title,lines){
 let page=0,buffer='';
 for(const line of (Array.isArray(lines)?lines:String(lines||'').split('\n'))){
  if(line.length>1020){
    if(buffer){embed.addFields({name:page?`${title} · cont. ${page+1}`:title,value:buffer,inline:false});page++;buffer='';}
    // Linha de carta muito grande: mantém a identificação inicial e indica que foi abreviada.
    embed.addFields({name:page?`${title} · cont. ${page+1}`:title,value:line.slice(0,1015)+'…',inline:false});page++;continue;
  }
  if(buffer.length+line.length+1>1024){
   embed.addFields({name:page?`${title} · cont. ${page+1}`:title,value:buffer,inline:false});page++;buffer='';
  }
  buffer+=buffer?'\n'+line:line;
 }
 if(buffer)embed.addFields({name:page?`${title} · cont. ${page+1}`:title,value:buffer,inline:false});
 return embed;
}
module.exports={addCardFields};
