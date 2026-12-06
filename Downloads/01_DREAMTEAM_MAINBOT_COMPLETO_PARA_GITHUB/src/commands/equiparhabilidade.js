const { SlashCommandBuilder } = require('discord.js');
const { getPlayerByDiscordId } = require('../database/models/player');
const habilidades = require('../utils/habilidades');
const { query: queryDb, getConnection } = require('../database/connection');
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
            statsText = `🥅 POS: ${stats.posicionamento || 60}\n🧤 SAI: ${stats.saidaDeBola || 60}\n🛡️ DEF: ${stats.defesa ?? stats.def ?? 60}\n⚽ DRI: ${stats.drible || 60}`;
        } else if (carta.position === 'VL') {
            statsText = `🛡️ DEF: ${stats.defesa ?? stats.def ?? 60}\n⚽ DRI: ${stats.drible || 60}\n🎯 PAS: ${stats.passe || 60}\n🥅 FIN: ${stats.finalizacao || 60}`;
        } else if (carta.position === 'PV') {
            statsText = `📍 POS: ${stats.posicionamento || 60}\n⚽ DRI: ${stats.drible || 60}\n🎯 PAS: ${stats.passe || 60}\n🥅 FIN: ${stats.finalizacao || 60}`;
        }
    }
    const embed = new EmbedBuilder()
        .setTitle('Confirmar Equipar Habilidade')
        .setDescription(`Você vai equipar **${habilidade}** na carta ID **${idCarta}** (posição: ${carta.position}).\n\n**${carta.player_name}** - ${statsText}\n\nEsta etapa **não custa Purple Coins**: consumirá apenas 1 unidade de **${habilidade}** do seu inventário e será permanente. Deseja continuar?`)
        .setColor('#FFD700')
        .setFooter({ text: 'Ao confirmar, a habilidade será aplicada permanentemente e não poderá ser trocada.' });
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`confirm_equip_${discordId}_${idCarta}_${encodeURIComponent(habilidade)}`).setLabel('✅ Confirmar').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`cancel_equip_${discordId}_${idCarta}`).setLabel('❌ Cancelar').setStyle(ButtonStyle.Secondary)
    );
    return { embeds: [embed], components: [row] };
}

function parseHabilidadesCompradas(player) {
    if (!player || !player.habilidades) return [];

    try {
        const parsed = typeof player.habilidades === 'string' ? JSON.parse(player.habilidades) : player.habilidades;
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
}

function encontrarInfoHabilidade(habilidade) {
    for (const [posicao, mapa] of Object.entries(habilidades)) {
        if (mapa && mapa[habilidade]) {
            return { posicao, info: mapa[habilidade] };
        }
    }
    return null;
}

function extrairStatsDaCarta(carta) {
    if (!carta || !carta.stats) return {};
    if (typeof carta.stats === 'object') return carta.stats;
    try {
        return JSON.parse(carta.stats);
    } catch (error) {
        return {};
    }
}

function aplicarBuffsHabilidade(carta, habilidade) {
    const infoHabilidade = encontrarInfoHabilidade(habilidade);
    const stats = extrairStatsDaCarta(carta);
    const prevStats = { ...stats };
    const buffedStats = [];

    if (infoHabilidade && infoHabilidade.info) {
        for (const [stat, range] of Object.entries(infoHabilidade.info)) {
            if (stat === 'efeito') continue;
            const [min, max] = range;
            const buff = Math.abs(Math.floor(Math.random() * (max - min + 1)) + min);
            if (!stats[stat]) stats[stat] = 0;
            stats[stat] = Math.min(99, Number(stats[stat]) + buff);
            buffedStats.push(stat);
        }
    }

    if (Math.random() < 0.15) {
        const allStats = ['posicionamento', 'saidaDeBola', 'defesa', 'drible', 'passe', 'finalizacao'];
        const available = allStats.filter(stat => !buffedStats.includes(stat));
        if (available.length > 0) {
            const chosen = available[Math.floor(Math.random() * available.length)];
            const extra = Math.abs(Math.floor(Math.random() * (6 - 3 + 1)) + 3);
            if (!stats[chosen]) stats[chosen] = 0;
            stats[chosen] = Math.min(99, Number(stats[chosen]) + extra);
            buffedStats.push(chosen);
        }
    }

    try { stats._last_pre_habilidade = prevStats; } catch (error) { }
    return { stats, prevStats };
}

async function validarEquipamento({ discordId, idCarta, habilidade, player, carta }) {
    const habilidadesCompradas = parseHabilidadesCompradas(player);

    if (!habilidadesCompradas.includes(habilidade)) {
        return { ok: false, error: 'Você não possui essa habilidade. Compre antes de equipar.' };
    }

    if (!carta) {
        return { ok: false, error: 'Carta não encontrada ou não pertence a você.' };
    }

    if (carta.habilidade_equipada) {
        return { ok: false, error: 'Esta carta já possui uma habilidade equipada. Não é possível equipar outra.' };
    }

    const infoHabilidade = encontrarInfoHabilidade(habilidade);
    if (infoHabilidade && carta.position !== infoHabilidade.posicao) {
        return { ok: false, error: `Essa habilidade é apenas para a posição **${infoHabilidade.posicao}**.` };
    }

    return { ok: true, habilidadesCompradas };
}

async function executarEquipamento({ discordId, idCarta, habilidade }) {
    // A carta e o inventário são bloqueados e atualizados na mesma transação.
    // Assim, uma falha não deixa a habilidade equipada sem consumir a unidade
    // (ou consome a unidade sem conseguir equipar a carta).
    const connection = await getConnection();

    try {
        await connection.beginTransaction();

        const [playerRows] = await connection.query(
            'SELECT * FROM players WHERE discord_id = ? FOR UPDATE',
            [discordId]
        );
        const player = playerRows && playerRows[0] ? playerRows[0] : null;
        if (!player) throw new Error('Jogador não registrado.');

        const [cardRows] = await connection.query(
            'SELECT * FROM user_cards WHERE id = ? AND discord_id = ? FOR UPDATE',
            [idCarta, discordId]
        );
        const carta = cardRows && cardRows[0] ? cardRows[0] : null;

        const validacao = await validarEquipamento({ discordId, idCarta, habilidade, player, carta });
        if (!validacao.ok) throw new Error(validacao.error);

        const { stats, prevStats } = aplicarBuffsHabilidade(carta, habilidade);
        const posVal = Number(stats.posicionamento ?? carta.posicionamento ?? 0);
        const saidaVal = Number(stats.saidaDeBola ?? carta.saidaDeBola ?? 0);
        const defesaVal = Number(stats.defesa ?? carta.defesa ?? 0);
        const dribleVal = Number(stats.drible ?? carta.drible ?? 0);
        const passeVal = Number(stats.passe ?? carta.passe ?? 0);
        const finalVal = Number(stats.finalizacao ?? carta.finalizacao ?? 0);

        const [cardUpdate] = await connection.query(
            `UPDATE user_cards
             SET habilidade_equipada = ?, stats = ?::jsonb, posicionamento = ?, saidaDeBola = ?,
                 defesa = ?, drible = ?, passe = ?, finalizacao = ?, updated_at = NOW()
             WHERE id = ? AND discord_id = ?`,
            [habilidade, JSON.stringify(stats), posVal, saidaVal, defesaVal, dribleVal, passeVal, finalVal, idCarta, discordId]
        );
        if (!cardUpdate || !cardUpdate.affectedRows) {
            throw new Error('Não foi possível salvar a habilidade na carta.');
        }

        const remaining = [];
        let consumed = false;
        for (const item of validacao.habilidadesCompradas) {
            if (item === habilidade && !consumed) {
                consumed = true;
                continue;
            }
            remaining.push(item);
        }
        if (!consumed) throw new Error('Você não possui mais essa habilidade no inventário.');

        const [playerUpdate] = await connection.query(
            'UPDATE players SET habilidades = ?, updated_at = NOW() WHERE discord_id = ?',
            [JSON.stringify(remaining), discordId]
        );
        if (!playerUpdate || !playerUpdate.affectedRows) {
            throw new Error('Não foi possível atualizar seu inventário de habilidades.');
        }

        await connection.commit();
        return { stats, prevStats, carta };
    } catch (error) {
        try { await connection.rollback(); } catch (_) { }
        throw error;
    } finally {
        try { connection.release(); } catch (releaseError) {
            console.warn('[equiparhabilidade] Falha ao liberar conexão:', releaseError?.message || releaseError);
        }
    }
}

async function execute(interaction) {
    if (!interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral: true });
    }

    const discordId = interaction.user.id;
    const habilidade = interaction.options.getString('habilidade');
    const idCarta = interaction.options.getString('id_carta');
    const player = await getPlayerByDiscordId(discordId);

    if (!player) {
        await interaction.editReply('Você precisa registrar seu time antes!');
        return;
    }

    const habilidadesCompradas = parseHabilidadesCompradas(player);
    if (!habilidade) {
        if (!habilidadesCompradas.length) {
            await interaction.editReply('Você não comprou nenhuma habilidade ainda.');
            return;
        }

        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
            .setTitle('Habilidades disponíveis para equipar')
            .setColor('#00BFFF');
        const counts = {};
        habilidadesCompradas.forEach(nome => { counts[nome] = (counts[nome] || 0) + 1; });

        for (const [nome, qtd] of Object.entries(counts)) {
            const pos = posicaoDaHabilidade(nome);
            const info = pos ? habilidades[pos][nome] : null;
            embed.addFields({
                name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos || 'N/A'}) x${qtd}`,
                value: info ? info.efeito : 'Efeito não encontrado.'
            });
        }
        embed.setFooter({ text: 'Use /equiparhabilidade habilidade:<nome> id_carta:<id> para equipar' });
        await interaction.editReply({ embeds: [embed] });
        return;
    }

    if (!habilidadesCompradas.includes(habilidade)) {
        await interaction.editReply('Você não possui essa habilidade no inventário. Compre com `/comprarhabilidade`.');
        return;
    }

    if (!idCarta) {
        await interaction.editReply('Informe também o `id_carta` para escolher onde equipar a habilidade.');
        return;
    }

    const rows = await queryDb(
        'SELECT * FROM user_cards WHERE id = ? AND discord_id = ?',
        [idCarta, discordId]
    );
    const carta = rows && rows[0] ? rows[0] : null;
    const validacao = await validarEquipamento({ discordId, idCarta, habilidade, player, carta });
    if (!validacao.ok) {
        await interaction.editReply(validacao.error);
        return;
    }

    await interaction.editReply(montarConfirmacaoEquip(carta, habilidade, idCarta, discordId));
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
    const customId = interaction.customId || '';

    if (customId.startsWith('cancel_equip_')) {
        const expectedId = customId.split('_')[2];
        if (interaction.user.id !== expectedId) {
            return interaction.reply({ content: 'Apenas o usuário que iniciou pode cancelar.', ephemeral: true });
        }
        return interaction.update({ content: '❌ Equipamento cancelado. Nenhuma habilidade foi consumida.', embeds: [], components: [] });
    }

    const match = customId.match(/^confirm_equip_(\d+)_(\d+)_(.+)$/);
    if (!match) {
        return interaction.reply({ content: 'Interação inválida.', ephemeral: true });
    }

    const [, discordId, idCarta, habilidadeRaw] = match;
    const habilidade = decodeURIComponent(habilidadeRaw);
    if (interaction.user.id !== discordId) {
        return interaction.reply({ content: 'Apenas o usuário que iniciou pode confirmar.', ephemeral: true });
    }

    await interaction.deferUpdate();

    let resultado;
    try {
        resultado = await executarEquipamento({ discordId, idCarta, habilidade });
    } catch (error) {
        console.error('[equiparhabilidade] Falha antes de concluir a transação:', error);
        const mensagem = error.message && !/database|postgres|query|connection|timeout/i.test(error.message)
            ? `❌ ${error.message}`
            : '❌ Não foi possível equipar a habilidade. Nenhuma alteração foi mantida; tente novamente.';
        try {
            await interaction.editReply({ content: mensagem, embeds: [], components: [] });
        } catch (_) {
            try { await interaction.followUp({ content: mensagem, ephemeral: true }); } catch (replyError) {
                console.warn('[equiparhabilidade] Não foi possível notificar a falha:', replyError?.message || replyError);
            }
        }
        return;
    }

    // A partir daqui o banco já confirmou o COMMIT. Falhas ao atualizar a
    // mensagem do Discord não podem ser reportadas como falha no equipamento.
    const { stats, prevStats, carta } = resultado;
    const { EmbedBuilder } = require('discord.js');
    const publicEmbed = new EmbedBuilder()
        .setTitle(`${interaction.user.username || interaction.user.tag} equipou ${habilidadeEmojis[habilidade] || ''} ${habilidade}`)
        .setColor('#00C853')
        .setDescription(`✅ **${habilidade}** foi equipada permanentemente na carta **#${idCarta}**.`)
        .addFields(
            { name: 'Carta', value: `${carta.player_name || 'Jogador'} • ${carta.position}`, inline: true },
            { name: 'Custo nesta etapa', value: '0 PC · 1 unidade do inventário', inline: true }
        );

    const diffs = [];
    const posMap = {
        GK: [['posicionamento', 'POS'], ['saidaDeBola', 'SAI'], ['defesa', 'DEF'], ['drible', 'DRI']],
        VL: [['defesa', 'DEF'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']],
        PV: [['posicionamento', 'POS'], ['drible', 'DRI'], ['passe', 'PAS'], ['finalizacao', 'FIN']]
    };
    const keys = posMap[carta.position] || posMap.PV;
    for (const [key, label] of keys) {
        const oldValue = Number(prevStats?.[key] ?? carta[key] ?? 0) || 0;
        const newValue = Number(stats?.[key] ?? carta[key] ?? 0) || 0;
        diffs.push(`${label} ${oldValue} ${newValue === oldValue ? '=' : '>'} ${newValue}`);
    }
    if (diffs.length) publicEmbed.addFields({ name: '📊 Estatísticas detalhadas', value: diffs.join('\n') });
    publicEmbed.setFooter({ text: 'A habilidade é permanente nesta carta. O overall continua limitado a 99.' });

    const textoSucesso = `✅ Habilidade **${habilidade}** equipada com sucesso na carta **#${idCarta}**. Nenhum PC foi descontado.`;
    try {
        await interaction.editReply({ content: textoSucesso, embeds: [publicEmbed], components: [] });
    } catch (updateError) {
        console.warn('[equiparhabilidade] A habilidade foi salva, mas a mensagem original não pôde ser editada:', updateError?.message || updateError);
        try {
            await interaction.followUp({ content: textoSucesso, embeds: [publicEmbed], ephemeral: true });
        } catch (followUpError) {
            console.warn('[equiparhabilidade] A habilidade foi salva, mas o aviso de sucesso falhou:', followUpError?.message || followUpError);
        }
    }
}

module.exports = {
    data, execute, autocomplete, handleConfirmEquip, handleEquipPick, handleEquipLater,
    __test: { parseHabilidadesCompradas, encontrarInfoHabilidade, aplicarBuffsHabilidade, executarEquipamento, validarEquipamento }
};
