const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

const COR = '#3498DB';

function buildGameplayEmbeds(client) {
    const embed1 = new EmbedBuilder()
        .setColor(COR)
        .setTitle('⚽ Dicas de gameplay · construindo seu DreamTeam')
        .setDescription('Como combinar cartas, estilo, treinador e patrocínio. Para economizar PC, consulte `/dicas`.')
        .addFields(
            {
                name: '🧩 Escalação: atributos importam mais que OVR isolado',
                value:
                    '• **GK:** POS (posicionamento), SAI (saída), DEF (defesa), DRI (drible).\n' +
                    '• **VL:** DEF (roubadas), PAS (passes), FIN (finalização), DRI.\n' +
                    '• **PV:** FIN (gols), POS (presença na área), DRI, PAS (assistências).\n' +
                    '• Examine `/mostrarcarta` antes de `/escalar`; GK, VL e PV são obrigatórios para jogar.',
                inline: false
            },
            {
                name: '🎭 Estilos de jogo (`/estilo`) · GRÁTIS',
                value:
                    '• **Park the Bus / Catenaccio:** priorizam defender e sair jogando.\n' +
                    '• **Dinizismo / Tiki-Taka:** priorizam associações, tabelas e posse.\n' +
                    '• **Gegenpressing:** pressão para recuperar a bola; assume riscos.\n' +
                    '• **Jogo Vertical:** ataque direto e transições rápidas.\n' +
                    '• **Futebol Total:** proposta equilibrada e movimentação coletiva.\n' +
                    '• Veja os 7 estilos com `/estilo`; use `escolher` para ativar ou tirar. Pode mudar sem pagar PC. Valem em desafios, amistosos e Torre.',
                inline: false
            },
            {
                name: '✨ Habilidades especiais · 800 PC',
                value:
                    '• **GK:** Muralha, GK Libero e GK Skill.\n' +
                    '• **VL:** Maestro, Pitbull e Box to Box.\n' +
                    '• **PV:** Matador, Falso 9 e Ponta.\n' +
                    '• Use `/comprarhabilidade` e `/equiparhabilidade`. A habilidade equipada é **permanente**; escolha cartas que pretende manter.',
                inline: false
            },
            {
                name: '🎓 Treinador + 🏢 Patrocínio de Elite',
                value:
                    '• `/treinador lista` mostra treinadores e suas especialidades. Contratar custa **2.000 PC**; rescindir, **3.000 PC**.\n' +
                    '• `/patrocinio` sorteia **3 propostas**, com até **2 rerolls**. Cada patrocinador tem sua **habilidade especial**.\n' +
                    '• O contrato dura **10 partidas concluídas de `/desafiar`**. Os efeitos também valem em amistosos e na Torre, mas essas partidas **não** avançam o contrato.\n' +
                    '• Combine **estilo + treinador + patrocínio** para reforçar a identidade do time.',
                inline: false
            },
            {
                name: '📈 Evolução e desempenho',
                value:
                    '• `/rolarstats` muda atributos; `/trocarposicao` muda posição. Ambos gastam o **mesmo reroll único** da carta.\n' +
                    '• `/trocarjogadores` funde 3 Bagres → Médio, 4 Médios → GOAT e 5 GOATs → Prime.\n' +
                    '• `/statscartas` mostra Top 5 de gols, assistências, defesas e outros dados **oficiais**.',
                inline: false
            }
        );

    const embed2 = new EmbedBuilder()
        .setColor(COR)
        .setTitle('🏰 Dicas de gameplay · partidas, mercado e Torre')
        .addFields(
            {
                name: '🤖 Teste estratégias e acompanhe resultados',
                value:
                    '• `/amistoso` é contra IA e não altera estatísticas oficiais. O resultado detalhado aparece no canal; você recebe um **resumo privado** com placar e PC.\n' +
                    '• O `/desafiar` vale para estatísticas, missões e progressão de contratos de patrocínio. Em empate, há Gol de Ouro.',
                inline: false
            },
            {
                name: '🔔 Leilão: não perca a carta que procura',
                value:
                    '• `/leilao anunciar` coloca sua carta à venda.\n' +
                    '• `/leilao alerta posicao:GK over:85` cadastra um filtro para GK **85+ OVR**.\n' +
                    '• O bot tenta mandar **DM**, ou te marca no canal do anúncio se a DM estiver bloqueada.\n' +
                    '• `/leilao alertas` lista seus filtros e `/leilao remover-alerta` apaga um deles; os três comandos de alerta são privados.',
                inline: false
            },
            {
                name: '🛡️ Torre: buffs, contratos e relíquias',
                value:
                    '• São **50 andares** com chefes a cada 5. Antes do chefe, escolha 1 buff; contratos de risco por mais PC são **opcionais**.\n' +
                    '• Um buff dura até o próximo chefe, mas pode quebrar após vitórias comuns.\n' +
                    '• `/torre reliquias` equipa até **2 relíquias normais**; uma **Suprema** pode ser usada a partir da Ascensão 2. Há fabricação e reativação com `/torre fabricar` e `/torre reativar`.\n' +
                    '• Use `/torre fragmentos`, `/torre status` e `/torre recompensas` para planejar a progressão.',
                inline: false
            },
            {
                name: '💜 Orbs e poderes Purple',
                value: '• Refino evolui a raridade; Wock é a aposta arriscada de Prime para Purple; Purple Orbe dá um único poder sorteado de GK/VL/PV. Use `/orb inventario` e `/orb usar`.\n' +
                    '• Cada tipo só pode ser utilizado uma vez por carta. O poder aparece resumido nas cartas e os usos ficam visíveis nas cartas e nos leilões.\n' +
                    '• No Mercador há ofertas raras por PC; `/torre lojaorbs` abre o menu para comprar com fragmentos (15 / 35 / 75). `/leilao orb` permite vender o item.',
                inline: false
            },
            {
                name: '🔁 Reiniciar Ascensão e caçar drops',
                value: '• `/torre desistir` reinicia a Torre na Ascensão escolhida (até a atual), sem recuperar vidas. Você reconquista as superiores em sequência.\n' +
                    '• Repetir andar ou chefe já premiado na temporada/Ascensão dá 75% dos PC e chances de drops; conquistas únicas não repetem. Fragmentos escalam até 40% por vitória comum na Ascensão 4.',
                inline: false
            },
            {
                name: '❤️ Vidas da Torre — horários de Brasília',
                value:
                    '• Regeneração: **00h +2 vidas**, **12h +1**, **18h +2**; máximo de **5 vidas**. Derrota gasta 1, vitória não.\n' +
                    '• `/torre comprarvida`: nas janelas de **00h e 12h**, até 2 compras (1ª **1.000 PC**, 2ª **1.800 PC**); às **18h**, 1 compra por **1.000 PC**.\n' +
                    '• Sem vidas, `/torre entrar` avisa **antes** de qualquer escolha de contrato. Você também pode usar o lembrete de recuperação.',
                inline: false
            }
        )
        .setFooter({ text: 'DreamTeam · /ajuda comando para detalhes e /novaseason para novidades', iconURL: client?.user?.displayAvatarURL?.() })
        .setTimestamp();

    return [embed1, embed2];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('dicasgameplay')
        .setDescription('🎮 Dicas de time, estilo, patrocínio, leilão e Torre'),

    async execute(interaction) {
        try {
            await interaction.reply({ embeds: buildGameplayEmbeds(interaction.client), flags: MessageFlags.Ephemeral });
        } catch (error) {
            console.error('Erro no comando dicasgameplay:', error);
            try {
                const msg = '❌ Erro ao mostrar as dicas de gameplay. Tente novamente.';
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral });
                }
            } catch (e) {
                console.error('Erro ao enviar fallback de dicasgameplay:', e);
            }
        }
    },

    __test: { buildGameplayEmbeds }
};
