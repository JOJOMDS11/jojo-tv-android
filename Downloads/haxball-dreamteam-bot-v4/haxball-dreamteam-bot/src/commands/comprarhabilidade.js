const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { getPlayerByDiscordId, updatePlayer, removePurpleCoins } = require('../database/models/player');
const habilidades = require('../utils/habilidades');
const { parseHabilidades, posicaoDaHabilidade, listarCartasEquipaveis, opcaoMenuCarta } = require('../utils/habilidadeInventario');
// Emojis das habilidades
const habilidadeEmojis = {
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

// Monta choices dinamicamente com descrição para o dropdown
const HABILIDADES_CHOICES = [];
for (const [pos, habilidadesPos] of Object.entries(habilidades)) {
    for (const [nome, info] of Object.entries(habilidadesPos)) {
        HABILIDADES_CHOICES.push({
            name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos}) — ${info.efeito || ''}`,
            value: nome
        });
    }
}

const data = new SlashCommandBuilder()
    .setName('comprarhabilidade')
    .setDescription('Compre uma habilidade especial por 800 Purple Coins.')
    .addStringOption(option =>
        option.setName('habilidade')
            .setDescription('Nome da habilidade para comprar (veja opções abaixo)')
            .setRequired(false)
            .addChoices(...HABILIDADES_CHOICES)
    );

async function execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const discordId = interaction.user.id;
    const habilidade = interaction.options.getString('habilidade');
    // Se não escolheu habilidade, mostra embed igual ao /comprarpacote
    if (!habilidade) {
        const embed = new EmbedBuilder()
            .setTitle('Habilidades disponíveis para compra')
            .setColor('#FFD700')
            .setFooter({ text: 'Escolha uma habilidade abaixo para comprar.' });
        let fields = [];
        for (const [pos, habilidadesPos] of Object.entries(habilidades)) {
            for (const [nome, info] of Object.entries(habilidadesPos)) {
                fields.push({
                    name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos})`,
                    value: info.efeito || 'Sem descrição',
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
    // Se não escolheu habilidade, mostra todas opções (embed com emoji, nome, posição e descrição apenas)
    if (!habilidade) {
        const embed = new EmbedBuilder()
            .setTitle('Habilidades disponíveis para compra')
            .setColor('#FFD700')
            .setFooter({ text: 'Use /comprarhabilidade habilidade:<nome> para comprar' });
        for (const [pos, habilidadesPos] of Object.entries(habilidades)) {
            for (const [nome, info] of Object.entries(habilidadesPos)) {
                const title = `${habilidadeEmojis[nome] || ''} ${nome} (${pos})`;
                const value = info.efeito || 'Sem descrição';
                embed.addFields({ name: title, value });
            }
        }
        await interaction.editReply({ embeds: [embed] });
        return;
    }

    // Mostra embed de confirmação igual ao comprarpacote
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`confirmar_compra_${discordId}_${encodeURIComponent(habilidade)}`)
            .setLabel('✅ Confirmar compra')
            .setStyle(ButtonStyle.Success)
    );
    const embedConfirm = new EmbedBuilder()
        .setTitle(`Confirmar compra: ${habilidadeEmojis[habilidade] || ''} ${habilidade}`)
        .setDescription(`Tem certeza que deseja comprar **${habilidade}**?\n\nCusto: **800 Purple Coins**`)
        .setColor('#00FF7F')
        .setFooter({ text: 'Ao confirmar, esta mensagem será atualizada com o resultado.' });
    await interaction.editReply({ embeds: [embedConfirm], components: [row] });
    return;
    if (player.purple_coins < 800) {
        await interaction.editReply('Você não tem Purple Coins suficientes!');
        return;
    }
    // Verifica se habilidade existe em qualquer posição
    let posicaoHabilidade = null;
    for (const pos of Object.keys(habilidades)) {
        if (habilidades[pos][habilidade]) {
            posicaoHabilidade = pos;
            break;
        }
    }
    if (!posicaoHabilidade) {
        await interaction.editReply('Habilidade inválida.');
        return;
    }
    // Verifica se já comprou
    const habilidadesCompradas = player.habilidades ? JSON.parse(player.habilidades) : [];
    // Permite comprar múltiplas vezes
    // Atualiza no banco (adiciona habilidade)
    const novasHabilidades = habilidadesCompradas.concat(habilidade);
    await updatePlayer(discordId, { habilidades: JSON.stringify(novasHabilidades) });
    await removePurpleCoins(discordId, 800);
    const username = interaction.user.username ? `<@${discordId}>` : `<@${discordId}>`;
    await interaction.editReply(`${username} comprou a habilidade ${habilidadeEmojis[habilidade] || ''} **${habilidade}** (${posicaoHabilidade}) com sucesso!`);
}

// Autocomplete handler: show only abilities for chosen position with emoji
async function autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'habilidade') return interaction.respond([]);
    // Mostra todas as habilidades com emoji, posição e descrição
    let allOptions = [];
    for (const [pos, habilidadesPos] of Object.entries(habilidades)) {
        for (const [nome, info] of Object.entries(habilidadesPos)) {
            allOptions.push({
                name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos}) - ${info.efeito || ''}`,
                value: nome
            });
        }
    }
    return interaction.respond(allOptions.slice(0, 25));
}

async function handleConfirmPurchase(interaction) {
    try {
        await interaction.deferUpdate();
        const falha = (texto) => interaction.editReply({ content: texto, embeds: [], components: [] }).catch(() => { });

        const m = interaction.customId.match(/^confirmar_compra_(\d+)_(.+)$/);
        if (!m) return await falha('Interação de confirmação inválida.');
        const [, expectedUserId, habilidadeRaw] = m;
        const habilidade = decodeURIComponent(habilidadeRaw);

        if (interaction.user.id !== expectedUserId) {
            return await interaction.followUp({ content: 'Apenas o usuário que iniciou a compra pode confirmar.', ephemeral: true }).catch(() => { });
        }

        // Remove o botão logo de início para evitar clique duplo (compra em dobro)
        await interaction.editReply({ components: [] }).catch(() => { });

        const player = await getPlayerByDiscordId(expectedUserId);
        if (!player) return await falha('Você precisa registrar seu time antes!');

        const posicaoHabilidade = posicaoDaHabilidade(habilidade);
        if (!posicaoHabilidade) return await falha('Habilidade inválida.');

        if (player.purple_coins < 800) return await falha('Você não tem Purple Coins suficientes!');

        const novasHabilidades = parseHabilidades(player).concat(habilidade);
        await updatePlayer(expectedUserId, { habilidades: JSON.stringify(novasHabilidades) });
        await removePurpleCoins(expectedUserId, 800);

        const atualizado = await getPlayerByDiscordId(expectedUserId);
        const cartas = await listarCartasEquipaveis(expectedUserId, { posicao: posicaoHabilidade });
        const emoji = habilidadeEmojis[habilidade] || '';

        const linhas = [
            `✅ Você comprou ${emoji} **${habilidade}** (${posicaoHabilidade})!`,
            `💜 Saldo final: **${atualizado.purple_coins} Purple Coins**`,
            ''
        ];
        if (cartas.length > 0) {
            linhas.push(`Escolha abaixo a carta para equipar agora (as ${cartas.length} de maior overall). Depois de confirmar, a habilidade é permanente.`);
        } else {
            linhas.push(`Você ainda não tem carta ${posicaoHabilidade} sem habilidade. A habilidade ficou guardada no seu inventário.`);
        }

        const embed = new EmbedBuilder()
            .setTitle('Compra concluída')
            .setDescription(linhas.join('\n'))
            .setColor('#00FF00')
            .setFooter({ text: `Custo: 800 Purple Coins • Posição: ${posicaoHabilidade}` });

        const components = [];
        if (cartas.length > 0) {
            components.push(new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`equip_pick_${expectedUserId}_${encodeURIComponent(habilidade)}`)
                    .setPlaceholder('Escolha a carta para equipar')
                    .addOptions(cartas.map(opcaoMenuCarta))
            ));
            components.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`equip_later_${expectedUserId}`)
                    .setLabel('Equipar depois')
                    .setStyle(ButtonStyle.Secondary)
            ));
        }

        await interaction.editReply({ embeds: [embed], components });
    } catch (err) {
        console.error('Erro no handleConfirmPurchase:', err);
        try { await interaction.editReply({ content: 'Erro ao confirmar compra.', embeds: [], components: [] }); } catch (e) { }
    }
}

module.exports = { data, execute, autocomplete, handleConfirmPurchase };
