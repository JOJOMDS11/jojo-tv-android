const {addCardFields}=require('../utils/cardFields');
const {cardUsageBadges}=require('../utils/cardBadges');
const {powerLine}=require('../utils/orbs');
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getUserCards, getCardsByRarity, getCardsByPlayerName } = require('../database/models/card');
const { RARITY_COLORS } = require('../utils/rarity');

// Mapa para armazenar dados de paginação com timeout de 5 minutos
const paginationData = new Map();

// Limpar dados antigos a cada 5 minutos
setInterval(() => {
    const now = Date.now();
    const timeout = 5 * 60 * 1000; // 5 minutos

    for (const [key, data] of paginationData.entries()) {
        if (now - data.timestamp > timeout) {
            paginationData.delete(key);
        }
    }
}, 60 * 1000); // Verificar a cada minuto

const mostrarcartas = async (interaction) => {
    // ⚡ DEFER IMEDIATAMENTE - primeira operação absoluta
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [mostrarcartas] Erro ao fazer defer (interação expirou?):', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [mostrarcartas] Falha ao notificar sobre defer:', replyErr);
        }
        return; // Early return se defer falhar
    }

    try {
        const userId = interaction.user.id;
        const raridade = interaction.options.getString('raridade');
        const posicao = interaction.options.getString('posicao');
        const jogador = interaction.options.getString('jogador');
        const colecao = interaction.options.getString('colecao');
        const showStats = interaction.options.getBoolean('stats');
        const page = interaction.options.getInteger('pagina') || 1;

    // Função para gerar bolinha colorida baseada na raridade
        const generateHaxBall = (rarity) => {
            if (rarity === 'Prime Purple') return '💎';
            if (rarity === 'Prime') return '⭐'; // Roxo - Prime
            else if (rarity === 'GOAT') return '🔴'; // Vermelho - GOAT  
            else if (rarity === 'Médio') return '🟡'; // Amarelo - Médio
            else return '⚪'; // Branco - Bagre
        };

        // Helper para formatar stats por posição (tolerante a formatos legados)
        const formatStatsText = (card, detailed = false) => {
            const raw = card.stats || {};
            const get = (...keys) => {
                for (const k of keys) {
                    if (typeof raw[k] !== 'undefined' && raw[k] !== null) return raw[k];
                    const lower = k.toLowerCase();
                    if (typeof raw[lower] !== 'undefined' && raw[lower] !== null) return raw[lower];
                }
                return null;
            };

            const def = get('defesa', 'DEF', 'defense') ?? 60;
            const dri = get('drible', 'DRI', 'dribble') ?? 60;
            const pas = get('passe', 'PAS', 'pass') ?? 60;
            const fin = get('finalizacao', 'FIN', 'finalize') ?? 60;
            const posi = get('posicionamento', 'POS', 'positioning') ?? 60;
            const sai = get('saidaDeBola', 'REF', 'saida', 'ref') ?? 60;

            const pos = (card.position || '').toUpperCase();

            if (detailed) {
                if (pos === 'GK') {
                    // Goleiro: POS (posicionamento), SAI (saída de bola), DEF, DRI
                    return `🥅 **POS:** ${posi} | 🏃 **SAI:** ${sai}\n🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri}`;
                } else if (pos === 'VL') {
                    // Volante: DEF, DRI, PAS, FIN
                    return `🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas}\n⚽ **FIN:** ${fin}`;
                } else if (pos === 'PV') {
                    // Pivô: FIN, POS, DRI, PAS
                    return `⚽ **FIN:** ${fin} | 🥅 **POS:** ${posi} | ⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas}`;
                } else {
                    // Outros: mostrar todos
                    return `🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas} | ⚽ **FIN:** ${fin}`;
                }
            }

            // compact single-line format used in list views
            if (pos === 'GK') return `POS:${posi} SAI:${sai} DEF:${def} DRI:${dri}`;
            if (pos === 'VL') return `DEF:${def} DRI:${dri} PAS:${pas} FIN:${fin}`;
            if (pos === 'PV') return `FIN:${fin} POS:${posi} DRI:${dri} PAS:${pas}`;
            return `DEF:${def} DRI:${dri} PAS:${pas} FIN:${fin}`;
        };

    // Responder de forma PÚBLICA
         let allCards = [];
         let title = '';
         let description = '';

         try {
             // Primeiro buscar todas as cartas do usuário
             allCards = await getUserCards(userId);

             // Aplicar filtros
             if (raridade) {
                 allCards = allCards.filter(card => card.rarity === raridade);
                 title = `🎴 Suas cartas ${raridade}`;
                 description = `Exibindo todas as cartas da raridade **${raridade}**`;
             }

             if (posicao) {
                 allCards = allCards.filter(card => card.position === posicao);
                 const positionName = posicao === 'GK' ? 'Goleiro' : posicao === 'VL' ? 'Volante' : 'Pivô';
                 title = title ? `${title} - ${positionName}` : `🎴 Suas cartas de ${positionName}`;
                 description = description ? `${description} na posição **${positionName}**` : `Exibindo todas as cartas da posição **${positionName}**`;
             }

             if (jogador) {
                 allCards = allCards.filter(card => card.player_name.toLowerCase().includes(jogador.toLowerCase()));
                 title = title ? `${title} - "${jogador}"` : `🔍 Buscando por "${jogador}"`;
                 description = description ? `${description} com nome **${jogador}**` : `Cartas encontradas com o nome **${jogador}**`;
             }

             if (colecao) {
                 allCards = allCards.filter(card => card.colecao_nome && card.colecao_nome.toLowerCase().includes(colecao.toLowerCase()));
                 title = title ? `${title} - Coleção "${colecao}"` : `🎁 Coleção "${colecao}"`;
                 description = description ? `${description} da coleção **${colecao}**` : `Cartas da coleção **${colecao}**`;
             }

             if (!title) {
                 title = '🎴 Suas Cartas';
                 description = `Todas as suas cartas`;
             }

             if (allCards.length === 0) {
                 let noCardsMessage = '📋 **Nenhuma carta encontrada!**\n\n';

                 if (raridade || posicao || jogador || colecao) {
                     noCardsMessage += 'Você não possui cartas com os filtros aplicados:\n';
                     if (raridade) noCardsMessage += `• Raridade: **${raridade}**\n`;
                     if (posicao) noCardsMessage += `• Posição: **${posicao}**\n`;
                     if (jogador) noCardsMessage += `• Jogador: **${jogador}**\n`;
                     if (colecao) noCardsMessage += `• Coleção: **${colecao}**\n`;
                 } else {
                     noCardsMessage += 'Você ainda não possui cartas!\n';
                 }

                 noCardsMessage += '\n🎴 Use `/obter` ou `/comprarpacote` para obter cartas!';

                 return await interaction.editReply({
                     content: noCardsMessage
                 });
             }

             // Configuração de paginação
             const cardsPerPage = 8;
             const totalPages = Math.ceil(allCards.length / cardsPerPage);
             const currentPage = Math.max(1, Math.min(page, totalPages));

             // Calcular índices para a página atual
             const startIndex = (currentPage - 1) * cardsPerPage;
             const endIndex = startIndex + cardsPerPage;
             const cardsToShow = allCards.slice(startIndex, endIndex);

             // Organizar cartas por raridade para exibição
             const cardsByRarity = {
                 'Prime Purple': cardsToShow.filter(c => c.rarity === 'Prime Purple'),
                 'Prime': cardsToShow.filter(c => c.rarity === 'Prime'),
                 'GOAT': cardsToShow.filter(c => c.rarity === 'GOAT'),
                 'Médio': cardsToShow.filter(c => c.rarity === 'Médio'),
                 'Bagre': cardsToShow.filter(c => c.rarity === 'Bagre')
             };

             // Criar embed
             const embed = new EmbedBuilder()
                 .setColor(raridade ? RARITY_COLORS[raridade] : 0x8B5CF6)
                 .setTitle(title)
                 .setDescription(`${description}\n\n**Total:** ${allCards.length} cartas | **Página:** ${currentPage}/${totalPages}`)
                 .setTimestamp()
                 .setFooter({
                     text: `Use os botões para navegar ou filtros para buscar cartas específicas`
                 });

             // Adicionar campos por raridade
             for (const [rarity, rarityCards] of Object.entries(cardsByRarity)) {
                 if (rarityCards.length > 0) {
                     const sortedCards = rarityCards.sort((a, b) => b.overall_rating - a.overall_rating);


                     let cardsText;
                     if (showStats) {
                         cardsText = sortedCards
                             .map(card => {
                                 const statsText = formatStatsText(card, true);
                                 return `[${card.position}] ${generateHaxBall(card.rarity)} ${card.player_name} ${card.template_avatar || card.avatar || 'P'} - ${card.overall_rating} ⭐ \`#${card.id}\`\n   ${statsText}${cardUsageBadges(card)}${powerLine(card,true)?`\n   ${powerLine(card,true)}`:''}`;
                             })
                             .join('\n');
                     } else {
                         cardsText = sortedCards
                             .map(card => {
                                 const stats = formatStatsText(card, false);
                                 return `[${card.position}] ${generateHaxBall(card.rarity)} ${card.player_name} ${card.template_avatar || card.avatar || 'P'} - ${card.overall_rating} ⭐ \`#${card.id}\`${stats ? `\n   ${stats}` : ''}${cardUsageBadges(card)}${powerLine(card,true)?`\n   ${powerLine(card,true)}`:''}`;
                             })
                             .join('\n');
                     }

                     addCardFields(embed, `${rarity==='Prime Purple'?'💎':'⭐'} ${rarity} (${rarityCards.length})`, cardsText.split('\n'));
                 }
             }

             // Se não há campos (não deveria acontecer), adicionar um campo geral
             if (embed.data.fields?.length === 0) {
                 const cardsText = cardsToShow
                     .sort((a, b) => b.overall_rating - a.overall_rating)
                     .map((card) =>
                         `${card.player_name} ${card.template_avatar || card.avatar || 'P'} - ${card.overall_rating} ⭐ ${card.rarity} (ID: ${card.id})`
                     )
                     .join('\n');

                 addCardFields(embed,'🎴 Suas Cartas',cardsText.split('\n'));
             }

             // Criar botões de navegação
             const components = [];
             if (totalPages > 1) {
                 const paginationId = `${userId}_${Date.now()}`;

                 // Armazenar dados para navegação
                 paginationData.set(paginationId, {
                     userId,
                     allCards,
                     raridade,
                     posicao,
                     jogador,
                     showStats,
                     title,
                     description,
                     totalPages,
                     cardsPerPage,
                     timestamp: Date.now() // Adicionar timestamp
                 });

                 // Dados ficam ativos por 5 minutos

                 const row = new ActionRowBuilder()
                     .addComponents(
                         new ButtonBuilder()
                             .setCustomId(`cards_first_${paginationId}`)
                             .setLabel('⏮️ Primeira')
                             .setStyle(ButtonStyle.Secondary)
                             .setDisabled(currentPage === 1),
                         new ButtonBuilder()
                             .setCustomId(`cards_prev_${paginationId}`)
                             .setLabel('◀️ Anterior')
                             .setStyle(ButtonStyle.Primary)
                             .setDisabled(currentPage === 1),
                         new ButtonBuilder()
                             .setCustomId(`cards_next_${paginationId}`)
                             .setLabel('▶️ Próxima')
                             .setStyle(ButtonStyle.Primary)
                             .setDisabled(currentPage === totalPages),
                         new ButtonBuilder()
                             .setCustomId(`cards_last_${paginationId}`)
                             .setLabel('⏭️ Última')
                             .setStyle(ButtonStyle.Secondary)
                             .setDisabled(currentPage === totalPages)
                     );

                 components.push(row);
             }

             await interaction.editReply({
                 embeds: [embed],
                 components
             });

         } catch (dbError) {
             console.error('Erro de banco de dados no mostrarcartas:', dbError);
             await interaction.editReply({
                 content: '⚠️ Erro ao buscar cartas. Tente novamente em alguns instantes.'
             });
         }

    } catch (error) {
        console.error('❌ [mostrarcartas] Erro no comando:', error);
        console.error('Stack trace:', error.stack);

        try {
            if (deferred) {
                await interaction.editReply({ content: `❌ Erro ao mostrar cartas: ${error.message}` });
            } else if (!interaction.replied) {
                await interaction.reply({ content: `❌ Erro ao mostrar cartas: ${error.message}`, ephemeral: true });
            } else {
                await interaction.followUp({ content: `❌ Erro ao mostrar cartas: ${error.message}`, ephemeral: true });
            }
        } catch (replyErr) {
            console.error('❌ [mostrarcartas] Falha ao notificar erro:', replyErr);
            try {
                await interaction.channel.send(`❌ <@${interaction.user.id}> Erro ao mostrar cartas!`);
            } catch (chanErr) {
                console.error('❌ [mostrarcartas] Falha crítica ao enviar erro no canal:', chanErr);
            }
        }
    }
};

// Função para lidar com navegação de páginas
const handlePaginationInteraction = async (interaction) => {
    const customId = interaction.customId;
    const paginationId = customId.split('_').slice(2).join('_');
    const action = customId.split('_')[1];

    const data = paginationData.get(paginationId);
    if (!data) {
        try {
            await interaction.deferUpdate();
        } catch (e) {}
        return;
    }

    // Verificar se é o usuário correto
    if (data.userId !== interaction.user.id) {
        try {
            await interaction.deferUpdate();
        } catch (e) {}
        return;
    }

    try {
        await interaction.deferUpdate();
    } catch (e) {
        // Provavelmente já expirou, não faz nada
        return;
    }

    // Calcular nova página
    let newPage = 1;
    const currentPage = Math.floor((interaction.message.embeds[0].description.match(/Página: (\d+)/) || [0, 1])[1]);

    switch (action) {
        case 'first':
            newPage = 1;
            break;
        case 'prev':
            newPage = Math.max(1, currentPage - 1);
            break;
        case 'next':
            newPage = Math.min(data.totalPages, currentPage + 1);
            break;
        case 'last':
            newPage = data.totalPages;
            break;
    }

    // Recalcular dados para a nova página
    const startIndex = (newPage - 1) * data.cardsPerPage;
    const endIndex = startIndex + data.cardsPerPage;
    const cardsToShow = data.allCards.slice(startIndex, endIndex);

    // Função auxiliar para gerar emoji
    const generateHaxBall = (rarity) => {
        if (rarity === 'Prime Purple') return '💎';
            if (rarity === 'Prime') return '⭐';
        else if (rarity === 'GOAT') return '🔴';
        else if (rarity === 'Médio') return '🟡';
        else return '⚪';
    };

    // Organizar cartas por raridade
    const cardsByRarity = {
        'Prime Purple': cardsToShow.filter(c => c.rarity === 'Prime Purple'),
        'Prime': cardsToShow.filter(c => c.rarity === 'Prime'),
        'GOAT': cardsToShow.filter(c => c.rarity === 'GOAT'),
        'Médio': cardsToShow.filter(c => c.rarity === 'Médio'),
        'Bagre': cardsToShow.filter(c => c.rarity === 'Bagre')
    };

    // Criar novo embed
    const embed = new EmbedBuilder()
        .setColor(data.raridade ? RARITY_COLORS[data.raridade] : 0x8B5CF6)
        .setTitle(data.title)
        .setDescription(`${data.description}\n\n**Total:** ${data.allCards.length} cartas | **Página:** ${newPage}/${data.totalPages}`)
        .setTimestamp()
        .setFooter({
            text: `Use os botões para navegar ou filtros para buscar cartas específicas`
        });

    // Adicionar campos por raridade
    for (const [rarity, rarityCards] of Object.entries(cardsByRarity)) {
        if (rarityCards.length > 0) {
            const sortedCards = rarityCards.sort((a, b) => b.overall_rating - a.overall_rating);

            const cardsText = sortedCards
                .map((card) => {
                    const attr=({GK:[['posicionamento','POS'],['saidaDeBola','SAI'],['defesa','DEF'],['drible','DRI']],
                      VL:[['defesa','DEF'],['drible','DRI'],['passe','PAS'],['finalizacao','FIN']],
                      PV:[['posicionamento','POS'],['drible','DRI'],['passe','PAS'],['finalizacao','FIN']]})[card.position]||[];
                    const stats=attr.map(([k,label])=>` ${label}:${card.stats?.[k]??card[k]??'—'}`).join('');

                    return `[${card.position}] ${generateHaxBall(card.rarity)} ${card.player_name} ${card.template_avatar || card.avatar || 'P'} - ${card.overall_rating} ⭐ \`#${card.id}\`\n   ${stats.trim()}${cardUsageBadges(card)}${powerLine(card,true)?`\n   ${powerLine(card,true)}`:''}`;
                })
                .join('\n');

            addCardFields(embed, `${rarity==='Prime Purple'?'💎':'⭐'} ${rarity} (${rarityCards.length})`, cardsText.split('\n'));
        }
    }

    // Atualizar botões
    const row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId(`cards_first_${paginationId}`)
                .setLabel('⏮️ Primeira')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(newPage === 1),
            new ButtonBuilder()
                .setCustomId(`cards_prev_${paginationId}`)
                .setLabel('◀️ Anterior')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(newPage === 1),
            new ButtonBuilder()
                .setCustomId(`cards_next_${paginationId}`)
                .setLabel('▶️ Próxima')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(newPage === data.totalPages),
            new ButtonBuilder()
                .setCustomId(`cards_last_${paginationId}`)
                .setLabel('⏭️ Última')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(newPage === data.totalPages)
        );

            await interaction.editReply({
                embeds: [embed],
                components: [row]
            });
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mostrarcartas')
        .setDescription('🎴 Ver suas cartas com filtros e paginação (versão pública)')
        .addStringOption(option =>
            option.setName('raridade')
                .setDescription('Filtrar por raridade específica')
                .setRequired(false)
                .addChoices(
                    { name: '💎 Prime Purple', value: 'Prime Purple' },
                    { name: '� Prime', value: 'Prime' },
                    { name: '�🐐 GOAT', value: 'GOAT' },
                    { name: '⭐ Médio', value: 'Médio' },
                    { name: '🐟 Bagre', value: 'Bagre' }
                ))
        .addStringOption(option =>
            option.setName('posicao')
                .setDescription('Filtrar por posição específica')
                .setRequired(false)
                .addChoices(
                    { name: '🥅 Goleiro (GK)', value: 'GK' },
                    { name: '🛡️ Volante (VL)', value: 'VL' },
                    { name: '⚽ Pivô (PV)', value: 'PV' }
                ))
        .addStringOption(option =>
            option.setName('jogador')
                .setDescription('Buscar cartas por nome do jogador')
                .setRequired(false))
        .addStringOption(option =>
            option.setName('colecao')
                .setDescription('Filtrar por coleção específica')
                .setRequired(false)
                .setAutocomplete(true))
        .addBooleanOption(option =>
            option.setName('stats')
                .setDescription('Mostrar estatísticas detalhadas das cartas')
                .setRequired(false))
        .addIntegerOption(option =>
            option.setName('pagina')
                .setDescription('Número da página para visualizar')
                .setRequired(false)
                .setMinValue(1)),
    
    async autocomplete(interaction) {
        const focusedOption = interaction.options.getFocused(true);
        
        if (focusedOption.name === 'colecao') {
            try {
                const { query } = require('../database/connection');
                const colecoes = await query('SELECT id, nome, icone FROM colecoes ORDER BY nome ASC');
                
                const filtered = colecoes
                    .filter(c => c.nome.toLowerCase().includes(focusedOption.value.toLowerCase()))
                    .slice(0, 25) // Discord limite de 25 opções
                    .map(c => ({
                        name: `${c.icone || '📦'} ${c.nome}`,
                        value: c.id.toString()
                    }));
                
                await interaction.respond(filtered);
            } catch (error) {
                console.error('Erro ao buscar coleções:', error);
                await interaction.respond([]);
            }
        }
    },
    
    execute: mostrarcartas,
    handlePaginationInteraction
};
