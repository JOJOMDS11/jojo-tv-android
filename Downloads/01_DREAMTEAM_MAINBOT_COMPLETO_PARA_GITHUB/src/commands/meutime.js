const {powerLine}=require('../utils/orbs');
const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { getPlayerByDiscordId } = require('../database/models/player');
const { getTeamByOwner } = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { convertAvatarCode } = require('../utils/avatarConverter');
const { generateFieldLayoutImage } = require('../utils/simpleImageGenerator');
const { query } = require('../database/connection');
const { compactPerformance } = require('../utils/cardPerformance');

const TIMEOUT_MS = 10000; // Aumentado para 10 segundos

const meutime = async (interaction) => {
    const startTime = Date.now();
    let timeoutHandle = null;

    // Helper para resposta segura
    const safeReply = async (content) => {
        try {
            if (deferred) {
                return await interaction.editReply(typeof content === 'string' ? { content } : content);
            } else {
                return await interaction.reply(typeof content === 'string' ? { content, ephemeral: true } : { ...content, ephemeral: true });
            }
        } catch (err) {
            console.error('❌ [meutime] Erro ao responder:', err);
        }
    };

    // ⚡ DEFER IMEDIATAMENTE
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [meutime] Erro ao fazer defer:', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [meutime] Falha ao notificar sobre defer:', replyErr);
        }
        return;
    }

    try {
        const playerId = interaction.user.id;

        // Verificar se tem time
        const team = await getTeamByOwner(playerId);
        if (!team) {
            return await safeReply('❌ **TIME NÃO ENCONTRADO!**\n🏆 Use `/registrartime` para criar seu time primeiro!');
        }

        // Buscar jogador (para pegar treinador e patrocínio)
        const player = await getPlayerByDiscordId(playerId);
        let treinadorNome = '❌ Sem treinador';
        let patrocinioNome = '❌ Sem patrocínio';
        
        if (player && player.treinador_id) {
            const { TREINADORES } = require('./treinador');
            const treinador = TREINADORES[player.treinador_id];
            if (treinador) {
                treinadorNome = treinador.nome;
            }
        }
        
        // Patrocínio ativo V2: os bônus antigos do catálogo não representam mais os contratos.
        try {
            const activeSponsor = await require('../utils/patrocinioV2').getTeamSponsor(team);
            if (activeSponsor) patrocinioNome = `🏢 **${activeSponsor.name}**\n✨ ${activeSponsor.specialPublic}`;
        } catch (error) { console.error('meutime: Erro ao buscar patrocínio V2:', error); }

        // Verificar timeout antes de buscar cartas
        if (Date.now() - startTime > TIMEOUT_MS) {
            return await safeReply('❌ Comando cancelado por timeout.');
        }

        // Emojis de raridade
        const rarityEmojis = {
            'Prime Purple': '🌌⚡',
            'Prime': '💎✨',
            'GOAT': '🏆🔥',
            'Médio': '⭐💫',
            'Bagre': '🐟💧'
        };

        // Buscar cartas da escalação usando getCardById individualmente (como no timestats.js e ANTIGOMEUTIMETESTE.js)
        const escalacao = {};
        let escalacaoCompleta = true;

        if (team.gk_card_id) {
            try {
                escalacao.gk = await getCardById(team.gk_card_id, playerId);
            } catch (error) {
                console.error('meutime: Erro ao buscar GK:', error);
                escalacao.gk = null;
            }
        } else {
            escalacaoCompleta = false;
        }

        if (team.vl_card_id) {
            try {
                escalacao.vl = await getCardById(team.vl_card_id, playerId);
            } catch (error) {
                console.error('meutime: Erro ao buscar VL:', error);
                escalacao.vl = null;
            }
        } else {
            escalacaoCompleta = false;
        }

        if (team.pv_card_id) {
            try {
                escalacao.pv = await getCardById(team.pv_card_id, playerId);
            } catch (error) {
                console.error('meutime: Erro ao buscar PV:', error);
                escalacao.pv = null;
            }
        } else {
            escalacaoCompleta = false;
        }

        // Verificar timeout final
        if (Date.now() - startTime > TIMEOUT_MS) {
            return await safeReply('❌ Comando cancelado por timeout.');
        }

        // Organizar escalação (já foi buscada acima)
        const escalacaoOrganizada = {
            gk: team.gk_card_id && escalacao.gk ? escalacao.gk : null,
            vl: team.vl_card_id && escalacao.vl ? escalacao.vl : null,
            pv: team.pv_card_id && escalacao.pv ? escalacao.pv : null
        };

        const escalacaoCompletaFinal = escalacaoOrganizada.gk && escalacaoOrganizada.vl && escalacaoOrganizada.pv;
        let jojoAverages={};
        try{jojoAverages=await require('../utils/jojoscore').statsForCards(Object.values(escalacaoOrganizada).filter(Boolean).map(c=>c.id));}
        catch(e){console.warn('[jojoscore] meutime sem notas (SQL pendente?):',e.message);}

        // 🎭 Estilo de jogo (grátis, /estilo)
        let estiloNome = '❌ Sem estilo';
        try { estiloNome = require('../utils/estilosJogo').formatarEstilo(team.estilo_jogo); } catch (e) { /* ignore */ }

        // Cor do embed baseada no status da escalação
        const embedColor = escalacaoCompletaFinal ? 0x00FF00 : 0xFF9900; // Verde se completa, laranja se incompleta

        const embed = new EmbedBuilder()
            .setColor(embedColor)
            .setTitle(`⚽ ${team.name} - ESCALAÇÃO ATUAL ⚽`)
            .setDescription('**Informações do time**\nConfira abaixo o elenco titular e o desempenho individual de cada carta.')
            .addFields(
                { name: '👤 Dono', value: interaction.user.username, inline: true },
                { name: '📋 Status', value: escalacaoCompletaFinal ? '✅ Completa' : '⚠️ Incompleta', inline: true },
                { name: '🎓 Treinador', value: treinadorNome || '❌ Sem treinador', inline: true },
                { name: '💼 Patrocínio · Habilidade especial', value: patrocinioNome || '❌ Sem patrocínio', inline: false },
                { name: '🎭 Estilo', value: estiloNome, inline: true }
            )
            .setThumbnail(interaction.user.displayAvatarURL());

        // Função para formatar informações de jogador com stats detalhados por posição
        const formatarJogador = (card, posicao, emoji) => {
            if (!card) {
                return `${emoji} **POSIÇÃO VAGA**\n❌ Use \`/escalar posicao:${posicao.toLowerCase()} carta_id:ID\``;
            }
            const avatar = convertAvatarCode(card.avatar || card.template_avatar || '⚽');
            const playerName = card.player_name || 'Jogador';
            const cardId = card.id || '???'; // ID da carta
            const overall = card.overall_rating || 0;
            const rarity = card.rarity || 'N/A';
            const colecao = card.colecao || 'N/A';
            const position = card.position || posicao;
            
            // 🎨 BORDA: Mostrar nome com indicador visual de borda + ID
            let nomeFormatado = `${avatar} **${playerName}** #${cardId}`;
            if (card.borda_id && card.borda_cor1 && card.borda_cor2) {
                // Mostrar nome com emojis de quadrado colorido representando as cores
                // Usar formatação especial para destacar que tem borda
                nomeFormatado = `${avatar} 🎨**${playerName}**🎨 #${cardId}`;
            }
            
            // Estatísticas do jogador
            const gamesPlayed = card.games_played || 0;
            const goals = card.goals || 0;
            const assists = card.assists || 0;
            const goalsConceded = card.goals_conceded || 0;
            const cleanSheets = card.clean_sheets || 0;
            
            // Stats detalhados por posição
            let statsText = '';
            if (card.stats) {
                if (posicao === 'GK') {
                    statsText = `🥅 POS: ${card.stats.posicionamento || 60} | 🧤 SAI: ${card.stats.saidaDeBola || 60} | 🛡️ DEF: ${card.stats.defesa || 60} | ⚽ DRI: ${card.stats.drible || 60}`;
                } else if (posicao === 'VL') {
                    statsText = `🛡️ DEF: ${card.stats.defesa || 60} | ⚽ DRI: ${card.stats.drible || 60} | 🎯 PAS: ${card.stats.passe || 60} | 🥅 FIN: ${card.stats.finalizacao || 60}`;
                } else if (posicao === 'PV') {
                    statsText = `🎯 POS: ${card.stats.posicionamento || 60} | ⚽ DRI: ${card.stats.drible || 60} | 🎯 PAS: ${card.stats.passe || 60} | 🥅 FIN: ${card.stats.finalizacao || 60}`;
                }
            } else {
                statsText = 'Stats não disponíveis';
            }
            
            // Estatísticas oficiais de jogo: GK também participa de gols e finalizações.
            const goalContributions = goals + assists;
            const goalContributionsPerGame = gamesPlayed > 0
                ? (goalContributions / gamesPlayed).toFixed(2)
                : '0.00';
            let gameStatsText = posicao === 'GK'
                ? `🏟️ **${gamesPlayed} jogos** · 🥅 **${goalsConceded} sofridos** · 🧤 **${cleanSheets} CS**\n⚽ **${goals} gols** · 🎯 **${assists} assist.** · 🤝 **G+A ${goalContributions} (${goalContributionsPerGame}/j)**`
                : `🏟️ **${gamesPlayed} jogos** · ⚽ **${goals} gols** · 🎯 **${assists} assist.** · 🤝 **G+A ${goalContributions} (${goalContributionsPerGame}/j)**`;
            const performanceText = compactPerformance(card, posicao);
            
            // Habilidade equipada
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
            
            const habilidade = card.habilidade_equipada || null;
            const habilidadeEmoji = habilidade && habilidadeEmojis[habilidade] ? habilidadeEmojis[habilidade] : '';
            const habilidadeText = habilidade 
                ? `✨ **Habilidade:** ${habilidadeEmoji} ${habilidade}` 
                : '❌ *Sem habilidade equipada*';
            
            const js=jojoAverages[card.id];
            const jsText=js?`\n🌟 **JOJOSCORE oficial:** ${Number(js.average).toFixed(2)} / 10 · ${js.games} partidas · 🏆 ${Number(js.mvps)||0} MVPs`:'\n🌟 **JOJOSCORE oficial:** sem nota';
            // Formato final com ID destacado e linhas separadas para leitura no celular.
            return `${emoji} ${nomeFormatado} [OVR: ${overall}] ${rarityEmojis[rarity] || ''}✨\n${statsText}\n${gameStatsText}\n📊 **Desempenho:** ${performanceText}\n${habilidadeText}${powerLine(card) ? `\n${powerLine(card)}` : ''}${jsText}`;
        };

        // Cada posição fica em um bloco separado, com respiro visual entre as cartas.
        const spacerField = { name: '\u200B', value: '\u200B\n\u200B', inline: false };
        embed.addFields(
            { name: '🥅 GOLEIRO (GK)', value: formatarJogador(escalacaoOrganizada.gk, 'GK', '🥅'), inline: false },
            spacerField,
            { name: '⚽ VOLANTE (VL)', value: formatarJogador(escalacaoOrganizada.vl, 'VL', '⚽'), inline: false },
            spacerField,
            { name: '🎯 PIVÔ (PV)', value: formatarJogador(escalacaoOrganizada.pv, 'PV', '🎯'), inline: false }
        );

        // Adicionar estatísticas do time se escalação completa
        if (escalacaoCompletaFinal) {
            const overallTotal = (escalacaoOrganizada.gk.overall_rating || 0) + 
                               (escalacaoOrganizada.vl.overall_rating || 0) + 
                               (escalacaoOrganizada.pv.overall_rating || 0);
            const overallMedio = Math.round(overallTotal / 3);
            
            embed.addFields({
                name: '📈 ESTATÍSTICAS DO TIME',
                value: `⭐ **Overall Médio:** ${overallMedio}\n🔢 **Overall Total:** ${overallTotal}\n🏆 **Status:** Pronto para desafios!`,
                inline: false
            });
        } else {
            embed.addFields({
                name: '⚠️ AÇÕES NECESSÁRIAS',
                value: '🔹 Complete sua escalação usando `/escalar`\n🔹 Use `/minhascartas` para ver suas cartas\n🔹 Use `/desafiar` para jogar contra outros!',
                inline: false
            });
        }

        embed.setFooter({
            text: 'Use /escalar para alterar jogadores | /desafiar para jogar',
            iconURL: interaction.user.displayAvatarURL()
        }).setTimestamp();

        // �️ GERAR IMAGEM DE CAMPO COM AS 3 CARTAS
        try {
            const fieldImage = await generateFieldLayoutImage({
                gk: escalacaoOrganizada.gk,
                vl: escalacaoOrganizada.vl,
                pv: escalacaoOrganizada.pv
            });

            if (fieldImage) {
                const attachment = new AttachmentBuilder(fieldImage, { name: 'field_layout.png' });
                embed.setImage('attachment://field_layout.png');
                
                await safeReply({ 
                    embeds: [embed], 
                    files: [attachment],
                    ephemeral: true 
                });
                return;
            }
        } catch (imageError) {
            console.warn('⚠️ Erro ao gerar imagem do campo:', imageError);
        }

        // Fallback: responder sem imagem se houver erro
        await safeReply({ embeds: [embed], ephemeral: true });

    } catch (error) {
        console.error('meutime: Erro geral:', error);
        await safeReply('❌ Erro interno no sistema. Tente novamente.');
    } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('meutime')
        .setDescription('Ver a escalação atual do seu time com detalhes dos jogadores'),
    execute: meutime
};
