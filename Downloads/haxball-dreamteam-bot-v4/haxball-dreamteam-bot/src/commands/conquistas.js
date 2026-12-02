const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getPlayerByDiscordId } = require('../database/models/player');
const { getUserCards } = require('../database/models/card');
const { query } = require('../database/connection');

const cardsCache = new Map();

function getCardsCached(userId) {
    const hit = cardsCache.get(userId);
    if (hit && Date.now() - hit.at < 3000) return hit.promise;
    const promise = getUserCards(userId);
    const entry = { at: Date.now(), promise };
    cardsCache.set(userId, entry);
    promise.catch(() => {
        if (cardsCache.get(userId) === entry) cardsCache.delete(userId);
    });
    const timer = setTimeout(() => {
        if (cardsCache.get(userId) === entry) cardsCache.delete(userId);
    }, 3000);
    if (timer.unref) timer.unref();
    return promise;
}

// Definição das conquistas da temporada
const CONQUISTAS = {
    // === COLECIONADORES DE RARIDADES ===
    goat_collector_20: {
        id: 'goat_collector_20',
        nome: '🐐 Colecionador GOAT I',
        descricao: 'Tenha 20 cartas GOAT',
        objetivo: 20,
        recompensa: 500,
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'GOAT').length;
        }
    },
    goat_collector_50: {
        id: 'goat_collector_50',
        nome: '🐐 Colecionador GOAT II',
        descricao: 'Tenha 50 cartas GOAT',
        objetivo: 50,
        recompensa: 575, // +15%
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'GOAT').length;
        }
    },
    goat_collector_100: {
        id: 'goat_collector_100',
        nome: '🐐 Colecionador GOAT III',
        descricao: 'Tenha 100 cartas GOAT',
        objetivo: 100,
        recompensa: 661, // +15%
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'GOAT').length;
        }
    },
    prime_collector_20: {
        id: 'prime_collector_20',
        nome: '💎 Colecionador Prime I',
        descricao: 'Tenha 20 cartas Prime',
        objetivo: 20,
        recompensa: 1000,
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'Prime').length;
        }
    },
    prime_collector_50: {
        id: 'prime_collector_50',
        nome: '💎 Colecionador Prime II',
        descricao: 'Tenha 50 cartas Prime',
        objetivo: 50,
        recompensa: 1150, // +15%
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'Prime').length;
        }
    },
    prime_purple_collector_5: {
        id: 'prime_purple_collector_5',
        nome: '🌟 Colecionador Prime Purple I',
        descricao: 'Tenha 5 cartas Prime Purple',
        objetivo: 5,
        recompensa: 2500,
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'Prime Purple').length;
        }
    },
    prime_purple_collector_10: {
        id: 'prime_purple_collector_10',
        nome: '🌟 Colecionador Prime Purple II',
        descricao: 'Tenha 10 cartas Prime Purple',
        objetivo: 10,
        recompensa: 2875, // +15%
        verificar: async (userId) => {
            const cards = await getCardsCached(userId);
            return cards.filter(c => c.rarity === 'Prime Purple').length;
        }
    },

    // === VITÓRIAS ===
    vitorias_5: {
        id: 'vitorias_5',
        nome: '🏆 Vencedor I',
        descricao: 'Ganhe 5 partidas',
        objetivo: 5,
        recompensa: 300,
        verificar: async (userId) => {
            const result = await query(
                'SELECT vitorias FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.vitorias || 0;
        }
    },
    vitorias_15: {
        id: 'vitorias_15',
        nome: '🏆 Vencedor II',
        descricao: 'Ganhe 15 partidas',
        objetivo: 15,
        recompensa: 345, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT vitorias FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.vitorias || 0;
        }
    },
    vitorias_25: {
        id: 'vitorias_25',
        nome: '🏆 Vencedor III',
        descricao: 'Ganhe 25 partidas',
        objetivo: 25,
        recompensa: 397, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT vitorias FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.vitorias || 0;
        }
    },
    vitorias_50: {
        id: 'vitorias_50',
        nome: '🏆 Vencedor IV',
        descricao: 'Ganhe 50 partidas',
        objetivo: 50,
        recompensa: 456, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT vitorias FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.vitorias || 0;
        }
    },
    vitorias_100: {
        id: 'vitorias_100',
        nome: '🏆 Vencedor Supremo',
        descricao: 'Ganhe 100 partidas',
        objetivo: 100,
        recompensa: 524, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT vitorias FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.vitorias || 0;
        }
    },

    // === GOLS ===
    gols_100: {
        id: 'gols_100',
        nome: '⚽ Artilheiro I',
        descricao: 'Marque 100 gols',
        objetivo: 100,
        recompensa: 400,
        verificar: async (userId) => {
            const result = await query(
                'SELECT gols FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.gols || 0;
        }
    },
    gols_200: {
        id: 'gols_200',
        nome: '⚽ Artilheiro II',
        descricao: 'Marque 200 gols',
        objetivo: 200,
        recompensa: 460, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT gols FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.gols || 0;
        }
    },
    gols_350: {
        id: 'gols_350',
        nome: '⚽ Artilheiro III',
        descricao: 'Marque 350 gols',
        objetivo: 350,
        recompensa: 529, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT gols FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.gols || 0;
        }
    },
    gols_500: {
        id: 'gols_500',
        nome: '⚽ Artilheiro Supremo',
        descricao: 'Marque 500 gols',
        objetivo: 500,
        recompensa: 608, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT gols FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.gols || 0;
        }
    },

    // === CLEAN SHEETS ===
    cs_10: {
        id: 'cs_10',
        nome: '🧤 Muralha I',
        descricao: 'Consiga 10 jogos sem sofrer gols',
        objetivo: 10,
        recompensa: 350,
        verificar: async (userId) => {
            const result = await query(
                'SELECT clean_sheets FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.clean_sheets || 0;
        }
    },
    cs_25: {
        id: 'cs_25',
        nome: '🧤 Muralha II',
        descricao: 'Consiga 25 jogos sem sofrer gols',
        objetivo: 25,
        recompensa: 403, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT clean_sheets FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.clean_sheets || 0;
        }
    },
    cs_50: {
        id: 'cs_50',
        nome: '🧤 Muralha III',
        descricao: 'Consiga 50 jogos sem sofrer gols',
        objetivo: 50,
        recompensa: 463, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT clean_sheets FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.clean_sheets || 0;
        }
    },
    cs_100: {
        id: 'cs_100',
        nome: '🧤 Muralha Suprema',
        descricao: 'Consiga 100 jogos sem sofrer gols',
        objetivo: 100,
        recompensa: 532, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT clean_sheets FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.clean_sheets || 0;
        }
    },

    // === TROCAS DE JOGADORES ===
    trocas_1: {
        id: 'trocas_1',
        nome: '🔄 Trader I',
        descricao: 'Realize 1 troca de jogador',
        objetivo: 1,
        recompensa: 200,
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },
    trocas_3: {
        id: 'trocas_3',
        nome: '🔄 Trader II',
        descricao: 'Realize 3 trocas de jogador',
        objetivo: 3,
        recompensa: 230, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },
    trocas_6: {
        id: 'trocas_6',
        nome: '🔄 Trader III',
        descricao: 'Realize 6 trocas de jogador',
        objetivo: 6,
        recompensa: 265, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },
    trocas_12: {
        id: 'trocas_12',
        nome: '🔄 Trader IV',
        descricao: 'Realize 12 trocas de jogador',
        objetivo: 12,
        recompensa: 305, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },
    trocas_15: {
        id: 'trocas_15',
        nome: '🔄 Trader V',
        descricao: 'Realize 15 trocas de jogador',
        objetivo: 15,
        recompensa: 351, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },
    trocas_20: {
        id: 'trocas_20',
        nome: '🔄 Trader Supremo',
        descricao: 'Realize 20 trocas de jogador',
        objetivo: 20,
        recompensa: 800, // Premiação boa final
        verificar: async (userId) => {
            const result = await query(
                'SELECT trocas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.trocas || 0;
        }
    },

    // === CARTAS OBTIDAS ===
    cartas_25: {
        id: 'cartas_25',
        nome: '📦 Coletor I',
        descricao: 'Obtenha 25 cartas',
        objetivo: 25,
        recompensa: 250,
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },
    cartas_35: {
        id: 'cartas_35',
        nome: '📦 Coletor II',
        descricao: 'Obtenha 35 cartas',
        objetivo: 35,
        recompensa: 288, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },
    cartas_50: {
        id: 'cartas_50',
        nome: '📦 Coletor III',
        descricao: 'Obtenha 50 cartas',
        objetivo: 50,
        recompensa: 331, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },
    cartas_60: {
        id: 'cartas_60',
        nome: '📦 Coletor IV',
        descricao: 'Obtenha 60 cartas',
        objetivo: 60,
        recompensa: 381, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },
    cartas_70: {
        id: 'cartas_70',
        nome: '📦 Coletor V',
        descricao: 'Obtenha 70 cartas',
        objetivo: 70,
        recompensa: 438, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },
    cartas_100: {
        id: 'cartas_100',
        nome: '📦 Coletor Supremo',
        descricao: 'Obtenha 100 cartas',
        objetivo: 100,
        recompensa: 504, // +15%
        verificar: async (userId) => {
            const result = await query(
                'SELECT cartas_obtidas FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.cartas_obtidas || 0;
        }
    },

    // === PURPLE COINS ===
    magnata: {
        id: 'magnata',
        nome: '💰 Magnata',
        descricao: 'Acumule um total de 10.000 Purple Coins',
        objetivo: 10000,
        recompensa: 1500,
        verificar: async (userId) => {
            const result = await query(
                'SELECT purple_coins_earned FROM players WHERE discord_id = ?',
                [userId]
            );
            return result[0]?.purple_coins_earned || 0;
        }
    }
};

const CATEGORIAS = [
    { nome: 'GOAT', keys: ['goat_collector_20', 'goat_collector_50', 'goat_collector_100'] },
    { nome: 'Prime', keys: ['prime_collector_20', 'prime_collector_50'] },
    { nome: 'Prime Purple', keys: ['prime_purple_collector_5', 'prime_purple_collector_10'] },
    { nome: 'Vitórias', keys: ['vitorias_5', 'vitorias_15', 'vitorias_25', 'vitorias_50', 'vitorias_100'] },
    { nome: 'Gols', keys: ['gols_100', 'gols_200', 'gols_350', 'gols_500'] },
    { nome: 'Clean Sheets', keys: ['cs_10', 'cs_25', 'cs_50', 'cs_100'] },
    { nome: 'Trocas', keys: ['trocas_1', 'trocas_3', 'trocas_6', 'trocas_12', 'trocas_15', 'trocas_20'] },
    { nome: 'Cartas', keys: ['cartas_25', 'cartas_35', 'cartas_50', 'cartas_60', 'cartas_70', 'cartas_100'] },
    { nome: 'Purple Coins', keys: ['magnata'] }
];

const claimLocks = new Set();

function formatPC(value) {
    return Number(value || 0).toLocaleString('pt-BR');
}

function progressBar(progresso, objetivo, size = 10) {
    const filled = Math.max(0, Math.min(size, Math.floor((progresso / objetivo) * size)));
    return '█'.repeat(filled) + '░'.repeat(size - filled);
}

function limitarLinhas(linhas, max) {
    let out = '';
    for (let i = 0; i < linhas.length; i++) {
        const proxima = out ? `${out}\n${linhas[i]}` : linhas[i];
        if (proxima.length > max - 40) {
            return `${out}\n… e mais ${linhas.length - i}`;
        }
        out = proxima;
    }
    return out;
}

async function carregarProgressos(userId) {
    const rows = await query(
        'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
        [userId]
    );
    const resgatadas = new Set(rows.filter(r => r.resgatada).map(r => r.conquista_id));

    return Promise.all(Object.entries(CONQUISTAS).map(async ([key, conquista]) => {
        const progresso = Number(await conquista.verificar(userId)) || 0;
        return {
            ...conquista,
            key,
            progresso,
            completada: progresso >= conquista.objetivo,
            resgatada: resgatadas.has(conquista.id),
            percentual: Math.min(100, (progresso / conquista.objetivo) * 100)
        };
    }));
}

function montarView(progressos, userId, aviso) {
    const prontas = progressos.filter(p => p.completada && !p.resgatada);
    const totalProntas = prontas.reduce((soma, p) => soma + p.recompensa, 0);
    const resgatadasCount = progressos.filter(p => p.resgatada).length;

    const emProgresso = [];
    const completas = [];
    for (const categoria of CATEGORIAS) {
        const itens = categoria.keys.map(k => progressos.find(p => p.key === k)).filter(Boolean);
        const proxima = itens.find(p => !p.completada);
        if (proxima) emProgresso.push(proxima);
        else if (itens.length) completas.push(categoria.nome);
    }
    emProgresso.sort((a, b) => b.percentual - a.percentual);

    const partes = [];
    if (prontas.length) {
        partes.push(`🎁 **${prontas.length} ${prontas.length === 1 ? 'pronta' : 'prontas'} para resgatar** · 💰 **${formatPC(totalProntas)} Purple Coins**`);
    } else {
        partes.push('Nenhuma conquista pronta agora. Continue jogando! 💪');
    }

    if (emProgresso.length) {
        const linhas = emProgresso.map(p =>
            `${p.nome}\n└ 📋 *${p.descricao}*\n└ \`${progressBar(p.progresso, p.objetivo)}\` **${formatPC(p.progresso)}/${formatPC(p.objetivo)}** (${p.percentual.toFixed(0)}%) · faltam **${formatPC(Math.max(0, p.objetivo - p.progresso))}** · 💰 ${formatPC(p.recompensa)}`
        );
        partes.push(`**📈 Em progresso (mais perto primeiro)**\n${limitarLinhas(linhas, 3000)}`);
    }

    if (completas.length) {
        partes.push(`✅ **Categorias completas:** ${completas.join(', ')}`);
    }

    const embed = new EmbedBuilder()
        .setTitle('🏅 Conquistas da Temporada')
        .setColor(prontas.length ? 0x10B981 : 0x8B5CF6)
        .setDescription(partes.join('\n\n'))
        .setFooter({ text: `📊 ${resgatadasCount}/${progressos.length} resgatadas` });

    if (prontas.length) {
        const linhas = prontas.map(p => `${p.nome} — *${p.descricao}* — 💰 ${formatPC(p.recompensa)}`);
        embed.addFields({ name: '🎁 Prontas para resgatar', value: limitarLinhas(linhas, 1024), inline: false });
    }

    const botoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`conq_resgatar_${userId}`)
            .setLabel(prontas.length ? `Resgatar tudo (${prontas.length})` : 'Nada para resgatar')
            .setEmoji('🎁')
            .setStyle(ButtonStyle.Success)
            .setDisabled(!prontas.length),
        new ButtonBuilder()
            .setCustomId(`conq_atualizar_${userId}`)
            .setLabel('Atualizar')
            .setEmoji('🔄')
            .setStyle(ButtonStyle.Secondary)
    );

    return { content: aviso || null, embeds: [embed], components: [botoes] };
}

async function resgatarConquistas(userId, apenasIds) {
    if (claimLocks.has(userId)) {
        return { resgatadas: [], total: 0, saldo: null, ocupado: true };
    }
    claimLocks.add(userId);

    const marcadas = [];
    try {
        const jogador = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId]);
        if (!jogador.length) {
            throw new Error('Jogador não encontrado! Use `/obter` primeiro.');
        }

        const progressos = await carregarProgressos(userId);
        const prontas = progressos.filter(p =>
            p.completada && !p.resgatada && (!apenasIds || apenasIds.includes(p.id))
        );

        for (const conquista of prontas) {
            const atualizado = await query(
                'UPDATE player_conquistas SET resgatada = TRUE WHERE discord_id = ? AND conquista_id = ? AND COALESCE(resgatada, FALSE) = FALSE',
                [userId, conquista.id]
            );
            if (atualizado.affectedRows > 0) {
                marcadas.push(conquista);
                continue;
            }
            const existente = await query(
                'SELECT 1 AS ok FROM player_conquistas WHERE discord_id = ? AND conquista_id = ?',
                [userId, conquista.id]
            );
            if (existente.length) continue;
            try {
                await query(
                    'INSERT INTO player_conquistas (discord_id, conquista_id, resgatada) VALUES (?, ?, TRUE) RETURNING discord_id',
                    [userId, conquista.id]
                );
                marcadas.push(conquista);
            } catch (insertError) {
                console.error(`❌ [conquistas] Falha ao registrar ${conquista.id}:`, insertError.message);
            }
        }

        const total = marcadas.reduce((soma, c) => soma + c.recompensa, 0);
        if (total > 0) {
            try {
                await query(
                    'UPDATE players SET purple_coins = purple_coins + ?, updated_at = NOW() WHERE discord_id = ?',
                    [total, userId]
                );
            } catch (payError) {
                for (const conquista of marcadas) {
                    try {
                        await query(
                            'UPDATE player_conquistas SET resgatada = FALSE WHERE discord_id = ? AND conquista_id = ?',
                            [userId, conquista.id]
                        );
                    } catch (undoError) {
                        console.error(`❌ [conquistas] Falha ao desfazer ${conquista.id}:`, undoError.message);
                    }
                }
                throw payError;
            }
        }

        const saldoRows = await query('SELECT purple_coins FROM players WHERE discord_id = ?', [userId]);
        return { resgatadas: marcadas, total, saldo: saldoRows[0]?.purple_coins ?? null, ocupado: false };
    } finally {
        claimLocks.delete(userId);
    }
}

function montarAvisoResgate(resultado) {
    if (resultado.ocupado) return '⏳ Seu resgate anterior ainda está sendo processado.';
    if (!resultado.resgatadas.length) return 'ℹ️ Nenhuma conquista pronta para resgatar.';
    const nomes = resultado.resgatadas.map(c => c.nome);
    const lista = nomes.length > 8 ? `${nomes.slice(0, 8).join(', ')} e mais ${nomes.length - 8}` : nomes.join(', ');
    return `🎉 **${resultado.resgatadas.length} ${resultado.resgatadas.length === 1 ? 'conquista resgatada' : 'conquistas resgatadas'}!** +${formatPC(resultado.total)} Purple Coins\n${lista}\n💼 Novo saldo: **${formatPC(resultado.saldo)} PC**`;
}

async function handleConquistaButton(interaction) {
    const [, acao, donoId] = interaction.customId.split('_');

    if (donoId !== interaction.user.id) {
        return interaction.reply({ content: '❌ Esses botões não são seus. Use `/conquistas`.', ephemeral: true });
    }

    try {
        await interaction.deferUpdate();
    } catch (deferErr) {
        console.error('❌ [conquistas] Erro ao fazer deferUpdate:', deferErr?.message || deferErr);
        return;
    }

    try {
        let aviso = '';
        if (acao === 'resgatar') {
            const resultado = await resgatarConquistas(donoId);
            if (resultado.ocupado) return;
            aviso = montarAvisoResgate(resultado);
            if (resultado.resgatadas.length) {
                console.log(`🏅 ${interaction.user.tag} resgatou ${resultado.resgatadas.length} conquistas (+${resultado.total} PC)`);
            }
        }
        const progressos = await carregarProgressos(donoId);
        await interaction.editReply(montarView(progressos, donoId, aviso));
    } catch (error) {
        console.error('❌ [conquistas] Erro no botão:', error);
        try {
            await interaction.followUp({ content: `❌ Erro ao processar conquistas: ${error.message}`, ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [conquistas] Falha ao notificar erro do botão:', replyErr);
        }
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('conquistas')
        .setDescription('🏅 Ver suas conquistas da temporada e resgatar recompensas'),

    async execute(interaction) {
        let deferred = false;
        try {
            await interaction.deferReply({ ephemeral: true });
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [conquistas] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [conquistas] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            const userId = interaction.user.id;
            const progressos = await carregarProgressos(userId);
            await interaction.editReply(montarView(progressos, userId));
        } catch (error) {
            console.error('❌ [conquistas] Erro no comando:', error);
            console.error('Stack trace:', error.stack);
            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao buscar conquistas: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [conquistas] Falha ao notificar erro:', replyErr);
            }
        }
    },

    CONQUISTAS,
    CATEGORIAS,
    handleConquistaButton,
    resgatarConquistas,
    montarAvisoResgate
};

// Função auxiliar para verificar e marcar conquistas completas automaticamente
async function checkAndMarkConquistas(userId) {
    try {
        // Buscar conquistas já marcadas
        const completadas = await query(
            'SELECT conquista_id, resgatada FROM player_conquistas WHERE discord_id = ?',
            [userId]
        );

        const completadasMap = {};
        completadas.forEach(c => {
            completadasMap[c.conquista_id] = c.resgatada;
        });

        // Verificar todas as conquistas
        for (const [key, conquista] of Object.entries(CONQUISTAS)) {
            const progresso = await conquista.verificar(userId);
            const completada = progresso >= conquista.objetivo;

            // Se está completa e ainda não foi marcada no banco
            if (completada && !completadasMap[conquista.id]) {
                try {
                    await query(
                        'INSERT INTO player_conquistas (discord_id, conquista_id, resgatada) VALUES (?, ?, FALSE) ON CONFLICT (discord_id, conquista_id) DO NOTHING',
                        [userId, conquista.id]
                    );
                    console.log(`✅ Conquista "${conquista.nome}" marcada como completa para ${userId}`);
                } catch (err) {
                    console.error(`❌ Erro ao marcar conquista ${conquista.id}:`, err.message);
                }
            }
        }
    } catch (error) {
        console.error('❌ Erro ao verificar conquistas:', error);
    }
}

module.exports.checkAndMarkConquistas = checkAndMarkConquistas;

