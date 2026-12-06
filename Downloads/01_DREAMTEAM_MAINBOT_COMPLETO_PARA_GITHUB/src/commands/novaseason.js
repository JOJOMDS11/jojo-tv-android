const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

function buildNovidadesEmbeds(client) {
    const novidades = new EmbedBuilder()
        .setColor('#8B5CF6')
        .setTitle('📰 NOVA TEMPORADA · HAXBALL DREAMTEAM')
        .setThumbnail('https://i.imgur.com/542tKoV.png')
        .setDescription('Veja os sistemas novos e os comandos para aproveitar cada atualização!')
        .addFields(
            {
                name: '🏢 Patrocínio de Elite · `/patrocinio`',
                value:
                    '• Escolha entre **3 propostas sorteadas**, com até **2 rerolls** antes de assinar.\n' +
                    '• Cada marca tem uma **habilidade especial** que funciona em `/desafiar`, `/amistoso` e `/torre`.\n' +
                    '• O contrato termina depois de **10 partidas concluídas de `/desafiar`**. Amistosos e Torre não contam para o progresso.\n' +
                    '• Receba a recompensa prometida ao concluir e um bônus por partida. Depois, renove ou escolha outra marca; rescindir antes tem multa.',
                inline: false
            },
            {
                name: '🎭 Sete estilos de jogo · `/estilo`',
                value:
                    '**Park the Bus**, **Dinizismo**, **Tiki-Taka**, **Gegenpressing**, **Catenaccio**, **Jogo Vertical** e **Futebol Total**.\n' +
                    'Escolher ou trocar é **grátis**. Cada estilo traz vantagens e riscos diferentes e vale em partidas competitivas, amistosos e Torre.',
                inline: false
            },
            {
                name: '🔨 Leilão com subcomandos e alertas',
                value:
                    '• `/leilao anunciar` — coloca uma carta à venda.\n' +
                    '• `/leilao alerta posicao:GK over:85` — salva um filtro para avisar sobre GK com **85+ OVR**.\n' +
                    '• `/leilao alertas` — mostra os filtros cadastrados.\n' +
                    '• `/leilao remover-alerta` — apaga um filtro.\n' +
                    'Os avisos vão por **DM**; se estiver bloqueada, você recebe uma **menção no canal**. Os comandos de alerta são privados.',
                inline: false
            },
            {
                name: '🧪 3 Orbs · Caça às Prime Purple',
                value: '• **Orbe do Refino:** tenta pular raridades. **Orbe do Wock:** pode transformar uma Prime em Purple, mas também penalizá-la. **Purple Orbe:** desperta um dos 4 poderes de sua posição.\n' +
                    '• 1 uso de cada Orb por carta, mesmo após troca ou leilão. Purple existentes começam sem poder.\n' +
                    '• `/orb inventario`, `/orb usar` e `/orb chances`; `/leilao orb` negocia Orbs (lance mínimo 5.000/12.500/25.000 PC).',
                inline: false
            },
            {
                name: '⚽ Amistosos e estatísticas',
                value:
                    '• `/amistoso` mantém o resultado completo no canal e envia um **resumo privado curto**, com menção, placar e recompensa.\n' +
                    '• `/statscartas` mostra os **Top 5 das cartas** em gols, assistências, defesas, clean sheets e outras estatísticas oficiais.',
                inline: false
            }
        );

    const torre = new EmbedBuilder()
        .setColor('#8B5CF6')
        .setTitle('🏰 TORRE · VIDAS, RELÍQUIAS E PROGRESSÃO')
        .addFields(
            {
                name: '❤️ Vidas em três horários (Brasília)',
                value:
                    '• **00h:** +2 vidas · **12h:** +1 · **18h:** +2 (máximo **5**).\n' +
                    '• Vitória avança sem gastar vida; derrota gasta 1 e mantém o andar.\n' +
                    '• `/torre comprarvida`: às **00h/12h** você pode comprar até 2 vidas (1ª **1.000 PC**, 2ª **1.800 PC**); às **18h**, até 1 vida (**1.000 PC**). As compras são por janela, não acumuladas.\n' +
                    '• Se estiver sem vidas, `/torre entrar` avisa **antes** de pedir buff ou contrato do chefe.',
                inline: false
            },
            {
                name: '👑 50 andares e chefes',
                value:
                    '• Chefes a cada 5 andares; oferecem **buffs**, **contratos opcionais de risco** e eventos após vitórias.\n' +
                    '• Andares rendem Purple Coins e podem dar cartas extras; chefes oferecem pacotes e recompensas específicas.\n' +
                    '• Veja seu progresso em `/torre status` e a tabela detalhada em `/torre recompensas`.',
                inline: false
            },
            {
                name: '🧿 Relíquias, fragmentos e ascensão',
                value:
                    '• `/torre reliquias` — equipa relíquias; `/torre fragmentos` — consulta materiais.\n' +
                    '• `/torre fabricar` — cria novas relíquias; `/torre reativar` — recupera relíquias desgastadas.\n' +
                    '• Complete o andar **50** para avançar nas ascensões, que aumentam as recompensas em PC e a dificuldade. Relíquias Supremas ficam disponíveis a partir da **Ascensão 2**.',
                inline: false
            },
            {
                name: '🧩 Fragmentos, Mercador e desistência',
                value: '• `/torre lojaorbs` compra Orbs por 15 / 35 / 75 fragmentos. Mercador pode vender por 10.000 / 25.000 / 50.000 PC.\n' +
                    '• Drops raros de Orbs: +2% relativos por Ascensão. Fragmentos: 25% na Base até 40% na Ascensão 4.\n' +
                    '• `/torre desistir` deixa voltar a uma Ascensão igual/inferior sem recuperar vidas; para voltar às superiores, é preciso subir em sequência. Andares repetidos pagam 75% e prêmios únicos não repetem.',
                inline: false
            },
            {
                name: '📖 Onde ver as regras completas',
                value: 'Use `/ajuda geral` para conhecer os comandos, `/ajuda comando nome:torre` para o guia da Torre e `/dicasgameplay` para combinar estilo, treinador, patrocínio e cartas.',
                inline: false
            }
        )
        .setFooter({ text: 'Haxball DreamTeam · consulte /ajuda para todos os comandos', iconURL: client?.user?.displayAvatarURL?.() })
        .setTimestamp();

    return [novidades, torre];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('novaseason')
        .setDescription('📰 Veja as atualizações e novidades do Haxball DreamTeam!'),

    async execute(interaction) {
        try {
            await interaction.reply({ embeds: buildNovidadesEmbeds(interaction.client), flags: MessageFlags.Ephemeral });
        } catch (error) {
            console.error('Erro no comando /novaseason:', error);
            try {
                const payload = { content: '❌ Erro ao mostrar novidades.', flags: MessageFlags.Ephemeral };
                if (!interaction.replied && !interaction.deferred) await interaction.reply(payload);
                else await interaction.followUp(payload);
            } catch (e) {
                console.error('Erro ao responder /novaseason:', e);
            }
        }
    },

    __test: { buildNovidadesEmbeds }
};
