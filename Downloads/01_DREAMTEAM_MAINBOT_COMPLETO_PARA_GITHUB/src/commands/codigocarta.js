const { SlashCommandBuilder } = require('discord.js');
const { usePrimeCardCode } = require('../database/models/codigo');
const { createCard } = require('../database/models/card');
const { generateCard } = require('../utils/cardGenerator');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('codigocarta')
        .setDescription('Resgate uma carta PRIME usando um código')
        .addStringOption(option =>
            option.setName('codigo')
                .setDescription('O código da carta PRIME')
                .setRequired(true)),
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        const codigo = interaction.options.getString('codigo');
        const userId = interaction.user.id;
        
        const codeResult = await usePrimeCardCode(codigo, userId);
        if (!codeResult || !codeResult.usado) {
            return interaction.editReply('❌ Código inválido ou já utilizado. Verifique se digitou corretamente.');
        }
        
        // Usar raridade, posição e template_id do código (se especificados)
        const raridade = codeResult.raridade || 'PRIME'; // SEMPRE em UPPERCASE
        const posicaoEspecifica = codeResult.posicao || null;
        const templateId = codeResult.template_id || null;
        
        let cardData;
        
        // Se tem template_id específico, usar esse template
        if (templateId) {
            const { generateCardFromTemplate } = require('../utils/cardGenerator');
            const { getTemplateById } = require('../database/models/playerTemplate');
            
            const template = await getTemplateById(templateId);
            if (!template) {
                return interaction.editReply('❌ Template do código não encontrado. Contate um administrador.');
            }
            
            // Gerar carta baseada no template específico COM a raridade do código
            cardData = await generateCardFromTemplate(template, raridade);
            
            // Se tem posição específica no código, forçar essa posição
            if (posicaoEspecifica && posicaoEspecifica !== cardData.position) {
                cardData.position = posicaoEspecifica;
                // Regenerar stats para a nova posição
                const { generateStats } = require('../utils/stats');
                cardData.stats = generateStats(posicaoEspecifica, cardData.overall);
            }
        } else {
            // Se tem posição específica, buscar template dessa posição
            if (posicaoEspecifica) {
                const { generateCardFromRandomTemplateByPosition } = require('../utils/cardGenerator');
                cardData = await generateCardFromRandomTemplateByPosition(posicaoEspecifica, raridade);
            } else {
                // Gera carta aleatória com raridade especificada
                cardData = await generateCard(raridade);
            }
        }
        
        // map properties to DB model expected names and provide safe defaults
        const payload = {
            ...cardData,
            discord_id: userId,
            template_id: templateId || cardData.template_id || null,
            player_name: cardData.name || cardData.player_name || 'Jogador',
            // createCard expects overall_rating; generator returns `overall`
            overall_rating: cardData.overall ?? cardData.overall_rating ?? 0,
            // ensure numeric fields exist
            goals_conceded: cardData.goals_conceded ?? 0,
            clean_sheets: cardData.clean_sheets ?? 0,
            own_goals: cardData.own_goals ?? 0,
            negociavel: false,
            source: 'code'
        };

        try {
            const cardId = await createCard(payload);

            // Build an embed + image like /obter so everyone sees the card
            const { AttachmentBuilder, EmbedBuilder } = require('discord.js');
            const { generateSimpleCardImage } = require('../utils/simpleImageGenerator');
            const { convertAvatarCode } = require('../utils/avatarConverter');
            const { getCardSellPrice } = require('../utils/cardPricing');

            const overall = payload.overall_rating || payload.overall || 0;
            const playerAvatar = convertAvatarCode(payload.avatar || payload.template_avatar);

            let cardImageAttachment = null;
            try {
                const buffer = await generateSimpleCardImage({ 
                    player_name: payload.player_name, 
                    avatar: playerAvatar, 
                    overall, 
                    rarity: payload.rarity,
                    borda_cor1: payload.borda_cor1,
                    borda_cor2: payload.borda_cor2
                });
                if (buffer) cardImageAttachment = new AttachmentBuilder(buffer, { name: `carta_${payload.player_name.replace(/\s+/g, '_')}_${cardId}.png` });
            } catch (imgErr) { console.warn('codigocarta: imagem falhou', imgErr); }

            const cores = { 'Bagre': '#8B4513', 'Médio': '#C0C0C0', 'Prime': '#FFD700', 'GOAT': '#9D4EDD' };
            const emojis = { 'Bagre': '🐟', 'Médio': '🥈', 'Prime': '⭐', 'GOAT': '🐐' };

            // Build embed with all card stats
            const embed = new EmbedBuilder()
                .setColor(cores[payload.rarity] || '#FFFFFF')
                .setTitle(`${emojis[payload.rarity] || '🎴'} ${payload.player_name} ${playerAvatar}`)
                .setDescription(`🎴 **Carta ID:** \`#${cardId}\`\n📍 **Posição:** ${payload.position}\n⭐ **Overall:** ${overall}`)
                .addFields(
                    { name: '💎 Raridade', value: `${emojis[payload.rarity] || ''} ${payload.rarity}`, inline: true },
                    { name: '💰 Valor de Venda', value: `${getCardSellPrice({ rarity: payload.rarity, position: payload.position, overall, stats: payload.stats })} Purple Coins`, inline: true },
                    { name: '\u200b', value: '\u200b', inline: true },
                    { name: 'Stats', value: Object.entries(payload.stats || {}).map(([k, v]) => `**${k}:** ${v}`).join(' | ') || 'Nenhum stat.' }
                )
                .setTimestamp();
            if (cardImageAttachment) embed.setImage(`attachment://${cardImageAttachment.name}`);

            // Public announcement + ephemeral confirmation
            try {
                await interaction.editReply({ content: `🎉 <@${userId}> resgatou o código PRIME com sucesso!`, ephemeral: true });
            } catch (e) { }
            try {
                const publicMessage = { content: `🎉 <@${userId}> usou o código PRIME: \`${codigo}\``, embeds: [embed] };
                if (cardImageAttachment) publicMessage.files = [cardImageAttachment];
                await interaction.followUp(publicMessage);
            } catch (e) {
                // Fallback to editing reply with the embed public content
                try { await interaction.editReply({ content: `🎉 <@${userId}> resgatou o código PRIME!`, embeds: [embed], files: cardImageAttachment ? [cardImageAttachment] : [] }); } catch (e) { }
            }

        } catch (err) {
            console.error('Erro ao criar carta via /codigocarta:', err);
            await interaction.editReply('❌ Ocorreu um erro ao criar sua carta. Por favor contate um administrador.');
        }
    }
};
