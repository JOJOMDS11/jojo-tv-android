const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

const ajuda = async (interaction) => {
    try {
        // Dividir em múltiplos embeds para não passar do limite de 6000 caracteres
        
        const embed1 = new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🎮 Bem-vindo ao Haxball DreamTeam!')
            .setDescription('💡 **Você sabia?** Se for Sub na [Twitch do JOJOS](https://www.twitch.tv/jphmdx), Booster ou Purple (cargos oficiais), o tempo de espera do /obter e do /pacote é reduzido!\n\n🌐 Entre no Discord oficial: https://discord.com/invite/aZdM3t86ZW\n\n🅿️ Pronto para virar lenda? Aqui você encontra tudo para brilhar no DreamTeam!')
            .setThumbnail('https://i.imgur.com/542tKoV.png')
            .addFields([
                {
                    name: '🏆 Conquistas (/conquistas)',
                    value: 'Complete desafios e ganhe recompensas! Use **/conquistas** para ver seu progresso e **/resgatarconquista** para coletar.',
                    inline: false
                },
                {
                    name: '🎯 Missão Diária (/missao)',
                    value: 'Missões diárias com Purple Coins! Complete objetivos como obter cartas, jogar ou ganhar partidas.',
                    inline: false
                },
                {
                    name: '🛡️ Habilidades',
                    value: 'Compre habilidades especiais na loja e equipe em suas cartas usando /equiparhabilidade.',
                    inline: false
                },
                {
                    name: '🖼️ Bordas e Fundos Personalizados',
                    value: '**[PERSONALIZE SUA CARTA](https://jojovendas.vercel.app/)**: borda ou fundo por **R$ 1,99** cada! Equipe com /equiparborda e /equiparfundo.',
                    inline: false
                },
                {
                    name: '👔 Patrocínio (/patrocinio)',
                    value: 'Consiga patrocínio para seu time e ganhe Purple Coins extras!',
                    inline: false
                },
                {
                    name: '🎓 Treinadores (/treinador)',
                    value: 'Contrate treinadores para melhorar as stats do seu elenco! Treinadores aumentam overall e atributos específicos.',
                    inline: false
                }
            ]);

        const embed2 = new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🎴 Sistema de Cartas')
            .addFields([
                {
                    name: '🟣 Purple Coins',
                    value: '💸 Como ganhar:\n• /vender — Venda cartas repetidas\n• Vença partidas e torneios\n• Eventos e missões\n\n💎 Gaste: /pacote ou [loja](https://jojovendas.vercel.app/)',
                    inline: false
                },
                {
                    name: '� Como conseguir cartas',
                    value: '• /obter — 1 carta grátis a cada 15 minutos (menos para Sub, Booster e Purple)\n• /pacote — 3 cartas grátis a cada 2h30 (menos para Sub, Booster e Purple)\n• /minhascartas — Veja sua coleção\n\n**Raridades:**\n� Prime Purple < ⭐ Prime < 🐐 GOAT < 🥈 Médio < 🐟 Bagre',
                    inline: false
                },
                {
                    name: '⚙️ Comandos Essenciais',
                    value: '• /registrartime — Crie seu time\n• /escalar — Escale jogadores\n• /desafiar — Desafie outros times\n• /vender — Venda cartas\n• /trocarjogadores — Evolua cartas\n• /trocarposicao — Troque a posição de uma carta (stats mudam, overall não)\n• /leilao — Leiloe uma carta\n• /novaseason — Novidades!',
                    inline: false
                }
            ]);

        const embed3 = new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('⚽ Posições & Stats')
            .addFields([
                {
                    name: '🥅 GK (Goleiro)',
                    value: '**POS:** Reduz gols | **SAI:** Passes longos | **DEF:** Taxa de defesas | **DRI:** Sair jogando',
                    inline: false
                },
                {
                    name: '⚽ VL (Volante/Lateral)',
                    value: '**DEF:** Roubadas | **PAS:** Precisão passes | **FIN:** Chutes | **DRI:** Escapar marcação',
                    inline: false
                },
                {
                    name: '🎯 PV (Pivô/Atacante)',
                    value: '**FIN:** Chance de gol | **POS:** Presença na área | **DRI:** Passar defensores | **PAS:** Assistências',
                    inline: false
                },
                {
                    name: '� Trocar Jogadores',
                    value: '• 3 🐟 Bagres → 1 🥈 Médio (100 PC)\n• 4 🥈 Médios → 1 🐐 GOAT (500 PC)\n• 5 🐐 GOATs → 1 ⭐ Prime (2000 PC)',
                    inline: false
                },
                {
                    name: '💡 Dicas',
                    value: '• Monte um time equilibrado\n• PV bom = POS alto + finalização\n• Escale Prime ⭐ ou GOAT 🐐\n• Use /stats para ver desempenho\n• ✨ **PRIME ESPECIAL:** toda carta Prime (em /obter, /pacote e /comprarpacote) tem chance rara de sair já com **fundo e/ou borda exclusivos**! Você não escolhe as cores, mas pode trocar a borda com /equiparborda.',
                    inline: false
                }
            ]);

        const embed4 = new EmbedBuilder()
            .setColor('#9B59B6')
            .setTitle('🛒 Loja & Pacotes')
            .addFields([
                {
                    name: '💎 LOJA OFICIAL',
                    value: '**[Carta Prime por R$ 1,99](https://jojovendas.vercel.app/)** • Borda por R$ 1,99 • Fundo por R$ 1,99\n🟣 **Packs de Purple Coins:** R$ 2,99 • R$ 14,99 • R$ 18,99 • Ultimate R$ 44,99',
                    inline: false
                },
                {
                    name: '� /comprarpacote',
                    value: '• Normal (500 PC) - 3 cartas\n• Super (1000 PC) - Mais chance de GOAT/Prime\n• Purple (2500 PC) - Ainda mais chance!\n• Super Purple (5000 PC) - SEM BAGRE\n• Purple Supremo (10000 PC) - GOAT/PRIME GARANTIDO',
                    inline: false
                },
                {
                    name: '❓ FAQ',
                    value: '**Cooldown do /obter?** 15 min (10 min Booster/Sub, 8 min Purple)\n**Reportar bug?** Fale com a staff\n**Recuperar cartas vendidas?** Não — vendeu, perdeu!',
                    inline: false
                }
            ])
            .setFooter({ text: 'JojosTeamLegends - Haxball DreamTeam', iconURL: interaction.client.user.displayAvatarURL() })
            .setTimestamp();

        await interaction.reply({ embeds: [embed1, embed2, embed3, embed4], ephemeral: true });

    } catch (error) {
        console.error('Erro no comando ajuda:', error);
        try {
            const msg = '❌ Erro ao mostrar a ajuda. Tente novamente.';
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({ content: msg, ephemeral: true });
            } else {
                await interaction.followUp({ content: msg, ephemeral: true });
            }
        } catch (e) {
            console.error('Erro ao enviar fallback de ajuda:', e);
        }
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ajuda')
        .setDescription('Mostra o manual completo do Haxball DreamTeam'),

    execute: ajuda
};