const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');
const { getPlayerByDiscordId } = require('../database/models/player');

/**
 * Comando para resgatar códigos de fundos personalizados
 * Similar ao codigo.js mas para fundos de cartas
 */

module.exports = {
    data: new SlashCommandBuilder()
        .setName('resgatarfundo')
        .setDescription('🎨 Resgata um código de fundo personalizado para suas cartas')
        .addStringOption(option =>
            option.setName('codigo')
                .setDescription('Código do fundo (ex: FUNDO-ABC123)')
                .setRequired(true))
        .addIntegerOption(option =>
            option.setName('carta_id')
                .setDescription('ID da carta para aplicar o fundo')
                .setRequired(true)),

    async execute(interaction) {
        const userId = interaction.user.id;
        const codigo = interaction.options.getString('codigo').toUpperCase().trim();
        const cartaId = interaction.options.getInteger('carta_id');

        await interaction.deferReply({ ephemeral: true });

        try {
            // 1. Verificar se o jogador existe
            const player = await getPlayerByDiscordId(userId);
            if (!player) {
                return await interaction.editReply({
                    content: '❌ Jogador não encontrado. Use `/criarjogador` primeiro.',
                    ephemeral: true
                });
            }

            // 2. Buscar código de fundo
            const [fundoCode] = await query(
                'SELECT * FROM background_codes WHERE code = ?',
                [codigo]
            );

            if (!fundoCode) {
                return await interaction.editReply({
                    content: '❌ Código de fundo inválido.',
                    ephemeral: true
                });
            }

            // 3. Verificar se o código já atingiu o limite de usos
            if (fundoCode.current_uses >= fundoCode.max_uses) {
                return await interaction.editReply({
                    content: '❌ Este código já atingiu o limite de usos.',
                    ephemeral: true
                });
            }

            // 4. Verificar se o código expirou
            if (fundoCode.expires_at && new Date(fundoCode.expires_at) < new Date()) {
                return await interaction.editReply({
                    content: '❌ Este código já expirou.',
                    ephemeral: true
                });
            }

            // 5. Verificar se a carta pertence ao jogador
            const [carta] = await query(
                'SELECT * FROM user_cards WHERE id = ? AND discord_id = ?',
                [cartaId, userId]
            );

            if (!carta) {
                return await interaction.editReply({
                    content: '❌ Carta não encontrada ou não pertence a você.',
                    ephemeral: true
                });
            }

            // 6. Verificar se a carta já tem fundo customizado
            if (carta.custom_background) {
                return await interaction.editReply({
                    content: `⚠️ Esta carta já possui um fundo personalizado: **${carta.custom_background}**\n\nDeseja substituir pelo novo fundo? Use o comando novamente para confirmar.`,
                    ephemeral: true
                });
            }

            // 7. Aplicar fundo à carta (atualizar custom_background E fundo_cor1/fundo_cor2)
            const fundoString = fundoCode.background_color2 
                ? `${fundoCode.background_color1}|${fundoCode.background_color2}` 
                : fundoCode.background_color1;
            
            await query(
                'UPDATE user_cards SET custom_background = ?, fundo_cor1 = ?, fundo_cor2 = ? WHERE id = ?',
                [fundoString, fundoCode.background_color1, fundoCode.background_color2 || fundoCode.background_color1, cartaId]
            );

            // 8. Incrementar uso do código
            await query(
                'UPDATE background_codes SET current_uses = current_uses + 1 WHERE code = ?',
                [codigo]
            );

            // 9. Criar embed de sucesso
            const embed = new EmbedBuilder()
                .setColor(fundoCode.background_color1)
                .setTitle('🎨 Fundo Aplicado com Sucesso!')
                .setDescription(`Fundo **${fundoCode.description}** foi aplicado à carta **#${cartaId}**!`)
                .addFields(
                    { name: '🎨 Tipo', value: fundoCode.background_type, inline: true },
                    { name: '🌈 Cor Principal', value: fundoCode.background_color1, inline: true },
                    { name: '💳 Carta ID', value: `#${cartaId}`, inline: true }
                )
                .setFooter({ text: `Usos: ${fundoCode.current_uses + 1}/${fundoCode.max_uses}` })
                .setTimestamp();

            if (fundoCode.background_color2) {
                embed.addFields({ name: '🎨 Cor Secundária', value: fundoCode.background_color2, inline: true });
            }

            await interaction.editReply({ embeds: [embed], ephemeral: true });

        } catch (error) {
            console.error('Erro ao resgatar código de fundo:', error);
            await interaction.editReply({
                content: '❌ Erro ao resgatar código de fundo. Tente novamente.',
                ephemeral: true
            });
        }
    }
};
