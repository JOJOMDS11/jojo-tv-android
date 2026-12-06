const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const Tournament = require('../database/models/tournament');
const { query } = require('../database/connection');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('campeoes')
        .setDescription('Lista todos os torneios finalizados e seus campeões (1º, 2º, 3º)'),

    async execute(interaction) {
        // ⚡ DEFER IMEDIATAMENTE
        let deferred = false;
        try {
            await interaction.deferReply();
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [campeoes] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [campeoes] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            await Tournament.ensureTable();
            // Busca torneios com pódio definido
            const torneios = await query(`SELECT t.*, 
                t1.name as champion_name, t2.name as runnerup_name, t3.name as thirdplace_name
                FROM tournaments t
                LEFT JOIN teams t1 ON t.champion_team_id = t1.id
                LEFT JOIN teams t2 ON t.runnerup_team_id = t2.id
                LEFT JOIN teams t3 ON t.thirdplace_team_id = t3.id
                WHERE t.champion_team_id IS NOT NULL
                ORDER BY t.date DESC, t.created_at DESC
                LIMIT 30`);
            if (!torneios.length) {
                return await interaction.editReply('Nenhum torneio finalizado com pódio registrado ainda.');
            }
            const lines = torneios.map(t => {
                const data = t.date ? new Date(t.date).toLocaleDateString('pt-BR') : '-';
                return `🏆 **${t.name}** (${data})\n🥇 ${t.champion_name || '---'}\n🥈 ${t.runnerup_name || '---'}\n🥉 ${t.thirdplace_name || '---'}\n`;
            });
            const embed = new EmbedBuilder()
                .setTitle('Histórico de Campeões')
                .setDescription(lines.join('\n'))
                .setColor(0xf1c40f)
                .setTimestamp();
            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('❌ [campeoes] Erro no comando:', error);
            console.error('Stack trace:', error.stack);

            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao buscar campeões: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro ao buscar campeões: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro ao buscar campeões: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [campeoes] Falha ao notificar erro:', replyErr);
            }
        }
    }
};
