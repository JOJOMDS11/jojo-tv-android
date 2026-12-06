'use strict';
const {SlashCommandBuilder}=require('discord.js');
const {start}=require('../utils/tournamentCommandsV2');
module.exports={
 data:new SlashCommandBuilder().setName('iniciartorneio').setDescription('🏆 [ADM] Iniciar um torneio pelo ID').addIntegerOption(o=>o.setName('id').setDescription('ID do torneio, exibido no painel').setRequired(true).setMinValue(1)),
 execute:start
};
