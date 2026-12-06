const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getRarityEmoji } = require('../utils/rarity');
const { convertAvatar } = require('../utils/emojiConverter');
const Card = require('../database/models/card');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('vercartas')
        .setDescription('Veja suas cartas'),

    async execute(interaction) {
        // ⚡ DEFER IMEDIATAMENTE
        let deferred = false;
        try {
            await interaction.deferReply();
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [vercartas] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [vercartas] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            const user = interaction.user;

            // Obter cartas do usuário
            const cards = await Card.getUserCards(user.id);
            
            if (!cards || cards.length === 0) {
                return await interaction.editReply({ content: '❌ Você não possui cartas.' });
            }

            // Criar embed com as cartas
            const embed = new EmbedBuilder()
                .setTitle(`🃏 Suas Cartas`)
                .setColor(0x00AE86)
                .setFooter({ text: 'Use /trocar para negociar cartas com outros jogadores.' });

            cards.forEach((card, index) => {
                const avatarDisplay = convertAvatar(card.avatar);
                const colecaoInfo = card.colecao_nome 
                    ? `\n${convertAvatar(card.colecao_icone)} **Coleção:** ${card.colecao_nome}` 
                    : '';
                
                embed.addFields({
                    name: `${index + 1}. ${avatarDisplay} ${card.player_name} - ${getRarityEmoji(card.rarity)} ${card.overall} OVR`,
                    value: `📍 ${card.position} | ⚽ ${card.shooting} | 🎯 ${card.passing} | 🛡️ ${card.defending}${colecaoInfo}`,
                    inline: false
                });
            });
            
            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('❌ [vercartas] Erro no comando:', error);
            console.error('Stack trace:', error.stack);

            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao ver cartas: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro ao ver cartas: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro ao ver cartas: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [vercartas] Falha ao notificar erro:', replyErr);
            }
        }
    }
};