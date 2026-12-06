const { SlashCommandBuilder } = require('discord.js');
const PlayerTemplate = require('../database/models/playerTemplate');
const { encodeAvatar } = require('../utils/emojiConverter');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('criarjogador')
        .setDescription('Cria um novo jogador (template)')
        .addStringOption(option =>
            option.setName('nome')
                .setDescription('Nome do jogador')
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName('posicao')
                .setDescription('Posição do jogador')
                .addChoices(
                    { name: 'Goleiro', value: 'GK' },
                    { name: 'Volante', value: 'VL' },
                    { name: 'Ponta', value: 'PV' }
                )
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName('avatar')
                .setDescription('Emoji ou caractere para avatar')
                .setRequired(false)
        ),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const nome = interaction.options.getString('nome');
        const posicao = interaction.options.getString('posicao');
        const avatar = interaction.options.getString('avatar');
        
        // Converter avatar antes de salvar
        const avatarProcessed = encodeAvatar(avatar);
        
        const templateId = await PlayerTemplate.createTemplate(nome, posicao, avatarProcessed);
        await interaction.editReply({ content: `✅ Jogador criado com sucesso! (Template ID: ${templateId})` });
    }
};