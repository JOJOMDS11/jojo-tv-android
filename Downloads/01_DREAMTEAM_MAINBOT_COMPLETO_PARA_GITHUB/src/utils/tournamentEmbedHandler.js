// Handler para interações de botões do torneioembed
const { EmbedBuilder } = require('discord.js');



// Usar banco de dados para inscrições
const Tournament = require('../database/models/tournament');
const Team = require('../database/models/team');
const Card = require('../database/models/card');

async function handleTournamentEmbedInteraction(interaction) {
    if (!interaction.isButton()) return false;

    const { customId } = interaction;
    // Verificar se é uma interação de torneio
    if (!customId.startsWith('inscricao_torneio_') &&
        !customId.startsWith('participantes_torneio_') &&
        !customId.startsWith('regras_torneio_')) {
        return false;
    }

    try {
        const tournamentName = customId.split('_').slice(2).join('_');
        if (customId.startsWith('inscricao_torneio_')) {
            await handleTournamentRegistration(interaction, tournamentName);
        } else if (customId.startsWith('participantes_torneio_')) {
            await handleShowParticipants(interaction, tournamentName);
        } else if (customId.startsWith('regras_torneio_')) {
            await handleShowRules(interaction, tournamentName);
        }
        return true;
    } catch (error) {
        console.error('Erro no handler do tourneioembed:', error);
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: '❌ Erro ao processar sua solicitação. Tente novamente.',
                ephemeral: true
            });
        }
        return true;
    }
}


async function handleTournamentRegistration(interaction, tournamentName) {
    const userId = interaction.user.id;

    try {
        // Buscar torneio pelo nome
        const tournament = await Tournament.getTournamentByName(tournamentName);
        if (!tournament) {
            return await interaction.reply({
                content: '❌ Torneio não encontrado.',
                ephemeral: true
            });
        }

        // Verificar se o torneio ainda aceita inscrições
        if (tournament.status !== 'upcoming') {
            return await interaction.reply({
                content: '❌ As inscrições para este torneio já foram encerradas.',
                ephemeral: true
            });
        }

        // Verificar se o usuário tem um time registrado
        const userTeam = await Team.getTeamByOwner(userId);
        if (!userTeam) {
            return await interaction.reply({
                content: '❌ Você não possui um time registrado.\n\n' +
                    '💡 Use o comando `/registrartime` para criar seu time primeiro.',
                ephemeral: true
            });
        }

        // Verificar se o time está completo (tem GK, VL, PV) e não são genéricos
        if (!userTeam.gk_card_id || !userTeam.vl_card_id || !userTeam.pv_card_id) {
            return await interaction.reply({
                content: '❌ Seu time não está completo!\n\n' +
                    '💡 Você precisa escalar todos os jogadores (GK, VL, PV) antes de se inscrever.\n' +
                    'Use o comando `/escalar` para completar seu time.',
                ephemeral: true
            });
        }

        // Verificar se as cartas não são genéricas
        try {
            const gkCard = await Card.getCardById(userTeam.gk_card_id, userId);
            const vlCard = await Card.getCardById(userTeam.vl_card_id, userId);
            const pvCard = await Card.getCardById(userTeam.pv_card_id, userId);

            const genericChecks = [];
            if (!gkCard || !gkCard.template_id || (gkCard.player_name && gkCard.player_name.includes('Genérico'))) {
                genericChecks.push('GK');
            }
            if (!vlCard || !vlCard.template_id || (vlCard.player_name && vlCard.player_name.includes('Genérico'))) {
                genericChecks.push('VL');
            }
            if (!pvCard || !pvCard.template_id || (pvCard.player_name && pvCard.player_name.includes('Genérico'))) {
                genericChecks.push('PV');
            }

            if (genericChecks.length > 0) {
                return await interaction.reply({
                    content: `❌ Seu time tem jogadores genéricos nas posições: ${genericChecks.join(', ')}\n\n` +
                        '💡 Você precisa substituir todos os jogadores genéricos por cartas reais antes de se inscrever.\n' +
                        'Use o comando `/escalar` para trocar os jogadores.',
                    ephemeral: true
                });
            }
        } catch (error) {
            console.error('Erro ao verificar cartas:', error);
            return await interaction.reply({
                content: '❌ Erro ao verificar suas cartas. Tente novamente.',
                ephemeral: true
            });
        }

        // Verificar se já está inscrito
        const registrations = await Tournament.listRegistrations(tournament.id);
        const existingRegistration = registrations.find(reg => reg.team_id === userTeam.id);
        if (existingRegistration) {
            return await interaction.reply({
                content: '❌ Você já está inscrito neste torneio com seu time!',
                ephemeral: true
            });
        }

        // Verificar limite de participantes
        const currentRegistrations = await Tournament.countRegistrations(tournament.id);
        if (currentRegistrations >= tournament.max_teams) {
            return await interaction.reply({
                content: '❌ O torneio já atingiu o limite máximo de participantes.',
                ephemeral: true
            });
        }

        // Fazer inscrição
        await Tournament.registerTeam(tournament.id, userTeam.id, userId);

        // Atualizar o embed original com o novo contador de inscrições
        try {
            const updatedRegistrations = await Tournament.listRegistrations(tournament.id);
            const currentCount = updatedRegistrations.length;

            // Buscar a mensagem original para editar
            const channel = interaction.channel;
            const messages = await channel.messages.fetch({ limit: 50 });
            const tournamentMessage = messages.find(msg =>
                msg.embeds.length > 0 &&
                msg.embeds[0].title &&
                msg.embeds[0].title.includes(tournamentName.replace(/_/g, ' '))
            );

            if (tournamentMessage) {
                const originalEmbed = tournamentMessage.embeds[0];
                const updatedEmbed = EmbedBuilder.from(originalEmbed);

                // Atualizar o campo de vagas
                const fields = updatedEmbed.data.fields;
                const vagasField = fields.find(field => field.name === '👥 Vagas');
                if (vagasField) {
                    vagasField.value = `${currentCount}/${tournament.max_teams} times`;
                }

                await tournamentMessage.edit({
                    embeds: [updatedEmbed],
                    components: tournamentMessage.components
                });
            }
        } catch (updateError) {
            console.error('Erro ao atualizar embed:', updateError);
            // Não falhar a inscrição por causa do erro na atualização do embed
        }

        const embed = new EmbedBuilder()
            .setTitle('✅ INSCRIÇÃO CONFIRMADA!')
            .setDescription(`🏆 **${tournamentName.replace(/_/g, ' ')}**`)
            .addFields(
                { name: '👤 Jogador', value: `<@${userId}>`, inline: true },
                { name: '⚽ Time', value: userTeam.name, inline: true },
                { name: '📊 Status', value: 'Inscrito com sucesso!', inline: false }
            )
            .setColor(0x2ECC71)
            .setTimestamp()
            .setFooter({
                text: 'Boa sorte no torneio!',
                iconURL: interaction.client.user.displayAvatarURL()
            });

        await interaction.reply({
            embeds: [embed],
            ephemeral: true
        });

    } catch (error) {
        console.error('Erro ao processar inscrição:', error);
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: '❌ Erro ao processar sua inscrição. Tente novamente.',
                ephemeral: true
            });
        }
    }
}


async function handleShowParticipants(interaction, tournamentName) {
    // Buscar torneio pelo nome (slug)
    const tournament = await Tournament.getTournamentByName(tournamentName);
    if (!tournament) {
        return await interaction.reply({
            content: '❌ Torneio não encontrado.',
            ephemeral: true
        });
    }
    const registrations = await Tournament.listRegistrations(tournament.id);
    if (registrations.length === 0) {
        return await interaction.reply({
            content: '📋 **Nenhum participante inscrito ainda**\n\n' +
                '🎮 Seja o primeiro a se inscrever!\n' +
                '💡 Clique no botão "Inscrever Meu Time" para participar',
            ephemeral: true
        });
    }
    const participantsList = registrations.map((reg, index) => {
        return `${index + 1}. <@${reg.owner_discord_id}>`;
    }).join('\n');
    const embed = new EmbedBuilder()
        .setTitle('👥 PARTICIPANTES DO TORNEIO')
        .setDescription(`🏆 **${tournamentName.replace(/_/g, ' ')}**`)
        .addFields(
            { name: '📋 Lista de Inscritos', value: participantsList, inline: false },
            { name: '📊 Total', value: `${registrations.length} jogadores inscritos`, inline: true }
        )
        .setColor(0x3498DB)
        .setTimestamp();
    await interaction.reply({
        embeds: [embed],
        ephemeral: true
    });
}

async function handleShowRules(interaction, tournamentName) {
    const embed = new EmbedBuilder()
        .setTitle('📋 REGRAS DO TORNEIO')
        .setDescription(`🏆 **${tournamentName.replace(/_/g, ' ')}**`)
        .addFields(
            {
                name: '🎯 Requisitos para Participar',
                value: '• Time completo escalado (GK, VL, PV)\n• Estar registrado no sistema\n• Respeitar fair play',
                inline: false
            },
            {
                name: '⚽ Formato das Partidas',
                value: '• Partidas de 6 minutos\n• Sistema de eliminação\n• Simulação automática',
                inline: false
            },
            {
                name: '🏆 Sistema de Premiação',
                value: '• Purple Coins para os primeiros colocados\n• Prêmios distribuídos automaticamente\n• Ranking de participação',
                inline: false
            },
            {
                name: '⚠️ Regras de Conduta',
                value: '• Respeito entre jogadores\n• Proibido trapaças ou bugs\n• Decisões da administração são finais',
                inline: false
            }
        )
        .setColor(0xE74C3C)
        .setTimestamp()
        .setFooter({
            text: 'Divirta-se e boa sorte!',
            iconURL: interaction.client.user.displayAvatarURL()
        });

    await interaction.reply({
        embeds: [embed],
        ephemeral: true
    });
}

module.exports = {
    handleTournamentEmbedInteraction,
    handleTournamentRegistration,
    handleShowParticipants,
    handleShowRules
};
