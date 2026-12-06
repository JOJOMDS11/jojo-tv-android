const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');
const { getPlayerByDiscordId } = require('../database/models/player');
const { getCardById } = require('../database/models/card');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('equiparfundo')
        .setDescription('🎨 Equipa um fundo personalizado em uma carta')
        .addStringOption(option =>
            option.setName('codigo')
                .setDescription('Código do fundo (ex: FUNDO_GOLD_ABC123)')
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

            // 3. Verificar se a carta pertence ao jogador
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

            // 4. Verificar se a carta já tem fundo customizado
            if (carta.custom_background) {
                const embed = new EmbedBuilder()
                    .setColor('#FFA500')
                    .setTitle('⚠️ Substituir Fundo?')
                    .setDescription(`Esta carta já possui um fundo personalizado.\n\n**Fundo atual:** ${carta.custom_background}\n**Novo fundo:** ${fundoCode.description}\n\nTem certeza que deseja substituir?`)
                    .setFooter({ text: 'Use o comando novamente para confirmar' });

                return await interaction.editReply({ embeds: [embed], ephemeral: true });
            }

            // 5. Montar string do fundo (cor1|cor2|pattern)
            const fundoString = fundoCode.background_color2 
                ? `${fundoCode.background_color1}|${fundoCode.background_color2}|${fundoCode.background_pattern}` 
                : fundoCode.background_color1;

            // 6. Aplicar fundo à carta (atualizar custom_background E fundo_cor1/fundo_cor2)
            await query(
                'UPDATE user_cards SET custom_background = ?, fundo_cor1 = ?, fundo_cor2 = ? WHERE id = ?',
                [fundoString, fundoCode.background_color1, fundoCode.background_color2 || fundoCode.background_color1, cartaId]
            );

            // 7. Criar embed de sucesso
            const embed = new EmbedBuilder()
                .setColor(fundoCode.background_color1)
                .setTitle('🎨 Fundo Equipado com Sucesso!')
                .setDescription(`Fundo **${fundoCode.description}** foi aplicado à carta **#${cartaId}**!`)
                .addFields(
                    { name: '🎨 Tipo', value: fundoCode.background_type, inline: true },
                    { name: '🌈 Cor Principal', value: fundoCode.background_color1, inline: true },
                    { name: '💳 Carta ID', value: `#${cartaId}`, inline: true }
                )
                .setFooter({ text: `Use /mostrarcarta ${cartaId} para ver o resultado!` })
                .setTimestamp();

            if (fundoCode.background_color2) {
                embed.addFields({ name: '🎨 Cor Secundária', value: fundoCode.background_color2, inline: true });
            }

            await interaction.editReply({ embeds: [embed], ephemeral: true });

        } catch (error) {
            console.error('Erro ao equipar fundo:', error);
            await interaction.editReply({
                content: '❌ Erro ao equipar fundo. Tente novamente.',
                ephemeral: true
            });
        }
    }
};
