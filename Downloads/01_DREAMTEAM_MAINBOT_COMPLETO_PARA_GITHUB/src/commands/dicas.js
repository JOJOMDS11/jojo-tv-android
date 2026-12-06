const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

const COR = '#F1C40F';

function buildDicasEmbeds(client) {
    const embed1 = new EmbedBuilder()
        .setColor(COR)
        .setTitle('💜 Dicas: como ganhar Purple Coins (PC)')
        .setDescription(
            'Resumo das melhores fontes de PC e de como não desperdiçar o que você ganha. ' +
            'Para dicas de evolução do time (habilidades, treinador, Torre), use `/dicasgameplay`.'
        )
        .addFields(
            {
                name: '1️⃣ Rotina diária que rende mais',
                value:
                    '• `/loginreward` todo dia — mantém a sequência de 7 dias com prêmios.\n' +
                    '• `/missao` — as missões pagam de **200 a 2.000 PC**. Veja qual caiu pra você e foque nela.\n' +
                    '• `/torre` — vidas renovam 00h (+2), 12h (+1) e 18h (+2): PC, cartas e pacotes de chefe.\n' +
                    '• `/conquistas` e `/resgatarconquista` — são **33 conquistas** que somam **20.871 PC por ciclo**. Resgate cada uma quando ficar pronta.\n' +
                    '• Total por grupo: GOAT 1.736 · Prime 2.150 · Prime Purple 5.375 · vitórias 2.022 · gols 1.997 · clean sheets 1.748 · trocas 2.151 · cartas 2.192 · Magnata 1.500 PC.',
                inline: false
            },
            {
                name: '2️⃣ /obter e /pacote são o motor',
                value:
                    '• `/obter` dá **+10 PC** e 1 carta a cada uso; `/pacote` dá **+15 PC** e 3 cartas.\n' +
                    '• Use sempre que o cooldown acabar: toque em **🔔 Me avisar quando liberar** no aviso de cooldown e eu te chamo.\n' +
                    '• Sub da Twitch, Booster ou Purple têm cooldown menor = mais ciclos por dia.\n' +
                    '• Se sua missão for de `/obter`, cada uso conta para ela: você ganha o PC da carta e o progresso ao mesmo tempo.',
                inline: false
            },
            {
                name: '3️⃣ Partidas',
                value:
                    '• `/desafiar`: o vencedor leva **15–20 PC** e quem perde ainda recebe **7–12 PC**, além de ajudar nas missões de jogar/ganhar e no ranking.\n' +
                    '• `/amistoso`: paga pouco (**1–5 PC**, até 10 partidas pagas por hora). Ótimo para treinar sua escalação, não para juntar PC.',
                inline: false
            },
            {
                name: '4️⃣ Torre: onde está o PC grande',
                value:
                    '• Andares comuns pagam pouco; **chefes (a cada 5 andares)** pagam entre **120 e 250 PC** e vários trazem pacote.\n' +
                    '• O **andar 40** paga 2.500 PC garantidos, com chance de multiplicar.\n' +
                    '• Cada ascensão concluída multiplica o PC da run (até **×3**).\n' +
                    '• Contratos de chefe aumentam a recompensa em PC, mas deixam a IA mais forte — use quando seu time estiver confortável.\n' +
                    '• Detalhes andar a andar em `/torre recompensas`.',
                inline: false
            }
        );

    const embed2 = new EmbedBuilder()
        .setColor(COR)
        .setTitle('💰 Dicas: vender bem e gastar melhor')
        .addFields(
            {
                name: '🏷️ Vender cartas',
                value:
                    '• O preço do `/vender` tem **teto por raridade**: Bagre 30–50 · Médio 55–150 · GOAT 100–220 · Prime 160–350 · Purple Prime 250–500 PC (antes de descontos por Orbs e reroll).\n' +
                    '• Para virar PC, **vender GOATs costuma render mais do que fundir 5 deles em 1 Prime** (a Prime vale no máximo 350 antes do desgaste). Fusão só compensa se você quer a carta.\n' +
                    '• Cartas fortes podem render mais no `/leilao` do que no preço fixo (a taxa do leilão é de 5%).\n' +
                    '• Vários repetidos de uma vez? `/multisell`. Missões de vender cartas também pagam PC.\n' +
                    '• Antes de vender, confira se não é uma carta que você usa no time ou que tem habilidade equipada que você queira manter.',
                inline: false
            },
            {
                name: '🛒 Onde gastar primeiro (sugestão)',
                value:
                    '1. **Treinador** e **habilidades** nas cartas que você vai manter — melhoram o time de verdade.\n' +
                    '2. **Vida extra da Torre** só quando ela destrava um chefe que você está perto de vencer.\n' +
                    '3. **Pacotes pagos** por último: os pacotes e cartas grátis já alimentam seu elenco.',
                inline: false
            },
            {
                name: '⚠️ Para não jogar PC fora',
                value:
                    '• `/rolarstats` e `/trocarposicao` só funcionam **uma vez por carta** e não podem ser desfeitos — olhe os atributos antes.\n' +
                    '• Trocar de treinador custa **3.000 PC** de rescisão + **2.000 PC** do novo: escolha com calma.\n' +
                    '• Não grude habilidade numa carta que você pretende vender ou fundir; ela é permanente na carta.',
                inline: false
            },
            {
                name: '🎁 Extras',
                value:
                    '• `/codigo` — resgate códigos de Purple Coins de eventos e sorteios do servidor.\n' +
                    '• `/loja` — compra de PC, Prime, bordas e fundos na JojoVendas.\n' +
                    '• `/ajuda comando` — explica qualquer comando em detalhes.',
                inline: false
            }
        )
        .setFooter({ text: 'Haxball DreamTeam · /dicasgameplay para dicas de jogo', iconURL: client?.user?.displayAvatarURL?.() })
        .setTimestamp();

    return [embed1, embed2];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('dicas')
        .setDescription('💡 Dicas e estratégias para ganhar mais Purple Coins'),

    async execute(interaction) {
        try {
            await interaction.reply({ embeds: buildDicasEmbeds(interaction.client), flags: MessageFlags.Ephemeral });
        } catch (error) {
            console.error('Erro no comando dicas:', error);
            try {
                const msg = '❌ Erro ao mostrar as dicas. Tente novamente.';
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral });
                }
            } catch (e) {
                console.error('Erro ao enviar fallback de dicas:', e);
            }
        }
    },

    __test: { buildDicasEmbeds }
};
