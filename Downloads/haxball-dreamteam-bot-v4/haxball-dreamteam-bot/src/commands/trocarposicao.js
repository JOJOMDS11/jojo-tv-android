const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { query } = require('../database/connection');
const { getCardById } = require('../database/models/card');
const { getPlayerByDiscordId, updatePlayer } = require('../database/models/player');
const { generateStats } = require('../utils/stats');

// Custo em Purple Coins para trocar a posição, por raridade da carta. Ajuste aqui os valores.
const CUSTO_POR_RARIDADE = {
    'bagre': 100,
    'médio': 250,
    'goat': 500,
    'prime': 1000,
    'prime purple': 2000
};
const CUSTO_PADRAO = 250;

function custoTroca(carta) {
    const chave = String(carta.rarity || '').trim().toLowerCase();
    return CUSTO_POR_RARIDADE[chave] ?? CUSTO_PADRAO;
}

const POSICOES = {
    GK: '🥅 GK (Goleiro)',
    VL: '🛡️ VL (Volante/Lateral)',
    PV: '⚽ PV (Pivô/Atacante)'
};

const STATS_POR_POSICAO = {
    GK: ['posicionamento', 'saidaDeBola', 'defesa', 'drible'],
    VL: ['defesa', 'passe', 'finalizacao', 'drible'],
    PV: ['finalizacao', 'posicionamento', 'drible', 'passe']
};

const ROTULOS = { posicionamento: 'POS', saidaDeBola: 'SAI', defesa: 'DEF', drible: 'DRI', passe: 'PAS', finalizacao: 'FIN' };

const trocasEmAndamento = new Set();


function criarRng(semente) {
    let a = semente >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Stats novos aleatórios, gerados na hora da confirmação (o overall não muda).
function calcularNovosStats(carta, novaPosicao, rng) {
    if (!rng) return generateStats(novaPosicao, Number(carta.overall_rating));
    const original = Math.random;
    Math.random = rng;
    try {
        return generateStats(novaPosicao, Number(carta.overall_rating));
    } finally {
        Math.random = original;
    }
}

function lerStats(carta) {
    let stats = carta.stats;
    if (typeof stats === 'string') {
        try { stats = JSON.parse(stats); } catch (e) { stats = {}; }
    }
    return stats || {};
}

function formatarStats(posicao, stats) {
    return STATS_POR_POSICAO[posicao].map(chave => `**${ROTULOS[chave]}** ${stats[chave] ?? 0}`).join(' · ');
}

function cartaEmLeilao(cardId) {
    try { return require('./leilao').cartaEmLeilao(cardId); } catch (e) { return false; }
}

async function validar(userId, cardId, novaPosicao) {
    const carta = await getCardById(cardId, userId);
    if (!carta) return { erro: `❌ Carta #${cardId} não encontrada ou não pertence a você!` };

    const atual = String(carta.position || '').toUpperCase();
    if (!STATS_POR_POSICAO[atual]) return { erro: '❌ Esta carta tem uma posição que não pode ser trocada.' };
    if (!STATS_POR_POSICAO[novaPosicao]) return { erro: '❌ Posição inválida. Use GK, VL ou PV.' };
    if (atual === novaPosicao) return { erro: `❌ **${carta.player_name}** já é ${novaPosicao}!` };

    if (carta.habilidade_equipada && String(carta.habilidade_equipada).trim()) {
        return { erro: `❌ **${carta.player_name}** tem a habilidade **${carta.habilidade_equipada}** equipada (própria da posição ${atual}). Cartas com habilidade não podem trocar de posição.` };
    }

    const escalada = await query(
        'SELECT id FROM teams WHERE owner_discord_id = ? AND (gk_card_id = ? OR vl_card_id = ? OR pv_card_id = ?)',
        [userId, cardId, cardId, cardId]
    );
    if (escalada.length) {
        return { erro: `❌ **${carta.player_name}** está escalada no seu time. Tire ela da escalação antes de trocar a posição (use \`/escalar\`).` };
    }

    if (cartaEmLeilao(cardId)) {
        return { erro: `❌ **${carta.player_name}** está em leilão e não pode trocar de posição agora.` };
    }

    return { carta, atual };
}

function botoes(userId, cardId, posicao, custo) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`trocapos_ok_${userId}_${cardId}_${posicao}`).setLabel(`Confirmar troca (${custo} PC)`).setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`trocapos_cancel_${userId}_${cardId}_${posicao}`).setLabel('Cancelar').setEmoji('❌').setStyle(ButtonStyle.Secondary)
    );
}

module.exports = {
    custoTroca,
    criarRng,
    calcularNovosStats,

    data: new SlashCommandBuilder()
        .setName('trocarposicao')
        .setDescription('🔄 Troca a posição de uma carta (os stats mudam, o overall não)')
        .addIntegerOption(option => option.setName('carta').setDescription('ID da carta').setRequired(true))
        .addStringOption(option =>
            option.setName('posicao').setDescription('Nova posição').setRequired(true)
                .addChoices(
                    { name: 'GK (Goleiro)', value: 'GK' },
                    { name: 'VL (Volante/Lateral)', value: 'VL' },
                    { name: 'PV (Pivô/Atacante)', value: 'PV' }
                )),

    async execute(interaction) {
        try {
            await interaction.deferReply({ ephemeral: true });
        } catch (err) {
            console.error('❌ [trocarposicao] Erro ao fazer defer:', err?.message || err);
            return;
        }

        try {
            const userId = interaction.user.id;
            const cardId = interaction.options.getInteger('carta');
            const novaPosicao = interaction.options.getString('posicao');

            const validacao = await validar(userId, cardId, novaPosicao);
            if (validacao.erro) return interaction.editReply({ content: validacao.erro });

            const { carta, atual } = validacao;
            const custo = custoTroca(carta);
            const jogador = await getPlayerByDiscordId(userId);
            const saldo = jogador ? jogador.purple_coins : 0;

            const embed = new EmbedBuilder()
                .setColor('#9D4EDD')
                .setTitle('🔄 Trocar Posição')
                .setDescription(`🎴 **${carta.player_name}** · 🆔 #${cardId}\n⭐ **Overall:** ${carta.overall_rating} (não muda) · 💎 **${carta.rarity}**`)
                .addFields(
                    { name: `Atual · ${POSICOES[atual]}`, value: formatarStats(atual, lerStats(carta)), inline: false },
                    { name: `Nova · ${POSICOES[novaPosicao]}`, value: '🎲 Os novos stats serão **aleatórios** (dentro do nível do overall) e podem ser melhores ou piores que os atuais.', inline: false },
                    { name: '💰 Custo', value: `${custo} Purple Coins`, inline: true },
                    { name: '👛 Seu saldo', value: `${saldo} Purple Coins`, inline: true }
                )
                .setFooter({ text: 'A troca não tem volta: para mudar de novo, será cobrado outra vez.' });

            if (saldo < custo) {
                embed.addFields({ name: '❌ Saldo insuficiente', value: `Faltam **${custo - saldo}** Purple Coins.`, inline: false });
                return interaction.editReply({ embeds: [embed], components: [] });
            }

            return interaction.editReply({ embeds: [embed], components: [botoes(userId, cardId, novaPosicao, custo)] });
        } catch (error) {
            console.error('❌ [trocarposicao] Erro no comando:', error);
            try { await interaction.editReply({ content: `❌ Erro ao preparar a troca: ${error.message}` }); } catch (e) { }
        }
    },

    async handleTrocaPosicaoButton(interaction) {
        const [, acao, donoId, cardIdTexto, novaPosicao] = interaction.customId.split('_');

        if (donoId !== interaction.user.id) {
            return interaction.reply({ content: '❌ Esses botões não são seus. Use `/trocarposicao`.', ephemeral: true });
        }

        try {
            await interaction.deferUpdate();
        } catch (err) {
            console.error('❌ [trocarposicao] Erro ao fazer deferUpdate:', err?.message || err);
            return;
        }

        if (acao === 'cancel') {
            return interaction.editReply({ content: '❌ Troca de posição cancelada.', embeds: [], components: [] });
        }

        if (trocasEmAndamento.has(donoId)) return;
        trocasEmAndamento.add(donoId);

        let cobrado = false;
        let custo = 0;
        try {
            const cardId = parseInt(cardIdTexto, 10);
            const validacao = await validar(donoId, cardId, novaPosicao);
            if (validacao.erro) return interaction.editReply({ content: validacao.erro, embeds: [], components: [] });

            const { carta, atual } = validacao;
            custo = custoTroca(carta);

            if (custo > 0) {
                const jogador = await getPlayerByDiscordId(donoId);
                if (!jogador || jogador.purple_coins < custo) {
                    return interaction.editReply({ content: `❌ Você precisa de **${custo} Purple Coins** para trocar a posição.`, embeds: [], components: [] });
                }
                await updatePlayer(donoId, { purple_coins: jogador.purple_coins - custo });
                cobrado = true;
            }

            const novosStats = calcularNovosStats(carta, novaPosicao);
            // "AND position = atual" garante que a carta não mudou enquanto o jogador confirmava
            const atualizado = await query(
                `UPDATE user_cards SET position = ?, stats = ?, posicionamento = ?, saidaDeBola = ?, defesa = ?, drible = ?, passe = ?, finalizacao = ?, updated_at = NOW()
                 WHERE id = ? AND discord_id = ? AND position = ?`,
                [
                    novaPosicao, JSON.stringify(novosStats),
                    novosStats.posicionamento || 0, novosStats.saidaDeBola || 0, novosStats.defesa || 0,
                    novosStats.drible || 0, novosStats.passe || 0, novosStats.finalizacao || 0,
                    cardId, donoId, atual
                ]
            );

            if (!atualizado.affectedRows) {
                if (cobrado) {
                    const j = await getPlayerByDiscordId(donoId);
                    await updatePlayer(donoId, { purple_coins: j.purple_coins + custo });
                    cobrado = false;
                }
                return interaction.editReply({ content: '❌ A carta mudou enquanto você confirmava. Nada foi cobrado, tente de novo.', embeds: [], components: [] });
            }

            const embed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('✅ Posição Trocada!')
                .setDescription(`🎴 **${carta.player_name}** · 🆔 #${cardId}\n${POSICOES[atual]} ➜ ${POSICOES[novaPosicao]}\n⭐ **Overall:** ${carta.overall_rating} (inalterado)`)
                .addFields(
                    { name: `Novos stats · ${novaPosicao}`, value: formatarStats(novaPosicao, novosStats), inline: false },
                    { name: '💰 Custo', value: `${custo} Purple Coins`, inline: true }
                )
                .setFooter({ text: 'Use /escalar para colocar a carta na nova posição' });

            console.log(`🔄 [trocarposicao] ${interaction.user.tag} trocou #${cardId} ${atual} -> ${novaPosicao}`);
            return interaction.editReply({ embeds: [embed], components: [] });
        } catch (error) {
            console.error('❌ [trocarposicao] Erro ao confirmar:', error);
            if (cobrado) {
                try {
                    const j = await getPlayerByDiscordId(donoId);
                    await updatePlayer(donoId, { purple_coins: j.purple_coins + custo });
                } catch (e) { console.error('❌ [trocarposicao] Falha ao devolver custo:', e.message); }
            }
            try { await interaction.editReply({ content: `❌ Erro ao trocar a posição: ${error.message}`, embeds: [], components: [] }); } catch (e) { }
        } finally {
            trocasEmAndamento.delete(donoId);
        }
    }
};
