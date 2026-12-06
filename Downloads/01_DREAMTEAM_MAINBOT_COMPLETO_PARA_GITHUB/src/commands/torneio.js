'use strict';
const {SlashCommandBuilder,ChannelType}=require('discord.js');
const cmd=require('../utils/tournamentCommandsV2');
const FORMAT_CHOICES=[{name:'🏆 Mata-mata',value:'knockout'},{name:'🏟️ Grupos + Mata-mata',value:'groups'},{name:'📊 Liga (pontos corridos)',value:'league'}];
const data=new SlashCommandBuilder().setName('torneio').setDescription('🏆 Torneios persistentes com sorteio, grupos, liga e mata-mata');
data.addSubcommand(sub=>sub.setName('criar').setDescription('[ADM] Cria o torneio e publica o embed no canal escolhido')
 .addChannelOption(o=>o.setName('canal').setDescription('Canal para o torneio').addChannelTypes(ChannelType.GuildText).setRequired(true))
 .addStringOption(o=>o.setName('formato').setDescription('Formato do torneio').addChoices(...FORMAT_CHOICES).setRequired(true))
 .addStringOption(o=>o.setName('nome').setDescription('Nome opcional (o ID identifica o torneio)'))
 .addIntegerOption(o=>o.setName('max_times').setDescription('Vagas, de 2 a 32').setMinValue(2).setMaxValue(32))
 .addIntegerOption(o=>o.setName('minutos_grupos').setDescription('Minutos simulados na fase de grupos (1–30)').setMinValue(1).setMaxValue(30))
 .addIntegerOption(o=>o.setName('minutos_mata').setDescription('Minutos simulados no mata-mata (1–30)').setMinValue(1).setMaxValue(30))
 .addIntegerOption(o=>o.setName('minutos_liga').setDescription('Minutos simulados na liga (1–30)').setMinValue(1).setMaxValue(30))
 .addBooleanOption(o=>o.setName('returno').setDescription('Liga tem jogos de volta?'))
 .addIntegerOption(o=>o.setName('jogos_por_time').setDescription('Jogos de liga por time (vazio = tabela completa)').setMinValue(1).setMaxValue(62))
 .addIntegerOption(o=>o.setName('buyin').setDescription('PC por inscrição; 0 para gratuito').setMinValue(0).setMaxValue(10000000))
 .addIntegerOption(o=>o.setName('premio_1').setDescription('PC do 1º colocado').setMinValue(0))
 .addIntegerOption(o=>o.setName('premio_2').setDescription('PC do 2º colocado').setMinValue(0))
 .addIntegerOption(o=>o.setName('premio_3').setDescription('PC do 3º colocado').setMinValue(0))
 .addStringOption(o=>o.setName('premios_json').setDescription('Opcional: fragmentos e Orbs por colocação em JSON'))
 .addStringOption(o=>o.setName('data').setDescription('Data informativa (YYYY-MM-DD)'))
 .addStringOption(o=>o.setName('horario').setDescription('Horário informativo (HH:MM)')));
for(const [name,description] of [['mostrar','Consultar um torneio pelo ID'],['iniciar','[ADM] Encerra inscrições, sorteia chaves e avisa por DM'],['retomar','[ADM] Restaura o painel após reinício'],['publicar','[ADM] Publica/atualiza o embed de inscrições']])data.addSubcommand(s=>s.setName(name).setDescription(description).addIntegerOption(o=>o.setName('id').setDescription('ID numérico do torneio').setRequired(true).setMinValue(1)));
module.exports={data,execute:async interaction=>{switch(interaction.options.getSubcommand()){case'criar':return cmd.create(interaction);case'iniciar':return cmd.start(interaction);case'mostrar':return cmd.show(interaction);case'retomar':return cmd.restore(interaction);case'publicar':return cmd.publish(interaction);}}};
