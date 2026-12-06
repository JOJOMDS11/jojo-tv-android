const { EmbedBuilder } = require('discord.js');

const CONFIG = {
    cooldownMs: 15 * 60 * 1000,
    historySize: 4,
    lossesToWarn: 3,
    bigLossGoals: 5,
    historyMaxAgeMs: 3 * 60 * 60 * 1000,
    lossStreakForGenericTip: 15
};

const lastTipAt = new Map();
const history = new Map();
const lossStreaks = new Map();

function registrarResultado(userId, scoreFor, scoreAgainst) {
    const now = Date.now();
    const list = (history.get(userId) || []).filter(r => now - r.at < CONFIG.historyMaxAgeMs);
    const diff = Number(scoreFor) - Number(scoreAgainst);
    list.push({ at: now, won: diff > 0, lost: diff < 0, diff });
    while (list.length > CONFIG.historySize) list.shift();
    history.set(userId, list);
    return list;
}

function atualizarSequenciaDerrotas(userId, scoreFor, scoreAgainst) {
    const lost = Number(scoreFor) < Number(scoreAgainst);
    const streak = lost ? (lossStreaks.get(userId) || 0) + 1 : 0;
    lossStreaks.set(userId, streak);
    return streak;
}

function perdendoDemais(list) {
    const last = list[list.length - 1];
    if (last && last.lost && Math.abs(last.diff) >= CONFIG.bigLossGoals) {
        return `derrota por ${Math.abs(last.diff)} gols de diferença`;
    }
    const losses = list.filter(r => r.lost).length;
    if (list.length >= CONFIG.lossesToWarn && losses >= CONFIG.lossesToWarn) {
        return `${losses} derrotas nas últimas ${list.length} partidas`;
    }
    return null;
}

function cartasSemHabilidade(cards) {
    const out = [];
    for (const role of ['gk', 'vl', 'pv']) {
        const card = cards && cards[role];
        if (card && !card.habilidade_equipada) {
            out.push(`${role.toUpperCase()} ${card.player_name || card.name || ''}`.trim());
        }
    }
    return out;
}

function montarAvisos({ coach, sponsor, estiloId, cards, motivoDerrota, sequenciaDerrotas = 0 }) {
    const avisos = [];
    if (!coach) avisos.push('🎓 **Sem treinador** — contrate um com `/treinador contratar` para ganhar buffs nas cartas.');
    if (!estiloId) avisos.push('🎭 **Sem estilo de jogo** — escolha um com `/estilo` (é grátis).');
    const semHab = cartasSemHabilidade(cards);
    if (semHab.length) {
        avisos.push(`✨ **Sem habilidade:** ${semHab.join(', ')} — equipe com \`/equiparhabilidade\` (ou compre em \`/comprarhabilidade\`).`);
    }
    if (!sponsor) avisos.push('🏢 **Sem patrocínio** — escolha um em `/patrocinio` para ganhar bônus de time.');

    if (avisos.length) {
        if (motivoDerrota) {
            avisos.push(`📉 **Você está perdendo demais** (${motivoDerrota}). Complete o que falta acima antes da próxima.`);
        }
        return avisos;
    }

    if (sequenciaDerrotas >= CONFIG.lossStreakForGenericTip) {
        avisos.push(`📉 **${sequenciaDerrotas} derrotas seguidas.** Seu time está completo, então vale testar outro estilo em \`/estilo\` ou outro treinador em \`/treinador\`.`);
    }
    return avisos;
}

async function enviarDicaPosJogo(interaction, ctx) {
    try {
        const { userId } = ctx;
        if (!interaction || typeof interaction.followUp !== 'function' || !userId) return false;

        const list = registrarResultado(userId, ctx.scoreFor, ctx.scoreAgainst);
        const sequenciaDerrotas = atualizarSequenciaDerrotas(userId, ctx.scoreFor, ctx.scoreAgainst);

        const now = Date.now();
        const last = lastTipAt.get(userId) || 0;
        if (now - last < CONFIG.cooldownMs) return false;

        const avisos = montarAvisos({
            coach: ctx.coach,
            sponsor: ctx.sponsor,
            estiloId: ctx.estiloId,
            cards: ctx.cards,
            motivoDerrota: perdendoDemais(list),
            sequenciaDerrotas
        });
        if (!avisos.length) return false;
        if (sequenciaDerrotas >= CONFIG.lossStreakForGenericTip) lossStreaks.set(userId, 0);

        lastTipAt.set(userId, now);
        const embed = new EmbedBuilder()
            .setColor(0xF1C40F)
            .setTitle('💡 Dica rápida')
            .setDescription(avisos.join('\n\n'))
            .setFooter({ text: 'Dica privada · aparece no máximo 1 vez a cada 15 minutos' });

        try {
            await interaction.followUp({
                content: `<@${userId}>`,
                embeds: [embed],
                ephemeral: true,
                allowedMentions: { parse: [] }
            });
            return true;
        } catch (err) {
            lastTipAt.delete(userId);
            console.warn('[dicasPosJogo] Não foi possível enviar a dica:', err && err.message ? err.message : err);
            return false;
        }
    } catch (err) {
        console.warn('[dicasPosJogo] Erro:', err && err.message ? err.message : err);
        return false;
    }
}

module.exports = {
    enviarDicaPosJogo,
    __test: { CONFIG, registrarResultado, atualizarSequenciaDerrotas, perdendoDemais, montarAvisos, lastTipAt, history, lossStreaks }
};
