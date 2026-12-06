const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { getPlayerByDiscordId, writePlayerTransaction } = require('../database/models/player');
const { getConnection } = require('../database/connection');
const habilidades = require('../utils/habilidades');
const { posicaoDaHabilidade, listarCartasEquipaveis, opcaoMenuCarta } = require('../utils/habilidadeInventario');

const PRECO = 800;
const BONUS_CHANCE = 0.15;
const BONUS_RANGE = [3, 6];

const EMOJIS = {
    'Muralha': '🧱',
    'GK Libero': '🦅',
    'GK Skill': '🕹️',
    'Maestro': '🎼',
    'Pitbull': '🐶',
    'Box to Box': '📦',
    'Matador': '🎯',
    'Falso 9': '🕵️',
    'Ponta': '🏃'
};

const normalizeStats = (value) => {
    if (!value) return {};
    if (typeof value === 'object') return value;
    try { return JSON.parse(value) || {}; } catch { return {}; }
};

const parseHabilidades = (player) => {
    if (!player || !player.habilidades) return [];
    if (Array.isArray(player.habilidades)) return player.habilidades;
    try {
        const parsed = JSON.parse(player.habilidades);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const resolveStatName = (stat) => ({ def: 'defesa', defesa: 'defesa' }[stat] || stat);

const descreverBuff = (nome) => {
    const pos = posicaoDaHabilidade(nome);
    const info = pos ? habilidades[pos][nome] : null;
    if (!info) return 'Buff ainda não definido.';

    const partes = Object.entries(info)
        .filter(([key]) => key !== 'efeito')
        .map(([key, range]) => {
            const [min, max] = range;
            const label = ({
                posicionamento: 'POS',
                saidaDeBola: 'SAI',
                defesa: 'DEF',
                def: 'DEF',
                drible: 'DRI',
                passe: 'PAS',
                finalizacao: 'FIN'
            }[resolveStatName(key)] || key.toUpperCase());
            return `${label} +${min}~${max}`;
        });

    return `${partes.join(' • ')} • ${Math.round(BONUS_CHANCE * 100)}% de bônus extra em outra stat (+${BONUS_RANGE[0]}~${BONUS_RANGE[1]})`;
};

const HABILIDADES_CHOICES = Object.entries(habilidades).flatMap(([pos, catalogo]) =>
    Object.entries(catalogo).map(([nome, info]) => ({
        name: `${EMOJIS[nome] || ''} ${nome} (${pos}) — ${info.efeito || ''}`.slice(0, 100),
        value: nome
    }))
);

const data = new SlashCommandBuilder()
    .setName('comprarhabilidade')
    .setDescription(`Compre uma habilidade especial por ${PRECO} Purple Coins.`)
    .addStringOption(option =>
        option.setName('habilidade')
            .setDescription('Nome da habilidade para comprar')
            .setRequired(false)
            .addChoices(...HABILIDADES_CHOICES)
    );

async function comprarHabilidadeAtomic(discordId, habilidade) {
    const connection = await getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.query(
            'SELECT discord_id, purple_coins, habilidades FROM players WHERE discord_id = ? FOR UPDATE',
            [discordId]
        );

        const player = rows[0];
        if (!player) {
            await connection.rollback();
            return { ok: false, erro: 'sem_registro' };
        }

        const saldoAtual = Number(player.purple_coins) || 0;
        if (saldoAtual < PRECO) {
            await connection.rollback();
            return { ok: false, erro: 'sem_saldo', saldo: saldoAtual };
        }

        const listaAtual = parseHabilidades(player);
        const listaNova = [...listaAtual, habilidade];

        const saldoAntes = Number(player.purple_coins) || 0;
        const saldoDepois = saldoAntes - PRECO;

        const [updateResult] = await connection.query(
            'UPDATE players SET purple_coins = purple_coins - ?, habilidades = ?, updated_at = NOW() WHERE discord_id = ? AND purple_coins >= ?',
            [PRECO, JSON.stringify(listaNova), discordId, PRECO]
        );

        if (!updateResult?.affectedRows) {
            await connection.rollback();
            return { ok: false, erro: 'sem_saldo', saldo: saldoAntes };
        }

        await writePlayerTransaction({
            discordId,
            discordUsername: player.username || player.name || null,
            transactionType: 'SPEND',
            itemType: 'habilidade',
            itemName: habilidade,
            amount: -PRECO,
            balanceBefore: saldoAntes,
            balanceAfter: saldoDepois,
            metadata: {
                source: 'comprarhabilidade',
                posicao: posicaoDaHabilidade(habilidade),
                descricao: descreverBuff(habilidade)
            }
        }, connection);

        await connection.commit();
        const playerAtualizado = await getPlayerByDiscordId(discordId);
        return { ok: true, saldo: Number(playerAtualizado?.purple_coins || 0), posicao: posicaoDaHabilidade(habilidade) };
    } catch (error) {
        try { await connection.rollback(); } catch (rollbackErr) { /* noop */ }
        throw error;
    } finally {
        connection.release();
    }
}

async function execute(interaction) {
    await interaction.deferReply({ ephemeral: true });

    const discordId = interaction.user.id;
    const habilidade = interaction.options.getString('habilidade');

    if (!habilidade) {
        const embed = new EmbedBuilder()
            .setTitle('Habilidades disponíveis para compra')
            .setColor('#FFD700')
            .setFooter({ text: `Escolha uma habilidade com /comprarhabilidade habilidade:<nome> • Custo: ${PRECO} PC` });

        const fields = [];
        for (const [pos, catalogo] of Object.entries(habilidades)) {
            for (const [nome, info] of Object.entries(catalogo)) {
                fields.push({
                    name: `${EMOJIS[nome] || ''} ${nome} (${pos})`,
                    value: `💬 ${info.efeito || 'Sem descrição'}\n📈 ${descreverBuff(nome)}`,
                    inline: false
                });
            }
        }

        embed.addFields(fields);
        await interaction.editReply({ embeds: [embed] });
        return;
    }

    const player = await getPlayerByDiscordId(discordId);
    if (!player) {
        await interaction.editReply('Você precisa registrar seu time antes!');
        return;
    }

    const posicao = posicaoDaHabilidade(habilidade);
    if (!posicao) {
        await interaction.editReply('Habilidade inválida.');
        return;
    }

    if ((Number(player.purple_coins) || 0) < PRECO) {
        await interaction.editReply(`Você não tem Purple Coins suficientes! Custo: **${PRECO}** • Seu saldo: **${player.purple_coins || 0}**.`);
        return;
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`confirmar_compra_${discordId}_${encodeURIComponent(habilidade)}`)
            .setLabel('✅ Confirmar compra')
            .setStyle(ButtonStyle.Success)
    );

    const embedConfirm = new EmbedBuilder()
        .setTitle(`Confirmar compra: ${EMOJIS[habilidade] || ''} ${habilidade}`)
        .setDescription(
            `Tem certeza que deseja comprar **${habilidade}** (${posicao})?\n\n` +
            `Custo: **${PRECO} Purple Coins**\n` +
            `Saldo atual: **${player.purple_coins}** → depois: **${player.purple_coins - PRECO}**\n\n` +
            `**Buff ao equipar:** ${descreverBuff(habilidade)}`
        )
        .setColor('#00FF7F')
        .setFooter({ text: 'Ao confirmar, a compra será aplicada de forma atômica.' });

    await interaction.editReply({ embeds: [embedConfirm], components: [row] });
}

async function autocomplete(interaction) {
    const focused = interaction.options.getFocused();
    const filtered = HABILIDADES_CHOICES.filter((option) =>
        option.name.toLowerCase().includes(String(focused).toLowerCase())
    );
    return interaction.respond(filtered.slice(0, 25));
}

async function handleConfirmPurchase(interaction) {
    try {
        await interaction.deferUpdate();
        const customId = interaction.customId || '';
        const match = customId.match(/^confirmar_compra_(\d+)_(.+)$/);

        if (!match) {
            await interaction.editReply({ content: 'Interação inválida.', embeds: [], components: [] });
            return;
        }

        const [, expectedUserId, habilidadeRaw] = match;
        const habilidade = decodeURIComponent(habilidadeRaw);

        if (interaction.user.id !== expectedUserId) {
            await interaction.followUp({ content: 'Apenas o usuário que iniciou essa compra pode confirmar.', ephemeral: true });
            return;
        }

        const result = await comprarHabilidadeAtomic(expectedUserId, habilidade);
        if (!result.ok) {
            const mensagem = {
                sem_registro: 'Você precisa registrar seu time antes!',
                sem_saldo: `Você não tem Purple Coins suficientes! Seu saldo atual: **${result.saldo ?? 0}**.`
            }[result.erro] || 'Não foi possível concluir a compra.';

            await interaction.editReply({ content: mensagem, embeds: [], components: [] });
            return;
        }

        const cartas = await listarCartasEquipaveis(expectedUserId, { posicao: result.posicao });
        const embed = new EmbedBuilder()
            .setTitle('Compra concluída')
            .setDescription(
                `✅ Você comprou **${habilidade}**.\n` +
                `💜 Saldo final: **${result.saldo} Purple Coins**\n\n` +
                `**Buff ao equipar:** ${descreverBuff(habilidade)}`
            )
            .setColor('#00FF00');

        const components = [];
        if (cartas.length > 0) {
            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`equip_pick_${expectedUserId}_${encodeURIComponent(habilidade)}`)
                        .setPlaceholder('Escolha a carta para equipar')
                        .addOptions(cartas.map(opcaoMenuCarta))
                )
            );
        }

        await interaction.editReply({ embeds: [embed], components });
    } catch (error) {
        console.error('Erro no handleConfirmPurchase:', error);
        await interaction.editReply({ content: 'Erro ao confirmar a compra.', embeds: [], components: [] }).catch(() => {});
    }
}

module.exports = { data, execute, autocomplete, handleConfirmPurchase, descreverBuff, PRECO };
