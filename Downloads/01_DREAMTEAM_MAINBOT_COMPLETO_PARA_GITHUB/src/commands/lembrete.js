const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

// Lembretes em memória (mesma natureza dos cooldowns de /obter e /pacote, que
// também ficam em memória: se o bot reiniciar, os dois zeram juntos).
// customId do botão: lembrete|<tipo>|<userId>|<timestampEmMs>
const MAX_TIMEOUT_MS = 2147483647; // limite do setTimeout (~24,8 dias)
const pendentes = new Map(); // `${userId}:${tipo}` -> { timer, runAt }

const TIPOS = {
    obter: {
        botao: '🔔 Me avisar quando liberar',
        nome: '/obter',
        mensagem: (id) => `🎴 <@${id}>, seu **/obter** já está disponível! Vem pegar sua carta.`
    },
    pacote: {
        botao: '🔔 Me avisar quando liberar',
        nome: '/pacote',
        mensagem: (id) => `🎁 <@${id}>, seu **/pacote** já está disponível! Vem abrir suas 3 cartas.`
    },
    loginreward: {
        botao: '🔔 Me avisar quando liberar',
        nome: '/loginreward',
        mensagem: (id) => `🎁 <@${id}>, seu **/loginreward** já está disponível! Resgate sua recompensa diária de login.`
    },
    torre: {
        botao: '🔔 Me avisar quando as vidas renovarem',
        nome: 'vidas da Torre',
        mensagem: (id) => `❤️ <@${id}>, suas **vidas da Torre** renovaram! Use \`/torre entrar\` para continuar a subida.`
    }
};

function buildReminderRow(tipo, userId, runAtMs, options = {}) {
    const cfg = TIPOS[tipo];
    if (!cfg) return null;
    // Se o jogador já tem um lembrete pendente desse tipo, qualquer novo botão
    // já aparece como ativado e desabilitado, evitando cliques duplicados.
    const existente = pendentes.get(`${userId}:${tipo}`);
    const lembretePendente = Boolean(existente && existente.runAt > Date.now());
    const ativo = options.ativado === true || lembretePendente;
    const timestamp = lembretePendente ? existente.runAt : runAtMs;
    const button = new ButtonBuilder()
        .setCustomId(`lembrete|${tipo}|${userId}|${Math.floor(timestamp)}`)
        .setStyle(ativo ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setLabel(ativo ? '✅ Lembrete ativado' : cfg.botao)
        .setDisabled(ativo);
    return new ActionRowBuilder().addComponents(button);
}

async function entregarLembrete(client, { userId, tipo, channelId }) {
    const cfg = TIPOS[tipo];
    if (!cfg) return;
    const content = cfg.mensagem(userId);

    // 1) DM (funciona mesmo depois dos 15 min em que a resposta ephemeral expira)
    try {
        const user = await client.users.fetch(userId);
        await user.send({ content });
        return;
    } catch (err) {
        console.warn(`[lembretes] DM falhou para ${userId} (${tipo}): ${err?.message || err}`);
    }

    // 2) Fallback: canal onde o jogador clicou no botão
    try {
        if (!channelId) return;
        const channel = await client.channels.fetch(channelId);
        if (channel && typeof channel.send === 'function') {
            await channel.send({ content, allowedMentions: { users: [userId] } });
        }
    } catch (err) {
        console.warn(`[lembretes] Fallback no canal falhou para ${userId} (${tipo}): ${err?.message || err}`);
    }
}

/**
 * Agenda um lembrete. Retorna { status: 'agendado' | 'ja_agendado' | 'liberado' | 'invalido', runAt }
 */
function scheduleReminder(client, { userId, tipo, runAt, channelId }) {
    if (!TIPOS[tipo] || !userId || !Number.isFinite(runAt)) return { status: 'invalido', runAt };

    const delay = runAt - Date.now();
    if (delay <= 0) return { status: 'liberado', runAt };
    if (delay > MAX_TIMEOUT_MS) return { status: 'invalido', runAt };

    const key = `${userId}:${tipo}`;
    const existente = pendentes.get(key);
    if (existente && existente.runAt > Date.now()) {
        return { status: 'ja_agendado', runAt: existente.runAt };
    }

    const timer = setTimeout(async () => {
        pendentes.delete(key);
        try {
            await entregarLembrete(client, { userId, tipo, channelId });
        } catch (err) {
            console.error('[lembretes] Erro ao entregar lembrete:', err);
        }
    }, delay);

    pendentes.set(key, { timer, runAt });
    return { status: 'agendado', runAt };
}

async function handleReminderButton(interaction) {
    const [, tipo, ownerId, runAtRaw] = String(interaction.customId).split('|');
    const cfg = TIPOS[tipo];
    const runAt = Number(runAtRaw);

    if (interaction.user.id !== ownerId) {
        return interaction.reply({ content: '❌ Esse lembrete não é seu.', flags: MessageFlags.Ephemeral });
    }
    if (!cfg || !Number.isFinite(runAt)) {
        return interaction.reply({ content: '❌ Lembrete inválido. Use o comando novamente.', flags: MessageFlags.Ephemeral });
    }

    const result = scheduleReminder(interaction.client, {
        userId: ownerId,
        tipo,
        runAt,
        channelId: interaction.channelId
    });

    if (result.status === 'liberado') {
        return interaction.reply({ content: `✅ Já está liberado! Pode usar ${cfg.nome} agora.`, flags: MessageFlags.Ephemeral });
    }
    if (result.status === 'invalido') {
        return interaction.reply({ content: '❌ Não foi possível agendar esse lembrete.', flags: MessageFlags.Ephemeral });
    }

    const unix = Math.floor(result.runAt / 1000);
    const texto = result.status === 'ja_agendado'
        ? `🔔 Você já tem um lembrete ativo para ${cfg.nome} — te aviso <t:${unix}:R>.`
        : `🔔 Lembrete ativado! Te aviso <t:${unix}:R> por **DM**. Se sua DM estiver fechada, eu aviso aqui no canal.`;

    // Troca o botão por "Lembrete ativado" (desabilitado) e confirma em privado.
    try {
        await interaction.update({ components: [buildReminderRow(tipo, ownerId, runAt, { ativado: true })] });
        return await interaction.followUp({ content: texto, flags: MessageFlags.Ephemeral });
    } catch (err) {
        console.warn('[lembretes] Não foi possível atualizar o botão:', err?.message || err);
        try {
            if (!interaction.replied && !interaction.deferred) {
                return await interaction.reply({ content: texto, flags: MessageFlags.Ephemeral });
            }
            return await interaction.followUp({ content: texto, flags: MessageFlags.Ephemeral });
        } catch (_) { /* nada a fazer */ }
    }
}

module.exports = {
    TIPOS,
    buildReminderRow,
    scheduleReminder,
    handleReminderButton
};
