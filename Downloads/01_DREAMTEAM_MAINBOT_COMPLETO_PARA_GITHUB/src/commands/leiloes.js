const ORB_SYSTEM = require('../utils/orbs');
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { query } = require('../database/connection');

function parseSnapshot(value) {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value || '{}'); } catch (_) { return {}; }
}

function getStat(card, keys) {
    const stats = card.stats && typeof card.stats === 'object' ? card.stats : {};
    for (const key of keys) {
        const value = stats[key] ?? card[key];
        if (value !== undefined && value !== null && Number.isFinite(Number(value))) {
            return Math.round(Number(value));
        }
    }
    return 0;
}

function formatarLeilao(row) {
    if(row.item_type==='orb'){
      const orb=ORB_SYSTEM.ORBS[row.orb_code];
      return {name:`🔮 ${orb?.name||row.orb_code} · Orb`,value:`💰 **Valor:** ${Number(row.current_bid||row.starting_bid).toLocaleString('pt-BR')} PC\n⏳ Encerra <t:${Math.floor(new Date(row.ends_at).getTime()/1000)}:R> · <@${row.seller_discord_id}>`,inline:false};
    }
    const card = parseSnapshot(row.card_snapshot);
    const nome = String(card.player_name || `Carta #${row.card_id}`).slice(0, 80);
    const posicao = String(card.position || 'N/D').toUpperCase();
    const overall = Number(card.overall_rating) || 0;
    const def = getStat(card, ['defesa', 'def']);
    const dri = getStat(card, ['drible', 'dri']);
    const pas = getStat(card, ['passe', 'pas']);
    const fin = getStat(card, ['finalizacao', 'finalização', 'fin']);
    const valorAtual = Number(row.current_bid) || Number(row.starting_bid) || 0;
    const temLance = Boolean(row.highest_bidder_id);
    const encerraEm = Math.floor(new Date(row.ends_at).getTime() / 1000);

    return {
        name: `🎴 ${nome} · #${row.card_id}`.slice(0, 256),
        value:
            `**${posicao}** · ⭐ ${overall} OVR\n` +
            `DEF ${def} · DRI ${dri} · PAS ${pas} · FIN ${fin}\n` +
            (ORB_SYSTEM.powerLine(card,true) ? `${ORB_SYSTEM.powerLine(card,true)}\n` : '') +
            `💰 **Valor:** ${valorAtual.toLocaleString('pt-BR')} PC${temLance ? ' (lance atual)' : ' (inicial)'}\n` +
            `⏳ **Encerra:** <t:${encerraEm}:R> · 👤 <@${row.seller_discord_id}>`,
        inline: false
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leiloes')
        .setDescription('🔨 Ver cartas e Orbs disponíveis nos leilões ativos'),

    async execute(interaction) {
        await interaction.deferReply();
        try {
            if (!interaction.guildId) {
                return interaction.editReply('❌ Use este comando dentro do servidor.');
            }

            const rows = await query(`
                SELECT auction_id, card_id, seller_discord_id, starting_bid,
                       current_bid, highest_bidder_id, ends_at, card_snapshot, item_type, orb_code
                FROM card_auctions
                WHERE status = 'active'
                  AND ends_at > NOW()
                  AND (guild_id = ? OR guild_id IS NULL)
                ORDER BY ends_at ASC
                LIMIT 100
            `, [interaction.guildId]);

            if (!rows.length) {
                const empty = new EmbedBuilder()
                    .setColor(0x64748B)
                    .setTitle('🔨 Leilões ativos')
                    .setDescription('Não há cartas ou Orbs em leilão neste momento.\n\nUse `/leilao anunciar` para cartas ou `/leilao orb` para Orbs.')
                    .setTimestamp();
                return interaction.editReply({ embeds: [empty] });
            }

            const limite = 20;
            const exibidos = rows.slice(0, limite);
            const embed = new EmbedBuilder()
                .setColor(0xFFD700)
                .setTitle(`🔨 Leilões ativos · ${rows.length}`)
                .setDescription('Cartas e Orbs disponíveis, atributos, valor atual e tempo restante.')
                .addFields(...exibidos.map(formatarLeilao))
                .setFooter({
                    text: rows.length > limite
                        ? `Mostrando os ${limite} leilões que encerram primeiro, de ${rows.length} ativos.`
                        : `${rows.length} leilão(ões) ativo(s) · Use o botão do anúncio para dar um lance.`
                })
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error('[leiloes] Erro ao listar leilões:', error);
            return interaction.editReply('❌ Não foi possível consultar os leilões agora. Tente novamente.');
        }
    },

    __test: { parseSnapshot, getStat, formatarLeilao }
};
