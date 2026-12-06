const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const Team = require('../database/models/team');
const { getCardById } = require('../database/models/card');

// Mesma fórmula de pontos usada no timestats
function calcularPontuacao(t, cleanSheets = 0) {
    return (
        ((t.wins || 0) * 3) +
        ((t.losses || 0) * -2) +
        ((t.goals_for || 0) * 0.5) +
        ((t.assists || 0) * 0.5) +
        ((t.goals_against || 0) * -0.3) +
        (cleanSheets * 1.5)
    );
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ranking')
        .setDescription('Mostra o top 5 do ranking geral de times'),
    async execute(interaction) {
        try {
            // 🔹 Sempre ephemeral
            await interaction.deferReply({ ephemeral: true });

            // Buscar apenas times com escalação completa
            const teams = await Team.getTeamsWithFullLineup();
            if (!teams || teams.length === 0) {
                return await interaction.editReply({ content: 'Nenhum time encontrado.' });
            }

            const teamsWithScore = [];
            for (const t of teams) {
                // Só entra se tiver as 3 cartas escaladas
                if (!t.gk_card_id || !t.vl_card_id || !t.pv_card_id) continue;

                // Buscar clean sheets dos cards escalados
                let csFromCards = 0;
                for (const pos of ['gk_card_id', 'vl_card_id', 'pv_card_id']) {
                    if (t[pos]) {
                        const card = await getCardById(t[pos], t.owner_discord_id);
                        if (card) csFromCards += card.clean_sheets || 0;
                    }
                }
                const cs = (t.clean_sheets || 0) + (t.cleanSheets || 0);
                teamsWithScore.push({
                    team: t,
                    score: calcularPontuacao(t, cs + csFromCards),
                    cleanSheets: cs,
                    cleanSheetsCards: csFromCards,
                    cleanSheetsTotal: cs + csFromCards
                });
            }

            teamsWithScore.sort((a, b) => b.score - a.score);
            const top5 = teamsWithScore.slice(0, 5);

            const embed = new EmbedBuilder()
                .setTitle('🏆 Ranking Geral de Times - Top 5')
                .setColor('#FFD700');

            // Adicionar os times com medalhas
            top5.forEach((item, idx) => {
                const t = item.team;
                const matches = (t.wins || 0) + (t.losses || 0) + (t.draws || 0);

                // 🏅 Medalhas só para top 3
                let medal = '';
                if (idx === 0) medal = '🥇';
                else if (idx === 1) medal = '🥈';
                else if (idx === 2) medal = '🥉';

                embed.addFields({
                    name: `${medal ? medal + ' ' : ''}#${idx + 1} - ${t.name}`,
                    value:
                        `**${item.score.toFixed(2)} pontos**\n` +
                        `👑 Dono: <@${t.owner_discord_id}>\n` +
                        `Partidas: ${matches} | Vitórias: ${t.wins || 0} | Empates: ${t.draws || 0} | Derrotas: ${t.losses || 0}\n` +
                        `Gols: ${t.goals_for || 0} | Assists: ${t.assists || 0} | Gols Sofridos: ${t.goals_against || 0}\n` +
                        `Clean Sheets (Time): ${item.cleanSheets} | Clean Sheets (Cartas): ${item.cleanSheetsCards} | Clean Sheets (Total): ${item.cleanSheetsTotal}`,
                    inline: false
                });
            });

            await interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error('Erro ao executar ranking:', error);
            const embed = new EmbedBuilder()
                .setTitle('❌ Erro')
                .setDescription('Erro ao carregar ranking.');
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ embeds: [embed] });
            } else {
                await interaction.reply({ embeds: [embed], ephemeral: true });
            }
        }
    }
};
