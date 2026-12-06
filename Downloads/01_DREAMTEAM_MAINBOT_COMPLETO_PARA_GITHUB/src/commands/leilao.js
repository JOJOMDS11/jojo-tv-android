const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { query, pool } = require('../database/connection');
const { getCardById } = require('../database/models/card');
const { getConfig } = require('../utils/guildConfig');
const { createCardsAttachment } = require('../utils/cardImage');
const ORB_SYSTEM = require('../utils/orbs');

const leiloes = new Map();
const timers = new Map();
const LEILAO_DURACAO_MIN_MINUTOS = 30;
const LEILAO_DURACAO_MAX_MINUTOS = 300;
const LEILAO_DURACAO_PADRAO_MINUTOS = 60;
const LEILAO_TAXA = 0.05;
const LEILAO_ANTI_SNIPE_MS = 2 * 60 * 1000;
const LEILAO_RETRY_MS = 60 * 1000;
const LEILAO_ALERTA_POSICOES = ['GK', 'VL', 'PV'];
let schemaReady = null;

function formatarDuracao(minutos) {
    const horas = Math.floor(minutos / 60);
    const resto = minutos % 60;
    if (horas === 0) return `${resto}min`;
    return resto === 0 ? `${horas}h` : `${horas}h${String(resto).padStart(2, '0')}min`;
}

async function ensureAuctionSchema() {
    if (!schemaReady) {
        schemaReady = (async () => {
            await query(`
                CREATE TABLE IF NOT EXISTS card_auctions (
                    auction_id VARCHAR(64) PRIMARY KEY,
                    card_id BIGINT NOT NULL,
                    seller_discord_id VARCHAR(32) NOT NULL,
                    seller_tag VARCHAR(255),
                    starting_bid INTEGER NOT NULL CHECK (starting_bid >= 500),
                    current_bid INTEGER NOT NULL,
                    highest_bidder_id VARCHAR(32),
                    highest_bidder_tag VARCHAR(255),
                    ends_at TIMESTAMPTZ NOT NULL,
                    status VARCHAR(20) NOT NULL DEFAULT 'active',
                    guild_id VARCHAR(32),
                    channel_id VARCHAR(32),
                    message_id VARCHAR(32),
                    card_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
                    image_url TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
            await query(`ALTER TABLE card_auctions ALTER COLUMN card_id DROP NOT NULL`);
            await query(`ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS item_type VARCHAR(8) NOT NULL DEFAULT 'card'`);
            await query(`ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS orb_code VARCHAR(16)`);
            await query(`CREATE INDEX IF NOT EXISTS idx_card_auctions_active_ends ON card_auctions (status, ends_at)`);
            await ORB_SYSTEM.ensureOrbSchema();
            await query(`CREATE INDEX IF NOT EXISTS idx_card_auctions_card_status ON card_auctions (card_id, status)`);
            await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_card_auctions_one_active_card ON card_auctions (card_id) WHERE status = 'active'`);
            const auctionColumns = [
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS seller_tag VARCHAR(255)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS highest_bidder_id VARCHAR(32)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS highest_bidder_tag VARCHAR(255)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS guild_id VARCHAR(32)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS channel_id VARCHAR(32)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS message_id VARCHAR(32)`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS card_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS image_url TEXT`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
                `ALTER TABLE card_auctions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
            ];
            for (const statement of auctionColumns) await query(statement);
            // Alertas persistidos: continuam funcionando após reiniciar o bot.
            await query(`
                CREATE TABLE IF NOT EXISTS card_auction_alerts (
                    id BIGSERIAL PRIMARY KEY,
                    guild_id VARCHAR(32) NOT NULL,
                    discord_id VARCHAR(32) NOT NULL,
                    position VARCHAR(2) NOT NULL CHECK (position IN ('GK', 'VL', 'PV')),
                    min_overall INTEGER NOT NULL CHECK (min_overall BETWEEN 1 AND 100),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (guild_id, discord_id, position, min_overall)
                )
            `);
            await query(`CREATE INDEX IF NOT EXISTS idx_card_auction_alerts_lookup ON card_auction_alerts (guild_id, position, min_overall)`);
            await query(`
                CREATE TABLE IF NOT EXISTS card_auction_alert_notifications (
                    auction_id VARCHAR(64) NOT NULL,
                    discord_id VARCHAR(32) NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (auction_id, discord_id)
                )
            `);
        })().catch(error => { schemaReady = null; throw error; });
    }
    return schemaReady;
}

function parseJson(value, fallback = {}) {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value || '{}'); } catch (_) { return fallback; }
}

function mapRowToAuction(row, client) {
    const snapshot = parseJson(row.card_snapshot, {});
    const endsAt = new Date(row.ends_at).getTime();
    const highBid = row.highest_bidder_id ? {
        userId: String(row.highest_bidder_id),
        userTag: row.highest_bidder_tag || 'Jogador',
        valor: Number(row.current_bid) || 0
    } : null;
    return {
        id: String(row.auction_id),
        isOrb: row.item_type === 'orb',
        orbCode: row.orb_code||null,
        cardId: row.card_id===null?null:Number(row.card_id),
        carta: snapshot,
        vendedorId: String(row.seller_discord_id),
        vendedorTag: row.seller_tag || 'Vendedor',
        valorInicial: Number(row.starting_bid) || 500,
        valorAtual: Number(row.current_bid) || Number(row.starting_bid) || 500,
        lanceAtual: highBid,
        compradorId: highBid?.userId || null,
        compradorTag: highBid?.userTag || null,
        encerraEm: endsAt,
        channelId: row.channel_id,
        guildId: row.guild_id,
        messageId: row.message_id,
        imageUrl: row.image_url || null,
        client,
        status: row.status
    };
}

function montarEmbed(leilao, stateText = null) {
    if(leilao.isOrb){
        const orb=ORB_SYSTEM.ORBS[leilao.orbCode];
        const text=[`**Item:** ${orb?.name||leilao.orbCode}`,`**Usa em:** ${orb?.useOn||'N/A'}`,`**Efeito:** ${orb?.effect||'N/A'}`,'',`💰 **Lance atual:** ${leilao.valorAtual.toLocaleString('pt-BR')} PC`, `👤 **Vendedor:** <@${leilao.vendedorId}>`, `🏆 **Maior lance:** ${leilao.lanceAtual?`<@${leilao.lanceAtual.userId}> (${leilao.lanceAtual.valor.toLocaleString('pt-BR')} PC)`:'Nenhum'}`, `⏰ **Encerra:** <t:${Math.floor(leilao.encerraEm/1000)}:R>`, `🏛️ **Taxa:** ${Math.round(LEILAO_TAXA*100)}%`, `🛡️ Anti-snipe: 2 min`];
        if(stateText)text.push('',stateText);
        return new EmbedBuilder().setTitle('🔨 Leilão de Orb').setColor(stateText?0x64748b:0x9333ea).setDescription(text.join('\n').slice(0,4000)).setFooter({text:`Leilão ${leilao.id} | Próximo lance: ${(leilao.valorAtual+100).toLocaleString('pt-BR')} PC`}).setTimestamp(new Date(leilao.encerraEm));
    }
    const card = leilao.carta || {};
    const stats = card.stats || {};
    const pos = String(card.position || '').toUpperCase();
    const lines = [
        `**Jogador:** ${card.player_name || 'Carta'}`,
        `**Posição:** ${pos} | **Overall:** ⭐ ${card.overall_rating || 0}`,
        `**Raridade:** 💎 ${card.rarity || 'Bagre'}`,
        '',
        '📊 **Atributos:**',
        `DEF ${stats.defesa ?? card.defesa ?? 0} · DRI ${stats.drible ?? card.drible ?? 0} · PAS ${stats.passe ?? card.passe ?? 0} · FIN ${stats.finalizacao ?? card.finalizacao ?? 0}`,
        `POS ${stats.posicionamento ?? card.posicionamento ?? 0} · SAI ${stats.saidaDeBola ?? card.saidaDeBola ?? 0}`,
        ''
    ];
    const orbInfo = ORB_SYSTEM.orbUsageSummary ? ORB_SYSTEM.orbUsageSummary(card) : '';
    if (orbInfo) lines.push('🧪 **Orbs na carta:**', orbInfo, '');
    lines.push(require('../utils/cardBadges').cardUsageDetails(card),'');
    if (ORB_SYSTEM.powerLine(card)) lines.push(ORB_SYSTEM.powerLine(card), '');
    if (card.habilidade_nome) lines.push(`⚡ **Habilidade:** ${card.habilidade_nome}${card.habilidade_descricao ? ` — ${card.habilidade_descricao}` : ''}`, '');
    if (card.colecao_nome) lines.push(`🎁 **Coleção:** ${card.colecao_nome}`, '');
    lines.push(
        `💰 **Lance atual:** ${leilao.valorAtual.toLocaleString('pt-BR')} PC`,
        `👤 **Vendedor:** <@${leilao.vendedorId}>`,
        `🏆 **Maior lance:** ${leilao.lanceAtual ? `<@${leilao.lanceAtual.userId}> (${leilao.lanceAtual.valor.toLocaleString('pt-BR')} PC)` : 'Nenhum lance ainda'}`,
        `⏱️ **Duração:** ${formatarDuracao(Math.max(0, Math.ceil((leilao.encerraEm - (Date.now() - 0)) / 60000)))}`,
        `⏰ **Encerra:** <t:${Math.floor(leilao.encerraEm / 1000)}:R>`,
        `🏛️ **Taxa do mercado:** ${Math.round(LEILAO_TAXA * 100)}% sobre o valor final da venda`,
        `🛡️ **Anti-snipe:** lance nos últimos 2 min estende o leilão para 2 min a partir do lance`
    );
    if (stateText) lines.push('', stateText);
    const embed = new EmbedBuilder()
        .setTitle('🔨 Leilão de Carta')
        .setDescription(lines.join('\n').slice(0, 4000))
        .setColor(stateText ? 0x64748B : 0xFFD700)
        .setFooter({ text: `Carta #${leilao.cardId} | Leilão ${leilao.id} | Próximo lance: ${leilao.valorAtual + 100} PC` })
        .setTimestamp(new Date(leilao.encerraEm));
    if (leilao.imageUrl) embed.setImage(leilao.imageUrl);
    return embed;
}

function montarBotoes(leilao, active = true) {
    if (!active) return [];
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`leilao_lance_${leilao.id}`).setLabel('Fazer Lance').setStyle(ButtonStyle.Primary).setEmoji('💰'),
        new ButtonBuilder().setCustomId(`leilao_cancelar_${leilao.id}`).setLabel('Cancelar Leilão').setStyle(ButtonStyle.Danger).setEmoji('❌')
    )];
}

async function atualizarMensagem(leilao, stateText = null, active = true) {
    if (!leilao?.client || !leilao.channelId || !leilao.messageId) return false;
    try {
        const channel = await leilao.client.channels.fetch(leilao.channelId);
        if (!channel?.isTextBased()) return false;
        const message = await channel.messages.fetch(leilao.messageId);
        await message.edit({ embeds: [montarEmbed(leilao, stateText)], components: montarBotoes(leilao, active) });
        return true;
    } catch (error) {
        console.warn(`[leilao] Não foi possível atualizar a mensagem ${leilao.id}:`, error.message);
        return false;
    }
}

function clearAuctionTimer(auctionId) {
    const timer = timers.get(String(auctionId));
    if (timer) clearTimeout(timer);
    timers.delete(String(auctionId));
}

function scheduleAuctionClose(auction) {
    clearAuctionTimer(auction.id);
    const delay = Math.max(0, auction.encerraEm - Date.now());
    const run = () => {
        encerrarLeilao(auction.id).catch(error => {
            console.error(`[leilao] Falha ao encerrar ${auction.id}, nova tentativa em 60s:`, error.message);
            const retry = setTimeout(run, LEILAO_RETRY_MS);
            if (retry.unref) retry.unref();
            timers.set(String(auction.id), retry);
        });
    };
    const timer = setTimeout(run, Math.min(delay, 2147480000));
    if (timer.unref) timer.unref();
    timers.set(String(auction.id), timer);
}

// Dispara somente uma notificação por usuário e anúncio, mesmo com filtros repetidos.
// O registro é criado primeiro para evitar dois workers enviando o mesmo alerta.
async function notificarAlertasLeilao(auction) {
    if (!auction?.client || !auction?.messageId || !auction?.channelId || !auction?.guildId || auction.status !== 'active') return 0;
    if (!Number.isFinite(auction.encerraEm) || auction.encerraEm <= Date.now()) return 0;
    const position = String(auction.carta?.position || '').toUpperCase();
    const overall = Number(auction.carta?.overall_rating);
    if (!LEILAO_ALERTA_POSICOES.includes(position) || !Number.isFinite(overall)) return 0;

    const subscribers = await query(`
        SELECT DISTINCT discord_id FROM card_auction_alerts
        WHERE guild_id = ? AND position = ? AND min_overall <= ? AND discord_id <> ?
    `, [String(auction.guildId), position, overall, String(auction.vendedorId)]);
    let sentCount = 0;
    const url = `https://discord.com/channels/${auction.guildId}/${auction.channelId}/${auction.messageId}`;
    const name = String(auction.carta?.player_name || `Carta #${auction.cardId}`).replace(/[\r\n]/g, ' ').slice(0, 90);
    const content = `🔨 **Leilão encontrado!** ${name} · **${position}** · **${overall} OVR** · **${Number(auction.valorAtual).toLocaleString('pt-BR')} PC**\n${url}`;
    for (const subscriber of subscribers) {
        const userId = String(subscriber.discord_id);
        const created = await query(`
            INSERT INTO card_auction_alert_notifications (auction_id, discord_id)
            VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING auction_id
        `, [auction.id, userId]);
        if (!Number(created?.affectedRows || 0)) continue;
        let sent = false;
        try {
            const user = await auction.client.users.fetch(userId);
            await user.send({ content });
            sent = true;
        } catch (error) {
            console.warn(`[leilao] DM do alerta para ${userId} indisponível:`, error.message);
        }
        if (!sent) {
            try {
                const channel = await auction.client.channels.fetch(auction.channelId);
                if (channel?.isTextBased?.() && typeof channel.send === 'function') {
                    await channel.send({
                        content: `🔔 <@${userId}> ${content}`,
                        allowedMentions: { users: [userId], parse: [] }
                    });
                    sent = true;
                }
            } catch (error) {
                console.warn(`[leilao] Falha ao marcar ${userId} no canal:`, error.message);
            }
        }
        if (sent) sentCount++;
        else {
            // Libera nova tentativa se nem DM nem menção puderam ser enviados.
            await query(`DELETE FROM card_auction_alert_notifications WHERE auction_id = ? AND discord_id = ?`, [auction.id, userId]);
        }
    }
    return sentCount;
}

async function configurarAlerta(interaction, posicao, over, remover = false) {
    if (!interaction.guildId) return interaction.editReply('❌ Configure alertas dentro de um servidor.');
    if (!LEILAO_ALERTA_POSICOES.includes(posicao) || !Number.isInteger(over) || over < 1 || over > 100) {
        return interaction.editReply('❌ Informe **posição** (GK, VL ou PV) e **over mínimo** (1 a 100).');
    }
    await ensureAuctionSchema();
    if (remover) {
        const removed = await query(`
            DELETE FROM card_auction_alerts
            WHERE guild_id = ? AND discord_id = ? AND position = ? AND min_overall = ?
            RETURNING id
        `, [interaction.guildId, interaction.user.id, posicao, over]);
        return interaction.editReply(Number(removed?.affectedRows || 0)
            ? `🗑️ Alerta removido: **${posicao} ${over}+ OVR**.`
            : `🔎 Você não tinha o alerta **${posicao} ${over}+ OVR**.`);
    }
    const existing = await query(`
        SELECT id FROM card_auction_alerts WHERE guild_id = ? AND discord_id = ?
    `, [interaction.guildId, interaction.user.id]);
    const already = await query(`
        SELECT id FROM card_auction_alerts
        WHERE guild_id = ? AND discord_id = ? AND position = ? AND min_overall = ?
    `, [interaction.guildId, interaction.user.id, posicao, over]);
    if (!already.length && existing.length >= 15) {
        return interaction.editReply('❌ Limite de **15 alertas** por servidor. Use `/leilao remover-alerta` para excluir um antes de criar outro.');
    }
    const inserted = await query(`
        INSERT INTO card_auction_alerts (guild_id, discord_id, position, min_overall)
        VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id
    `, [interaction.guildId, interaction.user.id, posicao, over]);
    // Mostra leilões que já estão disponíveis sem enviar dezenas de DMs antigas.
    const current = await query(`
        SELECT auction_id, channel_id, message_id, card_snapshot
        FROM card_auctions
        WHERE status = 'active' AND ends_at > NOW() AND guild_id = ?
          AND UPPER(card_snapshot->>'position') = ?
          AND (CASE WHEN (card_snapshot->>'overall_rating') ~ '^[0-9]+$'
                    THEN (card_snapshot->>'overall_rating')::integer ELSE 0 END) >= ?
          AND channel_id IS NOT NULL AND message_id IS NOT NULL
        ORDER BY created_at DESC LIMIT 3
    `, [interaction.guildId, posicao, over]);
    const links = current.map(row => `• [Carta em leilão](https://discord.com/channels/${interaction.guildId}/${row.channel_id}/${row.message_id})`).join('\n');
    return interaction.editReply(`${Number(inserted?.affectedRows || 0) ? '🔔 Alerta ativado!' : '✅ Esse alerta já estava ativo.'} **${posicao} ${over}+ OVR**. Vou avisar por **DM** ou, se estiver fechada, te **marcar no canal** quando surgir um leilão.\n${links ? `\n📌 Já disponíveis:\n${links}` : 'Ainda não há leilões ativos que correspondam ao filtro.'}`);
}

async function listarAlertas(interaction) {
    if (!interaction.guildId) return interaction.editReply('❌ Use este comando dentro do servidor.');
    await ensureAuctionSchema();
    const rows = await query(`
        SELECT position, min_overall FROM card_auction_alerts
        WHERE guild_id = ? AND discord_id = ?
        ORDER BY position, min_overall
    `, [interaction.guildId, interaction.user.id]);
    return interaction.editReply(rows.length
        ? `🔔 **Seus alertas de leilão:**\n${rows.map(row => `• ${row.position} ${row.min_overall}+ OVR`).join('\n')}\n\nPara excluir, use \`/leilao remover-alerta\` e selecione a posição e o OVR.`
        : '🔔 Você ainda não tem alertas. Use `/leilao alerta posicao:GK over:85` para criar um.');
}

async function inicializarLeiloes(client) {
    await ensureAuctionSchema();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    leiloes.clear();
    const rows = await query(`SELECT * FROM card_auctions WHERE status = 'active' ORDER BY ends_at ASC`);
    for (const row of rows) {
        const auction = mapRowToAuction(row, client);
        leiloes.set(auction.id, auction);
        if (!auction.messageId || !auction.channelId) {
            console.warn(`[leilao] Leilão ${auction.id} ativo sem mensagem; será encerrado sem lance se não tiver sido finalizado.`);
        }
        scheduleAuctionClose(auction);
    }
    // Recupera alertas pendentes para leilões ainda abertos, sem duplicar envios.
    for (const auction of leiloes.values()) {
        if (auction.messageId && auction.channelId && auction.encerraEm > Date.now()) {
            try { await notificarAlertasLeilao(auction); }
            catch (error) { console.warn('[leilao] Falha ao recuperar alertas:', error.message); }
        }
    }
    console.log(`🔨 ${rows.length} leilão(ões) ativo(s) restaurado(s) do PostgreSQL.`);
    return rows.length;
}

async function salvarMensagem(auctionId, channelId, messageId, imageUrl = null) {
    await query(`
        UPDATE card_auctions SET channel_id = ?, message_id = ?, image_url = ?, updated_at = NOW()
        WHERE auction_id = ? AND status = 'active'
    `, [channelId, messageId, imageUrl, String(auctionId)]);
    const auction = leiloes.get(String(auctionId));
    if (auction) {
        auction.channelId = channelId;
        auction.messageId = messageId;
        auction.imageUrl = imageUrl;
    }
}

async function notificarLanceCoberto(auction, notice) {
    if (!auction?.client || !notice?.previousBidderId) return false;
    const nomeCarta = auction.isOrb ? ORB_SYSTEM.ORBS[auction.orbCode]?.name || 'Orb' : (auction.carta?.player_name || `carta #${auction.cardId}`);
    const link = auction.guildId && auction.channelId && auction.messageId
        ? `\n🔗 https://discord.com/channels/${auction.guildId}/${auction.channelId}/${auction.messageId}`
        : '';
    const texto =
        `seu lance de **${notice.previousBid.toLocaleString('pt-BR')} PC** ` +
        `em **${nomeCarta}**${auction.isOrb ? '' : ` (#${auction.cardId})`} foi coberto por um novo lance de ` +
        `**${notice.newBid.toLocaleString('pt-BR')} PC**.\n` +
        `💜 Os **${notice.previousBid.toLocaleString('pt-BR')} PC** reservados foram devolvidos ao seu saldo.`;
    try {
        const user = await auction.client.users.fetch(String(notice.previousBidderId));
        await user.send({ content: `🔔 ${texto}${link}` });
        return true;
    } catch (error) {
        console.warn('[leilao] DM de lance coberto falhou, avisando no canal:', error.message);
    }
    if (!auction.channelId) return false;
    try {
        const channel = await auction.client.channels.fetch(auction.channelId);
        if (!channel?.isTextBased?.() || typeof channel.send !== 'function') return false;
        await channel.send({
            content: `🔔 <@${notice.previousBidderId}>, ${texto}`,
            allowedMentions: { users: [String(notice.previousBidderId)] }
        });
        return true;
    } catch (error) {
        console.warn('[leilao] Não foi possível avisar o lance coberto:', error.message);
        return false;
    }
}

async function registrarLance(auctionId, bidderId, bidderTag, bidAmount, client = null) {
    await ensureAuctionSchema();
    const conn = await pool.getConnection();
    let updatedAuction = null;
    let outbidNotice = null;
    let newEndsAt = null;
    try {
        await conn.beginTransaction();
        const [auctionRows] = await conn.query(`SELECT * FROM card_auctions WHERE auction_id = ? FOR UPDATE`, [String(auctionId)]);
        const row = auctionRows?.[0];
        if (!row || row.status !== 'active') throw new Error('Este leilão não está mais ativo.');
        if (new Date(row.ends_at).getTime() <= Date.now()) throw new Error('Este leilão já encerrou.');
        if (String(row.seller_discord_id) === String(bidderId)) throw new Error('Você não pode dar lance no seu próprio leilão.');
        const currentBid = Number(row.current_bid) || Number(row.starting_bid) || 0;
        if (!Number.isInteger(Number(bidAmount)) || Number(bidAmount) < currentBid + 100) {
            throw new Error(`O lance mínimo agora é ${(currentBid + 100).toLocaleString('pt-BR')} PC.`);
        }

        const endsMs = new Date(row.ends_at).getTime();
        if (endsMs - Date.now() <= LEILAO_ANTI_SNIPE_MS) newEndsAt = new Date(Date.now() + LEILAO_ANTI_SNIPE_MS);

        const previousBidderId = row.highest_bidder_id ? String(row.highest_bidder_id) : null;
        const lockIds = [...new Set([String(bidderId), ...(previousBidderId ? [previousBidderId] : [])])].sort();
        const players = new Map();
        for (const id of lockIds) {
            const [playerRows] = await conn.query(`SELECT discord_id, purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE`, [id]);
            if (!playerRows?.[0]) throw new Error(`Jogador ${id === String(bidderId) ? 'que está dando o lance' : 'do lance anterior'} não encontrado.`);
            players.set(id, playerRows[0]);
        }
        const newBidder = players.get(String(bidderId));
        const oldBidder = previousBidderId ? players.get(previousBidderId) : null;
        const newBalanceBefore = Number(newBidder.purple_coins) || 0;
        const sameBidder = previousBidderId === String(bidderId);
        const amountToHold = sameBidder ? Number(bidAmount) - currentBid : Number(bidAmount);
        if (newBalanceBefore < amountToHold) throw new Error(`Saldo insuficiente. Você tem ${newBalanceBefore.toLocaleString('pt-BR')} PC disponíveis; precisa de ${amountToHold.toLocaleString('pt-BR')} PC adicionais.`);

        const newBalanceAfter = newBalanceBefore - amountToHold;
        await conn.query(`UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?`, [newBalanceAfter, bidderId]);
        await conn.query(`
            INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
            VALUES (?, ?, 'LOSS', 'leilao_escrow', ?, ?, ?, ?, ?) RETURNING id
        `, [bidderId, bidderTag, `Reserva de lance no leilão ${auctionId}`, -amountToHold, newBalanceBefore, newBalanceAfter, JSON.stringify({ auctionId, cardId: Number(row.card_id), bid: Number(bidAmount), action: 'hold' })]);

        if (previousBidderId && !sameBidder) {
            const oldBalanceBefore = Number(oldBidder.purple_coins) || 0;
            const oldBalanceAfter = oldBalanceBefore + currentBid;
            await conn.query(`UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?`, [oldBalanceAfter, previousBidderId]);
            await conn.query(`
                INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
                VALUES (?, ?, 'GAIN', 'leilao_escrow_refund', ?, ?, ?, ?, ?) RETURNING id
            `, [previousBidderId, oldBidder.username || oldBidder.name || row.highest_bidder_tag, `Lance superado no leilão ${auctionId}`, currentBid, oldBalanceBefore, oldBalanceAfter, JSON.stringify({ auctionId, cardId: Number(row.card_id), action: 'refund_outbid' })]);
            outbidNotice = {
                previousBidderId,
                previousBid: currentBid,
                newBid: Number(bidAmount)
            };
        }

        await conn.query(`
            UPDATE card_auctions
            SET current_bid = ?, highest_bidder_id = ?, highest_bidder_tag = ?, ends_at = COALESCE(?::timestamptz, ends_at), updated_at = NOW()
            WHERE auction_id = ?
        `, [Number(bidAmount), bidderId, bidderTag, newEndsAt ? newEndsAt.toISOString() : null, String(auctionId)]);
        await conn.commit();

        updatedAuction = leiloes.get(String(auctionId));
        if (updatedAuction) {
            updatedAuction.valorAtual = Number(bidAmount);
            updatedAuction.lanceAtual = { userId: String(bidderId), userTag: bidderTag, valor: Number(bidAmount) };
            updatedAuction.compradorId = String(bidderId);
            updatedAuction.compradorTag = bidderTag;
        } else {
            const [freshRows] = await pool.query(`SELECT * FROM card_auctions WHERE auction_id = ?`, [String(auctionId)]);
            if (freshRows?.[0]) {
                updatedAuction = mapRowToAuction(freshRows[0], null);
                leiloes.set(updatedAuction.id, updatedAuction);
            }
        }
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }

    if (updatedAuction && newEndsAt) {
        updatedAuction.encerraEm = newEndsAt.getTime();
        scheduleAuctionClose(updatedAuction);
    }
    if (updatedAuction) {
        if (client) updatedAuction.client = client;
        await atualizarMensagem(updatedAuction);
        if (outbidNotice) await notificarLanceCoberto(updatedAuction, outbidNotice);
    }
    return { success: true, auction: updatedAuction, message: `✅ Lance de **${Number(bidAmount).toLocaleString('pt-BR')} PC** registrado. Esse valor fica reservado até você ser superado ou o leilão terminar.${newEndsAt ? ' O leilão foi estendido por causa do lance no final.' : ''}` };
}

async function finalizarPersistido(auctionId, client) {
    await ensureAuctionSchema();
    const conn = await pool.getConnection();
    let outcome = null;
    try {
        await conn.beginTransaction();
        const [auctionRows] = await conn.query(`SELECT * FROM card_auctions WHERE auction_id = ? FOR UPDATE`, [String(auctionId)]);
        const row = auctionRows?.[0];
        if (!row || row.status !== 'active') {
            await conn.commit();
            return null;
        }
        const endMs = new Date(row.ends_at).getTime();
        if (endMs > Date.now()) {
            await conn.commit();
            const existing = leiloes.get(String(auctionId));
            if (existing) scheduleAuctionClose(existing);
            return null;
        }

        const sellerId = String(row.seller_discord_id);
        // Se o leilão venceu durante a partida do vendedor, adia a transferência:
        // as cartas do elenco não podem mudar de dono no meio da simulação.
        if (row.item_type !== 'orb' && await require('../utils/liveMatchGuard').activeMode(sellerId)) {
            const newEndsAt = new Date(Date.now() + 120000);
            await conn.query('UPDATE card_auctions SET ends_at = ?, updated_at = NOW() WHERE auction_id = ?', [newEndsAt, String(auctionId)]);
            await conn.commit();
            const cached = leiloes.get(String(auctionId));
            if (cached) {cached.encerraEm = newEndsAt.getTime();scheduleAuctionClose(cached);}
            return { postponed: true, auctionId };
        }
        const winnerId = row.highest_bidder_id ? String(row.highest_bidder_id) : null;
        const bid = Number(row.current_bid) || Number(row.starting_bid) || 0;
        const participantIds = [...new Set([sellerId, ...(winnerId ? [winnerId] : [])])].sort();
        const participantRows = new Map();
        for (const participantId of participantIds) {
            const [lockedRows] = await conn.query(
                `SELECT discord_id, purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE`,
                [participantId]
            );
            participantRows.set(participantId, lockedRows?.[0] || null);
        }
        const seller = participantRows.get(sellerId) || null;

        if (!winnerId) {
            if (row.item_type==='orb' && ORB_SYSTEM.ORBS[row.orb_code]) await ORB_SYSTEM.grantOrb(conn,sellerId,row.orb_code);
            await conn.query(`UPDATE card_auctions SET status = 'closed', updated_at = NOW() WHERE auction_id = ?`, [String(auctionId)]);
            outcome = { type: 'no_bids', row };
        } else {
            const winner = participantRows.get(winnerId) || null;
            const isOrb=row.item_type==='orb';
            let card=null, teamRows=[];
            if (!isOrb) {
                const [cardRows] = await conn.query(`SELECT id, discord_id FROM user_cards WHERE id = ? FOR UPDATE`, [Number(row.card_id)]);
                card = cardRows?.[0] || null;
                const [teamResults] = await conn.query(`SELECT id FROM teams WHERE gk_card_id = ? OR vl_card_id = ? OR pv_card_id = ? LIMIT 1`, [Number(row.card_id),Number(row.card_id),Number(row.card_id)]);
                teamRows=teamResults || [];
            }
            if (!seller || !winner || (isOrb ? !ORB_SYSTEM.ORBS[row.orb_code] : (!card || String(card.discord_id) !== sellerId || teamRows?.length))) {
                if (winner) {
                    const before = Number(winner.purple_coins) || 0;
                    const after = before + bid;
                    await conn.query(`UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?`, [after, winnerId]);
                    await conn.query(`INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata) VALUES (?, ?, 'GAIN', 'leilao_escrow_refund', ?, ?, ?, ?, ?) RETURNING id`, [winnerId, winner.username || winner.name || row.highest_bidder_tag, `Reembolso do leilão ${auctionId}`, bid, before, after, JSON.stringify({ auctionId, cardId: Number(row.card_id), action: 'refund_cancelled' })]);
                }
                if(isOrb && ORB_SYSTEM.ORBS[row.orb_code]) await ORB_SYSTEM.grantOrb(conn,sellerId,row.orb_code);
                await conn.query(`UPDATE card_auctions SET status = 'cancelled', updated_at = NOW() WHERE auction_id = ?`, [String(auctionId)]);
                outcome = { type: 'cancelled_refunded', row, winnerId, bid };
            } else {
                // Libera a carta para transferência dentro desta transação; em caso de erro, o rollback restaura o leilão ativo.
                await conn.query(`UPDATE card_auctions SET status = 'closed', updated_at = NOW() WHERE auction_id = ? AND status = 'active'`, [String(auctionId)]);
                if(isOrb) await ORB_SYSTEM.grantOrb(conn,winnerId,row.orb_code);
                else {
                    const transfer = await conn.query(`UPDATE user_cards SET discord_id = ?, updated_at = NOW() WHERE id = ? AND discord_id = ?`, [winnerId, Number(row.card_id), sellerId]);
                    if (!transfer[0]?.affectedRows) throw new Error('Não foi possível transferir a carta para o vencedor.');
                }
                const fee = Math.floor(bid * LEILAO_TAXA);
                const net = bid - fee;
                const sellerBefore = Number(seller.purple_coins) || 0;
                const sellerAfter = sellerBefore + net;
                await conn.query(`UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?`, [sellerAfter, sellerId]);
                await conn.query(`
                    INSERT INTO player_transactions (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
                    VALUES (?, ?, 'GAIN', 'leilao_venda', ?, ?, ?, ?, ?) RETURNING id
                `, [sellerId, seller.username || seller.name || row.seller_tag, `${isOrb?`Venda da ${ORB_SYSTEM.ORBS[row.orb_code].name}`:`Venda da carta #${row.card_id}`} no leilão ${auctionId}`, net, sellerBefore, sellerAfter, JSON.stringify({ auctionId, cardId: Number(row.card_id), winnerId, bid, fee, net, action: 'seller_paid' })]);
                await conn.query(`UPDATE card_auctions SET status = 'closed', updated_at = NOW() WHERE auction_id = ?`, [String(auctionId)]);
                outcome = { type: 'sold', row, winnerId, bid, sellerId, fee, net };
            }
        }
        await conn.commit();
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        console.error(`[leilao] Falha ao encerrar ${auctionId}:`, error.message);
        throw error;
    } finally {
        conn.release();
    }

    let auction = leiloes.get(String(auctionId));
    if (!auction && outcome?.row) auction = mapRowToAuction(outcome.row, client || null);
    if (auction) {
        auction.client = client || auction.client;
        leiloes.delete(String(auctionId));
        clearAuctionTimer(auctionId);
        if (outcome?.type === 'no_bids') await atualizarMensagem(auction, `❌ Encerrado sem lances. ${auction.isOrb?'A Orb voltou ao inventário de':'A carta permanece com'} <@${auction.vendedorId}>.`, false);
        else if (outcome?.type === 'sold') {
            if(!auction.isOrb){
                try { require('../utils/cardEvents').notifyCardsChanged(outcome.sellerId, outcome.winnerId); } catch (_) {}
                try { await require('../utils/primeEspecial').acompanharTransferencia(auction.cardId, outcome.winnerId); } catch (error) { console.warn('[leilao] Não foi possível atualizar vínculo de carta Prime:', error.message); }
            }
            await atualizarMensagem(auction, `✅ **Leilão concluído!**\nVencedor: <@${outcome.winnerId}>\nLance vencedor: **${outcome.bid.toLocaleString('pt-BR')} PC** · taxa do mercado: **${outcome.fee.toLocaleString('pt-BR')} PC** · pago ao vendedor: **${outcome.net.toLocaleString('pt-BR')} PC**.`, false);
        } else if (outcome?.type === 'cancelled_refunded') {
            await atualizarMensagem(auction, `⚠️ Leilão cancelado por inconsistência na posse da carta. O lance reservado foi devolvido a <@${outcome.winnerId}>.`, false);
        }
    }
    return outcome;
}

async function encerrarLeilao(auctionId) {
    return finalizarPersistido(auctionId, leiloes.get(String(auctionId))?.client || null);
}

async function cancelarLeilao(leilaoId, userId) {
    await ensureAuctionSchema();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(`SELECT * FROM card_auctions WHERE auction_id = ? FOR UPDATE`, [String(leilaoId)]);
        const row = rows?.[0];
        if (!row || row.status !== 'active') throw new Error('Leilão não encontrado ou já encerrado.');
        if (String(row.seller_discord_id) !== String(userId)) throw new Error('Apenas o vendedor pode cancelar o leilão.');
        if (row.highest_bidder_id) throw new Error('Não é possível cancelar um leilão com lances.');
        if(row.item_type==='orb' && ORB_SYSTEM.ORBS[row.orb_code]) await ORB_SYSTEM.grantOrb(conn,userId,row.orb_code);
        await conn.query(`UPDATE card_auctions SET status = 'cancelled', updated_at = NOW() WHERE auction_id = ?`, [String(leilaoId)]);
        await conn.commit();
        const auction = leiloes.get(String(leilaoId));
        leiloes.delete(String(leilaoId));
        clearAuctionTimer(leilaoId);
        return { success: true, message: 'Leilão cancelado com sucesso.', auction };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        return { success: false, message: error.message };
    } finally {
        conn.release();
    }
}

function getLeilaoAtivo(leilaoId) {
    return leiloes.get(String(leilaoId)) || null;
}

function cartaEmLeilao(cardId) {
    return Array.from(leiloes.values()).some(item => Number(item.cardId) === Number(cardId) && item.status === 'active');
}


async function anunciarOrb(interaction){
 const code=interaction.options.getString('tipo'); const orb=ORB_SYSTEM.ORBS[code];
 const bid=interaction.options.getInteger('valorinicial');
 const minutes=interaction.options.getInteger('duracao')||LEILAO_DURACAO_PADRAO_MINUTOS;
 if(!interaction.guildId)return interaction.editReply('❌ Leilões devem ser criados no servidor.');
 if(!orb||bid<orb.auctionMin)return interaction.editReply(`❌ Lance inicial mínimo: ${orb?.auctionMin?.toLocaleString('pt-BR')||'?'} PC.`);
 if(minutes<30||minutes>300)return interaction.editReply('❌ Duração permitida: 30 a 300 minutos.');
 const auctionId=String(interaction.id);
 let channel=interaction.channel;
 try{
  await ensureAuctionSchema();
  const configured=await getConfig(interaction.guildId,'canal_leilao');
  if(configured){const ch=await interaction.client.channels.fetch(configured).catch(()=>null);if(ch?.isTextBased())channel=ch;}
  const conn=await pool.getConnection();
  try{
   await conn.beginTransaction();
   // Retiramos uma unidade AGORA, evitando gastar/vender a mesma Orb simultaneamente.
   await ORB_SYSTEM.spendOrb(conn,interaction.user.id,code);
   const endAt=new Date(Date.now()+minutes*60000);
   await conn.query(`INSERT INTO card_auctions(auction_id,card_id,item_type,orb_code,seller_discord_id,seller_tag,starting_bid,current_bid,ends_at,status,guild_id,channel_id,card_snapshot) VALUES(?,NULL,'orb',?,?,?,?,?,?,'active',?,?,?::jsonb) RETURNING auction_id`,[auctionId,code,interaction.user.id,interaction.user.tag,bid,bid,endAt.toISOString(),interaction.guildId,channel.id,JSON.stringify({orb_code:code})]);
   await conn.commit();
  }catch(e){await conn.rollback().catch(()=>{});throw e;}finally{conn.release();}
  const [saved]=await query('SELECT * FROM card_auctions WHERE auction_id=?',[auctionId]);
  const auction=mapRowToAuction(saved,interaction.client);leiloes.set(auctionId,auction);
  const payload={embeds:[montarEmbed(auction)],components:montarBotoes(auction)};
  const msg=channel.id===interaction.channelId?(await interaction.editReply(payload),await interaction.fetchReply()):await channel.send(payload);
  if(channel.id!==interaction.channelId)await interaction.editReply(`✅ Orb colocada em leilão em ${channel}. Uma unidade foi reservada.`);
  await salvarMensagem(auctionId,channel.id,msg.id,null);
  auction.messageId=msg.id;
  scheduleAuctionClose(auction);
 }catch(e){
  console.error('[leilao orb]',e);
  // Se o anúncio falhou depois de reservar o item, encerra e devolve em transação.
  try { await cancelarLeilao(auctionId,interaction.user.id); } catch(err) { console.error('[leilao orb rollback]',err); }
  try{await interaction.editReply(`❌ Não foi possível anunciar: ${e.message}`);}catch(_){}
 }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leilao')
        .setDescription('Anuncie cartas e configure alertas de leilão.')
        .addSubcommand(sub => sub
            .setName('anunciar')
            .setDescription('Colocar uma carta sua em leilão.')
            .addIntegerOption(option => option.setName('carta')
                .setDescription('ID da carta a leiloar').setRequired(true))
            .addIntegerOption(option => option.setName('valorinicial')
                .setDescription('Lance inicial (mínimo 500 Purple Coins)')
                .setMinValue(500).setRequired(true))
            .addIntegerOption(option => option.setName('duracao')
                .setDescription('Duração em minutos (30 a 300). Padrão: 60')
                .setMinValue(LEILAO_DURACAO_MIN_MINUTOS)
                .setMaxValue(LEILAO_DURACAO_MAX_MINUTOS).setRequired(false)))
        .addSubcommand(sub => sub
            .setName('orb')
            .setDescription('Anunciar uma Orb (leilão separado das cartas).')
            .addStringOption(o => o.setName('tipo').setDescription('Orb a vender').setRequired(true).addChoices(...Object.values(ORB_SYSTEM.ORBS).map(x=>({name:x.name,value:x.code}))))
            .addIntegerOption(o => o.setName('valorinicial').setDescription('Lance inicial em PC (respeita o mínimo por Orb)').setRequired(true).setMinValue(500))
            .addIntegerOption(o => o.setName('duracao').setDescription('Duração 30 a 300 minutos').setMinValue(30).setMaxValue(300)))
        .addSubcommand(sub => sub
            .setName('alerta')
            .setDescription('Ser avisado por DM ou menção sobre cartas que aparecerem no leilão.')
            .addStringOption(option => option.setName('posicao')
                .setDescription('Posição desejada')
                .addChoices(...LEILAO_ALERTA_POSICOES.map(pos => ({ name: pos, value: pos })))
                .setRequired(true))
            .addIntegerOption(option => option.setName('over')
                .setDescription('OVR mínimo (ex.: 85 avisa para 85 ou mais)')
                .setMinValue(1).setMaxValue(100).setRequired(true)))
        .addSubcommand(sub => sub
            .setName('alertas')
            .setDescription('Ver todos os seus alertas cadastrados.'))
        .addSubcommand(sub => sub
            .setName('remover-alerta')
            .setDescription('Apagar um alerta de leilão cadastrado.')
            .addStringOption(option => option.setName('posicao')
                .setDescription('Posição do alerta a remover')
                .addChoices(...LEILAO_ALERTA_POSICOES.map(pos => ({ name: pos, value: pos })))
                .setRequired(true))
            .addIntegerOption(option => option.setName('over')
                .setDescription('OVR mínimo do alerta a remover')
                .setMinValue(1).setMaxValue(100).setRequired(true))),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();
        // Só /leilao anunciar é público. Todos os alertas e a listagem são privados.
        await interaction.deferReply({ ephemeral: !['anunciar','orb'].includes(subcommand) });
        if (subcommand === 'alerta' || subcommand === 'remover-alerta') {
            try {
                return await configurarAlerta(
                    interaction,
                    interaction.options.getString('posicao'),
                    interaction.options.getInteger('over'),
                    subcommand === 'remover-alerta'
                );
            } catch (error) {
                console.error('[leilao] Erro ao configurar alerta:', error);
                return interaction.editReply('❌ Não consegui configurar o alerta. Tente novamente.');
            }
        }
        if (subcommand === 'alertas') {
            try { return await listarAlertas(interaction); }
            catch (error) {
                console.error('[leilao] Erro ao listar alertas:', error);
                return interaction.editReply('❌ Não consegui listar os alertas agora.');
            }
        }
        if (subcommand === 'orb') return anunciarOrb(interaction);
        if (subcommand !== 'anunciar') return interaction.editReply('❌ Subcomando não reconhecido.');

        const cardIdOption = interaction.options.getInteger('carta');
        const bidOption = interaction.options.getInteger('valorinicial');
        if (cardIdOption === null || bidOption === null) {
            return interaction.editReply('❌ Informe a carta e o lance inicial em `/leilao anunciar`.');
        }
        let auctionId = String(interaction.id);
        try {
            await ensureAuctionSchema();
            const cardId = interaction.options.getInteger('carta');
            const startingBid = interaction.options.getInteger('valorinicial');
            const duration = interaction.options.getInteger('duracao') || LEILAO_DURACAO_PADRAO_MINUTOS;
            if (startingBid < 500) return interaction.editReply('❌ O valor inicial mínimo é 500 PC.');
            if (duration < LEILAO_DURACAO_MIN_MINUTOS || duration > LEILAO_DURACAO_MAX_MINUTOS) return interaction.editReply('❌ A duração deve ser de 30 a 300 minutos.');

            const card = await getCardById(cardId, interaction.user.id);
            if (!card) return interaction.editReply('❌ Carta não encontrada ou não pertence a você.');
            if (!card.negociavel) return interaction.editReply('❌ Esta carta não pode ser leiloada.');
            if (cartaEmLeilao(cardId)) return interaction.editReply('❌ Esta carta já está em um leilão ativo.');

            let targetChannel = interaction.channel;
            try {
                const channelId = await getConfig(interaction.guildId, 'canal_leilao');
                if (channelId) {
                    const configured = await interaction.client.channels.fetch(channelId).catch(() => null);
                    if (configured?.isTextBased()) targetChannel = configured;
                }
            } catch (error) { console.warn('[leilao] Não foi possível obter canal configurado:', error.message); }

            const endsAt = new Date(Date.now() + duration * 60 * 1000);
            let auctionCard = card;
            let snapshot = null;
            let auction = null;
            // Trava a carta e cria o anúncio na mesma transação. Isso serializa o anúncio
            // com rerolls, vendas e transferências concorrentes da mesma carta.
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();
                const [lockedCards] = await conn.query(
                    `SELECT id, discord_id, negociavel FROM user_cards WHERE id = ? FOR UPDATE`,
                    [cardId]
                );
                const lockedCard = lockedCards?.[0];
                if (!lockedCard || String(lockedCard.discord_id) !== String(interaction.user.id)) {
                    throw new Error('A carta não pertence mais a você. Atualize sua coleção.');
                }
                if (!lockedCard.negociavel) throw new Error('Esta carta não pode ser leiloada.');
                // Releitura após obter o lock: o snapshot reflete o último reroll/atributos confirmados.
                auctionCard = await getCardById(cardId, interaction.user.id) || card;
                snapshot = {
                    id: auctionCard.id, player_name: auctionCard.player_name, position: auctionCard.position, overall_rating: auctionCard.overall_rating,
                    rarity: auctionCard.rarity, avatar: auctionCard.avatar, stats: auctionCard.stats || {}, habilidade_nome: auctionCard.habilidade_nome,
                    habilidade_descricao: auctionCard.habilidade_descricao, colecao_nome: auctionCard.colecao_nome, purple_power: auctionCard.purple_power,
                    orb_chance_used: !!auctionCard.orb_chance_used, orb_corruption_used: !!auctionCard.orb_corruption_used, orb_exalted_used: !!auctionCard.orb_exalted_used, stats_rerolled: !!auctionCard.stats_rerolled, position_changed: auctionCard.position_changed
                };
                const [activeRows] = await conn.query(
                    `SELECT auction_id FROM card_auctions WHERE card_id = ? AND status = 'active' LIMIT 1`,
                    [cardId]
                );
                if (activeRows?.length) throw new Error('Esta carta já está em um leilão ativo.');
                const [teamRows] = await conn.query(
                    `SELECT id FROM teams WHERE gk_card_id = ? OR vl_card_id = ? OR pv_card_id = ? LIMIT 1`,
                    [cardId, cardId, cardId]
                );
                if (teamRows?.length) throw new Error('Retire a carta da escalação antes de leiloá-la.');
                await conn.query(`
                    INSERT INTO card_auctions (auction_id, card_id, seller_discord_id, seller_tag, starting_bid, current_bid, ends_at, status, guild_id, channel_id, card_snapshot)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?::jsonb)
                    RETURNING auction_id
                `, [auctionId, cardId, interaction.user.id, interaction.user.tag, startingBid, startingBid, endsAt.toISOString(), interaction.guildId, targetChannel.id, JSON.stringify(snapshot)]);
                auction = {
                    id: auctionId, cardId, carta: snapshot, vendedorId: interaction.user.id, vendedorTag: interaction.user.tag,
                    valorInicial: startingBid, valorAtual: startingBid, lanceAtual: null, compradorId: null, compradorTag: null,
                    encerraEm: endsAt.getTime(), channelId: targetChannel.id, guildId: interaction.guildId,
                    messageId: null, imageUrl: null, client: interaction.client, status: 'active'
                };
                await conn.commit();
            } catch (error) {
                try { await conn.rollback(); } catch (_) { }
                throw error;
            } finally {
                conn.release();
            }
            leiloes.set(auctionId, auction);

            const imageName = `leilao_${cardId}_${auctionId}.png`;
            const attachment = await createCardsAttachment(auctionCard, imageName).catch(() => null);
            const embed = montarEmbed(auction);
            if (attachment) embed.setImage(`attachment://${imageName}`);
            const components = montarBotoes(auction, true);
            let sentMessage;
            if (targetChannel.id === interaction.channelId) {
                await interaction.editReply({ embeds: [embed], components, files: attachment ? [attachment] : [] });
                sentMessage = await interaction.fetchReply();
            } else {
                sentMessage = await targetChannel.send({ embeds: [embed], components, files: attachment ? [attachment] : [] });
                await interaction.editReply(`✅ Leilão criado em ${targetChannel}!`);
            }
            const imageUrl = sentMessage?.attachments?.first()?.url || null;
            await salvarMensagem(auctionId, targetChannel.id, sentMessage.id, imageUrl);
            const updated = leiloes.get(auctionId);
            if (updated) updated.imageUrl = imageUrl;
            scheduleAuctionClose(updated);
            // Falha na entrega do alerta não deve cancelar um leilão já publicado.
            try { await notificarAlertasLeilao(updated); }
            catch (notifyError) { console.warn('[leilao] Falha nos alertas de novo leilão:', notifyError.message); }
            console.log(`🔨 Leilão persistido: ${auctionId} · carta #${cardId} · vendedor ${interaction.user.tag}`);
        } catch (error) {
            console.error('[leilao] Erro ao criar leilão:', error);
            try { await query(`UPDATE card_auctions SET status = 'cancelled', updated_at = NOW() WHERE auction_id = ? AND status = 'active'`, [auctionId]); } catch (_) { }
            leiloes.delete(auctionId);
            clearAuctionTimer(auctionId);
            try { await interaction.editReply(`❌ Não foi possível criar o leilão: ${error.message}`); } catch (_) { }
        }
    },

    // Restaura leilões e timers no clientReady.
    inicializarLeiloes,
    registrarLance,
    getLeilaoAtivo,
    cancelarLeilao,
    encerrarLeilao,
    cartaEmLeilao,
    ensureAuctionSchema,
    __test: { mapRowToAuction, formatarDuracao, notificarLanceCoberto, notificarAlertasLeilao, configurarAlerta, listarAlertas }
};
