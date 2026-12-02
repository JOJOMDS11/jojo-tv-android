const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require('discord.js');
const Tournament = require('../database/models/tournament');
const Team = require('../database/models/team');
const Card = require('../database/models/card');
const { simulateMatchRealtime } = require('../utils/matchSimulator');
const { addPurpleCoins } = require('../database/models/player');

// Store do estado do torneio (em memória)
const tournamentState = new Map();

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function fmtTime(seconds) { const s = Number(seconds) || 0; const m = Math.floor(s / 60); const sec = s % 60; return `${m}:${String(sec).padStart(2, '0')}`; }

module.exports = {
    data: new SlashCommandBuilder()
        .setName('iniciartorneio')
        .setDescription('Inicia um torneio existente')
        .addStringOption(option =>
            option.setName('nome')
                .setDescription('Nome do torneio')
                .setRequired(true)
                .setAutocomplete(true)
        )
        .addStringOption(option =>
            option.setName('velocidade')
                .setDescription('Velocidade do torneio')
                .addChoices(
                    { name: 'Lento', value: 'lento' },
                    { name: 'Normal', value: 'normal' },
                    { name: 'Rápido', value: 'rapido' }
                )
                .setRequired(true)
        ),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const tournaments = await Tournament.listTournaments();
        const filtered = tournaments
            .filter(t => t.name.toLowerCase().includes(focusedValue.toLowerCase()))
            .slice(0, 25)
            .map(t => ({ name: t.name, value: t.name }));
        await interaction.respond(filtered);
    },

    async execute(interaction) {
        // ⚡ DEFER IMEDIATAMENTE
        let deferred = false;
        try {
            await interaction.deferReply();
            deferred = true;
        } catch (deferErr) {
            console.error('❌ [iniciartorneio] Erro ao fazer defer:', deferErr?.message || deferErr);
            try {
                await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
            } catch (replyErr) {
                console.error('❌ [iniciartorneio] Falha ao notificar sobre defer:', replyErr);
            }
            return;
        }

        try {
            const nome = interaction.options.getString('nome');
            const velocidade = interaction.options.getString('velocidade');

        let stepMs = 400, initialDelay = 300, velocidadeDescricao = '';
        switch (velocidade) {
            case 'lento':
                stepMs = 800; initialDelay = 500;
                velocidadeDescricao = '🐌 Simulação Lenta (0.8s entre eventos)';
                break;
            case 'normal':
                stepMs = 400; initialDelay = 300;
                velocidadeDescricao = '⏱️ Simulação Normal (0.4s entre eventos)';
                break;
            case 'rapido':
                stepMs = 200; initialDelay = 200;
                velocidadeDescricao = '🚀 Simulação Rápida (0.2s entre eventos)';
                break;
        }
        
        const torneio = await Tournament.getTournamentByName(nome);
        if (!torneio) return await interaction.editReply({ content: `❌ Torneio "${nome}" não encontrado.` });

        const registrations = await Tournament.listRegistrations(torneio.id);
        if (!registrations || registrations.length < 2) {
            return await interaction.editReply({ content: '❌ É necessário pelo menos 2 times inscritos.' });
        }

        const teams = [];
        for (const reg of registrations) {
            const team = await Team.getTeamById(reg.team_id);
            if (!team) continue;
            const cards = {};
            if (team.gk_card_id) cards.gk = await Card.getCardById(team.gk_card_id, team.owner_discord_id);
            if (team.vl_card_id) cards.vl = await Card.getCardById(team.vl_card_id, team.owner_discord_id);
            if (team.pv_card_id) cards.pv = await Card.getCardById(team.pv_card_id, team.owner_discord_id);
            teams.push({ id: team.id, name: team.name, owner_discord_id: team.owner_discord_id, cards });
        }

        // Embaralhar
        for (let i = teams.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [teams[i], teams[j]] = [teams[j], teams[i]];
        }

        // Criar matches
        const matches = [];
        for (let i = 0; i < teams.length; i += 2) {
            matches.push({ team1: teams[i], team2: teams[i + 1] || null });
        }

        const stateId = `${torneio.id}_${Date.now()}`;
        tournamentState.set(stateId, {
            torneioId: torneio.id,
            torneioNome: torneio.name,
            rodada: 1,
            matchIndex: 0,
            matches,
            allTeams: teams,
            stepMs,
            initialDelay,
            resultados: [],
            fase: 'rodada',
            premio1: torneio.prize_1st || 0,
            premio2: torneio.prize_2nd || 0,
            premio3: torneio.prize_3rd || 0
        });
        
        let log = `🏁 Torneio **${torneio.name}** iniciado!\n${velocidadeDescricao}\n\n`;
        log += `**📋 RODADA 1:**\n`;
        matches.forEach((m, i) => {
            if (m.team2) log += `\n**Partida ${i + 1}:** ${m.team1.name} 🆚 ${m.team2.name}`;
            else log += `\n**Partida ${i + 1}:** ${m.team1.name} (W.O.)`;
        });
        
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`startMatch|${stateId}`)
                .setLabel('⚽ Iniciar Partida 1')
                .setStyle(ButtonStyle.Success)
        );
        
        log += `\n\n**Apenas admins podem avançar.**`;
        await interaction.editReply({ content: log, components: [row] });

        } catch (error) {
            console.error('❌ [iniciartorneio] Erro no comando:', error);
            console.error('Stack trace:', error.stack);

            try {
                if (deferred) {
                    await interaction.editReply({ content: `❌ Erro ao iniciar torneio: ${error.message}` });
                } else if (!interaction.replied) {
                    await interaction.reply({ content: `❌ Erro ao iniciar torneio: ${error.message}`, ephemeral: true });
                } else {
                    await interaction.followUp({ content: `❌ Erro ao iniciar torneio: ${error.message}`, ephemeral: true });
                }
            } catch (replyErr) {
                console.error('❌ [iniciartorneio] Falha ao notificar erro:', replyErr);
            }
        }
    }
};

// Handler startMatch - Simula UMA partida com eventos
async function handleStartMatch(interaction) {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
        return await interaction.reply({ content: '❌ Apenas administradores!', ephemeral: true });
    }

    const stateId = interaction.customId.split('|')[1];
    const state = tournamentState.get(stateId);
    if (!state) return await interaction.reply({ content: '❌ Estado do torneio perdido!', ephemeral: true });

    const currentMatch = state.matches[state.matchIndex];
    if (!currentMatch) return await interaction.reply({ content: '❌ Partida não encontrada!', ephemeral: true });

    // W.O. - avança automaticamente
    if (!currentMatch.team2) {
        state.resultados.push({
            team1: currentMatch.team1,
            team2: null,
            score1: 0,
            score2: 0,
            vencedor: currentMatch.team1
        });
        state.matchIndex++;
        return await handleNextAction(interaction, stateId);
    }

    const HOME_EMOJI = '🔴';
    const AWAY_EMOJI = '🔵';

    const startEmbed = new EmbedBuilder()
        .setTitle(`⚽ ${currentMatch.team1.name} vs ${currentMatch.team2.name}`)
        .setDescription(`${HOME_EMOJI} **${currentMatch.team1.name}** 0 x 0 ${AWAY_EMOJI} **${currentMatch.team2.name}**`)
        .addFields({ name: '📝 Eventos da Partida', value: 'Iniciando partida...', inline: false })
        .setTimestamp();

    await interaction.update({ embeds: [startEmbed], content: '', components: [] });
    
    let matchMessage = null;
    try {
        matchMessage = await interaction.fetchReply();
    } catch (e) {
        console.warn('Failed to fetch match message:', e);
    }

    await sleep(1000);

    // Simular partida com eventos (IGUAL AO DESAFIAR - COM EMBED)
    const result = await simulateMatchRealtime(
        currentMatch.team1.cards,
        currentMatch.team2.cards,
        currentMatch.team1.name,
        currentMatch.team2.name,
        async (update) => {
            if (!matchMessage) return;
            const currentEvent = update.event;
            if (!currentEvent) return;

            const timeLabel = currentEvent.timeFormatted || fmtTime(currentEvent.time || 0);
            const eventText = currentEvent.text || '';
            let prefix = '';
            if (eventText.includes(`(${currentMatch.team1.name})`)) prefix = `${HOME_EMOJI} `;
            else if (eventText.includes(`(${currentMatch.team2.name})`)) prefix = `${AWAY_EMOJI} `;

            const newEventLine = `${prefix}(${timeLabel}) - ${eventText}`;

            // Manter apenas os últimos 12 eventos
            const recentEvents = [newEventLine];
            if (update.total && update.total.events) {
                const previousEvents = update.total.events.slice(Math.max(0, update.index - 11), update.index).map(ev => {
                    const t = ev.timeFormatted || fmtTime(ev.time || 0);
                    const txt = ev.text || '';
                    let p = '';
                    if (txt.includes(`(${currentMatch.team1.name})`)) p = `${HOME_EMOJI} `;
                    else if (txt.includes(`(${currentMatch.team2.name})`)) p = `${AWAY_EMOJI} `;
                    return `${p}(${t}) - ${txt}`;
                });
                recentEvents.unshift(...previousEvents);
            }

            // Calcular artilharia parcial
            let scorersText = 'Nenhum';
            if (update.total && Array.isArray(update.total.events)) {
                const teamScorers = { [currentMatch.team1.name]: {}, [currentMatch.team2.name]: {} };
                const teamAssists = { [currentMatch.team1.name]: {}, [currentMatch.team2.name]: {} };
                for (const ev of update.total.events.slice(0, update.index + 1)) {
                    if (!ev) continue;
                    const teamName = ev.team === 'team1' ? currentMatch.team1.name : (ev.team === 'team2' ? currentMatch.team2.name : null);
                    if (!teamName) continue;
                    if (ev.type === 'goal' || ev.type === 'own_goal') {
                        let scorerName = ev.scorerAvatar || 'Jogador';
                        if (ev.scorerId) {
                            for (const teamCards of [currentMatch.team1.cards, currentMatch.team2.cards]) {
                                if (teamCards) {
                                    for (const pos of ['gk', 'vl', 'pv']) {
                                        if (teamCards[pos] && String(teamCards[pos].id) === String(ev.scorerId)) {
                                            scorerName = teamCards[pos].player_name || teamCards[pos].avatar || scorerName;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                        teamScorers[teamName] = teamScorers[teamName] || {};
                        teamScorers[teamName][scorerName] = (teamScorers[teamName][scorerName] || 0) + 1;
                    }
                    if (ev.type === 'goal' && ev.assisterId) {
                        let assisterName = ev.assisterAvatar || 'Jogador';
                        if (ev.assisterId) {
                            for (const teamCards of [currentMatch.team1.cards, currentMatch.team2.cards]) {
                                if (teamCards) {
                                    for (const pos of ['gk', 'vl', 'pv']) {
                                        if (teamCards[pos] && String(teamCards[pos].id) === String(ev.assisterId)) {
                                            assisterName = teamCards[pos].player_name || assisterName;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                        teamAssists[teamName] = teamAssists[teamName] || {};
                        teamAssists[teamName][assisterName] = (teamAssists[teamName][assisterName] || 0) + 1;
                    }
                }
                const buildLine = (teamName) => {
                    const scorersArr = teamScorers[teamName] && typeof teamScorers[teamName] === 'object' ? Object.keys(teamScorers[teamName]) : [];
                    const assistsArr = teamAssists[teamName] && typeof teamAssists[teamName] === 'object' ? Object.keys(teamAssists[teamName]) : [];
                    const scorers = scorersArr.length ? scorersArr.map(n => `${n} (${teamScorers[teamName][n]})`).join(', ') : 'nenhum';
                    const assists = assistsArr.length ? assistsArr.map(n => `${n} (${teamAssists[teamName][n]})`).join(', ') : 'nenhum';
                    return `⚽ Gols: ${scorers}  🅰️ Assistência: ${assists}`;
                };
                scorersText = `${HOME_EMOJI} ${currentMatch.team1.name}: ${buildLine(currentMatch.team1.name)}\n${AWAY_EMOJI} ${currentMatch.team2.name}: ${buildLine(currentMatch.team2.name)}`;
            }

            const embed = new EmbedBuilder()
                .setTitle(`⚽ ${currentMatch.team1.name} vs ${currentMatch.team2.name}`)
                .setDescription(`${HOME_EMOJI} **${currentMatch.team1.name}** ${update.score.team1} x ${update.score.team2} ${AWAY_EMOJI} **${currentMatch.team2.name}**`)
                .addFields(
                    { name: '📝 Eventos da Partida', value: recentEvents.length > 0 ? recentEvents.join('\n') : 'Sem eventos', inline: false },
                    { name: '🔝 Artilharia e Assistências', value: scorersText, inline: false }
                )
                .setColor(update.score.team1 > update.score.team2 ? 0xFF3333 : update.score.team2 > update.score.team1 ? 0x3333FF : 0xFFFF00)
                .setTimestamp();

            try {
                await matchMessage.edit({ embeds: [embed] });
            } catch (e) {
                // Ignorar rate limit
            }
        },
        { stepMs: state.stepMs, initialDelay: state.initialDelay }
    );

    let score1 = result.s1 || result.score?.team1 || 0;
    let score2 = result.s2 || result.score?.team2 || 0;
    let vencedor = null;

    // GOL DE OURO (SEM PÊNALTIS) - Continua até ter vencedor
    let golDeOuroRodadas = 0;
    while (score1 === score2 && golDeOuroRodadas < 5) {
        golDeOuroRodadas++;
        await sleep(1500);
        
        const golDeOuroEmbed = new EmbedBuilder()
            .setTitle(`⚡ GOL DE OURO - Rodada ${golDeOuroRodadas}`)
            .setDescription(`${HOME_EMOJI} **${currentMatch.team1.name}** ${score1} x ${score2} ${AWAY_EMOJI} **${currentMatch.team2.name}**\n\n🔥 **PRÓXIMO GOL DECIDE!**`)
            .setColor(0xFFD700);
        
        if (matchMessage) {
            try {
                await matchMessage.edit({ embeds: [golDeOuroEmbed] });
            } catch (e) {}
        }
        
        await sleep(1000);
        
        // Simular rodada de gol de ouro mais rápida
        const extraResult = await simulateMatchRealtime(
            currentMatch.team1.cards,
            currentMatch.team2.cards,
            currentMatch.team1.name,
            currentMatch.team2.name,
            null, // Sem callback para ser mais rápido
            { stepMs: Math.floor(state.stepMs / 2), initialDelay: Math.floor(state.initialDelay / 2) }
        );
        
        score1 += extraResult.s1 || extraResult.score?.team1 || 0;
        score2 += extraResult.s2 || extraResult.score?.team2 || 0;
    }

    // Se ainda empate após 5 rodadas de ouro, decide aleatório
    if (score1 === score2) {
        const sorteio = Math.random() < 0.5;
        if (sorteio) score1++;
        else score2++;
    }

    vencedor = score1 > score2 ? currentMatch.team1 : currentMatch.team2;

    state.resultados.push({
        team1: currentMatch.team1,
        team2: currentMatch.team2,
        score1,
        score2,
        vencedor
    });

    state.matchIndex++;

    // Resultado final com embed bonito
    const finalEmbed = new EmbedBuilder()
        .setTitle(`✅ RESULTADO FINAL`)
        .setDescription(`${HOME_EMOJI} **${currentMatch.team1.name}** ${score1} x ${score2} ${AWAY_EMOJI} **${currentMatch.team2.name}**`)
        .addFields({ name: '🏆 Vencedor', value: `**${vencedor.name}**`, inline: false })
        .setColor(vencedor.id === currentMatch.team1.id ? 0xFF3333 : 0x3333FF)
        .setTimestamp();

    await sleep(1000);
    if (matchMessage) {
        try {
            await matchMessage.edit({ embeds: [finalEmbed], content: '', components: [] });
        } catch (e) {
            console.warn('Failed to edit match message:', e);
        }
    }

    // Próxima ação
    await handleNextAction(interaction, stateId);
}

// Decide próxima ação: próxima partida, próxima fase, 3º lugar ou final
async function handleNextAction(interaction, stateId) {
    const state = tournamentState.get(stateId);
    if (!state) return;

    // Ainda há partidas na rodada atual?
    if (state.matchIndex < state.matches.length) {
        const nextMatchNum = state.matchIndex + 1;
        const nextMatch = state.matches[state.matchIndex];
        
        let log = `**📊 RODADA ${state.rodada} - Progresso:**\n\n`;
        state.resultados.forEach((r, i) => {
            if (r.team2) {
                log += `✅ Partida ${i + 1}: ${r.team1.name} ${r.score1} x ${r.score2} ${r.team2.name} → **${r.vencedor.name}**\n`;
            } else {
                log += `✅ Partida ${i + 1}: ${r.team1.name} (W.O.)\n`;
            }
        });

        log += `\n➡️ **Próxima:** Partida ${nextMatchNum}`;
        if (nextMatch.team2) {
            log += `: ${nextMatch.team1.name} 🆚 ${nextMatch.team2.name}`;
        } else {
            log += `: ${nextMatch.team1.name} (W.O.)`;
        }

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`startMatch|${stateId}`)
                .setLabel(`⚽ Iniciar Partida ${nextMatchNum}`)
                .setStyle(ButtonStyle.Success)
        );

        await interaction.editReply({ content: log, components: [row] });
        return;
    }

    // Rodada completa - preparar próxima fase
    const classificados = state.resultados.map(r => r.vencedor);

    // Verificar se é final (só 1 classificado)
    if (classificados.length === 1) {
        await finalizarTorneio(interaction, state, classificados[0]);
        tournamentState.delete(stateId);
        return;
    }

    // Semifinais (4 times)?
    if (classificados.length === 4 && state.fase === 'rodada') {
        state.fase = 'semi';
        state.rodada++;
        state.matchIndex = 0;
        state.matches = [
            { team1: classificados[0], team2: classificados[1] },
            { team1: classificados[2], team2: classificados[3] }
        ];
        state.resultados = [];

        let log = `\n🏆 **SEMIFINAIS!**\n\n`;
        log += `**Semifinal 1:** ${state.matches[0].team1.name} 🆚 ${state.matches[0].team2.name}\n`;
        log += `**Semifinal 2:** ${state.matches[1].team1.name} 🆚 ${state.matches[1].team2.name}\n`;

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`startMatch|${stateId}`)
                .setLabel('⚽ Iniciar Semifinal 1')
                .setStyle(ButtonStyle.Primary)
        );

        log += `\n**Apenas admins podem avançar.**`;
        await interaction.editReply({ content: log, components: [row] });
        return;
    }

    // Após semifinais → 3º lugar
    if (state.fase === 'semi' && state.resultados.length === 2) {
        state.fase = 'terceiro';
        const perdedor1 = state.resultados[0].score1 > state.resultados[0].score2 ? state.resultados[0].team2 : state.resultados[0].team1;
        const perdedor2 = state.resultados[1].score1 > state.resultados[1].score2 ? state.resultados[1].team2 : state.resultados[1].team1;
        
        state.semifinalistas = state.resultados.map(r => r.vencedor);
        state.matchIndex = 0;
        state.matches = [{ team1: perdedor1, team2: perdedor2 }];
        state.resultados = [];

        let log = `\n🥉 **DECISÃO DE 3º LUGAR!**\n\n`;
        log += `${perdedor1.name} 🆚 ${perdedor2.name}\n`;

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`startMatch|${stateId}`)
                .setLabel('🥉 Iniciar 3º Lugar')
                .setStyle(ButtonStyle.Success)
        );

        await interaction.editReply({ content: log, components: [row] });
        return;
    }

    // Após 3º lugar → Final
    if (state.fase === 'terceiro' && state.resultados.length === 1) {
        state.fase = 'final';
        state.terceiroColocado = state.resultados[0].vencedor;
        state.quartoColocado = state.resultados[0].score1 > state.resultados[0].score2 ? state.resultados[0].team2 : state.resultados[0].team1;
        
        state.matchIndex = 0;
        state.matches = [{ team1: state.semifinalistas[0], team2: state.semifinalistas[1] }];
        state.resultados = [];

        let log = `\n🏆🏆🏆 **GRANDE FINAL!** 🏆🏆🏆\n\n`;
        log += `${state.semifinalistas[0].name} 🆚 ${state.semifinalistas[1].name}\n`;

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`startMatch|${stateId}`)
                .setLabel('🏆 Iniciar FINAL')
                .setStyle(ButtonStyle.Danger)
        );

        await interaction.editReply({ content: log, components: [row] });
        return;
    }

    // Após final → Finalizar torneio
    if (state.fase === 'final' && state.resultados.length === 1) {
        const campeao = state.resultados[0].vencedor;
        const vice = state.resultados[0].score1 > state.resultados[0].score2 ? state.resultados[0].team2 : state.resultados[0].team1;
        
        await finalizarTorneio(interaction, state, campeao, vice, state.terceiroColocado, state.quartoColocado);
        tournamentState.delete(stateId);
        return;
    }

    // Rodada normal (não semi/final) → próxima rodada
    state.rodada++;
    state.matchIndex = 0;
    state.matches = [];
    for (let i = 0; i < classificados.length; i += 2) {
        state.matches.push({ team1: classificados[i], team2: classificados[i + 1] || null });
    }
    state.resultados = [];

    let log = `\n**📊 CLASSIFICADOS PARA RODADA ${state.rodada}:**\n`;
    classificados.forEach(t => log += `✅ ${t.name}\n`);

    log += `\n**RODADA ${state.rodada} - CHAVEAMENTO:**\n`;
    state.matches.forEach((m, i) => {
        if (m.team2) log += `**Partida ${i + 1}:** ${m.team1.name} 🆚 ${m.team2.name}\n`;
        else log += `**Partida ${i + 1}:** ${m.team1.name} (W.O.)\n`;
    });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`startMatch|${stateId}`)
            .setLabel('⚽ Iniciar Partida 1')
            .setStyle(ButtonStyle.Success)
    );

    await interaction.editReply({ content: log, components: [row] });
}

// Finalizar torneio e pagar prêmios
async function finalizarTorneio(interaction, state, campeao, vice = null, terceiro = null, quarto = null) {
    let log = `\n🏆🏆🏆 **TORNEIO FINALIZADO!** 🏆🏆🏆\n\n`;
    log += `🥇 **CAMPEÃO:** ${campeao.name}\n`;
    if (vice) log += `🥈 **VICE:** ${vice.name}\n`;
    if (terceiro) log += `🥉 **3º LUGAR:** ${terceiro.name}\n`;
    if (quarto) log += `4️⃣ **4º LUGAR:** ${quarto.name}\n`;

    // Pagar prêmios
    log += `\n💰 **PRÊMIOS:**\n`;
    if (state.premio1 > 0) {
        await addPurpleCoins(campeao.owner_discord_id, state.premio1);
        log += `🥇 ${campeao.name}: ${state.premio1} Purple Coins\n`;
    }
    if (vice && state.premio2 > 0) {
        await addPurpleCoins(vice.owner_discord_id, state.premio2);
        log += `🥈 ${vice.name}: ${state.premio2} Purple Coins\n`;
    }
    if (terceiro && state.premio3 > 0) {
        await addPurpleCoins(terceiro.owner_discord_id, state.premio3);
        log += `🥉 ${terceiro.name}: ${state.premio3} Purple Coins\n`;
    }

    // Atualizar status do torneio para 'finished'
    const { query } = require('../database/connection');
    await query('UPDATE tournaments SET status = ? WHERE id = ?', ['finished', state.torneioId]);

    log += `\n✅ Torneio encerrado com sucesso!`;
    
    // Enviar como NOVA MENSAGEM (followUp) para não apagar o embed da partida final
    try {
        await interaction.followUp({ content: log, components: [] });
    } catch (e) {
        // Se followUp falhar, tenta editReply
        await interaction.editReply({ content: log, components: [] });
    }
}

module.exports.handleStartMatch = handleStartMatch;
