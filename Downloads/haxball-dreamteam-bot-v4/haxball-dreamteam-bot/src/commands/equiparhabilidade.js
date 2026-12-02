const { SlashCommandBuilder } = require('discord.js');
const { getPlayerByDiscordId, updatePlayer } = require('../database/models/player');
const habilidades = require('../utils/habilidades');
const { query: queryDb } = require('../database/connection');
const { EMOJIS, contarHabilidades, posicaoDaHabilidade, listarCartasEquipaveis, opcaoAutocompleteCarta } = require('../utils/habilidadeInventario');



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

const data = new SlashCommandBuilder()
    .setName('equiparhabilidade')
    .setDescription('Equipe uma habilidade comprada em uma carta pelo id. Só pode equipar uma vez.')
    .addStringOption(option =>
        option.setName('habilidade')
            .setDescription('Habilidade que você comprou (aparecem só as suas, com a quantidade)')
            .setRequired(false)
            .setAutocomplete(true)
    )
    .addStringOption(option =>
        option.setName('id_carta')
            .setDescription('Carta para equipar (as 10 de maior overall que aceitam a habilidade)')
            .setRequired(false)
            .setAutocomplete(true)
    );



function lerStats(carta) {
    if (!carta.stats) return null;
    if (typeof carta.stats === 'object') return carta.stats;
    try {
        return JSON.parse(carta.stats);
    } catch (e) {
        return null;
    }
}

function montarConfirmacaoEquip(carta, habilidade, idCarta, discordId) {
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
    const stats = lerStats(carta);
    let statsText = 'Stats não disponíveis';
    if (stats) {
        if (carta.position === 'GK') {
            statsText = `🥅 POS: ${stats.posicionamento || 60}\n🧤 SAI: ${stats.saidaDeBola || 60}\n🛡️ DEF: ${stats.defesa || 60}\n⚽ DRI: ${stats.drible || 60}`;
        } else if (carta.position === 'VL') {
            statsText = `🛡️ DEF: ${stats.defesa || 60}\n⚽ DRI: ${stats.drible || 60}\n🎯 PAS: ${stats.passe || 60}\n🥅 FIN: ${stats.finalizacao || 60}`;
        } else if (carta.position === 'PV') {
            statsText = `📍 POS: ${stats.posicionamento || 60}\n⚽ DRI: ${stats.drible || 60}\n🎯 PAS: ${stats.passe || 60}\n🥅 FIN: ${stats.finalizacao || 60}`;
        }
    }
    const embed = new EmbedBuilder()
        .setTitle('Confirmar Equipar Habilidade')
        .setDescription(`Você vai equipar **${habilidade}** na carta ID **${idCarta}** (posição: ${carta.position}).\n\n**${carta.player_name}** - ${statsText}\n\nIsto consumirá uma unidade da habilidade e será permanente. Deseja continuar?`)
        .setColor('#FFD700')
        .setFooter({ text: 'Ao confirmar, a habilidade será aplicada permanentemente e não poderá ser trocada.' });
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`confirm_equip_${discordId}_${idCarta}_${encodeURIComponent(habilidade)}`).setLabel('✅ Confirmar').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`cancel_equip_${discordId}_${idCarta}`).setLabel('❌ Cancelar').setStyle(ButtonStyle.Secondary)
    );
    return { embeds: [embed], components: [row] };
}

async function execute(interaction) {
    // For initial command display we keep replies ephemeral, but final broadcast will be public
    if (!interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral: true });
    }
    const discordId = interaction.user.id;
    const habilidade = interaction.options.getString('habilidade');
    const idCarta = interaction.options.getString('id_carta');
    // Sempre puxa habilidades do usuário logado pelo Discord ID
    const player = await getPlayerByDiscordId(discordId);
    if (!player) {
        await interaction.editReply('Você precisa registrar seu time antes!');
        return;
    }
    let habilidadesCompradas = player.habilidades ? JSON.parse(player.habilidades) : [];
    // Se não escolheu habilidade, nem id_carta: mostra todas disponíveis
    if (!habilidade) {
        if (!habilidadesCompradas.length) {
            await interaction.editReply('Você não comprou nenhuma habilidade ainda.');
            return;
        }
        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder().setTitle('Habilidades disponíveis para equipar').setColor('#00BFFF');
        // Contar quantas de cada habilidade
        const counts = {};
        habilidadesCompradas.forEach(hab => { counts[hab] = (counts[hab] || 0) + 1; });
        for (const [nome, qtd] of Object.entries(counts)) {
            let pos = Object.keys(habilidades).find(p => habilidades[p][nome]);
            let info = pos ? habilidades[pos][nome] : null;
            embed.addFields({ name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos || 'N/A'}) x${qtd}`, value: `${info ? info.efeito : ''}` });
        }
        embed.setFooter({ text: 'Use /equiparhabilidade habilidade:<nome> id_carta:<id> para equipar' });
        await interaction.editReply({ embeds: [embed] });
        return;
    }
    if (!habilidadesCompradas.includes(habilidade)) {
        await interaction.editReply('Você não comprou essa habilidade!');
        return;
    }
    // Se ambos fornecidos, mostrar confirmação antes de aplicar
    if (habilidade && idCarta) {
        const { query } = require('../database/connection');
        const rows = await query('SELECT * FROM user_cards WHERE id = ? AND discord_id = ?', [idCarta, discordId]);
        if (!rows.length) {
            await interaction.editReply('Carta não encontrada ou não pertence a você.');
            return;
        }
        const carta = rows[0];
        // checa posição
        let posHabilidade = Object.keys(habilidades).find(p => habilidades[p][habilidade]);
        if (posHabilidade && carta.position !== posHabilidade) {
            await interaction.editReply(`Essa habilidade é apenas para a posição **${posHabilidade}**.`);
            return;
        }

        await interaction.editReply(montarConfirmacaoEquip(carta, habilidade, idCarta, discordId));
        return;
    }

    // Buscar carta
    const { query } = require('../database/connection');
    if (!idCarta) {
        await interaction.editReply('Você precisa informar o `id_carta` onde deseja equipar a habilidade.');
        return;
    }

    const rows = await query('SELECT * FROM user_cards WHERE id = ? AND discord_id = ?', [idCarta, discordId]);
    if (!rows.length) {
        await interaction.editReply('Carta não encontrada ou não pertence a você.');
        return;
    }
    const carta = rows[0];
    // NÃO permite equipar se já tiver uma habilidade equipada
    if (carta.habilidade_equipada) {
        await interaction.editReply('Esta carta já possui uma habilidade equipada. Não é possível equipar outra.');
        return;
    }
    // Verifica se a habilidade é compatível com a posição da carta
    let posHabilidade = Object.keys(habilidades).find(p => habilidades[p][habilidade]);
    if (posHabilidade && carta.position !== posHabilidade) {
        await interaction.editReply(`Essa habilidade é apenas para a posição **${posHabilidade}**.`);
        return;
    }
    // Aplica buffs: somente a stat principal da habilidade e chance de 15% de dar um bônus aleatório em outra stat (3-6)
    let info = posHabilidade ? habilidades[posHabilidade][habilidade] : null;
    let stats = {};
    try { stats = carta.stats ? (typeof carta.stats === 'object' ? carta.stats : JSON.parse(carta.stats)) : {}; } catch (e) { stats = {}; }

    // Helper: escolhe a stat principal da habilidade (aquela com maior valor máximo no range)
    const pickMainStat = (infoObj) => {
        if (!infoObj) return null;
        const candidates = Object.entries(infoObj).filter(([k]) => k !== 'efeito');
        if (!candidates.length) return null;
        // pick entry with largest upper bound
        candidates.sort((a, b) => (b[1][1] || 0) - (a[1][1] || 0));
        return { name: candidates[0][0], range: candidates[0][1] };
    };

    // Aplicar todas as stats definidas na habilidade (como antes)
    const prevStats = Object.assign({}, stats); // snapshot for embed diff
    let buffedStats = [];
    if (info) {
        for (const [stat, range] of Object.entries(info)) {
            if (stat === 'efeito') continue;
            const [min, max] = range;
            const buff = Math.abs(Math.floor(Math.random() * (max - min + 1)) + min); // sempre positivo
            if (!stats[stat]) stats[stat] = 0;
            stats[stat] = Math.min(stats[stat] + buff, 99); // soma e limita a 99
            buffedStats.push(stat);
        }
    }

    // 15% chance to increase a different stat between 3 and 6, nunca uma já buffada
    if (Math.random() < 0.15) {
        const allStats = ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao'];
        const available = allStats.filter(s => !buffedStats.includes(s));
        if (available.length > 0) {
            const chosen = available[Math.floor(Math.random() * available.length)];
            const extra = Math.abs(Math.floor(Math.random() * (6 - 3 + 1)) + 3); // sempre positivo
            if (!stats[chosen]) stats[chosen] = 0;
            stats[chosen] = Math.min(stats[chosen] + extra, 99); // soma e limita a 99
            buffedStats.push(chosen);
        }
    }

    // NÃO altera o overall_rating, apenas stats e colunas numéricas
    // persist a snapshot of previous stats so mostrarcarta can show exact diffs later
    try { stats._last_pre_habilidade = prevStats; } catch (e) { /* ignore */ }
    const posVal = Number(stats.posicionamento ?? carta.posicionamento ?? 0);
    const saidaVal = Number(stats.saidaDeBola ?? carta.saidaDeBola ?? 0);
    const defesaVal = Number(stats.defesa ?? carta.defesaVal ?? carta.defesa ?? 0);
    const dribleVal = Number(stats.drible ?? carta.drible ?? 0);
    const passeVal = Number(stats.passe ?? carta.passe ?? 0);
    const finalVal = Number(stats.finalizacao ?? carta.finalizacao ?? 0);
    await query(
        'UPDATE user_cards SET habilidade_equipada = ?, stats = ?, posicionamento = ?, saidaDeBola = ?, defesa = ?, drible = ?, passe = ?, finalizacao = ? WHERE id = ?',
        [habilidade, JSON.stringify(stats), posVal, saidaVal, defesaVal, dribleVal, passeVal, finalVal, idCarta]
    );

    // Consumir uma unidade da habilidade do jogador (caso tenha comprado múltiplas)
    const remaining = [];
    let consumed = false;
    for (const h of habilidadesCompradas) {
        if (h === habilidade && !consumed) {
            consumed = true; // consume first occurrence
            continue;
        }
        remaining.push(h);
    }
    await updatePlayer(discordId, { habilidades: JSON.stringify(remaining) });

    // Build a public embed showing the updated card stats for everyone to see
    const { EmbedBuilder: E } = require('discord.js');
    const publicEmbed = new E()
        .setTitle(`${interaction.user.username || interaction.user.tag} equipou ${habilidadeEmojis[habilidade] || ''} ${habilidade} na carta #${idCarta}`)
        .setColor('#00FF00')
        .addFields(
            { name: 'Carta ID', value: `${idCarta}`, inline: true },
            { name: 'Posição', value: `${carta.position}`, inline: true }
        );

    // Helper: format position-specific stat diffs (LABEL old > new or LABEL old = new)
    const formatStatDiffs = (prev, next, position, cardFallback = {}) => {
        // mapping: [statKey, LABEL]
        const posMap = {
            'GK': [['defesa', 'DEF'], ['drible', 'DRI'], ['saidaDeBola', 'SAI'], ['posicionamento', 'POS']],
            'VL': [['defesa', 'DEF'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']],
            'PV': [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']]
        };
        const keys = posMap[position] || [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']];
        const lines = [];
        for (const [k, label] of keys) {
            const oldV = Math.min(Number(prev && typeof prev[k] !== 'undefined' ? prev[k] : (cardFallback[k] || 0)) || 0, 99);
            const newV = Math.min(Number(next && typeof next[k] !== 'undefined' ? next[k] : (cardFallback[k] || 0)) || 0, 99);
            if (newV !== oldV) lines.push(`${label} ${oldV} > ${newV}`);
            else if (oldV !== 0) lines.push(`${label} ${oldV} = ${newV}`);
        }
        return lines;
    };

    const diffs = formatStatDiffs(prevStats, stats, carta.position, carta);
    if (diffs.length) publicEmbed.addFields({ name: '📊 Estatísticas Detalhadas', value: diffs.join('\n') });

    // Try to send to the channel where the command was used (public broadcast)
    try {
        await interaction.channel.send({ embeds: [publicEmbed] });
    } catch (e) {
        // fallback to edit reply if cannot send public message
        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
            .setTitle('Habilidade Equipada')
            .setDescription(`✅ Habilidade ${habilidadeEmojis[habilidade] || ''} **${habilidade}** equipada na carta de ID **${idCarta}** com sucesso!\n\nOs buffs foram aplicados e o overall máximo é 99. Esta habilidade fica permanentemente nesta carta.`)
            .setColor('#00FF00')
            .setFooter({ text: 'Use /mostrarcarta para ver os detalhes da carta.' });
        await interaction.editReply({ embeds: [embed] });
        return;
    }

    // Acknowledge to the command issuer ephemerally
    try { await interaction.editReply({ content: 'Habilidade equipada e mensagem pública enviada.', components: [] }); } catch (e) { }
    return;
}

async function autocomplete(interaction) {
    try {
        const focused = interaction.options.getFocused(true);
        const discordId = interaction.user.id;
        const player = await getPlayerByDiscordId(discordId);
        const counts = contarHabilidades(player);
        const termo = String(focused.value || '').trim().toLowerCase();

        if (focused.name === 'habilidade') {
            const opcoes = Object.entries(counts)
                .filter(([nome]) => !termo || nome.toLowerCase().includes(termo))
                .map(([nome, qtd]) => ({
                    name: `${EMOJIS[nome] || ''} ${nome} (${posicaoDaHabilidade(nome)}) ×${qtd}`.trim().slice(0, 100),
                    value: nome
                }));
            if (opcoes.length === 0 && !termo) {
                opcoes.push({ name: 'Você não tem habilidades. Compre com /comprarhabilidade', value: 'sem_habilidade' });
            }
            return await interaction.respond(opcoes.slice(0, 25));
        }

        if (focused.name === 'id_carta') {
            const escolhida = interaction.options.getString('habilidade');
            const posicao = escolhida ? posicaoDaHabilidade(escolhida) : null;
            const posicoes = posicao ? null : [...new Set(Object.keys(counts).map(posicaoDaHabilidade).filter(Boolean))];
            if (!posicao && posicoes.length === 0) return await interaction.respond([]);
            const cartas = await listarCartasEquipaveis(discordId, { posicao, posicoes, busca: termo });
            return await interaction.respond(cartas.map(opcaoAutocompleteCarta));
        }

        return await interaction.respond([]);
    } catch (error) {
        try { await interaction.respond([]); } catch (e) { }
    }
}

async function handleEquipPick(interaction) {
    try {
        const m = interaction.customId.match(/^equip_pick_(\d+)_(.+)$/);
        if (!m) return await interaction.reply({ content: 'Interação inválida.', ephemeral: true });
        const [, donoId, habilidadeRaw] = m;
        if (interaction.user.id !== donoId) {
            return await interaction.reply({ content: 'Apenas o usuário que iniciou pode escolher a carta.', ephemeral: true });
        }
        const habilidade = decodeURIComponent(habilidadeRaw);
        const idCarta = interaction.values[0];
        const encerrar = (texto) => interaction.update({ content: texto, embeds: [], components: [] });

        const player = await getPlayerByDiscordId(donoId);
        if (!contarHabilidades(player)[habilidade]) return await encerrar('Você não possui mais essa habilidade.');

        const rows = await queryDb('SELECT * FROM user_cards WHERE id = ? AND discord_id = ?', [idCarta, donoId]);
        const carta = rows[0];
        if (!carta) return await encerrar('Carta não encontrada ou não pertence a você.');
        if (carta.habilidade_equipada) return await encerrar('Esta carta já possui uma habilidade equipada.');

        const posHabilidade = posicaoDaHabilidade(habilidade);
        if (posHabilidade && carta.position !== posHabilidade) {
            return await encerrar(`Essa habilidade é apenas para a posição **${posHabilidade}**.`);
        }

        await interaction.update({ content: '', ...montarConfirmacaoEquip(carta, habilidade, idCarta, donoId) });
    } catch (error) {
        console.error('Erro em handleEquipPick:', error);
        try { await interaction.reply({ content: 'Erro ao escolher a carta.', ephemeral: true }); } catch (e) { }
    }
}

async function handleEquipLater(interaction) {
    try {
        const donoId = interaction.customId.replace('equip_later_', '');
        if (interaction.user.id !== donoId) {
            return await interaction.reply({ content: 'Apenas o usuário que iniciou pode usar este botão.', ephemeral: true });
        }
        await interaction.update({ content: 'Sem problema! Quando quiser equipar, use `/equiparhabilidade`.', embeds: [], components: [] });
    } catch (error) {
        console.error('Erro em handleEquipLater:', error);
    }
}

// Handler para confirmação do equip
async function handleConfirmEquip(interaction) {
    console.log('handleConfirmEquip called with customId:', interaction.customId);
    try {
        // Try to acknowledge the button click immediately to prevent "This interaction failed"
        // Some environments may reject deferUpdate (e.g., already acknowledged). Use a fallback.
        let acknowledged = false;
        try {
            await interaction.deferUpdate();
            acknowledged = true;
            console.log('deferUpdate successful');
        } catch (ackErr) {
            console.warn('deferUpdate failed, attempting reply fallback:', ackErr && ackErr.message ? ackErr.message : ackErr);
            try {
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({ content: 'Processando...', ephemeral: true });
                    acknowledged = true;
                }
            } catch (replyErr) {
                console.warn('Reply fallback also failed:', replyErr && replyErr.message ? replyErr.message : replyErr);
            }
        }

        // Helper to safely respond to the interaction regardless of ack state.
        const safeFollowUp = async (opts) => {
            try {
                // Prefer followUp when interaction was acknowledged/deferred
                if (interaction.deferred || interaction.replied || acknowledged) {
                    return await interaction.followUp(opts).catch(async (e) => {
                        console.warn('followUp failed, trying reply/send:', e && e.message ? e.message : e);
                        try { return await interaction.reply(opts); } catch (e2) { try { return await interaction.channel.send(opts); } catch (e3) { console.warn('channel.send also failed', e3); } }
                    });
                }
                // If not acknowledged, try reply first
                return await interaction.reply(opts).catch(async (e) => {
                    console.warn('reply failed, trying channel.send:', e && e.message ? e.message : e);
                    try { return await interaction.channel.send(opts); } catch (e2) { console.warn('channel.send failed', e2); }
                });
            } catch (e) { console.warn('safeFollowUp final failure', e); }
        };
        const customId = interaction.customId || '';
        // Cancel button
        if (customId.startsWith('cancel_equip_')) {
            console.log('Cancel button pressed');
            const parts = customId.split('_');
            const expectedId = parts[2];
            if (interaction.user.id !== expectedId) {
                await safeFollowUp({ content: 'Apenas o usuário que iniciou pode cancelar.', ephemeral: true });
                return;
            }
            try { if (interaction.message && interaction.message.edit) await interaction.message.edit({ content: 'Equipar habilidade cancelado.', components: [] }); } catch (e) { }
            await safeFollowUp({ content: 'Equipar habilidade cancelado.', ephemeral: true });
            return;
        }

        const m = customId.match(/^confirm_equip_(\d+)_(\d+)_(.+)$/);
        if (!m) {
            console.log('Invalid customId format');
            await safeFollowUp({ content: 'Interação inválida.', ephemeral: true });
            return;
        }
        const [, discordIdRaw, idCartaRaw, habilidadeRaw] = m;
        const discordId = discordIdRaw;
        const idCarta = idCartaRaw;
        const habilidade = decodeURIComponent(habilidadeRaw);
        console.log('Parsed: discordId=', discordId, 'idCarta=', idCarta, 'habilidade=', habilidade);
        if (interaction.user.id !== discordId) {
            await safeFollowUp({ content: 'Apenas o usuário que iniciou pode confirmar.', ephemeral: true });
            return;
        }

        const { query } = require('../database/connection');
        const player = await getPlayerByDiscordId(discordId);
        if (!player) {
            console.log('Player not found');
            await safeFollowUp({ content: 'Jogador não registrado.', ephemeral: true });
            return;
        }
        let habilidadesCompradas = player.habilidades ? JSON.parse(player.habilidades) : [];
        if (!habilidadesCompradas.includes(habilidade)) {
            console.log('Player does not have the ability');
            await safeFollowUp({ content: 'Você não possui essa habilidade. Compre antes de equipar.', ephemeral: true });
            return;
        }
        const rows = await query('SELECT * FROM user_cards WHERE id = ? AND discord_id = ?', [idCarta, discordId]);
        if (!rows.length) {
            console.log('Card not found');
            await safeFollowUp({ content: 'Carta não encontrada ou não pertence a você.', ephemeral: true });
            return;
        }
        const carta = rows[0];
        // NÃO permite equipar se já tiver uma habilidade equipada
        if (carta.habilidade_equipada) {
            await safeFollowUp({ content: 'Esta carta já possui uma habilidade equipada. Não é possível equipar outra.', ephemeral: true });
            return;
        }
        let posHabilidade = Object.keys(habilidades).find(p => habilidades[p][habilidade]);
        if (posHabilidade && carta.position !== posHabilidade) {
            console.log('Position mismatch');
            await safeFollowUp({ content: `Essa habilidade é apenas para a posição **${posHabilidade}**.`, ephemeral: true });
            return;
        }
        // Aplica buffs: somente a stat principal da habilidade e chance de 15% de dar um bônus aleatório em outra stat (3-6)
        let info = posHabilidade ? habilidades[posHabilidade][habilidade] : null;
        let stats = {};
        try { stats = carta.stats ? (typeof carta.stats === 'object' ? carta.stats : JSON.parse(carta.stats)) : {}; } catch (e) { stats = {}; }

        const pickMainStat = (infoObj) => {
            if (!infoObj) return null;
            const candidates = Object.entries(infoObj).filter(([k]) => k !== 'efeito');
            if (!candidates.length) return null;
            candidates.sort((a, b) => (b[1][1] || 0) - (a[1][1] || 0));
            return { name: candidates[0][0], range: candidates[0][1] };
        };

        // Aplicar todas as stats definidas na habilidade (como antes), MAS garantindo cap 99
        const prevStats = Object.assign({}, stats); // snapshot for embed diff
        let overBuff = 0;
        let buffedStats = [];
        if (info) {
            for (const [stat, range] of Object.entries(info)) {
                if (stat === 'efeito') continue;
                const [min, max] = range;
                const buff = Math.abs(Math.floor(Math.random() * (max - min + 1)) + min);
                if (!stats[stat]) stats[stat] = 0;
                stats[stat] = Math.min(99, (Number(stats[stat]) || 0) + buff);
                overBuff += buff;
                buffedStats.push(stat);
            }
        }

        // 15% chance of extra between 3 and 6, nunca em stat já buffada
        if (Math.random() < 0.15) {
            const allStats = ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao'];
            const available = allStats.filter(s => !buffedStats.includes(s));
            if (available.length > 0) {
                const chosen = available[Math.floor(Math.random() * available.length)];
                const extra = Math.abs(Math.floor(Math.random() * (6 - 3 + 1)) + 3);
                if (!stats[chosen]) stats[chosen] = 0;
                stats[chosen] = Math.min(99, (Number(stats[chosen]) || 0) + extra);
                overBuff += extra;
                buffedStats.push(chosen);
            }
        }

        // NÃO altera o overall_rating, apenas stats e colunas numéricas
        console.log('Applying buffs: stats=', stats);
        // persist a snapshot of previous stats so mostrarcarta can show exact diffs later
        try { stats._last_pre_habilidade = prevStats; } catch (e) { /* ignore */ }
        const posVal = Number(stats.posicionamento ?? carta.posicionamento ?? 0);
        const saidaVal = Number(stats.saidaDeBola ?? carta.saidaDeBola ?? 0);
        const defesaVal = Number(stats.defesa ?? carta.defesaVal ?? carta.defesa ?? 0);
        const dribleVal = Number(stats.drible ?? carta.drible ?? 0);
        const passeVal = Number(stats.passe ?? carta.passe ?? 0);
        const finalVal = Number(stats.finalizacao ?? carta.finalizacao ?? 0);
        await query(
            'UPDATE user_cards SET habilidade_equipada = ?, stats = ?, posicionamento = ?, saidaDeBola = ?, defesa = ?, drible = ?, passe = ?, finalizacao = ? WHERE id = ?',
            [habilidade, JSON.stringify(stats), posVal, saidaVal, defesaVal, dribleVal, passeVal, finalVal, idCarta]
        );
        // consumir uma unidade
        const remaining = [];
        let consumed = false;
        for (const h of habilidadesCompradas) {
            if (h === habilidade && !consumed) { consumed = true; continue; }
            remaining.push(h);
        }
        await updatePlayer(discordId, { habilidades: JSON.stringify(remaining) });
        console.log('DB updated successfully');
        // Try to remove buttons from the original message
        try { if (interaction.message && interaction.message.edit) await interaction.message.edit({ components: [] }); } catch (e) { }

        // Try to fetch the updated card and generate a public embed with image (reuse mostrarcarta layout)
        try {
            const { getCardById } = require('../database/models/card');
            const { generateSimpleCardImage } = require('../utils/simpleImageGenerator');
            const { convertAvatarCode } = require('../utils/avatarConverter');
            const { AttachmentBuilder, EmbedBuilder } = require('discord.js');

            const updatedCard = await getCardById(idCarta, discordId);
            if (updatedCard) {
                // generate image
                let attachment = null;
                try {
                    const buffer = await generateSimpleCardImage({
                        player_name: updatedCard.player_name,
                        avatar: convertAvatarCode(updatedCard.avatar || updatedCard.template_avatar),
                        overall: updatedCard.overall_rating,
                        rarity: updatedCard.rarity,
                        borda_cor1: updatedCard.borda_cor1,
                        borda_cor2: updatedCard.borda_cor2
                    });
                    if (buffer) {
                        attachment = new AttachmentBuilder(buffer, { name: `carta_${updatedCard.player_name.replace(/\s+/g, '_')}_${updatedCard.id}.png` });
                    }
                } catch (err) { /* ignore image errors */ }

                const cores = { 'Bagre': '#8B4513', 'Médio': '#C0C0C0', 'Prime': '#FFD700', 'GOAT': '#9D4EDD' };
                const emojis = { 'Bagre': '🐟', 'Médio': '🥈', 'Prime': '⭐', 'GOAT': '🐐' };
                const cor = cores[updatedCard.rarity] || '#FFFFFF';
                const emoji = emojis[updatedCard.rarity] || '🎴';

                // Build outEmbed showing updated stats AND a human-friendly diff of position-specific stats
                const outEmbed = new EmbedBuilder()
                    .setColor(cor)
                    .setTitle(`${emoji} ${updatedCard.player_name} ${convertAvatarCode(updatedCard.avatar || updatedCard.template_avatar)}`)
                    .setDescription(`🎴 **Carta ID:** \`#${updatedCard.id}\`\n🧾 **Nome:** ${updatedCard.player_name}\n📍 **Posição:** ${updatedCard.position}\n⭐ **Overall:** ${updatedCard.overall_rating}\n✨ **Habilidade:** ${updatedCard.habilidade_equipada || 'SEM'}`)
                    .addFields(
                        { name: '💎 Raridade', value: `${emoji} ${updatedCard.rarity}`, inline: true }
                    )
                    .setFooter({ text: `Habilidade aplicada: ${habilidade} • Por ${interaction.user.username}`, iconURL: interaction.user.displayAvatarURL() });

                // Position specific diffs
                try {
                    const formatStatDiffs = (prev, next, position, cardFallback = {}) => {
                        const posMap = {
                            'GK': [['defesa', 'DEF'], ['drible', 'DRI'], ['saidaDeBola', 'SAI'], ['posicionamento', 'POS']],
                            'VL': [['defesa', 'DEF'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']],
                            'PV': [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']]
                        };
                        const keys = posMap[position] || [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']];
                        const lines = [];
                        for (const [k, label] of keys) {
                            const oldV = Number(prev && typeof prev[k] !== 'undefined' ? prev[k] : (cardFallback[k] || 0)) || 0;
                            const newV = Number(next && typeof next[k] !== 'undefined' ? next[k] : (cardFallback[k] || 0)) || 0;
                            if (newV !== oldV) lines.push(`${label} ${oldV} > ${newV}`);
                            else if (oldV !== 0) lines.push(`${label} ${oldV} = ${newV}`);
                        }
                        return lines;
                    };

                    // Use the prevStats and stats snapshots from earlier in this function when available; fall back to updatedCard.stats
                    const nextStats = updatedCard.stats || stats || {};
                    const prevSnapshot = typeof prevStats !== 'undefined' ? prevStats : {};
                    const diffs = formatStatDiffs(prevSnapshot, nextStats, updatedCard.position, updatedCard);
                    if (diffs.length) outEmbed.addFields({ name: '📊 Estatísticas Detalhadas', value: diffs.join('\n'), inline: false });
                    else if (Object.keys(nextStats || {}).length) outEmbed.addFields({ name: '📊 Estatísticas Detalhadas', value: Object.entries(nextStats).map(([k, v]) => `${k}: ${v}`).join('\n'), inline: false });
                } catch (e) {
                    // fallback to simple stats listing
                    if (Object.keys(updatedCard.stats || {}).length) outEmbed.addFields({ name: '📊 Estatísticas Detalhadas', value: Object.entries(updatedCard.stats).map(([k, v]) => `${k}: ${v}`).join('\n'), inline: false });
                }

                if (attachment) outEmbed.setImage(`attachment://${attachment.name}`);

                if (attachment) await interaction.channel.send({ embeds: [outEmbed], files: [attachment] }); else await interaction.channel.send({ embeds: [outEmbed] });

                try { if (interaction.message && interaction.message.edit) await interaction.message.edit({ components: [] }); } catch (e) { }
                await interaction.editReply({ content: 'Habilidade equipada e mensagem pública enviada.', components: [] });
                return;
            }
        } catch (err) {
            console.error('Erro ao montar embed público do equip:', err);
        }

        // Fallback: ephemeral confirmation
        try {
            const { EmbedBuilder } = require('discord.js');
            const embed = new EmbedBuilder()
                .setTitle('Habilidade equipada')
                .setDescription(`✅ Habilidade ${habilidadeEmojis[habilidade] || ''} **${habilidade}** equipada na carta de ID **${idCarta}** com sucesso!\n\nOs buffs foram aplicados e o overall máximo é 99. Esta habilidade fica permanentemente nesta carta.`)
                .setColor('#00FF00')
                .setFooter({ text: 'Use /mostrarcarta para ver os detalhes da carta.' });
            await safeFollowUp({ embeds: [embed], ephemeral: true });
            return;
        } catch (e) { /* ignore */ }
    } catch (err) {
        console.error('handleConfirmEquip error', err);
        try { await safeFollowUp({ content: 'Erro ao equipar habilidade.', ephemeral: true }); } catch (e) { }
    }
}

module.exports = { data, execute, autocomplete, handleConfirmEquip, handleEquipPick, handleEquipLater };
