const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const Team = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { getPlayerByDiscordId } = require('../database/models/player');

// Mapeamento de treinadores e patrocinadores
const TREINADORES = {
    jojo: { nome: '🧙 Jojo', emoji: '🧙' },
    silbao: { nome: '⚽ Silbão', emoji: '⚽' },
    esquece: { nome: '🛡️ Esquece', emoji: '🛡️' },
    rivelindo: { nome: '🧤 Rivelindo', emoji: '🧤' },
    steca: { nome: '🎯 Steca', emoji: '🎯' }
};

const PATROCINIOS = {
    // Adicionar mapeamento quando criar tabela patrocinios
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('timestats')
        .setDescription('Mostra as estatísticas completas do seu time'),

    async execute(interaction) {
        // ⚡ DEFER IMEDIATAMENTE
        let deferred = false;
        try {
            await interaction.deferReply();
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [timestats] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [timestats] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {

            const discordId = interaction.user.id;

            // Buscar time do usuário
            const team = await Team.getTeamByOwner(discordId);

            if (!team) {
                const embed = new EmbedBuilder()
                    .setColor('#ff0000')
                    .setTitle('❌ Time não encontrado')
                    .setDescription('Você ainda não possui um time registrado. Use `/registrartime` primeiro.');

                return await interaction.editReply({ embeds: [embed] });
            }

            // Buscar dados do jogador (treinador e patrocínio)
            const player = await getPlayerByDiscordId(discordId);
            let treinadorInfo = '';
            let patrocinioInfo = '';
            
            if (player) {
                if (player.treinador_id && TREINADORES[player.treinador_id]) {
                    treinadorInfo = `\n👨‍🏫 **Treinador:** ${TREINADORES[player.treinador_id].nome}`;
                } else {
                    treinadorInfo = '\n👨‍🏫 **Treinador:** ❌ Sem treinador';
                }
            }
            
            // Buscar patrocínio do time
            if (team.patrocinio_id) {
                try {
                    const { query } = require('../database/connection');
                    const [patrocinio] = await query(
                        'SELECT nome, bonus_atributo, bonus_valor FROM patrocinios WHERE id = ?',
                        [team.patrocinio_id]
                    );
                    if (patrocinio) {
                        patrocinioInfo = `\n💼 **Patrocínio:** ${patrocinio.nome} (+${patrocinio.bonus_valor} ${patrocinio.bonus_atributo})`;
                    } else {
                        patrocinioInfo = '\n💼 **Patrocínio:** ❌ Sem patrocínio';
                    }
                } catch (error) {
                    console.error('timestats: Erro ao buscar patrocínio:', error);
                    patrocinioInfo = '\n💼 **Patrocínio:** ❌ Sem patrocínio';
                }
            } else {
                patrocinioInfo = '\n💼 **Patrocínio:** ❌ Sem patrocínio';
            }

            // Emojis para habilidades
            const habilidadeEmojis = {
                'Muralha': '🧱',
                'GK Libero': '🦅',
                'GK Skill': '🕹️',
                'Maestro': '🎼',
                'Pitbull': '🐶',
                'Box to Box': '📦',
                'Matador': '🎯',
                'Falso 9': '🕵️',
                'Ponta': '🏃'
            };

            // Só mostra stats se tiver as 3 cartas escaladas
            if (!team.gk_card_id || !team.vl_card_id || !team.pv_card_id) {
                const embed = new EmbedBuilder()
                    .setColor('#ff0000')
                    .setTitle('❌ Escalação incompleta')
                    .setDescription('Seu time precisa ter as 3 cartas escaladas (gk, vl, pv) para mostrar as estatísticas completas.');
                return await interaction.editReply({ embeds: [embed] });
            }

            // Calcular overall médio das cartas escaladas
            let teamOverall = 0;
            let escalatedCards = 0;
            const rarityCount = { Prime: 0, GOAT: 0, Médio: 0, Bagre: 0 };

            // Buscar cartas escaladas e CS dos cards
            let csFromCards = 0;
            let habilidadesEquipe = [];
            const posNames = {
                'gk_card_id': { emoji: '🧤', name: 'GK' },
                'vl_card_id': { emoji: '🛡️', name: 'VL' },
                'pv_card_id': { emoji: '⚡', name: 'PV' }
            };
            
            for (const pos of ['gk_card_id', 'vl_card_id', 'pv_card_id']) {
                if (team[pos]) {
                    const card = await getCardById(team[pos], discordId);
                    if (card) {
                        teamOverall += card.overall_rating || 0;
                        escalatedCards++;
                        rarityCount[card.rarity] = (rarityCount[card.rarity] || 0) + 1;
                        csFromCards += card.clean_sheets || 0;
                        
                        // Pegar habilidade equipada DESTA carta específica
                        const habilidade = card.habilidade_equipada || null;
                        const emoji = habilidade && habilidadeEmojis[habilidade] ? habilidadeEmojis[habilidade] : '';
                        const posData = posNames[pos];
                        
                        habilidadesEquipe.push({ 
                            pos,
                            posEmoji: posData.emoji,
                            posName: posData.name,
                            playerName: card.player_name,
                            habilidade,
                            emoji,
                            overall: card.overall_rating
                        });
                    }
                }
            }
            const avgOverall = escalatedCards > 0 ? Math.round(teamOverall / escalatedCards) : 0;

            // Determinar poder do time
            let poderTime = '';
            let embedColor = '#0099ff';

            if (avgOverall >= 90) {
                poderTime = '🔥 **LENDÁRIO**';
                embedColor = '#9B59B6'; // Roxo
            } else if (avgOverall >= 80) {
                poderTime = '⚡ **ELITE**';
                embedColor = '#F1C40F'; // Dourado
            } else if (avgOverall >= 70) {
                poderTime = '💪 **FORTE**';
                embedColor = '#3498DB'; // Azul
            } else if (avgOverall >= 60) {
                poderTime = '⚽ **MÉDIO**';
                embedColor = '#2ECC71'; // Verde
            } else {
                poderTime = '🌱 **INICIANTE**';
                embedColor = '#95A5A6'; // Cinza
            }

            // Calcular estatísticas
            const totalMatches = (team.wins || 0) + (team.losses || 0) + (team.draws || 0);
            const winRate = totalMatches > 0 ? (((team.wins || 0) / totalMatches) * 100).toFixed(1) : '0.0';
            const goalDiff = (team.goals_for || 0) - (team.goals_against || 0);
            const avgGoalsFor = totalMatches > 0 ? ((team.goals_for || 0) / totalMatches).toFixed(1) : '0.0';
            const avgGoalsAgainst = totalMatches > 0 ? ((team.goals_against || 0) / totalMatches).toFixed(1) : '0.0';

            // Clean sheets do time (campo do próprio time, persistente, compatível com cleanSheets/camelCase)
            let totalCleanSheets = (team.clean_sheets || 0) + (team.cleanSheets || 0);

            // Clean sheets dos cards escalados (soma dos clean_sheets dos cards)
            let totalCleanSheetsFull = totalCleanSheets + csFromCards;

            // Fórmula personalizada de pontos para ranking
            function calcRankingScore(t, cleanSheets) {
                return (
                    ((t.wins || 0) * 3) +
                    ((t.losses || 0) * -2) +
                    ((t.goals_for || 0) * 0.5) +
                    ((t.assists || 0) * 0.5) +
                    ((t.goals_against || 0) * -0.3) +
                    (cleanSheets * 1.5)
                );
            }

            // Calcular ranking baseado na fórmula personalizada (posição entre todos os times)
            let ranking = 'N/A';
            try {
                const allTeams = await Team.getAllTeams();
                const teamsWithScore = [];
                for (const t of allTeams) {
                    // Usar apenas stats persistentes do time
                    const cs = (t.clean_sheets || 0) + (t.cleanSheets || 0);
                    teamsWithScore.push({ id: t.id, score: calcRankingScore(t, cs) });
                }
                teamsWithScore.sort((a, b) => b.score - a.score);
                const pos = teamsWithScore.findIndex(t => t.id === team.id);
                if (pos !== -1) ranking = (pos + 1).toString();
            } catch (e) {
                console.error('Erro ao calcular ranking:', e);
            }

            // Criar embed com estatísticas do time (resumido, sem detalhes de cada carta)
            const embed = new EmbedBuilder()
                .setColor(embedColor)
                .setTitle(`🏆 Estatísticas do ${team.name}`)
                .setDescription(`${poderTime} | **Overall Médio:** ${avgOverall} | **Cartas Escaladas:** ${escalatedCards}/3${treinadorInfo}${patrocinioInfo}\n\n` +
                    `**🎯 Escalação & Habilidades:**\n` +
                    habilidadesEquipe.map(h => {
                        const habilidadeText = h.habilidade 
                            ? `${h.emoji} **${h.habilidade}**` 
                            : '❌ *Sem habilidade*';
                        return `${h.posEmoji} **${h.posName}** - ${h.playerName} (${h.overall}) | ${habilidadeText}`;
                    }).join('\n')
                )
                .addFields([
                    { name: '👑 Proprietário', value: `<@${team.owner_discord_id}>`, inline: true },
                    { name: '🏟️ Partidas Jogadas', value: totalMatches.toString(), inline: true },
                    { name: '📈 Taxa de Vitória', value: `${winRate}%`, inline: true },
                    { name: '✅ Vitórias', value: (team.wins || 0).toString(), inline: true },
                    { name: '❌ Derrotas', value: (team.losses || 0).toString(), inline: true },
                    { name: '⚖️ Empates', value: (team.draws || 0).toString(), inline: true },
                    { name: '⚽ Gols Marcados', value: (team.goals_for || 0).toString(), inline: true },
                    { name: '🥅 Gols Sofridos', value: (team.goals_against || 0).toString(), inline: true },
                    { name: '📊 Saldo de Gols', value: goalDiff >= 0 ? `+${goalDiff}` : goalDiff.toString(), inline: true },
                    { name: '🧤 Clean Sheets (Time)', value: totalCleanSheets.toString(), inline: true },
                    { name: '🧤 Clean Sheets (Cartas)', value: csFromCards.toString(), inline: true },
                    { name: '🧤 Clean Sheets (Total)', value: totalCleanSheetsFull.toString(), inline: true },
                    { name: '📈 Média Gols/Partida', value: avgGoalsFor.toString(), inline: true },
                    { name: '📉 Média Sofridos/Partida', value: avgGoalsAgainst.toString(), inline: true },
                    { name: '🏅 Ranking', value: `#${ranking} (${calcRankingScore(team, totalCleanSheetsFull).toFixed(2)} pts)`, inline: true }
                ])
                .setFooter({ text: `Time ID: ${team.id} | Criado em ${new Date(team.created_at).toLocaleDateString()}` })
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('Erro ao buscar estatísticas do time:', error);

            const embed = new EmbedBuilder()
                .setColor('#ff0000')
                .setTitle('❌ Erro')
                .setDescription('Houve um erro ao buscar as estatísticas do seu time. Tente novamente mais tarde.');

            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ embeds: [embed] });
            } else {
                await interaction.reply({ embeds: [embed], ephemeral: true });
            }
        }
    }
};
