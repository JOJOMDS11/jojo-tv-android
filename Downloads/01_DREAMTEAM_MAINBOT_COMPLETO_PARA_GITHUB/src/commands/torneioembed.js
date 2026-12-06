'use strict';
const {SlashCommandBuilder,ChannelType}=require('discord.js');
const {create}=require('../utils/tournamentCommandsV2');
module.exports={
 data:new SlashCommandBuilder().setName('torneioembed').setDescription('🏆 [ADM] Criar torneio interativo e publicar inscrições')
 .addChannelOption(o=>o.setName('canal').setDescription('Canal do Discord').addChannelTypes(ChannelType.GuildText).setRequired(true))
 .addStringOption(o=>o.setName('formato').setDescription('Formato').addChoices({name:'Mata-mata',value:'knockout'},{name:'Grupos + Mata-mata',value:'groups'},{name:'Liga',value:'league'}).setRequired(true))
 .addStringOption(o=>o.setName('nome').setDescription('Nome opcional; use o ID do torneio'))
 .addIntegerOption(o=>o.setName('max_times').setDescription('Vagas').setMinValue(2).setMaxValue(32))
 .addStringOption(o=>o.setName('data').setDescription('Data informativa'))
 .addStringOption(o=>o.setName('horario').setDescription('Horário informativo'))
 .addIntegerOption(o=>o.setName('premio_1').setDescription('1º lugar: PC').setMinValue(0))
 .addIntegerOption(o=>o.setName('premio_2').setDescription('2º lugar: PC').setMinValue(0))
 .addIntegerOption(o=>o.setName('premio_3').setDescription('3º lugar: PC').setMinValue(0))
 .addIntegerOption(o=>o.setName('buyin').setDescription('Custo de inscrição, em PC').setMinValue(0))
 .addIntegerOption(o=>o.setName('minutos_grupos').setDescription('Minutos fase grupos').setMinValue(1).setMaxValue(30))
 .addIntegerOption(o=>o.setName('minutos_mata').setDescription('Minutos mata-mata').setMinValue(1).setMaxValue(30))
 .addIntegerOption(o=>o.setName('minutos_liga').setDescription('Minutos liga').setMinValue(1).setMaxValue(30))
 .addBooleanOption(o=>o.setName('returno').setDescription('Liga com returno'))
 .addIntegerOption(o=>o.setName('jogos_por_time').setDescription('Jogos por time na liga').setMinValue(1).setMaxValue(62))
 .addStringOption(o=>o.setName('premios_json').setDescription('Fragmentos e Orbs em JSON')),
 execute:create
};
