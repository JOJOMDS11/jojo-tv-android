const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('resgatarborda')
        .setDescription('Resgatar borda personalizada comprada no site')
        .addStringOption(option =>
            option.setName('codigo')
                .setDescription('Código da borda (ex: BORDA-ABC123)')
                .setRequired(true)),

    async execute(interaction) {
        const codigo = interaction.options.getString('codigo').toUpperCase().trim();
        const userId = interaction.user.id;

        // ⚡ DEFER IMEDIATAMENTE com try-catch robusto
        try {
            await interaction.deferReply({ ephemeral: true });
        } catch (deferError) {
            console.error('[resgatarborda] Erro ao fazer defer:', deferError);
            try {
                await interaction.reply({ 
                    content: '❌ Erro ao processar comando. Tente novamente.', 
                    ephemeral: true 
                });
            } catch (replyError) {
                console.error('[resgatarborda] Erro ao responder:', replyError);
            }
            return;
        }

        try {
            // Verificar se player existe no banco principal
            const playerResult = await query(
                'SELECT discord_id FROM players WHERE discord_id = ?',
                [userId]
            );

            if (playerResult.length === 0) {
                return interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xFF0000)
                            .setTitle('❌ Jogador Não Encontrado')
                            .setDescription('Use `/criarjogador` primeiro!')
                    ]
                });
            }

            // Buscar código de borda no banco PRINCIPAL (jojodreamteam)
            const codeBordaResult = await query(
                'SELECT * FROM borda_codes WHERE code = ? AND usado = FALSE',
                [codigo]
            );

            if (codeBordaResult.length === 0) {
                return interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xFF0000)
                            .setTitle('❌ Código Inválido')
                            .setDescription('Este código não existe ou já foi usado.\n\n💡 Compre bordas por R$ 2,99 em: https://jojovendas.vercel.app')
                    ]
                });
            }

            const bordaCode = codeBordaResult[0];

            // Marcar código como usado
            await query(
                'UPDATE borda_codes SET usado = TRUE, usado_por_discord_id = ?, data_uso = NOW() WHERE code = ?',
                [userId, codigo]
            );

            // Aplicar borda em TODAS as cartas do jogador
            const result = await query(
                'UPDATE user_cards SET borda_id = ? WHERE discord_id = ?',
                [bordaCode.id, userId]
            );

            const cartasAtualizadas = result.affectedRows || 0;

            // Criar gradiente visual
            const cor1 = bordaCode.cor1;
            const cor2 = bordaCode.cor2;
            const corDisplay = cor2 
                ? `🎨 ${cor1} ➜ ${cor2}` 
                : `🎨 ${cor1}`;

            const embed = new EmbedBuilder()
                .setColor(parseInt(cor1.replace('#', ''), 16))
                .setTitle('✅ Borda Resgatada!')
                .setDescription(
                    `Você resgatou uma borda personalizada!\n\n` +
                    `${corDisplay}\n\n` +
                    `📦 **Como equipar:**\n` +
                    `Use \`/equiparborda <id_da_carta>\` para aplicar esta borda.\n\n` +
                    `💡 Você pode trocar a borda entre suas cartas quando quiser!\n\n` +
                    `🎁 **BÔNUS SECRETO:** Cartas com borda ganham +5% nas partidas!`
                )
                .setFooter({ text: `Código: ${codigo}` })
                .setTimestamp();

            console.log(`🎨 ${interaction.user.tag} resgatou borda ${codigo} (${corDisplay})`);
            return interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('[resgatarborda] Erro:', error);
            console.error('Stack:', error.stack);
            
            try {
                return interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xFF0000)
                            .setTitle('❌ Erro')
                            .setDescription(`Ocorreu um erro ao resgatar a borda.\n\n**Erro:** ${error.message}`)
                    ]
                });
            } catch (editError) {
                console.error('[resgatarborda] Erro ao editar resposta:', editError);
            }
        }
    }
};
