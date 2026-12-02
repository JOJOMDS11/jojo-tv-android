const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('novaseason')
        .setDescription('📰 Veja todas as novidades da nova temporada!'),

    async execute(interaction) {
        try {
            const embed = new EmbedBuilder()
                .setColor('#FFD700')
                .setTitle('🎉 NOVA SEASON - Novembro 2025')
                .setThumbnail('https://i.imgur.com/542tKoV.png')
                .setDescription('**Bem-vindo à nova temporada do JojoDreamTeam!** 🏆\n\nConfira todas as novidades implementadas:')
                .addFields([
                    {
                        name: '🏆 Sistema de Conquistas Expandido',
                        value: '**30+ conquistas progressivas!**\n' +
                            '• ⚽ **Artilheiro:** 100→200→350→500 gols\n' +
                            '• 🧤 **Muralha:** 10→25→50→100 clean sheets\n' +
                            '• 🏆 **Vencedor:** 5→15→25→50→100 vitórias\n' +
                            '• 🔄 **Trader:** 1→3→6→12→15→20 trocas (premiação especial!)\n' +
                            '• 📦 **Coletor:** 25→35→50→60→70→100 cartas obtidas\n' +
                            '• 🐐 **Colecionador GOAT:** 20→50→100 cartas\n' +
                            '• 💎 **Colecionador Prime:** 20→50 cartas\n' +
                            '• 🌟 **Prime Purple:** 5→10 cartas ultra-raras!\n\n' +
                            '💰 Recompensas aumentam 15% a cada nível! Use `/conquistas` para ver seu progresso.',
                        inline: false
                    },
                    {
                        name: '🛡️ Habilidades Visíveis',
                        value: 'Agora você pode ver as habilidades equipadas em:\n' +
                            '• `/timestats` - Habilidades da escalação completa\n' +
                            '• `/meutime` - Habilidade de cada jogador\n' +
                            '• `/mostrartime` - Veja habilidades de outros times\n' +
                            '**BÔNUS:** Cartas com habilidades valem +15% ao vender!',
                        inline: false
                    },
                    {
                        name: '🖼️ Bordas Personalizadas',
                        value: '**PERSONALIZE SUA CARTA!**\n' +
                            'Compre bordas exclusivas na [LOJA](https://jojovendas.vercel.app/) e deixe suas cartas ainda mais únicas!\n' +
                            'Use `/loja` para ver todas as bordas disponíveis.',
                        inline: false
                    },
                    {
                        name: '🎁 Sistema de Coleções',
                        value: 'Cada jogador agora pertence a uma coleção especial!\n' +
                            'Veja a coleção em `/mostrarcarta`, `/obter` e `/pacote`.\n' +
                            'Complete sets temáticos e monte seu dream team!',
                        inline: false
                    },
                    {
                        name: '👔 Patrocínios de Time',
                        value: 'Consiga patrocinadores para seu time e ganhe benefícios!\n' +
                            'Use `/patrocinio` para gerenciar seus patrocínios.',
                        inline: false
                    },
                    {
                        name: '🎓 Sistema de Treinadores',
                        value: 'Contrate treinadores para melhorar seu elenco!\n' +
                            'Use `/treinador` para ver e contratar treinadores disponíveis.\n' +
                            'Treinadores podem aumentar stats e overall dos seus jogadores!',
                        inline: false
                    },
                    {
                        name: '🌟 Prime Purple',
                        value: 'Nova raridade **ULTRA-RARA** adicionada!\n' +
                            '🐟 Bagre < 🥈 Médio < 🐐 GOAT < ⭐ Prime < **🌟 Prime Purple**\n' +
                            'Chances: 0.1% grátis | 0.5% Super | 1.5% Purple',
                        inline: false
                    },
                    {
                        name: '💰 Economia Rebalanceada',
                        value: '• +15% bônus ao vender cartas com habilidades\n' +
                            '• Novas conquistas dão até ~21.000 coins!\n' +
                            '• Prime Purple tem valor de venda premium',
                        inline: false
                    },
                    {
                        name: '🎯 Melhorias Gerais',
                        value: '• Sistema de missões diárias (`/missao`)\n' +
                            '• Login rewards (`/loginrewards`)\n' +
                            '• Patrocínios de time (`/patrocinio`)\n' +
                            '• Comando `/ajuda` completamente reformulado\n' +
                            '• Performance otimizada nos comandos',
                        inline: false
                    },
                    {
                        name: '🚀 Próximos Passos',
                        value: '• Complete suas conquistas e resgate recompensas\n' +
                            '• Equipe habilidades nas suas melhores cartas\n' +
                            '• Personalize suas cartas com bordas exclusivas\n' +
                            '• Tente a sorte de conseguir uma Prime Purple! 🌟',
                        inline: false
                    }
                ])
                .setFooter({ text: 'Boa sorte na nova temporada! 🏆', iconURL: interaction.client.user.displayAvatarURL() })
                .setTimestamp();

            await interaction.reply({ embeds: [embed], ephemeral: true });

        } catch (error) {
            console.error('Erro no comando /novaseason:', error);
            try {
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({ content: '❌ Erro ao mostrar novidades.', ephemeral: true });
                }
            } catch (e) {
                console.error('Erro ao responder:', e);
            }
        }
    }
};
