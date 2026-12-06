const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');

/**
 * Comando para gerar códigos de fundos personalizados
 * Similar ao criarCodigoPrime.js mas para fundos de cartas
 */

module.exports = {
    data: new SlashCommandBuilder()
        .setName('criarcodigofundo')
        .setDescription('🎨 [ADMIN] Cria um código de fundo personalizado para cartas')
        .addStringOption(option =>
            option.setName('tipo')
                .setDescription('Tipo do fundo')
                .setRequired(true)
                .addChoices(
                    { name: '🌈 Gradiente', value: 'gradient' },
                    { name: '⭐ Sólido', value: 'solid' },
                    { name: '✨ Padrão', value: 'pattern' }
                ))
        .addStringOption(option =>
            option.setName('cor1')
                .setDescription('Cor principal (hex, ex: #FFD700)')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('cor2')
                .setDescription('Cor secundária para gradiente (hex, ex: #FFA500)')
                .setRequired(false))
        .addStringOption(option =>
            option.setName('padrao')
                .setDescription('Padrão do gradiente')
                .setRequired(false)
                .addChoices(
                    { name: 'Linear', value: 'linear' },
                    { name: 'Radial', value: 'radial' }
                ))
        .addIntegerOption(option =>
            option.setName('usos')
                .setDescription('Número máximo de usos (1-1000)')
                .setRequired(false)
                .setMinValue(1)
                .setMaxValue(1000))
        .addStringOption(option =>
            option.setName('descricao')
                .setDescription('Descrição do fundo')
                .setRequired(false)),

    async execute(interaction) {
        // Verificar se é admin (você pode adicionar sua lógica de admin aqui)
        const ADMIN_IDS = ['259006685980319744']; // Substitua pelo seu Discord ID
        
        if (!ADMIN_IDS.includes(interaction.user.id)) {
            return await interaction.reply({
                content: '❌ Apenas administradores podem criar códigos de fundo.',
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        const tipo = interaction.options.getString('tipo');
        const cor1 = interaction.options.getString('cor1');
        const cor2 = interaction.options.getString('cor2');
        const padrao = interaction.options.getString('padrao') || 'linear';
        const usos = interaction.options.getInteger('usos') || 1;
        const descricao = interaction.options.getString('descricao') || `Fundo ${tipo} personalizado`;

        // Validar formato de cor hex
        const hexRegex = /^#[0-9A-Fa-f]{6}$/;
        if (!hexRegex.test(cor1)) {
            return await interaction.editReply({
                content: '❌ Cor principal inválida. Use formato hex (ex: #FFD700)',
                ephemeral: true
            });
        }

        if (cor2 && !hexRegex.test(cor2)) {
            return await interaction.editReply({
                content: '❌ Cor secundária inválida. Use formato hex (ex: #FFA500)',
                ephemeral: true
            });
        }

        try {
            // Gerar código único
            const code = `FUNDO_${tipo.toUpperCase()}_${Date.now().toString(36).toUpperCase()}`;

            // Inserir no banco
            await query(
                `INSERT INTO background_codes 
                (code, background_type, background_color1, background_color2, background_pattern, max_uses, description)
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [code, tipo, cor1, cor2, padrao, usos, descricao]
            );

            const embed = new EmbedBuilder()
                .setColor(cor1)
                .setTitle('🎨 Código de Fundo Criado!')
                .setDescription(`**Código:** \`${code}\`\n\n**Tipo:** ${tipo}\n**Cor Principal:** ${cor1}\n${cor2 ? `**Cor Secundária:** ${cor2}\n` : ''}${tipo === 'gradient' ? `**Padrão:** ${padrao}\n` : ''}**Usos Máximos:** ${usos}\n**Descrição:** ${descricao}`)
                .setFooter({ text: 'Use /codigofundo para resgatar!' })
                .setTimestamp();

            await interaction.editReply({ embeds: [embed], ephemeral: true });

        } catch (error) {
            console.error('Erro ao criar código de fundo:', error);
            await interaction.editReply({
                content: '❌ Erro ao criar código de fundo. Tente novamente.',
                ephemeral: true
            });
        }
    }
};
