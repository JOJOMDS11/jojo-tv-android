const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { pool, query } = require('../database/connection');
const { generateStats } = require('../utils/stats');
const { normalizeRarity } = require('../utils/rarity');

// Valores iniciais de referência; podem ser ajustados sem alterar a mecânica.
const REROLL_COSTS = {
    'Bagre': 250,
    'Médio': 750,
    'GOAT': 2000,
    'Prime': 4000,
    'Prime Purple': 6500
};

let schemaReady = null;
async function ensureRerollSchema() {
    if (!schemaReady) {
        schemaReady = query(`ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS stats_rerolled BOOLEAN NOT NULL DEFAULT FALSE`)
            .catch(error => { schemaReady = null; throw error; });
    }
    return schemaReady;
}

// Atributos que existem em cada posição (o resto é sempre 0 e não deve aparecer)
const POSITION_STATS = {
    GK: [['POS', 'posicionamento'], ['SAI', 'saidaDeBola'], ['DEF', 'defesa'], ['DRI', 'drible']],
    VL: [['DEF', 'defesa'], ['DRI', 'drible'], ['PAS', 'passe'], ['FIN', 'finalizacao']],
    PV: [['POS', 'posicionamento'], ['DRI', 'drible'], ['PAS', 'passe'], ['FIN', 'finalizacao']]
};

function statLabels(position) {
    return POSITION_STATS[String(position || '').toUpperCase()] || POSITION_STATS.VL;
}

function statValue(stats, key) {
    const value = Number(stats?.[key] ?? 0);
    return Number.isFinite(value) ? value : 0;
}

function statsText(stats, position) {
    return statLabels(position)
        .map(([label, key]) => `${label}: **${statValue(stats, key)}**`)
        .join(' · ');
}

// 🟢⬆️ subiu · 🔴⬇️ caiu · ⚪➖ igual
function statsDeltaText(previousStats, nextStats, position) {
    return statLabels(position).map(([label, key]) => {
        const before = statValue(previousStats, key);
        const after = statValue(nextStats, key);
        const delta = after - before;
        let icon = '⚪➖';
        let diff = 'igual';
        if (delta > 0) { icon = '🟢⬆️'; diff = `+${delta}`; }
        else if (delta < 0) { icon = '🔴⬇️'; diff = `-${Math.abs(delta)}`; }
        return `${icon} **${label}:** ${before} → **${after}** (${diff})`;
    }).join('\n');
}

function parseStats(value) {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value || '{}'); } catch (_) { return {}; }
}

function resolveCost(rarity) {
    return REROLL_COSTS[normalizeRarity(rarity)] || null;
}

async function executeReroll(userId, cardId, username) {
    const conn = await pool.getConnection();
    try {
        await ensureRerollSchema();
        await conn.beginTransaction();
        const [cardRows] = await conn.query(`
            SELECT id, discord_id, player_name, position, rarity, overall_rating,
                   stats, stats_rerolled, habilidade_equipada
            FROM user_cards WHERE id = ? AND discord_id = ? FOR UPDATE
        `, [cardId, userId]);
        const card = cardRows?.[0];
        if (!card) throw new Error(`Carta #${cardId} não encontrada na sua coleção.`);
        if (card.stats_rerolled) throw new Error('Esta carta já utilizou seu único reroll de atributos.');

        // A leitura é propositalmente sem FOR UPDATE: a carta já está bloqueada.
        // O anúncio de leilão também bloqueia a carta antes de criar o leilão.
        try {
            const [auctionRows] = await conn.query(
                `SELECT auction_id FROM card_auctions WHERE card_id = ? AND status = 'active' LIMIT 1`,
                [cardId]
            );
            if (auctionRows?.length) throw new Error('Esta carta está em um leilão ativo e não pode receber reroll.');
        } catch (error) {
            if (error.message.includes('leilão ativo')) throw error;
            if (error.code !== '42P01') throw error;
        }

        const rarity = normalizeRarity(card.rarity);
        const cost = resolveCost(rarity);
        if (!cost) throw new Error(`Raridade não reconhecida para reroll: ${rarity}.`);
        const [playerRows] = await conn.query(
            `SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE`,
            [userId]
        );
        const player = playerRows?.[0];
        if (!player) throw new Error('Jogador não encontrado. Use `/obter` primeiro.');
        const before = Number(player.purple_coins) || 0;
        if (before < cost) {
            throw new Error(`Reroll de ${rarity} custa ${cost.toLocaleString('pt-BR')} PC. Seu saldo é ${before.toLocaleString('pt-BR')} PC.`);
        }

        const previousStats = parseStats(card.stats);
        const nextStats = generateStats(String(card.position || 'VL').toUpperCase(), Number(card.overall_rating) || 50);
        const after = before - cost;

        await conn.query(`
            UPDATE players SET purple_coins = ?, updated_at = NOW()
            WHERE discord_id = ?
        `, [after, userId]);

        const [update] = await conn.query(`
            UPDATE user_cards
            SET stats = ?::jsonb,
                posicionamento = ?, saidaDeBola = ?, defesa = ?, drible = ?, passe = ?, finalizacao = ?,
                stats_rerolled = TRUE, updated_at = NOW()
            WHERE id = ? AND discord_id = ? AND stats_rerolled = FALSE
        `, [
            JSON.stringify(nextStats),
            Number(nextStats.posicionamento) || 0,
            Number(nextStats.saidaDeBola) || 0,
            Number(nextStats.defesa) || 0,
            Number(nextStats.drible) || 0,
            Number(nextStats.passe) || 0,
            Number(nextStats.finalizacao) || 0,
            cardId,
            userId
        ]);
        if (!update?.affectedRows) throw new Error('Não foi possível reservar o reroll desta carta. Atualize e tente novamente.');

        await conn.query(`
            INSERT INTO player_transactions (
                discord_user_id, discord_username, transaction_type, item_type, item_name,
                amount, balance_before, balance_after, metadata
            ) VALUES (?, ?, 'LOSS', 'card_stats_reroll', ?, ?, ?, ?, ?)
            RETURNING id
        `, [
            userId,
            player.username || player.name || username || null,
            `Reroll da carta #${cardId} (${rarity})`,
            -cost,
            before,
            after,
            JSON.stringify({ cardId, rarity, overall: Number(card.overall_rating) || 0, previousStats, newStats: nextStats })
        ]);

        await conn.commit();
        return { card, rarity, cost, before, after, previousStats, nextStats };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

function buildSuccessEmbed(result, cardId) {
    return new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle('🎲 ATRIBUTOS REROLADOS!')
        .setDescription(`**${result.card.player_name}** · ${result.card.position} · ${result.rarity} · ${result.card.overall_rating} OVR`)
        .addFields(
            { name: '📊 Variação dos atributos', value: `${statsDeltaText(result.previousStats, result.nextStats, result.card.position)}\n\n🟢⬆️ subiu · 🔴⬇️ caiu · ⚪➖ igual`, inline: false },
            { name: '💸 Custo', value: `**${result.cost.toLocaleString('pt-BR')} PC**`, inline: true },
            { name: '💰 Novo saldo', value: `**${result.after.toLocaleString('pt-BR')} PC**`, inline: true },
            { name: '🔒 Limite', value: 'Este foi o único reroll permitido para esta carta.', inline: false }
        )
        .setFooter({ text: `Carta #${cardId} · OVR e raridade preservados` })
        .setTimestamp();
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rolarstats')
        .setDescription('🎲 Rerolar uma única vez os atributos de uma carta, pagando PC conforme a raridade.')
        .addIntegerOption(option => option.setName('carta').setDescription('ID da carta que receberá novos atributos').setRequired(true)),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        try {
            await ensureRerollSchema();
            const userId = interaction.user.id;
            const cardId = interaction.options.getInteger('carta');
            const rows = await query(`
                SELECT id, player_name, position, rarity, overall_rating, stats, stats_rerolled
                FROM user_cards WHERE id = ? AND discord_id = ?
            `, [cardId, userId]);
            const card = rows?.[0];
            if (!card) return interaction.editReply(`❌ Carta #${cardId} não encontrada na sua coleção.`);
            if (card.stats_rerolled) return interaction.editReply('❌ Esta carta já utilizou seu único reroll de atributos.');
            const rarity = normalizeRarity(card.rarity);
            const cost = resolveCost(rarity);
            if (!cost) return interaction.editReply(`❌ Raridade não reconhecida para reroll: ${rarity}.`);
            const balanceRows = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId]);
            const balance = Number(balanceRows?.[0]?.purple_coins || 0);
            if (balance < cost) return interaction.editReply(`❌ O reroll custa **${cost.toLocaleString('pt-BR')} PC** e seu saldo é **${balance.toLocaleString('pt-BR')} PC**.`);

            const embed = new EmbedBuilder()
                .setColor(0xA855F7)
                .setTitle('🎲 CONFIRMAR REROLL DE ATRIBUTOS')
                .setDescription(`Você está prestes a rerolar os atributos de **${card.player_name}** (${card.position}) · ${rarity} · ${card.overall_rating} OVR.\n\n**Atributos atuais:**\n${statsText(parseStats(card.stats), card.position)}\n\n**Custo:** ${cost.toLocaleString('pt-BR')} PC\n**Saldo atual:** ${balance.toLocaleString('pt-BR')} PC\n\n⚠️ Esta carta só pode receber reroll **uma vez**. O OVR e a raridade permanecem, mas os novos atributos não podem ser desfeitos.`)
                .setFooter({ text: `Carta #${cardId} · Confirme somente se deseja gastar os PC` });
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`reroll_confirm|${userId}|${cardId}`).setLabel(`Confirmar · ${cost.toLocaleString('pt-BR')} PC`).setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`reroll_cancel|${userId}|${cardId}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
            );
            return interaction.editReply({ embeds: [embed], components: [row] });
        } catch (error) {
            console.error('[rolarstats] Erro ao preparar reroll:', error);
            return interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
        }
    },

    async handleRerollButton(interaction) {
        const [action, ownerId, cardIdRaw] = interaction.customId.split('|');
        if (ownerId !== interaction.user.id) {
            return interaction.reply({ content: '❌ Esta confirmação não pertence a você.', ephemeral: true });
        }
        if (action === 'reroll_cancel') {
            return interaction.update({ content: '↩️ Reroll cancelado. Nenhuma moeda foi descontada e a carta continua intacta.', embeds: [], components: [] });
        }
        if (action !== 'reroll_confirm') return interaction.reply({ content: '❌ Ação de reroll inválida.', ephemeral: true });

        await interaction.deferUpdate();
        try {
            const result = await executeReroll(ownerId, Number(cardIdRaw), interaction.user.username);
            return interaction.editReply({ embeds: [buildSuccessEmbed(result, Number(cardIdRaw))], components: [] });
        } catch (error) {
            console.error('[rolarstats] Erro ao executar reroll:', error);
            return interaction.editReply({ content: `❌ ${error.message}`, embeds: [], components: [] });
        }
    },

    __test: { REROLL_COSTS, resolveCost, statsText, statsDeltaText }
};
