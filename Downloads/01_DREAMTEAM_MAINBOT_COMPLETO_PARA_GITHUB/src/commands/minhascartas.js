const {addCardFields}=require('../utils/cardFields');
const {cardUsageBadges}=require('../utils/cardBadges');
const {powerLine}=require('../utils/orbs');
const { getUserCards } = require('../database/models/card');
const { RARITY_COLORS } = require('../utils/rarity');
const { onCardsChanged } = require('../utils/cardEvents');
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const CARDS_PER_PAGE = 8;
const INACTIVITY_MS = 3 * 60 * 1000; // 3 min sem mexer: botões removidos e lista encerrada

// Listas abertas (uma por /minhascartas ainda ativo)
const sessions = new Map();      // sessionId -> session
const sessionsByUser = new Map(); // userId -> Set<sessionId>
let sessionCounter = 0;

const generateHaxBall = (rarity) => {
    if (rarity === 'Prime Purple') return '💎';
    if (rarity === 'Prime') return '⭐';
    if (rarity === 'GOAT') return '🔴';
    if (rarity === 'Médio') return '🟡';
    return '⚪';
};

// Stats por posição (tolerante a formatos legados)
function formatStatsText(card, detailed = false) {
    const raw = card.stats || {};
    const get = (...keys) => {
        for (const k of keys) {
            if (typeof raw[k] !== 'undefined' && raw[k] !== null) return raw[k];
            const lower = k.toLowerCase();
            if (typeof raw[lower] !== 'undefined' && raw[lower] !== null) return raw[lower];
        }
        return null;
    };

    const def = get('defesa', 'DEF', 'defense') ?? 60;
    const dri = get('drible', 'DRI', 'dribble') ?? 60;
    const pas = get('passe', 'PAS', 'pass') ?? 60;
    const fin = get('finalizacao', 'FIN', 'finalize') ?? 60;
    const posi = get('posicionamento', 'POS', 'positioning') ?? 60;
    const sai = get('saidaDeBola', 'REF', 'saida', 'ref') ?? 60;
    const pos = (card.position || '').toUpperCase();

    if (detailed) {
        if (pos === 'GK') return `🥅 **POS:** ${posi} | 🏃 **SAI:** ${sai}\n🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri}`;
        if (pos === 'VL') return `🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas}\n⚽ **FIN:** ${fin}`;
        return `🥅 **POS:** ${posi} | ⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas} | ⚽ **FIN:** ${fin}`;
    }

    if (pos === 'GK') return `POS:${posi} SAI:${sai} DEF:${def} DRI:${dri}`;
    if (pos === 'VL') return `DEF:${def} DRI:${dri} PAS:${pas} FIN:${fin}`;
    if (pos === 'PV') return `POS:${posi} DRI:${dri} PAS:${pas} FIN:${fin}`;
    return `DEF:${def} DRI:${dri} PAS:${pas} FIN:${fin}`;
}

// Aplica os filtros e monta título/descrição
function applyFilters(allCards, filters) {
    const { raridade, posicao, jogador, colecao } = filters;
    let cards = allCards;
    let title = '';
    let description = '';

    if (raridade) {
        cards = cards.filter(card => card.rarity === raridade);
        title = `🎴 Suas cartas ${raridade}`;
        description = `Exibindo todas as cartas da raridade **${raridade}**`;
    }

    if (posicao) {
        cards = cards.filter(card => card.position === posicao);
        const positionName = posicao === 'GK' ? 'Goleiro' : posicao === 'VL' ? 'Volante' : 'Pivô';
        title = title ? `${title} - ${positionName}` : `🎴 Suas cartas de ${positionName}`;
        description = description ? `${description} na posição **${positionName}**` : `Exibindo todas as cartas da posição **${positionName}**`;
    }

    if (jogador) {
        cards = cards.filter(card => String(card.player_name || '').toLowerCase().includes(jogador.toLowerCase()));
        title = title ? `${title} - "${jogador}"` : `🔍 Buscando por "${jogador}"`;
        description = description ? `${description} com nome **${jogador}**` : `Cartas encontradas com o nome **${jogador}**`;
    }

    if (colecao) {
        // O autocomplete envia o ID da coleção; também aceita o nome digitado.
        const wanted = String(colecao).toLowerCase();
        cards = cards.filter(card =>
            String(card.colecao_id ?? '') === String(colecao) ||
            (card.colecao_nome && card.colecao_nome.toLowerCase().includes(wanted))
        );
        const nomeColecao = (cards.find(c => c.colecao_nome) || {}).colecao_nome || colecao;
        title = title ? `${title} - Coleção "${nomeColecao}"` : `🎁 Coleção "${nomeColecao}"`;
        description = description ? `${description} da coleção **${nomeColecao}**` : `Cartas da coleção **${nomeColecao}**`;
    }

    if (!title) {
        title = '🎴 Suas Cartas (Privado)';
        description = 'Todas as suas cartas';
    }

    return { cards, title, description };
}

function buildButtons(session, page, totalPages) {
    const id = session.id;
    const empty = totalPages <= 1;
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`mc_first_${id}`).setLabel('⏮️').setStyle(ButtonStyle.Secondary).setDisabled(empty || page <= 1),
        new ButtonBuilder().setCustomId(`mc_prev_${id}`).setLabel('◀️ Anterior').setStyle(ButtonStyle.Primary).setDisabled(empty || page <= 1),
        new ButtonBuilder().setCustomId(`mc_next_${id}`).setLabel('Próxima ▶️').setStyle(ButtonStyle.Primary).setDisabled(empty || page >= totalPages),
        new ButtonBuilder().setCustomId(`mc_last_${id}`).setLabel('⏭️').setStyle(ButtonStyle.Secondary).setDisabled(empty || page >= totalPages),
        new ButtonBuilder().setCustomId(`mc_refresh_${id}`).setLabel('🔄 Atualizar').setStyle(ButtonStyle.Success)
    );
}

// Monta embed + botões a partir das cartas ATUAIS do jogador
function buildView(session, allCards) {
    const { filters } = session;
    const { cards, title, description } = applyFilters(allCards, filters);
    const totalPages = Math.max(1, Math.ceil(cards.length / CARDS_PER_PAGE));
    session.page = Math.max(1, Math.min(session.page, totalPages));
    const page = session.page;

    const embed = new EmbedBuilder()
        .setColor(filters.raridade ? RARITY_COLORS[filters.raridade] : 0x8B5CF6)
        .setTitle(title)
        .setTimestamp()
        .setFooter({ text: '🔒 Visível apenas para você | Atualiza sozinha ao vender ou ganhar carta' });

    if (cards.length === 0) {
        // A lista continua aberta (vazia) em vez de sumir
        let msg = '📋 **Nenhuma carta encontrada!**\n\n';
        const f = [];
        if (filters.raridade) f.push(`• Raridade: **${filters.raridade}**`);
        if (filters.posicao) f.push(`• Posição: **${filters.posicao}**`);
        if (filters.jogador) f.push(`• Jogador: **${filters.jogador}**`);
        if (filters.colecao) f.push(`• Coleção: **${filters.colecao}**`);
        msg += f.length ? `Você não possui cartas com os filtros aplicados:\n${f.join('\n')}` : 'Você ainda não possui cartas!';
        msg += '\n\n🎴 Use `/obter` ou `/comprarpacote` para obter cartas!';
        embed.setDescription(msg);
        return { embed, components: [buildButtons(session, 1, 1)] };
    }

    embed.setDescription(`${description}\n\n**Total:** ${cards.length} cartas | **Página:** ${page}/${totalPages}`);

    const cardsToShow = cards.slice((page - 1) * CARDS_PER_PAGE, page * CARDS_PER_PAGE);
    const byRarity = {
        'Prime Purple': cardsToShow.filter(c => c.rarity === 'Prime Purple'),
        'Prime': cardsToShow.filter(c => c.rarity === 'Prime'),
        'GOAT': cardsToShow.filter(c => c.rarity === 'GOAT'),
        'Médio': cardsToShow.filter(c => c.rarity === 'Médio'),
        'Bagre': cardsToShow.filter(c => c.rarity === 'Bagre')
    };

    for (const [rarity, rarityCards] of Object.entries(byRarity)) {
        if (!rarityCards.length) continue;
        const sorted = [...rarityCards].sort((a, b) => b.overall_rating - a.overall_rating);
        const text = sorted.map(card => {
            const avatar = card.avatar || card.template_avatar || '⚽';
            if (filters.showStats) {
                return `[${card.position}] ${generateHaxBall(card.rarity)} ${card.player_name} ${avatar} - ${card.overall_rating} ⭐ \`#${card.id}\`\n   ${formatStatsText(card, true)}${cardUsageBadges(card)}${powerLine(card,true)?`\n   ${powerLine(card,true)}`:''}`;
            }
            const stats = formatStatsText(card, false);
            return `[${card.position}] ${generateHaxBall(card.rarity)} ${card.player_name} ${avatar} - ${card.overall_rating} ⭐ \`#${card.id}\`${stats ? `\n   ${stats}` : ''}${cardUsageBadges(card)}${powerLine(card,true)?`\n   ${powerLine(card,true)}`:''}`;
        }).join('\n');
        addCardFields(embed, `${rarity==='Prime Purple'?'💎':'⭐'} ${rarity} (${rarityCards.length})`, text.split('\n'));
    }

    return { embed, components: [buildButtons(session, page, totalPages)] };
}

// ---------- ciclo de vida das listas ----------
function registerSession(session) {
    sessions.set(session.id, session);
    if (!sessionsByUser.has(session.userId)) sessionsByUser.set(session.userId, new Set());
    sessionsByUser.get(session.userId).add(session.id);
}

function dropSession(session) {
    clearTimeout(session.timer);
    sessions.delete(session.id);
    const set = sessionsByUser.get(session.userId);
    if (set) {
        set.delete(session.id);
        if (!set.size) sessionsByUser.delete(session.userId);
    }
}

function armInactivityTimer(session) {
    clearTimeout(session.timer);
    session.timer = setTimeout(() => closeSession(session), INACTIVITY_MS);
    if (session.timer.unref) session.timer.unref();
}

// 3 min sem mexer: remove os botões e encerra a lista
async function closeSession(session) {
    if (!sessions.has(session.id)) return;
    dropSession(session);
    try {
        const payload = { components: [] };
        if (session.lastEmbed) {
            const closed = EmbedBuilder.from(session.lastEmbed.toJSON())
                .setFooter({ text: '⏱️ Lista encerrada por inatividade | Use /minhascartas para abrir de novo' });
            payload.embeds = [closed];
        }
        await session.interaction.editReply(payload);
    } catch (err) {
        // token expirado / mensagem apagada: nada a fazer
    }
}

// Renderiza (serializado por lista para evitar edições fora de ordem)
function renderSession(session) {
    session.renderChain = (session.renderChain || Promise.resolve()).then(async () => {
        if (!sessions.has(session.id)) return;
        try {
            const allCards = await getUserCards(session.userId);
            const { embed, components } = buildView(session, allCards);
            session.lastEmbed = embed;
            await session.interaction.editReply({ embeds: [embed], components });
        } catch (err) {
            const code = err && err.code;
            if (code === 10015 || code === 50027 || code === 10008) {
                dropSession(session); // mensagem/token não existe mais
            } else {
                console.warn('[minhascartas] Falha ao atualizar lista:', err && err.message ? err.message : err);
            }
        }
    });
    return session.renderChain;
}

// Vender ou ganhar carta atualiza sozinho as listas abertas do jogador
onCardsChanged((userId) => {
    const ids = sessionsByUser.get(String(userId));
    if (!ids) return;
    for (const sessionId of [...ids]) {
        const session = sessions.get(sessionId);
        if (session) renderSession(session);
    }
});

const minhascartasprivadas = async (interaction) => {
    try {
        await interaction.deferReply({ ephemeral: true });

        const session = {
            id: `${interaction.user.id}_${Date.now().toString(36)}${(sessionCounter++).toString(36)}`,
            userId: interaction.user.id,
            interaction,
            page: interaction.options.getInteger('pagina') || 1,
            filters: {
                raridade: interaction.options.getString('raridade'),
                posicao: interaction.options.getString('posicao'),
                jogador: interaction.options.getString('jogador'),
                colecao: interaction.options.getString('colecao'),
                showStats: interaction.options.getBoolean('stats')
            },
            timer: null,
            lastEmbed: null,
            renderChain: null
        };

        registerSession(session);
        armInactivityTimer(session);
        await renderSession(session);
    } catch (error) {
        console.error('Erro no comando minhascartas:', error);
        const errorMessage = { content: '❌ **Erro interno!**\nAlgo deu errado ao buscar suas cartas. Tente novamente.' };
        try {
            if (interaction.deferred || interaction.replied) await interaction.editReply(errorMessage);
            else await interaction.reply({ ...errorMessage, ephemeral: true });
        } catch (_) { }
    }
};

// Botões das listas novas: mc_<acao>_<sessionId>
const handleListButton = async (interaction) => {
    const parts = interaction.customId.split('_');
    const action = parts[1];
    const sessionId = parts.slice(2).join('_');
    const session = sessions.get(sessionId);

    // Lista encerrada (inatividade, reinício do bot ou aberta antes da atualização): só limpa os botões
    if (!session) {
        try { await interaction.update({ components: [] }); } catch (_) { }
        return;
    }
    if (session.userId !== interaction.user.id) {
        try { await interaction.deferUpdate(); } catch (_) { }
        return;
    }

    try { await interaction.deferUpdate(); } catch (_) { return; }

    // Usa a interação mais recente (token novo) para as próximas edições
    session.interaction = interaction;
    armInactivityTimer(session);

    switch (action) {
        case 'first': session.page = 1; break;
        case 'prev': session.page = Math.max(1, session.page - 1); break;
        case 'next': session.page += 1; break;
        case 'last': session.page = Number.MAX_SAFE_INTEGER; break; // buildView ajusta para a última
        case 'refresh': break;
        default: break;
    }
    await renderSession(session);
};

// Botões de listas antigas (prefixo cards_, abertas antes desta atualização): só limpa os botões
const handleLegacyListButton = async (interaction) => {
    try { await interaction.update({ components: [] }); } catch (_) { }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('minhascartas')
        .setDescription('🎴 Ver suas cartas com filtros e paginação')
        .addStringOption(option =>
            option.setName('raridade')
                .setDescription('Filtrar por raridade')
                .setRequired(false)
                .addChoices(
                    { name: '💎 Prime Purple', value: 'Prime Purple' },
                    { name: '� Prime', value: 'Prime' },
                    { name: '�🐐 GOAT', value: 'GOAT' },
                    { name: '🥈 Médio', value: 'Médio' },
                    { name: '🐟 Bagre', value: 'Bagre' }
                ))
        .addStringOption(option =>
            option.setName('posicao')
                .setDescription('Filtrar por posição específica')
                .setRequired(false)
                .addChoices(
                    { name: '🥅 Goleiro (GK)', value: 'GK' },
                    { name: '🛡️ Volante (VL)', value: 'VL' },
                    { name: '⚽ Pivô (PV)', value: 'PV' }
                ))
        .addStringOption(option =>
            option.setName('jogador')
                .setDescription('Buscar por nome do jogador')
                .setRequired(false))
        .addStringOption(option =>
            option.setName('colecao')
                .setDescription('Filtrar por coleção específica')
                .setRequired(false)
                .setAutocomplete(true))
        .addBooleanOption(option =>
            option.setName('stats')
                .setDescription('Mostrar estatísticas detalhadas')
                .setRequired(false))
        .addIntegerOption(option =>
            option.setName('pagina')
                .setDescription('Número da página (padrão: 1)')
                .setRequired(false)
                .setMinValue(1)),
    
    async autocomplete(interaction) {
        const focusedOption = interaction.options.getFocused(true);
        
        if (focusedOption.name === 'colecao') {
            try {
                const { query } = require('../database/connection');
                const colecoes = await query('SELECT id, nome, icone FROM colecoes ORDER BY nome ASC');
                
                const filtered = colecoes
                    .filter(c => c.nome.toLowerCase().includes(focusedOption.value.toLowerCase()))
                    .slice(0, 25) // Discord limite de 25 opções
                    .map(c => ({
                        name: `${c.icone || '📦'} ${c.nome}`,
                        value: c.id.toString()
                    }));
                
                await interaction.respond(filtered);
            } catch (error) {
                console.error('Erro ao buscar coleções:', error);
                await interaction.respond([]);
            }
        }
    },
    
    execute: minhascartasprivadas,
    handleListButton,
    handleLegacyListButton
};
