const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { query } = require('../database/connection');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('equiparborda')
        .setDescription('🎨 Equipar uma borda personalizada em UMA carta específica')
        .addIntegerOption(option =>
            option.setName('id')
                .setDescription('ID da carta que você quer aplicar a borda')
                .setRequired(true)),

    async execute(interaction) {
        const userId = interaction.user.id;
        const cartaId = interaction.options.getInteger('id');

        try {
            await interaction.deferReply({ ephemeral: true });

            // 1. Verificar se a carta existe e pertence ao jogador
            const cartas = await query(
                `SELECT uc.id, uc.borda_id, uc.player_name, uc.position, uc.overall_rating, uc.rarity,
                        bc.code as borda_code, bc.cor1, bc.cor2
                 FROM user_cards uc
                 LEFT JOIN borda_codes bc ON uc.borda_id = bc.id
                 WHERE uc.id = ? AND uc.discord_id = ?`,
                [cartaId, userId]
            );

            if (cartas.length === 0) {
                return await interaction.editReply({
                    content: `❌ Carta #${cartaId} não encontrada ou não pertence a você!`,
                    ephemeral: true
                });
            }

            const carta = cartas[0];

            // 2. Buscar bordas que o jogador JÁ RESGATOU
            const exclusiva = await require('../utils/primeEspecial').filtroBordaExclusiva(cartaId);
            const bordasResgatadas = await query(
                `SELECT id, code, cor1, cor2, data_uso 
                 FROM borda_codes 
                 WHERE usado = TRUE AND usado_por_discord_id = ?${exclusiva.sql}
                 ORDER BY data_uso DESC`,
                [userId, ...exclusiva.params]
            );

            if (bordasResgatadas.length === 0) {
                return await interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor('#FF0000')
                            .setTitle('❌ Nenhuma Borda Disponível')
                            .setDescription('Você ainda não resgatou nenhuma borda!\n\n**Como conseguir bordas:**\n🛒 Compre em: https://jojovendas.vercel.app\n🎁 Resgatar: `/resgatarborda codigo:CODIGO`\n\n**Bordas disponíveis:**\n🎨 Borda Customizada - R$ 2,99\n✨ Escolha suas próprias cores!')
                    ],
                    ephemeral: true
                });
            }

            // 3. Mostrar borda atual da carta (se tiver)
            let bordaAtualInfo = '';
            if (carta.borda_id) {
                bordaAtualInfo = `\n🎨 **Borda Atual:** \`${carta.borda_code}\` (\`${carta.cor1}\` ▸ \`${carta.cor2}\`)`;
            } else {
                bordaAtualInfo = '\n⚠️ Esta carta não tem borda equipada';
            }

            // 4. Criar select menu com bordas resgatadas
            const options = bordasResgatadas.map(borda => ({
                label: borda.code.substring(0, 100), // Limite do Discord
                description: `${borda.cor1} ▸ ${borda.cor2}`.substring(0, 100),
                value: borda.id.toString(),
                emoji: '🎨'
            }));

            // Adicionar opção para REMOVER borda
            options.push({
                label: 'Remover Borda',
                description: 'Voltar ao visual padrão das cartas',
                value: 'REMOVER',
                emoji: '❌'
            });

            const selectMenu = new StringSelectMenuBuilder()
                .setCustomId('equiparborda_select')
                .setPlaceholder('🎨 Escolha uma borda para equipar')
                .addOptions(options);

            const row = new ActionRowBuilder().addComponents(selectMenu);

            const embed = new EmbedBuilder()
                .setColor('#9D4EDD')
                .setTitle('🎨 Equipar Borda Personalizada')
                .setDescription(
                    `Escolha uma borda para equipar na carta:\n\n` +
                    `🎴 **Carta:** ${carta.player_name} (${carta.position})\n` +
                    `⭐ **Overall:** ${carta.overall_rating} | 💎 **Raridade:** ${carta.rarity}\n` +
                    `🆔 **ID:** #${cartaId}${bordaAtualInfo}`
                )
                .addFields(
                    bordasResgatadas.map(borda => ({
                        name: `🎨 ${borda.code}`,
                        value: `**Cores:** \`${borda.cor1}\` ▸ \`${borda.cor2}\`\n**Resgatado em:** ${new Date(borda.data_uso).toLocaleDateString('pt-BR')}`,
                        inline: true
                    }))
                )
                .setFooter({ text: `Borda será aplicada APENAS na carta #${cartaId}` })
                .setTimestamp();

            await interaction.editReply({
                embeds: [embed],
                components: [row],
                ephemeral: true
            });

            // 6. Coletor de interações
            const collector = interaction.channel.createMessageComponentCollector({
                filter: i => i.customId === 'equiparborda_select' && i.user.id === userId,
                time: 60000,
                max: 1
            });

            collector.on('collect', async i => {
                if (await require('../utils/liveMatchGuard').denyIfPlaying(i)) return;
                try {
                    await i.deferUpdate();

                    const bordaId = i.values[0];

                    if (bordaId === 'REMOVER') {
                        // Remover borda APENAS desta carta
                        await query(
                            'UPDATE user_cards SET borda_id = NULL WHERE id = ?',
                            [cartaId]
                        );

                        const successEmbed = new EmbedBuilder()
                            .setColor('#FFA500')
                            .setTitle('❌ Borda Removida')
                            .setDescription(`A carta **${carta.player_name}** #${cartaId} voltou ao visual padrão!`)
                            .setFooter({ text: 'Use /equiparborda novamente para aplicar outra borda' })
                            .setTimestamp();

                        await i.editReply({
                            embeds: [successEmbed],
                            components: [],
                            ephemeral: true
                        });

                        console.log(`🎨 [EQUIPARBORDA] User ${userId} removeu borda da carta #${cartaId}`);

                    } else {
                        // Verificar se a borda já está em USO em outra carta
                        const bordaSelecionada = bordasResgatadas.find(b => b.id === parseInt(bordaId));

                        if (!bordaSelecionada) {
                            return await i.editReply({
                                content: '❌ Borda não encontrada!',
                                components: [],
                                embeds: [],
                                ephemeral: true
                            });
                        }

                        // Verificar se borda já está sendo usada em outra carta
                        const cartasComBorda = await query(
                            'SELECT id, player_name FROM user_cards WHERE borda_id = ? AND discord_id = ? AND id != ?',
                            [bordaSelecionada.id, userId, cartaId]
                        );

                        if (cartasComBorda.length > 0) {
                            // Borda JÁ ESTÁ EM USO em outra carta!
                            const outraCarta = cartasComBorda[0];
                            
                            const confirmEmbed = new EmbedBuilder()
                                .setColor('#FFA500')
                                .setTitle('⚠️ Borda em Uso!')
                                .setDescription(
                                    `A borda **${bordaSelecionada.code}** já está equipada em:\n\n` +
                                    `🎴 **${outraCarta.player_name}** (ID: #${outraCarta.id})\n\n` +
                                    `❓ Deseja **REMOVER** da carta acima e equipar na carta #${cartaId}?`
                                )
                                .setFooter({ text: 'Uma borda só pode estar em UMA carta por vez!' });

                            const confirmRow = new ActionRowBuilder()
                                .addComponents(
                                    new StringSelectMenuBuilder()
                                        .setCustomId('confirmar_troca_borda')
                                        .setPlaceholder('Escolha uma opção')
                                        .addOptions([
                                            {
                                                label: '✅ SIM - Mover borda para esta carta',
                                                value: 'SIM',
                                                description: `Remover de #${outraCarta.id} e equipar em #${cartaId}`
                                            },
                                            {
                                                label: '❌ NÃO - Cancelar',
                                                value: 'NAO',
                                                description: 'Manter borda na carta atual'
                                            }
                                        ])
                                );

                            await i.editReply({
                                embeds: [confirmEmbed],
                                components: [confirmRow],
                                ephemeral: true
                            });

                            // Novo coletor para confirmação
                            const confirmCollector = interaction.channel.createMessageComponentCollector({
                                filter: ci => ci.customId === 'confirmar_troca_borda' && ci.user.id === userId,
                                time: 30000,
                                max: 1
                            });

                            confirmCollector.on('collect', async ci => {
                                try {
                                    if (await require('../utils/liveMatchGuard').denyIfPlaying(ci)) return;
                                    await ci.deferUpdate();

                                    if (ci.values[0] === 'SIM') {
                                        // REMOVER da carta anterior e equipar na nova
                                        await query('UPDATE user_cards SET borda_id = NULL WHERE id = ?', [outraCarta.id]);
                                        await query('UPDATE user_cards SET borda_id = ? WHERE id = ?', [bordaSelecionada.id, cartaId]);

                                        const movedEmbed = new EmbedBuilder()
                                            .setColor('#00FF00')
                                            .setTitle('✅ Borda Movida!')
                                            .setDescription(
                                                `A borda **${bordaSelecionada.code}** foi:\n\n` +
                                                `❌ **Removida de:** ${outraCarta.player_name} #${outraCarta.id}\n` +
                                                `✅ **Equipada em:** ${carta.player_name} #${cartaId}`
                                            )
                                            .addFields(
                                                { name: '🎨 Código', value: bordaSelecionada.code, inline: true },
                                                { name: '🌈 Cor 1', value: bordaSelecionada.cor1, inline: true },
                                                { name: '🌈 Cor 2', value: bordaSelecionada.cor2, inline: true }
                                            )
                                            .setFooter({ text: 'Use /mostrarcarta para visualizar!' });

                                        await ci.editReply({
                                            embeds: [movedEmbed],
                                            components: [],
                                            ephemeral: true
                                        });

                                        console.log(`🎨 [EQUIPARBORDA] User ${userId} moveu borda ${bordaSelecionada.id} de carta #${outraCarta.id} para #${cartaId}`);
                                    } else {
                                        // Cancelar
                                        await ci.editReply({
                                            content: '❌ Operação cancelada. A borda permanece na carta original.',
                                            embeds: [],
                                            components: [],
                                            ephemeral: true
                                        });
                                    }
                                } catch (err) {
                                    console.error('Erro ao confirmar troca de borda:', err);
                                    await ci.editReply({
                                        content: '❌ Erro ao processar confirmação!',
                                        embeds: [],
                                        components: [],
                                        ephemeral: true
                                    });
                                }
                            });

                            confirmCollector.on('end', async collected => {
                                if (collected.size === 0) {
                                    try {
                                        await i.editReply({
                                            content: '⏱️ Tempo esgotado! Operação cancelada.',
                                            embeds: [],
                                            components: [],
                                            ephemeral: true
                                        });
                                    } catch (err) { /* ignore */ }
                                }
                            });

                            return; // Sai aqui e espera confirmação
                        }

                        // Se não está em uso, equipar normalmente
                        await query(
                            'UPDATE user_cards SET borda_id = ? WHERE id = ?',
                            [bordaSelecionada.id, cartaId]
                        );

                        const successEmbed = new EmbedBuilder()
                            .setColor('#00FF00')
                            .setTitle('✅ Borda Equipada com Sucesso!')
                            .setDescription(`A borda **${bordaSelecionada.code}** foi aplicada na carta **${carta.player_name}** #${cartaId}!`)
                            .addFields(
                                { name: '� Carta', value: `${carta.player_name} (${carta.position})`, inline: true },
                                { name: '⭐ Overall', value: carta.overall_rating.toString(), inline: true },
                                { name: '🆔 ID', value: `#${cartaId}`, inline: true },
                                { name: '� Código', value: bordaSelecionada.code, inline: true },
                                { name: '🌈 Cor 1', value: bordaSelecionada.cor1, inline: true },
                                { name: '🌈 Cor 2', value: bordaSelecionada.cor2, inline: true },
                                { name: '💡 Visualizar', value: 'Use `/mostrarcarta id:' + cartaId + '` para ver a borda!', inline: false }
                            )
                            .setFooter({ text: 'Para trocar a borda, use /equiparborda novamente!' })
                            .setTimestamp();

                        await i.editReply({
                            embeds: [successEmbed],
                            components: [],
                            ephemeral: true
                        });

                        console.log(`✅ [EQUIPARBORDA] User ${userId} equipou borda ${bordaSelecionada.code} na carta #${cartaId}`);
                    }

                } catch (error) {
                    console.error('❌ Erro ao processar equipar borda:', error);
                    await i.editReply({
                        content: '❌ Erro ao equipar borda. Tente novamente.',
                        components: [],
                        embeds: [],
                        ephemeral: true
                    });
                }
            });

            collector.on('end', async (collected) => {
                if (collected.size === 0) {
                    try {
                        await interaction.editReply({
                            content: '⏱️ Tempo esgotado! Use o comando novamente para equipar uma borda.',
                            components: [],
                            embeds: [],
                            ephemeral: true
                        });
                    } catch (error) {
                        // Ignorar erro se a interação já expirou
                    }
                }
            });

        } catch (error) {
            console.error('❌ Erro no comando /equiparborda:', error);
            const errorMessage = '❌ Ocorreu um erro ao processar o comando. Tente novamente.';
            
            if (interaction.deferred) {
                await interaction.editReply({ content: errorMessage, ephemeral: true });
            } else {
                await interaction.reply({ content: errorMessage, ephemeral: true });
            }
        }
    }
};
