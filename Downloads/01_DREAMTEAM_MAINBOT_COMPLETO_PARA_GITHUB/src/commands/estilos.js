const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { listarEstilos } = require('../utils/estilosJogo');
module.exports = {
    data: new SlashCommandBuilder().setName('estilos').setDescription('🎭 Guia público dos estilos de jogo (sem números).')
        .addSubcommand(s => s.setName('lista').setDescription('Lista os estilos e seus efeitos gerais.')),
    async execute(interaction) {
        const items = listarEstilos().map(e => ({
            name: `${e.emoji} ${e.nome} · ${e.categoria}`,
            value: e.descricao.slice(0, 850), inline: false
        }));
        const embed = new EmbedBuilder().setColor(0x8B5CF6).setTitle('🎭 ESTILOS DE JOGO')
            .setDescription('Sete estilos, cada um com vantagens e riscos. Nenhum bônus numérico é divulgado. Escolha usando `/estilo`.')
            .addFields(items).setFooter({ text: 'O estilo do time é grátis; o simulador preserva os efeitos reais.' });
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
};
