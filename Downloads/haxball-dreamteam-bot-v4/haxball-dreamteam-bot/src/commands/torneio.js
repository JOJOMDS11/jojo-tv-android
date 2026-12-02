const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const { simulateMatch, simulateMatchRealtime } = require('../utils/matchSimulator');

// Comando principal
const torneio = async (interaction) => {
    try {
        const subcommand = interaction.options.getSubcommand();
        if (subcommand === 'criar') {
            return await criarTorneio(interaction);
        } else if (subcommand === 'mostrar') {
            return await mostrarTorneio(interaction);
        } else if (subcommand === 'iniciar') {
            return await iniciarTorneioNovo(interaction);
        }
    } catch (error) {
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: '❌ Ocorreu um erro ao processar o comando.',
                ephemeral: true
            });
        }
    }
};

// Nova função: iniciarTorneioNovo (torneio oficial, altera status no banco)
async function iniciarTorneioNovo(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return await interaction.reply({
            content: '❌ **ACESSO NEGADO!**\n🔒 Apenas administradores podem iniciar torneios.',
            ephemeral: true
        });
    }

    // ⚡ DEFER IMEDIATAMENTE
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [torneio/iniciar] Erro ao fazer defer:', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [torneio/iniciar] Falha ao notificar sobre defer:', replyErr);
        }
        return;
    }

    const nomeTorneio = interaction.options.getString('nome');
    const velocidade = interaction.options.getString('velocidade') || 'rapido';
    let delayTime = 3000;
    let matchDescription = '';
    switch (velocidade) {
        case 'instantaneo': delayTime = 1000; matchDescription = '⚡ **Simulação instantânea**'; break;
        case 'rapido': delayTime = 3000; matchDescription = '🚀 **Simulação rápida** (3s por partida)'; break;
        case 'normal': delayTime = 30000; matchDescription = '⏱️ **Simulação normal** (30s por partida)'; break;
        case 'realista': delayTime = 6 * 60 * 1000; matchDescription = '🎮 **Simulação realista** (6 minutos reais por partida)'; break;
    }
    await interaction.editReply({ content: `🚀 **Iniciando torneio oficial "${nomeTorneio}"...**\n${matchDescription}\n⚽ As partidas começarão em instantes!` });

    // Buscar times inscritos no torneio
    const tournamentModel = require('../database/models/tournament');
    const torneio = await tournamentModel.getTournamentByName(nomeTorneio);
    if (!torneio) {
        return await interaction.followUp({ content: `❌ Torneio "${nomeTorneio}" não encontrado.`, ephemeral: true });
    }
    if (torneio.status !== 'upcoming') {
        return await interaction.followUp({ content: `❌ Este torneio não pode ser iniciado. Status atual: **${torneio.status}**.`, ephemeral: true });
    }
    const registrations = await tournamentModel.listRegistrations(torneio.id);
    // Permitir iniciar com qualquer quantidade, mas todos precisam ter 3 escalados e nenhum genérico
    const { getTeamById } = require('../database/models/team');
    const { getCardById } = require('../database/models/card');
    const buildCards = async (team) => {
        const gk = team.gk_card_id ? await getCardById(team.gk_card_id, team.owner_discord_id) : null;
        const vl = team.vl_card_id ? await getCardById(team.vl_card_id, team.owner_discord_id) : null;
        const pv = team.pv_card_id ? await getCardById(team.pv_card_id, team.owner_discord_id) : null;
        return {
            gk: gk ? { id: gk.id, player_name: gk.player_name || 'GK', avatar: gk.avatar || '🥅', overall_rating: gk.overall_rating || 50 } : { id: null, player_name: 'GK Genérico', avatar: '🥅', overall_rating: 50 },
            vl: vl ? { id: vl.id, player_name: vl.player_name || 'VL', avatar: vl.avatar || '⚽', overall_rating: vl.overall_rating || 50 } : { id: null, player_name: 'VL Genérico', avatar: '⚽', overall_rating: 50 },
            pv: pv ? { id: pv.id, player_name: pv.player_name || 'PV', avatar: pv.avatar || '🎯', overall_rating: pv.overall_rating || 50 } : { id: null, player_name: 'PV Genérico', avatar: '🎯', overall_rating: 50 }
        };
    };
    let invalidTeams = [];
    for (const reg of registrations) {
        const team = await getTeamById(reg.team_id);
        if (!team || !team.gk_card_id || !team.vl_card_id || !team.pv_card_id) {
            invalidTeams.push(reg.team_name + ' (time incompleto)');
            continue;
        }
        const cards = await buildCards(team);
        for (const pos of ['gk', 'vl', 'pv']) {
            if (cards[pos] && cards[pos].player_name && cards[pos].player_name.includes('Genérico')) {
                invalidTeams.push(reg.team_name + ` (jogador genérico em ${pos.toUpperCase()})`);
            }
        }
    }
    if (invalidTeams.length > 0) {
        return await interaction.followUp({ content: '❌ Os seguintes times não podem participar:\n' + invalidTeams.map(t => `- ${t}`).join('\n') + '\nTodos os times precisam ter 3 jogadores reais escalados.', ephemeral: true });
    }
    // Atualiza status para "ongoing"
    await tournamentModel.query('UPDATE tournaments SET status = ? WHERE id = ?', ['ongoing', torneio.id]);

    // Embaralhar times
    const shuffle = arr => arr.map(v => [Math.random(), v]).sort().map(a => a[1]);
    let teams = shuffle(registrations);

    // Função para simular uma partida entre dois times (busca escalação atualizada)
    const simulate = async (teamA, teamB, round, matchNum) => {
        await new Promise(res => setTimeout(res, delayTime));
        // Buscar escalação atualizada do banco
        const teamAObj = await getTeamById(teamA.team_id);
        const teamBObj = await getTeamById(teamB.team_id);
        const teamACards = await buildCards(teamAObj);
        const teamBCards = await buildCards(teamBObj);
        // Simulação fake: resultado aleatório
        const scoreA = Math.floor(Math.random() * 5);
        const scoreB = Math.floor(Math.random() * 5);
        let winner, loser;
        if (scoreA > scoreB) { winner = teamA; loser = teamB; }
        else if (scoreB > scoreA) { winner = teamB; loser = teamA; }
        else { // empate, sorteia
            winner = Math.random() < 0.5 ? teamA : teamB;
            loser = winner === teamA ? teamB : teamA;
        }
        return winner;
    };
    // Simulação do torneio
    let round = 1;
    const roundNames = ['Quartas de Final', 'Semifinal', 'Final'];
    while (teams.length > 1) {
        let winners = [];
        let roundName = roundNames[teams.length / 2 - 1] || `Rodada ${round}`;
        for (let i = 0; i < teams.length; i += 2) {
            const teamA = teams[i];
            const teamB = teams[i + 1];
            if (!teamB) { winners.push(teamA); continue; }
            const winner = await simulate(teamA, teamB, roundName, i / 2 + 1);
            winners.push(winner);
        }
        teams = winners;
        round++;
    }
    await interaction.followUp({ content: `🏆 **Campeão do torneio: ${teams[0].team_name}!** 🎉` });
    // Atualiza status para "finished"
    await tournamentModel.query('UPDATE tournaments SET status = ? WHERE id = ?', ['finished', torneio.id]);
}

// Criar torneio (só ADM)
async function criarTorneio(interaction) {
    // Verificar permissões de administrador
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return await interaction.reply({
            content: '❌ **ACESSO NEGADO!**\n🔒 Apenas administradores podem criar torneios.',
            ephemeral: true
        });
    }

    const nome = interaction.options.getString('nome');
    const data = interaction.options.getString('data');
    const horario = interaction.options.getString('horario');
    const formato = interaction.options.getString('formato') || 'knockout';
    const maxTimes = interaction.options.getInteger('max_times') || 8;
    const premio1 = interaction.options.getInteger('premio_1') || 1000;
    const premio2 = interaction.options.getInteger('premio_2') || 500;
    const premio3 = interaction.options.getInteger('premio_3') || 250;

    // ⚡ DEFER IMEDIATAMENTE
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [torneio/criar] Erro ao fazer defer:', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [torneio/criar] Falha ao notificar sobre defer:', replyErr);
        }
        return;
    }

    // Importa o model do torneio
    const tournamentModel = require('../database/models/tournament');
    try {
        // Tentar criar via API primeiro
        let success = false;
        try {
            const response = await fetch('http://localhost:3000/api/tournaments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: nome,
                    date: data,
                    time: horario,
                    format: formato,
                    max_teams: maxTimes,
                    prize_1st: premio1,
                    prize_2nd: premio2,
                    prize_3rd: premio3
                })
            });
            const result = await response.json();
            success = result.success;
        } catch (apiError) {
            console.warn('API não disponível, criando torneio local:', apiError.message);
        }

        // Se API funcionou, só mostra embed
        if (success) {
            const successEmbed = new EmbedBuilder()
                .setTitle('🏆 Torneio Criado!')
                .setDescription(`**${nome}** foi criado com sucesso!`)
                .addFields(
                    { name: '📅 Data', value: data, inline: true },
                    { name: '🕐 Horário', value: horario, inline: true },
                    { name: '⚽ Formato', value: formato, inline: true },
                    { name: '👥 Máx. Times', value: maxTimes.toString(), inline: true },
                    { name: '🥇 1º Lugar', value: `${premio1} 💜`, inline: true },
                    { name: '🥈 2º Lugar', value: `${premio2} 💜`, inline: true },
                    { name: '🥉 3º Lugar', value: `${premio3} 💜`, inline: true }
                )
                .setColor(0x00FF00)
                .setTimestamp();
            await interaction.editReply({ embeds: [successEmbed] });
        } else {
            // Fallback: criar no banco local
            try {
                // Garante que a tabela existe
                await tournamentModel.ensureTable();
                // Insere o torneio localmente
                await tournamentModel.query(
                    'INSERT INTO tournaments (name, date, time, format, max_teams, prize_1st, prize_2nd, prize_3rd, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [nome, data, horario, formato, maxTimes, premio1, premio2, premio3, 'upcoming']
                );
            } catch (dbErr) {
                console.error('Erro ao salvar torneio local:', dbErr);
            }
            await interaction.editReply({
                content: `✅ **Torneio "${nome}" criado localmente!**\n\n` +
                    `📅 **Data:** ${data}\n` +
                    `🕐 **Horário:** ${horario}\n` +
                    `⚽ **Formato:** ${formato}\n` +
                    `👥 **Máx. Times:** ${maxTimes}\n` +
                    `💰 **Prêmios:** 🥇${premio1} 🥈${premio2} 🥉${premio3} Purple Coins\n\n` +
                    '💡 **Use `/torneioembed` para criar um embed interativo!**'
            });
        }
    } catch (error) {
        console.error('Erro ao criar torneio:', error);
        await interaction.editReply({
            content: `❌ Erro ao criar torneio: ${error.message}`
        });
    }
}

// Mostrar torneio
async function mostrarTorneio(interaction) {
    // ⚡ DEFER IMEDIATAMENTE
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [torneio/mostrar] Erro ao fazer defer:', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [torneio/mostrar] Falha ao notificar sobre defer:', replyErr);
        }
        return;
    }

    const nomeTorneio = interaction.options.getString('nome');

    try {
        // Buscar torneio
        const response = await fetch(`http://localhost:3000/api/tournaments?name=${encodeURIComponent(nomeTorneio)}`);
        const result = await response.json();

        if (result.success && result.tournaments.length > 0) {
            const torneio = result.tournaments[0];

            const embed = new EmbedBuilder()
                .setTitle(`🏆 ${torneio.name}`)
                .setDescription('**Torneio de Haxball DreamTeam**')
                .addFields(
                    { name: '📅 Data', value: torneio.tournament_date, inline: true },
                    { name: '🕐 Horário', value: torneio.tournament_time, inline: true },
                    { name: '⚽ Formato', value: torneio.format, inline: true },
                    { name: '👥 Times', value: `${torneio.registered_teams || 0}/${torneio.max_players}`, inline: true },
                    { name: '🎖️ Status', value: torneio.status === 'open' ? '🟢 Aberto' : '🔴 Fechado', inline: true },
                    { name: '💰 Prêmios', value: `🥇 ${torneio.prize_1st}💜\n🥈 ${torneio.prize_2nd}💜\n🥉 ${torneio.prize_3rd}💜`, inline: true }
                )
                .setColor(0x7289DA)
                .setTimestamp()
                .setFooter({ text: 'Use os botões abaixo para se inscrever!' });

            const buttons = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId(`register_tournament_${torneio.id}`)
                        .setLabel('🎮 Inscrever Time')
                        .setStyle(ButtonStyle.Primary)
                        .setDisabled(torneio.status !== 'open'),
                    new ButtonBuilder()
                        .setCustomId(`view_participants_${torneio.id}`)
                        .setLabel('👥 Ver Participantes')
                        .setStyle(ButtonStyle.Secondary)
                );

            await interaction.editReply({
                embeds: [embed],
                components: [buttons]
            });

        } else {
            await interaction.editReply({
                content: `❌ **Torneio não encontrado!**\nO torneio "${nomeTorneio}" não existe.`
            });
        }

    } catch (error) {
        console.error('Erro ao buscar torneio:', error);
        await interaction.editReply({
            content: '❌ Erro ao buscar informações do torneio.'
        });
    }
}

// Iniciar torneio (só ADM)
async function iniciarTorneio(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return await interaction.reply({
            content: '❌ **ACESSO NEGADO!**\n🔒 Apenas administradores podem iniciar torneios.',
            ephemeral: true
        });
    }

    // ⚡ DEFER IMEDIATAMENTE
    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [torneio/simular] Erro ao fazer defer:', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [torneio/simular] Falha ao notificar sobre defer:', replyErr);
        }
        return;
    }

    const nomeTorneio = interaction.options.getString('nome');

    const velocidade = interaction.options.getString('velocidade') || 'rapido';

    let delayTime = 3000; // padrão: 3 segundos
    let matchDescription = '';

    switch (velocidade) {
        case 'instantaneo':
            delayTime = 1000; // 1 segundo
            matchDescription = '⚡ **Simulação instantânea**';
            break;
        case 'rapido':
            delayTime = 3000; // 3 segundos
            matchDescription = '🚀 **Simulação rápida** (3s por partida)';
            break;
        case 'normal':
            delayTime = 30000; // 30 segundos = meio minuto por partida
            matchDescription = '⏱️ **Simulação normal** (30s por partida)';
            break;
        case 'realista':
            delayTime = 6 * 60 * 1000; // 6 minutos reais
            matchDescription = '🎮 **Simulação realista** (6 minutos reais por partida)';
            break;
    }

    await interaction.editReply({
        content: `🚀 **Iniciando simulação do torneio "${nomeTorneio}"...**\n${matchDescription}\n⚽ As partidas começarão em instantes!`
    });


    // Simular partida usando o simulador melhorado
    setTimeout(async () => {
        // Converter estrutura dos times para o formato do simulador
        const team1Cards = {
            gk: { player_name: "Alpha GK", avatar: "🥅", overall_rating: teams[0].gk_card.overall_rating, stats: teams[0].gk_card },
            vl: { player_name: "Alpha VL", avatar: "⚽", overall_rating: teams[0].vl_card.overall_rating, stats: teams[0].vl_card },
            pv: { player_name: "Alpha PV", avatar: "🎯", overall_rating: teams[0].pv_card.overall_rating, stats: teams[0].pv_card }
        };

        const team2Cards = {
            gk: { player_name: "Beta GK", avatar: "🥅", overall_rating: teams[1].gk_card.overall_rating, stats: teams[1].gk_card },
            vl: { player_name: "Beta VL", avatar: "⚽", overall_rating: teams[1].vl_card.overall_rating, stats: teams[1].vl_card },
            pv: { player_name: "Beta PV", avatar: "🎯", overall_rating: teams[1].pv_card.overall_rating, stats: teams[1].pv_card }
        };

        // Enviar embed inicial e começar replay em tempo real
        const initialEmbed = new EmbedBuilder()
            .setTitle(`⚽ Partida: ${teams[0].name} vs ${teams[1].name}`)
            .setDescription(`**${teams[0].name}** 0 x 0 **${teams[1].name}**`)
            .addFields(
                { name: '📝 Eventos da Partida', value: 'Aguardando o início da partida...', inline: false },
                { name: '⏱️ Duração', value: '—', inline: true }
            )
            .setColor(0x7289DA)
            .setTimestamp();

        const sent = await interaction.followUp({ embeds: [initialEmbed] });

        // escolher velocidade de replay (ms por evento)
        let stepMs = 1000;
        switch (velocidade) {
            case 'instantaneo': stepMs = 50; break;
            case 'rapido': stepMs = 200; break;
            case 'normal': stepMs = 800; break;
            case 'realista': stepMs = 1000; break;
        }

        // replay em tempo real usando simulateMatchRealtime
        simulateMatchRealtime(team1Cards, team2Cards, teams[0].name, teams[1].name, (update) => {
            try {
                // manter apenas últimas 10 linhas para o embed
                const allEvents = update.total.events.slice(0, update.index + 1);
                const recent = allEvents.slice(Math.max(0, allEvents.length - 10));

                const embed = new EmbedBuilder()
                    .setTitle(`⚽ Partida: ${teams[0].name} vs ${teams[1].name}`)
                    .setDescription(`**${teams[0].name}** ${update.score.team1} x ${update.score.team2} **${teams[1].name}**`)
                    .addFields(
                        { name: '📝 Eventos da Partida', value: recent.length > 0 ? recent.join('\n') : 'Sem eventos ainda', inline: false },
                        { name: '⏱️ Duração', value: update.total.duration + (update.total.overtime ? ' (Com Prorrogação!)' : ''), inline: true }
                    )
                    .setColor(update.total.winner === 'draw' ? 0xFFFF00 : 0x00FF00)
                    .setTimestamp();

                // editar a mensagem original (não await para não bloquear o replay)
                try { sent.edit({ embeds: [embed] }).catch(() => { }); } catch (e) { }
            } catch (err) {
                // ignore errors de edição
            }
        }, { stepMs }).catch(err => console.error('Erro no replay da partida:', err));
    }, delayTime);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('torneio')
        .setDescription('Sistema de torneios HaxBall DreamTeam')
        .addSubcommand(subcommand =>
            subcommand
                .setName('criar')
                .setDescription('Criar um novo torneio (apenas ADM)')
                .addStringOption(option =>
                    option.setName('nome')
                        .setDescription('Nome do torneio')
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('data')
                        .setDescription('Data do torneio (YYYY-MM-DD)')
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('horario')
                        .setDescription('Horário do torneio (HH:MM)')
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('formato')
                        .setDescription('Formato do torneio')
                        .addChoices(
                            { name: 'Mata-mata', value: 'knockout' },
                            { name: 'Grupos', value: 'groups' },
                            { name: 'Liga', value: 'league' }
                        ))
                .addIntegerOption(option =>
                    option.setName('max_times')
                        .setDescription('Número máximo de times (padrão: 8)')
                        .setMinValue(4)
                        .setMaxValue(32))
                .addIntegerOption(option =>
                    option.setName('premio_1')
                        .setDescription('Prêmio 1º lugar em Purple Coins (padrão: 1000)')
                        .setMinValue(0))
                .addIntegerOption(option =>
                    option.setName('premio_2')
                        .setDescription('Prêmio 2º lugar em Purple Coins (padrão: 500)')
                        .setMinValue(0))
                .addIntegerOption(option =>
                    option.setName('premio_3')
                        .setDescription('Prêmio 3º lugar em Purple Coins (padrão: 250)')
                        .setMinValue(0))
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('mostrar')
                .setDescription('Mostrar informações de um torneio')
                .addStringOption(option =>
                    option.setName('nome')
                        .setDescription('Nome do torneio')
                        .setRequired(true))
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName('iniciar')
                .setDescription('Iniciar simulação de um torneio (apenas ADM)')
                .addStringOption(option =>
                    option.setName('nome')
                        .setDescription('Nome do torneio')
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('velocidade')
                        .setDescription('Velocidade da simulação')
                        .addChoices(
                            { name: '⚡ Instantâneo (1s)', value: 'instantaneo' },
                            { name: '🚀 Rápido (3s) - Recomendado', value: 'rapido' },
                            { name: '⏱️ Normal (30s)', value: 'normal' },
                            { name: '🎮 Realista (6min reais)', value: 'realista' }
                        ))
        ),
    execute: torneio
};