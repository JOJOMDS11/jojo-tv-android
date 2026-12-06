const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { query, pool } = require('../database/connection');
const { getCardById } = require('../database/models/card');
const { getPlayerByDiscordId } = require('../database/models/player');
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
function calcularNovosStats(carta, novaPosicao, rng = Math.random) {
    // OVR alto deve trazer stats altos; preserva RNG sem sobrescrever Math.random global.
    const ovr=Math.max(1,Math.min(99,Number(carta.overall_rating)||70));
    const spread={GK:{posicionamento:[-6,1],saidaDeBola:[-9,0],defesa:[-5,1],drible:[-13,-2]},
       VL:{defesa:[-6,1],drible:[-11,0],passe:[-8,1],finalizacao:[-13,-2]},
       PV:{finalizacao:[-6,1],posicionamento:[-8,1],drible:[-10,0],passe:[-9,1]}};
    const role=spread[novaPosicao];if(!role)throw Error('Posição inválida');
    const result={};
    for(const [key,[lo,hi]] of Object.entries(role)) {
        const jitter=lo+Math.floor(rng()*(hi-lo+1));
        // Para OVR 98: GK POS 92-99, SAI 89-98, DEF 93-99, DRI 85-96.
        result[key]=Math.max(1,Math.min(99,ovr+jitter));
    }
    return result;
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

    if(carta.purple_power) return {erro:'🔒 Esta Prime Purple já foi despertada. A posição fica travada para sempre.'};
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

    const flags = await query('SELECT stats_rerolled FROM user_cards WHERE id = ? AND discord_id = ?', [cardId, userId]);
    if (flags?.[0]?.stats_rerolled) {
        return { erro: `❌ **${carta.player_name}** já usou o reroll único de atributos (por \`/rolarstats\` ou por troca de posição) e não pode trocar de posição.` };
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
                .setFooter({ text: 'A troca não tem volta e conta como o reroll único de atributos da carta.' });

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

        let conn = null;
        try {
            conn = await pool.getConnection();
            const cardId = parseInt(cardIdTexto, 10);
            if (!STATS_POR_POSICAO[novaPosicao]) throw new Error('Posição inválida.');
            await conn.beginTransaction();

            const [cardRows] = await conn.query(
                `SELECT id, discord_id, player_name, position, rarity, overall_rating, habilidade_equipada, stats_rerolled, purple_power
                 FROM user_cards WHERE id = ? AND discord_id = ? FOR UPDATE`,
                [cardId, donoId]
            );
            const carta = cardRows?.[0];
            if (!carta) throw new Error(`Carta #${cardId} não encontrada na sua coleção.`);

            const atual = String(carta.position || '').toUpperCase();
            if (!STATS_POR_POSICAO[atual]) throw new Error('Esta carta tem uma posição que não pode ser trocada.');
            if (atual === novaPosicao) throw new Error(`${carta.player_name} já é ${novaPosicao}.`);
            if (carta.purple_power) throw new Error('🔒 Carta Purple despertada não pode mudar de posição.');
            if (carta.habilidade_equipada && String(carta.habilidade_equipada).trim()) throw new Error(`${carta.player_name} tem habilidade equipada e não pode trocar de posição.`);
            if (carta.stats_rerolled) throw new Error(`${carta.player_name} já usou o reroll único de atributos e não pode trocar de posição.`);

            const [teamRows] = await conn.query(
                'SELECT id FROM teams WHERE gk_card_id = ? OR vl_card_id = ? OR pv_card_id = ? LIMIT 1',
                [cardId, cardId, cardId]
            );
            if (teamRows?.length) throw new Error(`${carta.player_name} está escalada no seu time. Tire ela da escalação antes de trocar a posição.`);

            const [auctionRows] = await conn.query(
                `SELECT auction_id FROM card_auctions WHERE card_id = ? AND status = 'active' LIMIT 1`,
                [cardId]
            );
            if (auctionRows?.length) throw new Error(`${carta.player_name} está em leilão e não pode trocar de posição agora.`);

            const custo = custoTroca(carta);
            const [playerRows] = await conn.query(
                'SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE',
                [donoId]
            );
            const jogador = playerRows?.[0];
            if (!jogador) throw new Error('Jogador não encontrado.');
            const antes = Number(jogador.purple_coins) || 0;
            if (antes < custo) throw new Error(`Você precisa de ${custo} Purple Coins para trocar a posição. Seu saldo: ${antes}.`);
            const depois = antes - custo;

            const novosStats = calcularNovosStats(carta, novaPosicao);
            await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [depois, donoId]);
            const [atualizado] = await conn.query(
                `UPDATE user_cards SET position = ?, stats = ?::jsonb, posicionamento = ?, saidaDeBola = ?, defesa = ?, drible = ?, passe = ?, finalizacao = ?,
                        stats_rerolled = TRUE, position_changed = TRUE, updated_at = NOW()
                 WHERE id = ? AND discord_id = ? AND stats_rerolled = FALSE`,
                [
                    novaPosicao, JSON.stringify(novosStats),
                    novosStats.posicionamento || 0, novosStats.saidaDeBola || 0, novosStats.defesa || 0,
                    novosStats.drible || 0, novosStats.passe || 0, novosStats.finalizacao || 0,
                    cardId, donoId
                ]
            );
            if (!atualizado?.affectedRows) throw new Error('A carta mudou enquanto você confirmava. Nada foi cobrado, tente de novo.');

            await conn.query(
                `INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
                 VALUES (?, ?, 'LOSS', 'troca_posicao', ?, ?, ?, ?, ?) RETURNING id`,
                [donoId, jogador.username || jogador.name || interaction.user.username, `Troca de posição da carta #${cardId} (${atual} para ${novaPosicao})`, -custo, antes, depois, JSON.stringify({ cardId, de: atual, para: novaPosicao, rarity: carta.rarity, newStats: novosStats })]
            );

            await conn.commit();

            const embed = new EmbedBuilder()
                .setColor('#00FF00')
                .setTitle('✅ Posição Trocada!')
                .setDescription(`🎴 **${carta.player_name}** · 🆔 #${cardId}\n${POSICOES[atual]} ➜ ${POSICOES[novaPosicao]}\n⭐ **Overall:** ${carta.overall_rating} (inalterado)`)
                .addFields(
                    { name: `Novos stats · ${novaPosicao}`, value: formatarStats(novaPosicao, novosStats), inline: false },
                    { name: '💰 Custo', value: `${custo} Purple Coins`, inline: true },
                    { name: '👛 Novo saldo', value: `${depois} Purple Coins`, inline: true }
                )
                .setFooter({ text: 'Use /escalar para colocar a carta na nova posição' });

            console.log(`🔄 [trocarposicao] ${interaction.user.tag} trocou #${cardId} ${atual} -> ${novaPosicao}`);
            return interaction.editReply({ embeds: [embed], components: [] });
        } catch (error) {
            if (conn) { try { await conn.rollback(); } catch (e) { } }
            console.error('❌ [trocarposicao] Erro ao confirmar:', error.message);
            try { await interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] }); } catch (e) { }
        } finally {
            if (conn) conn.release();
            trocasEmAndamento.delete(donoId);
        }
    }
};
