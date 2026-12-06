const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('loja')
        .setDescription('🛒 Abrir a loja para comprar Purple Coins'),

    async execute(interaction) {
        try {
            const embed = new EmbedBuilder()
                .setTitle('🛒 Loja JojoVendas - Purple Coins & Customizações')
                .setDescription('**Compre Purple Coins e personalize suas cartas!**\n\n' +
                    '💰 **Purple Coins** - Use no servidor para pacotes e muito mais\n' +
                    '💎 **Carta Prime** - R$ 1,99 (OFERTA LIMITADA!)\n' +
                    '🎨 **Bordas Customizadas** - R$ 1,99 (escolha 2 cores!)\n' +
                    '🌈 **Fundos Customizados** - R$ 1,99 (gradientes exclusivos!)\n\n' +
                    '✨ **NOVO:** Fundos personalizados aparecem em TODAS as visualizações:\n' +
                    '• `/mostrarcarta` - Sua carta com suas cores\n' +
                    '• `/mostrartime` - Time com estilo único\n' +
                    '• GIFs de gol e início de partida - Máximo drip! 🔥\n\n' +
                    '**Comandos de resgate:**\n' +
                    '`/resgatarborda` | `/resgatarfundo` | `/equiparborda` | `/equiparfundo`')
                .addFields({ name: '🛍️ Link da Loja', value: 'https://jojovendas.vercel.app' })
                .setColor(0x9146FF)
                .setTimestamp();

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel('Ir para a Loja')
                    .setStyle(ButtonStyle.Link)
                    .setURL('https://jojovendas.vercel.app')
            );

            await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
        } catch (error) {
            console.error('Erro no comando /loja:', error);
            try { if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: '❌ Erro ao abrir a loja.', ephemeral: true }); } catch (e) { }
        }
    }
};
