const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { CONQUISTAS, resgatarConquistas, maybeAdvanceConquistaCycle } = require('./conquistas');

const ITENS_POR_PAGINA = 25;
const TEMPO_COLETOR = 120000;

async function listarConquistasDisponiveis(userId) {
    // Se o jogador já resgatou as 33 conquistas, abre automaticamente o próximo ciclo
    // mesmo que ele entre diretamente por /resgatarconquista sem antes usar /conquistas.
    await maybeAdvanceConquistaCycle(userId);
    const { query } = require('../database/connection');
    const rows = await query(
        'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
        [userId]
    );
    const resgatadas = new Set(
        rows.filter(row => row.resgatada === true || row.resgatada === 1 || row.resgatada === 'true' || row.resgatada === 't')
            .map(row => row.conquista_id)
    );

    const disponiveis = [];
    for (const [id, conquista] of Object.entries(CONQUISTAS)) {
        if (resgatadas.has(conquista.id)) continue;

        const progresso = Number(await conquista.verificar(userId)) || 0;
        if (progresso >= conquista.objetivo) {
            disponiveis.push({ ...conquista, progresso, key: id });
        }
    }

    return disponiveis.sort((a, b) => {
        if (b.recompensa !== a.recompensa) return b.recompensa - a.recompensa;
        return a.nome.localeCompare(b.nome, 'pt-BR');
    });
}

function montarSeletor(sessionId, userId, disponiveis, pagina = 0, aviso = null) {
    const totalPaginas = Math.max(1, Math.ceil(disponiveis.length / ITENS_POR_PAGINA));
    const paginaAtual = Math.min(Math.max(0, pagina), totalPaginas - 1);
    const inicio = paginaAtual * ITENS_POR_PAGINA;
    const itensPagina = disponiveis.slice(inicio, inicio + ITENS_POR_PAGINA);

    const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('🎁 Resgatar conquistas disponíveis')
        .setDescription(
            `${aviso ? `${aviso}\n\n` : ''}` +
            `Você tem **${disponiveis.length} ${disponiveis.length === 1 ? 'conquista disponível' : 'conquistas disponíveis'}** para resgatar.\n` +
            'Selecione uma conquista no menu abaixo para receber suas Purple Coins.'
        )
        .setFooter({ text: totalPaginas > 1 ? `Página ${paginaAtual + 1}/${totalPaginas} • ${disponiveis.length} disponíveis` : `${disponiveis.length} disponível(is) para resgate` });

    const componentes = [];
    if (itensPagina.length) {
        const menu = new StringSelectMenuBuilder()
            .setCustomId(`rc_${sessionId}_select_${userId}_${paginaAtual}`)
            .setPlaceholder('🎁 Escolha uma conquista para resgatar')
            .setMinValues(1)
            .setMaxValues(1)
            .addOptions(itensPagina.map(item => ({
                label: item.nome.replace(/^[^\w]+\s*/u, '').slice(0, 100) || item.nome.slice(0, 100),
                description: `${item.descricao} • +${Number(item.recompensa).toLocaleString('pt-BR')} PC`.slice(0, 100),
                value: item.id,
                emoji: '🏅'
            })));
        componentes.push(new ActionRowBuilder().addComponents(menu));
    }

    if (totalPaginas > 1) {
        const navegacao = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`rc_${sessionId}_prev_${userId}_${paginaAtual}`)
                .setLabel('Anterior')
                .setEmoji('◀️')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(paginaAtual === 0),
            new ButtonBuilder()
                .setCustomId(`rc_${sessionId}_next_${userId}_${paginaAtual}`)
                .setLabel('Próxima')
                .setEmoji('▶️')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(paginaAtual >= totalPaginas - 1)
        );
        componentes.push(navegacao);
    }

    return { embeds: [embed], components: componentes };
}

function montarEmbedResgate(conquista, resultado) {
    const description = resultado.cicloReiniciado
        ? `Você resgatou **${conquista.nome}**.\n\n${conquista.descricao}\n\n🔁 **Todas as conquistas foram concluídas! Um novo ciclo começou; você já pode fazê-las novamente.**`
        : `Você resgatou **${conquista.nome}**.\n\n${conquista.descricao}`;
    return new EmbedBuilder()
        .setTitle('🎉 Conquista resgatada!')
        .setDescription(description)
        .addFields(
            { name: '💰 Recompensa', value: `**${Number(conquista.recompensa).toLocaleString('pt-BR')} Purple Coins**`, inline: true },
            { name: '💼 Novo saldo', value: `**${Number(resultado.saldo || 0).toLocaleString('pt-BR')} PC**`, inline: true }
        )
        .setColor(0x10B981)
        .setFooter({ text: 'Use /conquistas para acompanhar o próximo nível!' })
        .setTimestamp();
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('resgatarconquista')
        .setDescription('🎁 Escolher uma conquista concluída para resgatar'),

    async execute(interaction) {
        let deferred = false;
        try {
            await interaction.deferReply({ ephemeral: true });
            deferred = true;

            const userId = interaction.user.id;
            const disponiveis = await listarConquistasDisponiveis(userId);

            if (!disponiveis.length) {
                return interaction.editReply({
                    content: 'ℹ️ Você não tem conquistas prontas para resgatar no momento. Use `/conquistas` para acompanhar seu progresso.',
                    embeds: [],
                    components: []
                });
            }

            const sessionId = interaction.id;
            let pagina = 0;
            const mensagem = await interaction.editReply(montarSeletor(sessionId, userId, disponiveis, pagina));

            // O coletor fica restrito à resposta deste comando, evitando capturar
            // menus de outras execuções do mesmo usuário.
            const collector = mensagem.createMessageComponentCollector({
                filter: component => component.user.id === userId &&
                    component.customId.startsWith(`rc_${sessionId}_`),
                time: TEMPO_COLETOR
            });

            collector.on('collect', async component => {
                try {
                    const partes = component.customId.split('_');
                    const acao = partes[2];
                    const donoId = partes[3];
                    const paginaDoComponente = Number(partes[4] || 0);

                    if (donoId !== userId) {
                        return component.reply({ content: '❌ Este seletor não pertence a você.', ephemeral: true });
                    }

                    if (acao === 'prev' || acao === 'next') {
                        await component.deferUpdate();
                        const listaAtualizada = await listarConquistasDisponiveis(userId);
                        const maxPagina = Math.max(0, Math.ceil(listaAtualizada.length / ITENS_POR_PAGINA) - 1);
                        pagina = Math.min(Math.max(0, paginaDoComponente + (acao === 'next' ? 1 : -1)), maxPagina);
                        await component.editReply(montarSeletor(sessionId, userId, listaAtualizada, pagina));
                        return;
                    }

                    if (acao !== 'select' || !component.isStringSelectMenu()) return;

                    await component.deferUpdate();
                    const conquistaId = component.values[0];
                    const conquista = CONQUISTAS[conquistaId];
                    if (!conquista) {
                        await component.editReply({ content: '❌ Conquista não encontrada. Execute o comando novamente.', embeds: [], components: [] });
                        collector.stop('invalid');
                        return;
                    }

                    // Revalida o progresso e o estado de resgate no banco antes de creditar.
                    const resultado = await resgatarConquistas(userId, [conquistaId]);
                    if (resultado.ocupado) {
                        await component.editReply({ content: '⏳ Seu resgate anterior ainda está sendo processado. Tente novamente em instantes.', embeds: [], components: [] });
                        collector.stop('busy');
                        return;
                    }
                    if (!resultado.resgatadas.length) {
                        await component.editReply({ content: 'ℹ️ Essa conquista não está mais disponível para resgate. Execute `/resgatarconquista` novamente para atualizar a lista.', embeds: [], components: [] });
                        collector.stop('stale');
                        return;
                    }

                    const resgatada = resultado.resgatadas[0];
                    await component.editReply({ embeds: [montarEmbedResgate(resgatada, resultado)], components: [] });
                    console.log(`🏅 ${interaction.user.tag} resgatou conquista: ${resgatada.nome} (+${resgatada.recompensa} PC)`);
                    collector.stop('claimed');
                } catch (error) {
                    console.error('❌ [resgatarconquista] Erro no seletor:', error);
                    try {
                        if (component.deferred || component.replied) {
                            await component.editReply({ content: '❌ Erro ao processar o resgate. Tente novamente.', embeds: [], components: [] });
                        } else {
                            await component.reply({ content: '❌ Erro ao processar o resgate. Tente novamente.', ephemeral: true });
                        }
                    } catch (replyError) {
                        console.error('❌ [resgatarconquista] Falha ao responder erro do seletor:', replyError);
                    }
                    collector.stop('error');
                }
            });

            collector.on('end', async (_collected, reason) => {
                if (reason === 'claimed' || reason === 'invalid' || reason === 'busy' || reason === 'stale' || reason === 'error') return;
                try {
                    await interaction.editReply({ content: '⏱️ O tempo para escolher uma conquista expirou. Execute `/resgatarconquista` novamente quando quiser resgatar.', embeds: [], components: [] });
                } catch (error) {
                    // A interação pode já ter expirado ou a mensagem ter sido removida.
                }
            });
        } catch (error) {
            console.error('❌ [resgatarconquista] Erro no comando:', error);
            console.error(error.stack);
            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao listar conquistas disponíveis: ${error.message}`, embeds: [], components: [] });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                }
            } catch (replyError) {
                console.error('❌ [resgatarconquista] Falha ao notificar erro:', replyError);
            }
        }
    }
};
