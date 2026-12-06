const {powerLine}=require('../utils/orbs');
const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { getTeamByOwner } = require('../database/models/team');
const { getCardById } = require('../database/models/card');
const { getPlayerByDiscordId } = require('../database/models/player');
const { convertAvatarCode } = require('../utils/avatarConverter');
const { generateFieldLayoutImage } = require('../utils/simpleImageGenerator');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mostrartime')
        .setDescription('🏅 Mostrar informações do seu time!'),

    async execute(interaction) {
        try {
            await interaction.deferReply({ ephemeral: true }); // ou use flags: 64 se necessário

            const playerId = interaction.user.id;

            // Buscar time do jogador
            const team = await getTeamByOwner(playerId);

            if (!team) {
                return await interaction.editReply({
                    content: '❌ **TIME NÃO ENCONTRADO!**\n' +
                        '🏆 Use `/registrartime` para criar seu time primeiro!'
                });
            }

            // Buscar informações do dono
            const owner = await getPlayerByDiscordId(playerId);
            const ownerName = interaction.user.username; // Usar nome do Discord diretamente
            
            // Buscar treinador e patrocínio
            let treinadorNome = '❌ Sem treinador';
            let patrocinioNome = '❌ Sem patrocínio';
            
            if (owner && owner.treinador_id) {
                const { TREINADORES } = require('./treinador');
                const treinador = TREINADORES[owner.treinador_id];
                if (treinador) {
                    treinadorNome = treinador.nome;
                }
            }
            
            // Patrocínio ativo V2: só exibe enquanto houver contrato ativo.
            try {
                const activeSponsor = await require('../utils/patrocinioV2').getTeamSponsor(team);
                if (activeSponsor) patrocinioNome = `🏢 **${activeSponsor.name}** — ✨ ${activeSponsor.specialPublic}`;
            } catch (error) { console.error('mostrartime: Erro ao buscar patrocínio V2:', error); }

            // Buscar cartas escaladas (HaxBall: GK, VL, PV)
            const escalacao = {
                gk: team.gk_card_id ? await getCardById(team.gk_card_id, playerId) : null,
                vl: team.vl_card_id ? await getCardById(team.vl_card_id, playerId) : null,
                pv: team.pv_card_id ? await getCardById(team.pv_card_id, playerId) : null
            };

            let jojoAverages = {};
            try{jojoAverages=await require('../utils/jojoscore').statsForCards(jogadoresEscalados.map(c=>c.id));}
            catch(e){console.warn('[jojoscore] mostrartime requer SQL:',e.message);}
            // Calcular overall médio do time
            const jogadoresEscalados = Object.values(escalacao).filter(card => card !== null);
            const overallTotal = jogadoresEscalados.reduce((acc, card) => acc + (card.overall_rating || card.overall || 0), 0);
            const overallMedio = jogadoresEscalados.length > 0
                ? Math.round(overallTotal / jogadoresEscalados.length)
                : 0;

            // 🎭 Estilo de jogo (grátis, /estilo)
            let estiloNome = '❌ Sem estilo';
            try { estiloNome = require('../utils/estilosJogo').formatarEstilo(team.estilo_jogo); } catch (e) { /* ignore */ }

            // Criar embed do time
            const embed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle(`🏅 ${team.name}`)
                .setDescription(`👤 **Dono:** ${ownerName}\n⭐ **Overall Médio:** ${overallMedio}\n🔢 **Overall Total:** ${overallTotal}\n${patrocinioNome}\n🎓 **Treinador:** ${treinadorNome}\n🎭 **Estilo:** ${estiloNome}`)
                .setTimestamp()
                .setFooter({ text: 'HaxBall DreamTeam' });

            // Adicionar escalação com stats
            let escalacaoText = '';

            // Função para formatar jogador com stats

            const formatarJogador = (card, posicao) => {
                if (!card) return 'Vazio';
                const avatar = card.avatar || card.template_avatar || '⚽';
                const overall = card.overall_rating || card.overall || 0;
                let stats = '';
                if (posicao === 'GK') {
                    // GK: POS, SAI, DEF, DRI
                    const pos = card.posicionamento || (card.stats && (card.stats.posicionamento || card.stats.pos)) || 0;
                    const sai = card.saidaDeBola || (card.stats && (card.stats.saidaDeBola || card.stats.sai)) || 0;
                    const def = card.defesa || (card.stats && card.stats.defesa) || 0;
                    const dri = card.drible || (card.stats && card.stats.drible) || 0;
                    stats = `📊 POS:${pos} SAI:${sai} DEF:${def} DRI:${dri}`;
                } else if (posicao === 'VL') {
                    // VL: DEF, DRI, PAS, FIN
                    const def = card.defesa || (card.stats && card.stats.defesa) || 0;
                    const dri = card.drible || (card.stats && card.stats.drible) || 0;
                    const pas = card.passe || (card.stats && card.stats.passe) || 0;
                    const fin = card.finalizacao || (card.stats && card.stats.finalizacao) || 0;
                    stats = `📊 DEF:${def} DRI:${dri} PAS:${pas} FIN:${fin}`;
                } else if (posicao === 'PV') {
                    // PV: POS, DRI, PAS, FIN
                    const pos = card.posicionamento || (card.stats && (card.stats.posicionamento || card.stats.pos)) || 0;
                    const dri = card.drible || (card.stats && card.stats.drible) || 0;
                    const pas = card.passe || (card.stats && card.stats.passe) || 0;
                    const fin = card.finalizacao || (card.stats && card.stats.finalizacao) || 0;
                    stats = `📊 POS:${pos} DRI:${dri} PAS:${pas} FIN:${fin}`;
                } else {
                    stats = 'Stats não disponíveis';
                }

                // Adicionar informação de coleção se existir
                const colecaoInfo = card.colecao_nome 
                    ? `\n🎁 ${card.colecao_icone || '📦'} **${card.colecao_nome}**` 
                    : '';

                // Adicionar habilidade equipada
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
                const habilidadeInfo = habilidade 
                    ? `\n✨ ${habilidadeEmoji} **${habilidade}**` 
                    : '\n❌ *Sem habilidade*';

                // Adicionar ID da carta
                const cardId = card.id || '???';
                const jr=jojoAverages[card.id];
                const jojoText=jr?`\n🌟 **JOJOSCORE:** ${Number(jr.average).toFixed(2)}/10 · ${jr.games} jogos oficiais · 🏆 ${Number(jr.mvps)||0} MVPs`:'\n🌟 **JOJOSCORE:** sem partidas oficiais';
                return `${card.player_name} ${avatar} #${cardId} (${overall})\n${stats}${colecaoInfo}${habilidadeInfo}${powerLine(card) ? `\n${powerLine(card)}` : ''}${jojoText}`;
            };

            escalacaoText += `🥅 **Goleiro (GK):**\n${formatarJogador(escalacao.gk, 'GK')}\n\n`;
            escalacaoText += `⚽ **Volante (VL):**\n${formatarJogador(escalacao.vl, 'VL')}\n\n`;
            escalacaoText += `🎯 **Pivô (PV):**\n${formatarJogador(escalacao.pv, 'PV')}\n`;

            embed.addFields({
                name: '⚽ Escalação',
                value: escalacaoText,
                inline: false
            });

            // Adicionar estatísticas
            const wins = team.wins || 0;
            const losses = team.losses || 0;
            const goals_for = team.goals_for || 0;
            const goals_against = team.goals_against || 0;
            const winRate = wins + losses > 0 ? ((wins / (wins + losses)) * 100).toFixed(1) : '0.0';


            // Saldo de gols com sinal correto
            let saldo = goals_for - goals_against;
            let saldoStr = saldo > 0 ? `+${saldo}` : saldo < 0 ? `${saldo}` : '0';

            embed.addFields(
                { name: '🏆 Vitórias', value: wins.toString(), inline: true },
                { name: '💔 Derrotas', value: losses.toString(), inline: true },
                { name: '📊 Taxa de Vitória', value: `${winRate}%`, inline: true },
                { name: '⚽ Goals Marcados', value: goals_for.toString(), inline: true },
                { name: '🛡️ Goals Sofridos', value: goals_against.toString(), inline: true },
                { name: '📈 Saldo de Goals', value: saldoStr, inline: true }
            );

            // 🎨 GERAR IMAGENS DAS CARTAS ESCALADAS (COM BORDAS!)
            const attachments = [];
            
            // 🏟️ GERAR IMAGEM DE CAMPO COM AS 3 CARTAS
            try {
                const fieldImage = await generateFieldLayoutImage({
                    gk: escalacao.gk,
                    vl: escalacao.vl,
                    pv: escalacao.pv
                });

                if (fieldImage) {
                    const attachment = new AttachmentBuilder(fieldImage, { name: 'field_layout.png' });
                    embed.setImage('attachment://field_layout.png');
                    await interaction.editReply({ embeds: [embed], files: [attachment] });
                    return;
                }
            } catch (imageError) {
                console.warn('⚠️ Erro ao gerar imagem do campo:', imageError);
            }

            // Fallback: responder sem imagem se houver erro
            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            // Se já respondeu, não tente responder de novo
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: 'Ocorreu um erro ao mostrar seu time.',
                    ephemeral: true
                });
            }
            console.error('Erro ao executar comando /mostrartime:', error);
        }
    }
};

