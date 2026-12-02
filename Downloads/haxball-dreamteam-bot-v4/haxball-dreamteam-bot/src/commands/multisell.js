const { SlashCommandBuilder } = require('discord.js');
const { getUserCards, deleteCardsByIds } = require('../database/models/card');
const { getPlayerByDiscordId, addPurpleCoins } = require('../database/models/player');
const { query } = require('../database/connection');
const { getCardSellPrice } = require('../utils/cardPricing');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('multisell')
        .setDescription('Venda múltiplas cartas de uma vez')
        .addStringOption(option =>
            option.setName('ids')
                .setDescription('IDs das cartas para vender, separadas por vírgula')
                .setRequired(true)
        ),

    async execute(interaction) {
        const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
        const userId = interaction.user.id;
        const idsRaw = interaction.options.getString('ids');
        // Deduplicar e limpar IDs
        const ids = [...new Set(idsRaw.split(',').map(id => id.trim()).filter(Boolean))];
        if (ids.length === 0) {
            return await interaction.reply({ content: '❌ Forneça pelo menos um ID de carta para vender.', ephemeral: true });
        }

        // Buscar cartas do usuário
        const cards = await getUserCards(userId);
        const cardsToSell = cards.filter(card => ids.includes(String(card.id)));
        if (cardsToSell.length === 0) {
            return await interaction.reply({ content: '❌ Nenhuma das cartas informadas pertence a você.', ephemeral: true });
        }

        // Calcular valor total usando getCardSellPrice
        let total = 0;
        let details = [];
        for (const card of cardsToSell) {
            const price = getCardSellPrice({
                rarity: card.rarity,
                overall: card.overall_rating || card.overall,
                stats: card.stats
            });
            total += price;
            details.push(`[#${card.id}] ${card.player_name} (${card.rarity}) - ${price} 💜`);
        }

        // Embed de confirmação
        const confirmEmbed = new EmbedBuilder()
            .setTitle('🛍️ Confirmar Venda de Cartas')
            .setDescription('Tem certeza que deseja vender as seguintes cartas?')
            .addFields(
                { name: 'Cartas Selecionadas', value: details.join('\n').slice(0, 1024) },
                { name: 'Total Recebido', value: `${total} 💜`, inline: true },
                { name: 'Quantidade', value: `${cardsToSell.length}`, inline: true }
            )
            .setColor(0xFF6B6B)
            .setFooter({ text: 'Esta ação é irreversível!' })
            .setTimestamp();

        const confirmButton = new ButtonBuilder()
            .setCustomId('confirm_multisell')
            .setLabel('✅ Confirmar Venda')
            .setStyle(ButtonStyle.Success);
        const cancelButton = new ButtonBuilder()
            .setCustomId('cancel_multisell')
            .setLabel('❌ Cancelar')
            .setStyle(ButtonStyle.Danger);
        const row = new ActionRowBuilder().addComponents(confirmButton, cancelButton);

        await interaction.reply({
            embeds: [confirmEmbed],
            components: [row],
            ephemeral: true
        });

        // Coletor de interação
        const collector = interaction.channel.createMessageComponentCollector({
            filter: i => i.user.id === userId && (i.customId === 'confirm_multisell' || i.customId === 'cancel_multisell'),
            time: 30000,
            max: 1
        });

        collector.on('collect', async (i) => {
            if (i.customId === 'confirm_multisell') {
                // Revalidar cartas
                const freshCards = await getUserCards(userId);
                const freshToSell = freshCards.filter(card => ids.includes(String(card.id)));
                if (freshToSell.length === 0) {
                    await i.reply({ content: '❌ As cartas não existem mais ou já foram vendidas.', ephemeral: true });
                    await interaction.editReply({ components: [] });
                    return;
                }
                let finalTotal = 0;
                let soldDetails = [];
                for (const card of freshToSell) {
                    const price = getCardSellPrice({
                        rarity: card.rarity,
                        overall: card.overall_rating || card.overall,
                        stats: card.stats
                    });
                    finalTotal += price;
                    soldDetails.push(`[#${card.id}] ${card.player_name} (${card.rarity}) - ${price} 💜`);
                }
                const cardIds = freshToSell.map(card => card.id);
                await deleteCardsByIds(cardIds, userId);
                await addPurpleCoins(userId, finalTotal);

                // Atualizar progresso de missão 'vender' (atomic increment)
                try {
                    const { getPlayerActiveMission, incrementPlayerMission } = require('../database/models/mission');
                    const cmdMissao = require('./missao');
                    const MISSIONS = cmdMissao.MISSIONS || [];
                    const playerMission = await getPlayerActiveMission(userId);
                    if (playerMission && playerMission.missao_key && playerMission.missao_key.startsWith('vender') && !playerMission.recompensa_resgatada) {
                        const missionDef = (MISSIONS || []).find(m => m.key === playerMission.missao_key);
                        const goal = missionDef ? missionDef.goal : null;
                        await incrementPlayerMission(userId, playerMission.missao_key, freshToSell.length, goal);
                    }
                } catch (e) {
                    console.warn('Erro ao atualizar missão vender (multisell):', e && e.message ? e.message : e);
                }

                const successEmbed = new EmbedBuilder()
                    .setTitle('✅ Venda Realizada com Sucesso!')
                    .setDescription(`Você vendeu ${freshToSell.length} carta(s) e recebeu ${finalTotal} 💜!`)
                    .addFields(
                        { name: 'Cartas Vendidas', value: soldDetails.join('\n').slice(0, 1024) },
                        { name: 'Total Recebido', value: `${finalTotal} 💜`, inline: true },
                        { name: 'Quantidade', value: `${freshToSell.length}`, inline: true }
                    )
                    .setColor(0x00FF00)
                    .setTimestamp();

                await i.reply({ embeds: [successEmbed], ephemeral: true });
                await interaction.editReply({ components: [] });
            } else if (i.customId === 'cancel_multisell') {
                const cancelEmbed = new EmbedBuilder()
                    .setTitle('❌ Venda Cancelada')
                    .setDescription('A venda foi cancelada com sucesso.')
                    .setColor(0xFF0000);
                await i.reply({ embeds: [cancelEmbed], ephemeral: true });
                await interaction.editReply({ components: [] });
            }
        });

        collector.on('end', async (collected, reason) => {
            if (reason === 'time' && collected.size === 0) {
                await interaction.editReply({ content: '⏰ Tempo limite excedido. A venda foi cancelada.', components: [] });
            }
        });
    }
};
