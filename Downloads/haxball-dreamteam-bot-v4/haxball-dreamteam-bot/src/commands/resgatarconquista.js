const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');
const { CONQUISTAS, resgatarConquistas } = require('./conquistas');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('resgatarconquista')
        .setDescription('🎁 Resgatar recompensa de uma conquista completada')
        .addStringOption(option =>
            option.setName('categoria')
                .setDescription('Categoria da conquista')
                .setRequired(true)
                .addChoices(
                    { name: '🐐 Colecionador GOAT', value: 'goat' },
                    { name: '💎 Colecionador Prime', value: 'prime' },
                    { name: '🌟 Colecionador Prime Purple', value: 'prime_purple' },
                    { name: '🏆 Vitórias', value: 'vitorias' },
                    { name: '⚽ Gols', value: 'gols' },
                    { name: '🧤 Clean Sheets', value: 'cs' },
                    { name: '🔄 Trocas', value: 'trocas' },
                    { name: '📦 Cartas Obtidas', value: 'cartas' },
                    { name: '💰 Magnata', value: 'magnata' }
                ))
        .addIntegerOption(option =>
            option.setName('nivel')
                .setDescription('Nível da conquista (1, 2, 3...)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(6)),

    async execute(interaction) {
        // ⚡ DEFER IMEDIATAMENTE
        let deferred = false;
        try {
            await interaction.deferReply({ ephemeral: true });
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [resgatarconquista] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [resgatarconquista] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            const userId = interaction.user.id;
            const categoria = interaction.options.getString('categoria');
            const nivel = interaction.options.getInteger('nivel') || 1;

            // Mapear categoria + nível para ID da conquista
            const categoriaMap = {
                'goat': ['goat_collector_20', 'goat_collector_50', 'goat_collector_100'],
                'prime': ['prime_collector_20', 'prime_collector_50'],
                'prime_purple': ['prime_purple_collector_5', 'prime_purple_collector_10'],
                'vitorias': ['vitorias_5', 'vitorias_15', 'vitorias_25', 'vitorias_50', 'vitorias_100'],
                'gols': ['gols_100', 'gols_200', 'gols_350', 'gols_500'],
                'cs': ['cs_10', 'cs_25', 'cs_50', 'cs_100'],
                'trocas': ['trocas_1', 'trocas_3', 'trocas_6', 'trocas_12', 'trocas_15', 'trocas_20'],
                'cartas': ['cartas_25', 'cartas_35', 'cartas_50', 'cartas_60', 'cartas_70', 'cartas_100'],
                'magnata': ['magnata']
            };

            const conquistasCategoria = categoriaMap[categoria];
            if (!conquistasCategoria) {
                return interaction.editReply({ content: '❌ Categoria não encontrada!' });
            }

            const conquistaId = conquistasCategoria[nivel - 1];
            if (!conquistaId) {
                return interaction.editReply({ 
                    content: `❌ Nível inválido! Esta categoria tem apenas ${conquistasCategoria.length} níveis.` 
                });
            }

            const conquista = CONQUISTAS[conquistaId];
            if (!conquista) {
                return interaction.editReply({ content: '❌ Conquista não encontrada!' });
            }

            const jaResgatada = await query(
                'SELECT resgatada FROM player_conquistas WHERE discord_id = ? AND conquista_id = ?',
                [userId, conquistaId]
            );

            if (jaResgatada.length > 0 && jaResgatada[0].resgatada) {
                return interaction.editReply({ 
                    content: `❌ Você já resgatou a conquista **${conquista.nome}**!` 
                });
            }

            const progresso = await conquista.verificar(userId);
            const completada = progresso >= conquista.objetivo;

            if (!completada) {
                const faltam = conquista.objetivo - progresso;
                return interaction.editReply({ 
                    content: `❌ Você ainda não completou **${conquista.nome}**!\n\n` +
                        `📊 **Progresso:** ${progresso}/${conquista.objetivo}\n` +
                        `⏳ **Faltam:** ${faltam}\n\n` +
                        `${conquista.descricao}`
                });
            }

            const resultado = await resgatarConquistas(userId, [conquistaId]);
            if (resultado.ocupado) {
                return interaction.editReply({ content: '⏳ Seu resgate anterior ainda está sendo processado.' });
            }
            if (!resultado.resgatadas.length) {
                return interaction.editReply({ content: `❌ Você já resgatou a conquista **${conquista.nome}**!` });
            }
            const novoSaldo = resultado.saldo;

            // Embed de sucesso
            const embed = new EmbedBuilder()
                .setTitle('🎉 Conquista Resgatada!')
                .setDescription(`Você resgatou: **${conquista.nome}**\n\n${conquista.descricao}`)
                .addFields(
                    { name: '💰 Recompensa', value: `**${conquista.recompensa} Purple Coins**`, inline: true },
                    { name: '💼 Novo Saldo', value: `**${Number(novoSaldo).toLocaleString('pt-BR')} PC**`, inline: true }
                )
                .setColor(0x10B981)
                .setFooter({ text: 'Use /conquistas para ver sua próxima meta!' })
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

            // Log
            console.log(`🏅 ${interaction.user.tag} resgatou conquista: ${conquista.nome} (+${conquista.recompensa} PC)`);

        } catch (error) {
            console.error('❌ [resgatarconquista] Erro no comando:', error);
            console.error('Stack trace:', error.stack);

            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao resgatar conquista: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [resgatarconquista] Falha ao notificar erro:', replyErr);
            }
        }
    }
};
