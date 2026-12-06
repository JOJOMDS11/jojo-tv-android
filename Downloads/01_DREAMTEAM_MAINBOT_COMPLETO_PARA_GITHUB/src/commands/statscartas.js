const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder
} = require('discord.js');
const { query } = require('../database/connection');
const { ensurePerformanceSchema } = require('../utils/cardPerformance');

const CUSTOM_ID_PREFIX = 'statscartas|';
const POSITION_EMOJI = { GK: '🧤', VL: '🛡️', PV: '⚡' };
const POSITION_NAMES = { GK: 'Goleiro', VL: 'Volante', PV: 'Pivô' };

const CATEGORIES = {
    goals: {
        label: '⚽ Gols',
        title: 'Artilheiros',
        description: 'Mais gols marcados em desafios oficiais.',
        eligible: (card) => card.goals > 0,
        value: (card) => card.goals,
        detail: (card) => `${card.goals} gols · ${perGame(card.goals, card.games)} por jogo`
    },
    assists: {
        label: '🎯 Assistências',
        title: 'Garçons',
        description: 'Mais assistências em desafios oficiais.',
        eligible: (card) => card.assists > 0,
        value: (card) => card.assists,
        detail: (card) => `${card.assists} assistências · ${perGame(card.assists, card.games)} por jogo`
    },
    goal_contributions: {
        label: '🤝 G+A totais',
        title: 'Participações em gols',
        description: 'Soma de gols e assistências.',
        eligible: (card) => card.goals + card.assists > 0,
        value: (card) => card.goals + card.assists,
        detail: (card) => `${card.goals + card.assists} G+A · ${perGame(card.goals + card.assists, card.games)} por jogo`
    },
    goal_contributions_per_game: {
        label: '📈 G+A por jogo',
        title: 'G+A por jogo',
        description: 'Média de gols + assistências. Exige pelo menos 3 desafios oficiais.',
        minGames: 3,
        eligible: (card) => card.goals + card.assists > 0,
        value: (card) => (card.goals + card.assists) / card.games,
        detail: (card) => `${perGame(card.goals + card.assists, card.games)} G+A/j · ${card.goals + card.assists} no total`
    },
    saves: {
        label: '🧤 Defesas (GK)',
        title: 'Goleiros com mais defesas',
        description: 'Defesas registradas em desafios oficiais.',
        position: 'GK',
        eligible: (card) => card.saves > 0,
        value: (card) => card.saves,
        detail: (card) => `${card.saves} defesas · ${perGame(card.saves, card.games)} por jogo`
    },
    saves_per_game: {
        label: '🧤 Defesas por jogo (GK)',
        title: 'Defesas por jogo',
        description: 'Média de defesas. Exige pelo menos 3 desafios oficiais.',
        position: 'GK',
        minGames: 3,
        eligible: (card) => card.saves > 0,
        value: (card) => card.saves / card.games,
        detail: (card) => `${perGame(card.saves, card.games)} defesas/j · ${card.saves} no total`
    },
    clean_sheets: {
        label: '🧤 Clean sheets (GK)',
        title: 'Goleiros com mais clean sheets',
        description: 'Partidas oficiais sem sofrer gols.',
        position: 'GK',
        eligible: (card) => card.cleanSheets > 0,
        value: (card) => card.cleanSheets,
        detail: (card) => `${card.cleanSheets} clean sheets · ${card.games} jogos`
    },
    goals_conceded: {
        label: '🥅 Gols sofridos (GK)',
        title: 'Goleiros por gols sofridos',
        description: 'Total de gols sofridos pelo goleiro em desafios oficiais.',
        position: 'GK',
        eligible: (card) => card.goalsConceded > 0,
        value: (card) => card.goalsConceded,
        detail: (card) => `${card.goalsConceded} gols sofridos · ${perGame(card.goalsConceded, card.games)} por jogo`
    },
    shots: {
        label: '🎯 Chutes totais',
        title: 'Mais finalizações',
        description: 'Total de finalizações registradas em desafios oficiais.',
        eligible: (card) => card.shots > 0,
        value: (card) => card.shots,
        detail: (card) => `${card.shots} chutes · ${perGame(card.shots, card.games)} por jogo`
    },
    shots_per_game: {
        label: '🎯 Chutes por jogo',
        title: 'Finalizações por jogo',
        description: 'Média de chutes. Exige pelo menos 3 desafios oficiais.',
        minGames: 3,
        eligible: (card) => card.shots > 0,
        value: (card) => card.shots / card.games,
        detail: (card) => `${perGame(card.shots, card.games)} chutes/j · ${card.shots} no total`
    },
    shots_on_target: {
        label: '✅ Chutes certos (total)',
        title: 'Mais chutes certos',
        description: 'Finalizações que foram no alvo, incluindo gols e defesas do goleiro.',
        eligible: (card) => card.shotsOnTarget > 0,
        value: (card) => card.shotsOnTarget,
        detail: (card) => `${card.shotsOnTarget} chutes certos · ${card.shots} chutes totais`
    },
    shot_accuracy: {
        label: '🎯 Precisão de chute (%)',
        title: 'Precisão nas finalizações',
        description: 'Percentual de chutes certos. Exige pelo menos 5 finalizações.',
        minShots: 5,
        eligible: (card) => card.shots > 0,
        value: (card) => (card.shotsOnTarget / card.shots) * 100,
        detail: (card) => `${percentage(card.shotsOnTarget, card.shots)} de precisão · ${card.shotsOnTarget}/${card.shots} no alvo`
    },
    shots_blocked: {
        label: '🛡️ Chutes bloqueados sofridos',
        title: 'Mais finalizações bloqueadas',
        description: 'Chutes da própria carta que terminaram bloqueados. Exige dados de desafios oficiais.',
        eligible: (card) => card.shotsBlocked > 0,
        value: (card) => card.shotsBlocked,
        detail: (card) => `${card.shotsBlocked} bloqueados · ${perGame(card.shotsBlocked, card.games)} por jogo`
    },
    shots_blocked_per_game: {
        label: '🛡️ Bloqueados por jogo',
        title: 'Finalizações bloqueadas por jogo',
        description: 'Média de chutes da carta bloqueados. Exige pelo menos 3 desafios oficiais.',
        minGames: 3,
        eligible: (card) => card.shotsBlocked > 0,
        value: (card) => card.shotsBlocked / card.games,
        detail: (card) => `${perGame(card.shotsBlocked, card.games)} bloqueados/j · ${card.shotsBlocked} no total`
    },
    blocked_percentage: {
        label: '📉 % de chutes bloqueados',
        title: 'Percentual de finalizações bloqueadas',
        description: 'Percentual de chutes da carta que terminaram bloqueados. Exige pelo menos 5 finalizações.',
        minShots: 5,
        eligible: (card) => card.shots > 0,
        value: (card) => (card.shotsBlocked / card.shots) * 100,
        detail: (card) => `${percentage(card.shotsBlocked, card.shots)} bloqueados · ${card.shotsBlocked}/${card.shots} chutes`
    },
    games: {
        label: '🏟️ Jogos oficiais',
        title: 'Cartas mais experientes',
        description: 'Mais partidas disputadas no /desafiar.',
        eligible: (card) => card.games > 0,
        value: (card) => card.games,
        detail: (card) => `${card.games} desafios oficiais`
    },
    goals_conceded_per_game: {
        label: '🥅 Média de gols sofridos (GK)',
        title: 'Menor média de gols sofridos',
        description: 'Goleiros com menor média de gols sofridos. Exige pelo menos 3 desafios oficiais.',
        position: 'GK',
        minGames: 3,
        sort: 'asc',
        allowZero: true,
        eligible: () => true,
        value: (card) => card.goalsConceded / card.games,
        detail: (card) => `${perGame(card.goalsConceded, card.games)} sofridos/j · ${card.goalsConceded} no total`
    }
};

function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function perGame(total, games) {
    return (games > 0 ? total / games : 0).toFixed(2);
}

function percentage(part, total) {
    return `${(total > 0 ? (part / total) * 100 : 0).toFixed(1)}%`;
}

function escapeMarkdown(value) {
    return String(value || '—').replace(/[\\_*~`|]/g, '\\$&').slice(0, 90);
}

function normalizeCardRow(row) {
    return {
        id: toNumber(row.card_id),
        playerName: row.player_name || 'Jogador sem nome',
        position: String(row.position || '').toUpperCase(),
        ownerDiscordId: String(row.owner_discord_id || ''),
        ownerName: row.owner_name || null,
        teamName: row.team_name || 'Sem time cadastrado',
        games: toNumber(row.games_played),
        goals: toNumber(row.goals),
        assists: toNumber(row.assists),
        goalsConceded: toNumber(row.goals_conceded),
        cleanSheets: toNumber(row.clean_sheets),
        saves: toNumber(row.challenge_saves),
        shots: toNumber(row.challenge_shots),
        shotsOnTarget: toNumber(row.challenge_shots_on_target),
        shotsBlocked: toNumber(row.challenge_shots_blocked),
        overall: toNumber(row.overall_rating)
    };
}

async function fetchOfficialCards() {
    // Garante as colunas adicionadas pelo sistema de performance oficial.
    await ensurePerformanceSchema();
    const rows = await query(`
        SELECT
            uc.id AS card_id,
            uc.player_name,
            uc.position,
            uc.discord_id AS owner_discord_id,
            uc.games_played,
            uc.goals,
            uc.assists,
            uc.goals_conceded,
            uc.clean_sheets,
            uc.overall_rating,
            COALESCE(uc.challenge_saves, 0) AS challenge_saves,
            COALESCE(uc.challenge_shots, 0) AS challenge_shots,
            COALESCE(uc.challenge_shots_on_target, 0) AS challenge_shots_on_target,
            COALESCE(uc.challenge_shots_blocked, 0) AS challenge_shots_blocked,
            COALESCE(NULLIF(p.username, ''), NULLIF(t.owner_username, '')) AS owner_name,
            t.name AS team_name
        FROM user_cards uc
        LEFT JOIN players p ON p.discord_id = uc.discord_id
        LEFT JOIN LATERAL (
            SELECT team.name, team.owner_username
            FROM teams team
            WHERE team.owner_discord_id = uc.discord_id
            ORDER BY team.id DESC
            LIMIT 1
        ) t ON TRUE
        WHERE COALESCE(uc.games_played, 0) > 0
    `);
    return (rows || []).map(normalizeCardRow);
}

function rankCards(cards, categoryKey) {
    const category = CATEGORIES[categoryKey] || CATEGORIES.goals;
    const ranked = [];

    for (const card of cards) {
        if (card.games < (category.minGames || 1)) continue;
        if (category.position && card.position !== category.position) continue;
        if (category.minShots && card.shots < category.minShots) continue;
        if (!category.eligible(card)) continue;

        const value = Number(category.value(card));
        if (!Number.isFinite(value)) continue;
        if (!category.allowZero && value <= 0) continue;
        ranked.push({ card, value });
    }

    ranked.sort((a, b) => {
        const difference = category.sort === 'asc' ? a.value - b.value : b.value - a.value;
        if (Math.abs(difference) > 0.000001) return difference;
        if (a.card.games !== b.card.games) return b.card.games - a.card.games;
        if (a.card.overall !== b.card.overall) return b.card.overall - a.card.overall;
        return a.card.id - b.card.id;
    });

    return ranked.slice(0, 5);
}

function buildRankingEmbed(cards, categoryKey) {
    const category = CATEGORIES[categoryKey] || CATEGORIES.goals;
    const ranked = rankCards(cards, categoryKey);
    const rankingText = ranked.length
        ? ranked.map(({ card }, index) => {
            const position = `${POSITION_EMOJI[card.position] || '🎴'} ${POSITION_NAMES[card.position] || card.position || 'Carta'}`;
            const owner = card.ownerDiscordId
                ? `${escapeMarkdown(card.ownerName || 'Jogador')} (<@${card.ownerDiscordId}>)`
                : escapeMarkdown(card.ownerName || 'Dono não identificado');
            return [
                `**${['🥇', '🥈', '🥉', '4️⃣', '5️⃣'][index]} ${escapeMarkdown(card.playerName)}**  ·  \`#${card.id}\`  ·  ${position}`,
                `🏆 **Time:** ${escapeMarkdown(card.teamName)}`,
                `👤 **Dono:** ${owner}`,
                `📊 **${category.detail(card)}**`
            ].join('\n');
        }).join('\n\n')
        : 'Ainda não há cartas com dados suficientes para esta categoria.';

    return new EmbedBuilder()
        .setColor(0x7C3AED)
        .setTitle(`🏆 TOP 5 — ${category.title.toUpperCase()}`)
        .setDescription([
            `**Categoria:** ${category.label}`,
            category.description,
            '',
            rankingText
        ].join('\n'))
        .setFooter({ text: 'Ranking privado • Somente partidas oficiais do /desafiar' });
}

function buildCategoryMenu(userId, selectedCategory = 'goals') {
    const options = Object.entries(CATEGORIES).map(([value, category]) => ({
        label: category.label.slice(0, 100),
        value,
        description: category.description.slice(0, 100),
        default: value === selectedCategory
    }));

    const menu = new StringSelectMenuBuilder()
        .setCustomId(`${CUSTOM_ID_PREFIX}${userId}`)
        .setPlaceholder('Escolha outra estatística para ver o Top 5')
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(options);

    return new ActionRowBuilder().addComponents(menu);
}

async function renderRanking(interaction, categoryKey, { update = false } = {}) {
    const cards = await fetchOfficialCards();
    const embed = buildRankingEmbed(cards, categoryKey);
    const components = [buildCategoryMenu(interaction.user.id, categoryKey)];
    const payload = { embeds: [embed], components, allowedMentions: { parse: [] } };

    if (update) return interaction.editReply(payload);
    return interaction.editReply(payload);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('statscartas')
        .setDescription('Mostra os Top 5 das estatísticas oficiais das cartas'),

    async execute(interaction) {
        try {
            await interaction.deferReply({ ephemeral: true });
            await renderRanking(interaction, 'goals');
        } catch (error) {
            console.error('[statscartas] Erro ao montar ranking:', error);
            const message = '❌ Não foi possível carregar o ranking das cartas agora. Tente novamente em instantes.';
            try {
                if (interaction.deferred || interaction.replied) await interaction.editReply({ content: message, embeds: [], components: [] });
                else await interaction.reply({ content: message, ephemeral: true });
            } catch (_) { /* interação já encerrada */ }
        }
    },

    async handleSelection(interaction) {
        const expectedUserId = interaction.customId.slice(CUSTOM_ID_PREFIX.length);
        if (interaction.user.id !== expectedUserId) {
            return interaction.reply({
                content: '⛔ Este ranking é privado e só pode ser alterado por quem executou /statscartas.',
                ephemeral: true
            });
        }

        const categoryKey = interaction.values && interaction.values[0];
        if (!Object.prototype.hasOwnProperty.call(CATEGORIES, categoryKey)) {
            return interaction.reply({ content: '❌ Categoria inválida. Execute /statscartas novamente.', ephemeral: true });
        }

        try {
            await interaction.deferUpdate();
            await renderRanking(interaction, categoryKey, { update: true });
        } catch (error) {
            console.error('[statscartas] Erro ao trocar categoria:', error);
            try {
                await interaction.followUp({
                    content: '❌ Não foi possível atualizar este ranking. Tente selecionar novamente.',
                    ephemeral: true
                });
            } catch (_) { /* interação já encerrada */ }
        }
    },

    // Exportado para testes unitários sem precisar conectar ao Supabase.
    _test: { CATEGORIES, normalizeCardRow, rankCards, buildRankingEmbed }
};
