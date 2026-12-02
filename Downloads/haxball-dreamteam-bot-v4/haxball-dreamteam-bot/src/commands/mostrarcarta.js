const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { getPlayerByDiscordId } = require('../database/models/player');
const { getCardById } = require('../database/models/card');
const { generateCardImage } = require('../utils/imageGenerator');
const { getCardSellPrice } = require('../utils/cardPricing');
const { generateSimpleCardImage } = require('../utils/simpleImageGenerator');
const { convertAvatarCode } = require('../utils/avatarConverter');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mostrarcarta')
        .setDescription('🎴 Mostrar detalhes de uma carta específica com imagem!')
        .addIntegerOption(option =>
            option.setName('id')
                .setDescription('ID da carta que você quer ver')
                .setRequired(true)),

    async execute(interaction) {
        // Defer IMEDIATAMENTE para evitar "Unknown interaction"
        let deferred = false;
        try {
            await interaction.deferReply(); // Público para todos verem
            deferred = true;
        } catch (deferErr) {
            console.error('Erro ao fazer defer do mostrarcarta (interação expirou?):', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('Falha ao notificar usuário sobre defer:', replyErr);
            }
            return;
        }

        try {
            const playerId = interaction.user.id;
            const cardId = interaction.options.getInteger('id');

            // Verificar se tem player
            let player = await getPlayerByDiscordId(playerId);
            if (!player) {
                return await interaction.editReply({
                    content: '❌ **JOGADOR NÃO ENCONTRADO!**\n' +
                        '🎮 Use `/registrartime` para se registrar primeiro!'
                });
            }

            // Buscar a carta
            const card = await getCardById(cardId, playerId);

            if (!card) {
                return await interaction.editReply({
                    content: `❌ **CARTA #${cardId} NÃO ENCONTRADA!**\n` +
                        '🔍 Verifique se o ID está correto e se a carta é sua.'
                });
            }

            // Definir cores por raridade
            const cores = {
                'Prime Purple': '#9333EA',  // Roxo mais escuro - ULTRA RARO
                'Prime': '#8B5CF6',         // Roxo
                'GOAT': '#F59E0B',          // Dourado
                'Médio': '#3B82F6',         // Azul
                'Bagre': '#6B7280'          // Cinza
            };

            const cor = cores[card.rarity] || '#FFFFFF';

            // Definir emojis por raridade
            const emojis = {
                'Prime Purple': '💎',  // PURPLE PRIME - ULTRA RARO
                'Prime': '⭐',
                'GOAT': '🐐',
                'Médio': '🥈',
                'Bagre': '🐟'
            };

            const emoji = emojis[card.rarity] || '🎴';

            // Stats específicos por posição
            let statsText = '';
            const prevStats = card.stats && card.stats._last_pre_habilidade ? card.stats._last_pre_habilidade : null;
            const currentStats = card.stats || {};

            // Helper to format diffs when previous snapshot exists
            const formatDiffs = (prev, next, position, fallback) => {
                const posMap = {
                    'GK': [['posicionamento', 'POS'], ['saidaDeBola', 'SAI'], ['defesa', 'DEF'], ['drible', 'DRI']],
                    'VL': [['defesa', 'DEF'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']],
                    'PV': [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']]
                };
                const keys = posMap[position] || [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']];
                const lines = [];
                for (const [k, label] of keys) {
                    const oldV = Number(prev && typeof prev[k] !== 'undefined' ? prev[k] : (fallback[k] || 0)) || 0;
                    const newV = Number(next && typeof next[k] !== 'undefined' ? next[k] : (fallback[k] || 0)) || 0;
                    if (newV !== oldV) lines.push(`${label}: ${oldV} > ${newV}`);
                    else if (oldV !== 0) lines.push(`${label}: ${oldV} = ${newV}`);
                }
                return lines.join('\n');
            };

            if (prevStats) {
                // Show diffs using prev snapshot
                statsText = formatDiffs(prevStats, currentStats, card.position, card);
            } else if (card.stats) {
                if (card.position === 'GK') {
                    statsText = `🥅 **POS:** ${card.stats.posicionamento || 60}\n` +
                        `🧤 **SAI:** ${card.stats.saidaDeBola || 60}\n` +
                        `🛡️ **DEF:** ${card.stats.defesa || 60}\n` +
                        `⚽ **DRI:** ${card.stats.drible || 60}`;
                } else if (card.position === 'VL') {
                    statsText = `🛡️ **DEF:** ${card.stats.defesa || 60}\n` +
                        `⚽ **DRI:** ${card.stats.drible || 60}\n` +
                        `🎯 **PAS:** ${card.stats.passe || 60}\n` +
                        `🥅 **FIN:** ${card.stats.finalizacao || 60}`;
                } else if (card.position === 'PV') {
                    statsText = `📍 **POS:** ${card.stats.posicionamento || 60}\n` +
                        `⚽ **DRI:** ${card.stats.drible || 60}\n` +
                        `🎯 **PAS:** ${card.stats.passe || 60}\n` +
                        `🥅 **FIN:** ${card.stats.finalizacao || 60}`;
                }
            } else {
                statsText = 'Stats não disponíveis';
            }

            // 🎨 SEMPRE gerar imagem simples da carta (sem stats)
            let cardImageAttachment = null;
            try {
                console.log('🎨 Gerando imagem simples da carta...');
                
                // 🎨 Construir custom_background se tiver fundo_cor1 e fundo_cor2
                // Se não tiver, usar o custom_background que já existe (formato antigo)
                let customBackground = card.custom_background || null;
                if (card.fundo_cor1 && card.fundo_cor2) {
                    customBackground = `${card.fundo_cor1}|${card.fundo_cor2}`;
                } else if (card.fundo_cor1) {
                    customBackground = card.fundo_cor1;
                }
                
                console.log('🎨 [DEBUG MOSTRARCARTA] Dados da carta:', {
                    id: card.id,
                    fundo_cor1: card.fundo_cor1,
                    fundo_cor2: card.fundo_cor2,
                    custom_background: customBackground,
                    borda_cor1: card.borda_cor1,
                    borda_cor2: card.borda_cor2
                });
                
                const imageBuffer = await generateSimpleCardImage({
                    player_name: card.player_name,
                    avatar: convertAvatarCode(card.avatar || card.template_avatar),
                    overall: card.overall_rating,
                    rarity: card.rarity,
                    borda_cor1: card.borda_cor1,
                    borda_cor2: card.borda_cor2,
                    custom_background: customBackground
                });

                if (imageBuffer) {
                    cardImageAttachment = new AttachmentBuilder(imageBuffer, {
                        name: `carta_${card.player_name.replace(/\s+/g, '_')}_${card.id}.png`
                    });
                    console.log('✅ Imagem da carta gerada com sucesso!');
                }
            } catch (imageError) {
                console.warn('⚠️ Erro ao gerar imagem da carta:', imageError && imageError.message ? imageError.message : imageError);
            }

            // Converter o avatar de código para emoji real (já importado no topo)
            const playerAvatar = convertAvatarCode(card.avatar || card.template_avatar);

            // Preparar informação da coleção
            let colecaoInfo = '';
            if (card.colecao_nome) {
                const colecaoIcone = convertAvatarCode(card.colecao_icone) || '📦';
                colecaoInfo = `\n🎁 **Coleção:** ${colecaoIcone} ${card.colecao_nome}`;
            } else {
                // Mostrar N/A se não tiver coleção
                colecaoInfo = `\n🎁 **Coleção:** N/A`;
            }

            // Preparar informação da BORDA CUSTOMIZADA
            let bordaInfo = '';
            if (card.borda_cor1 && card.borda_cor2) {
                bordaInfo = `\n🎨 **Borda:** \`${card.borda_cor1}\` ▸ \`${card.borda_cor2}\``;
            }

            // Criar embed conforme novo layout solicitado
            const embed = new EmbedBuilder()
                .setColor(cor)
                .setTitle(`${emoji} ${card.player_name} ${playerAvatar}`)
                .setDescription(`🎴 **Carta ID:** \`#${card.id}\`\n🧾 **Nome:** ${card.player_name}\n📍 **Posição:** ${card.position}\n⭐ **Overall:** ${card.overall_rating}\n✨ **Habilidade:** ${card.habilidade_equipada || 'SEM'}${colecaoInfo}${bordaInfo}`)
                .addFields(
                    { name: '💎 Raridade', value: `${emoji} ${card.rarity}`, inline: true },
                    { name: '💰 Valor de Venda', value: `${getCardSellPrice({ rarity: card.rarity, overall: card.overall_rating, stats: card.stats })} Purple Coins`, inline: true },
                    { name: '\u200b', value: '\u200b', inline: true }, // campo vazio para alinhamento
                    { name: '📊 Estatísticas Detalhadas', value: statsText, inline: false }
                );

            // Adicionar estatísticas específicas baseadas na posição
            if (card.position === 'GK') {
                // Adiciona gols e assistências do goleiro, se existirem
                let gkStats = `🏟️ **Jogos:** ${card.games_played || 0}\n🥅 **Gols Sofridos:** ${card.goals_conceded || 0}\n🛡️ **Jogos sem Sofrer Gols:** ${card.clean_sheets || 0}\n⚽ **Gols Contra:** ${card.own_goals || 0}`;
                if ((card.goals && card.goals > 0) || (card.assists && card.assists > 0)) {
                    gkStats += `\n⚽ **Gols:** ${card.goals || 0}`;
                    gkStats += `\n🎯 **Assistências:** ${card.assists || 0}`;
                }
                embed.addFields(
                    { name: '🥅 Stats de Goleiro', value: gkStats, inline: true },
                    { name: '📈 Performance de Goleiro', value: `🎯 **Média Gols/Jogo:** ${card.games_played > 0 ? ((card.goals_conceded || 0) / card.games_played).toFixed(2) : '0.00'}\n📊 **% Clean Sheets:** ${card.games_played > 0 ? (((card.clean_sheets || 0) / card.games_played) * 100).toFixed(1) : '0.0'}%`, inline: true }
                );
            } else {
                embed.addFields(
                    { name: '🎮 Histórico de Jogos', value: `🏟️ **Jogos:** ${card.games_played || 0}\n⚽ **Gols:** ${card.goals || 0}\n🎯 **Assistências:** ${card.assists || 0}\n🔄 **Gols Contra:** ${card.own_goals || 0}`, inline: true },
                    { name: '📈 Performance', value: `🎯 **Média de Gols:** ${card.games_played > 0 ? ((card.goals || 0) / card.games_played).toFixed(2) : '0.00'}\n📊 **Média de Assists:** ${card.games_played > 0 ? ((card.assists || 0) / card.games_played).toFixed(2) : '0.00'}`, inline: true }
                );
            }

            // Adicionar imagem da carta se disponível
            if (cardImageAttachment) {
                embed.setImage(`attachment://${cardImageAttachment.name}`);
            }

            embed.setTimestamp()
                .setFooter({ text: `HaxBall DreamTeam • Carta de ${interaction.user.username}`, iconURL: interaction.user.displayAvatarURL() });

            // Responder SEMPRE com a imagem da carta
            const responseData = { embeds: [embed] };
            if (cardImageAttachment) responseData.files = [cardImageAttachment];
            await interaction.editReply(responseData);

        } catch (error) {
            console.error('Erro no comando mostrarcarta:', error);

            const errorMessage = {
                content: '❌ **Erro interno!**\n' +
                    'Algo deu errado ao mostrar a carta. Tente novamente.'
            };

            try {
                if (deferred) {
                    await interaction.editReply(errorMessage);
                } else if (!interaction.replied) {
                    await interaction.reply({ ...errorMessage, ephemeral: true });
                } else {
                    await interaction.followUp({ ...errorMessage, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('Falha ao notificar usuário sobre erro:', replyErr);
                try {
                    await interaction.channel.send(errorMessage.content);
                } catch (chanErr) {
                    console.error('Falha ao enviar no canal:', chanErr);
                }
            }
        }
    }
};

// (pricing handled by src/utils/cardPricing.js)
