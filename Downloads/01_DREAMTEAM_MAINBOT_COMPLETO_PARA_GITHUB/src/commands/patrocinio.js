'use strict';

const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { getTeamByOwner } = require('../database/models/team');
const patrocinio = require('../utils/patrocinioV2');

function money(value) {
    return Number(value || 0).toLocaleString('pt-BR');
}

function buildSponsorField(offer, index, isPinned = false) {
    const sponsor = patrocinio.getSponsor(offer.code);
    const title = `${index + 1}. ${sponsor.name}${isPinned ? ' · renovar contrato' : ''}`;
    return {
        name: title.slice(0, 256),
        // Na escolha, mostrar SOMENTE a habilidade especial. Os bônus fixos,
        // chances e modificadores condicionais permanecem internos ao motor.
        value: `**${sponsor.title}**\n✨ **Habilidade especial:** ${sponsor.specialPublic}\n\n📜 **10 desafios concluídos** · recompensa deste contrato: **${money(offer.rewardPc)} PC**`,
        inline: false
    };
}

function buildOffersEmbed(team, offers, pinnedCode, state) {
    const { rerollsRemaining, freeCurrentAvailable } = state;
    return new EmbedBuilder()
        .setColor(0x7C3AED)
        .setTitle('🏢 CONTRATOS DE ELITE · PROPOSTAS')
        .setDescription(
            `Seu time **${team.name}** recebeu três propostas de **10 partidas concluídas de /desafiar**. ` +
            'Os bônus de atributos, chances e valores internos ficam ocultos: veja somente a identidade e a habilidade especial.'
        )
        .addFields(offers.map((offer, index) => buildSponsorField(offer, index, Boolean(pinnedCode && freeCurrentAvailable && index === 0))))
        .addFields({
            name: '🔄 Trocas disponíveis',
            value: `**${rerollsRemaining}/2** rerolls livres${pinnedCode ? ` · Troca da renovação: **${freeCurrentAvailable ? 'grátis disponível' : 'usada'}**` : ''}.`,
            inline: false
        })
        .addFields({
            name: '💜 Bônus por partida',
            value: 'Vitória: **+4 a +9 PC** · Derrota: **+3 a +7 PC**. Bônus separado da recompensa normal.',
            inline: false
        })
        .setFooter({ text: pinnedCode
            ? 'A opção 1 começa com o patrocinador do último contrato concluído. Você pode renová-lo ou trocar de marca.'
            : 'Primeiro contrato: 3 ofertas, até 2 rerolls no total.' });
}

function buildOfferComponents(teamId, offers, pinnedCode, state) {
    const select = new StringSelectMenuBuilder()
        .setCustomId(`patrocinio_select_v2_${teamId}`)
        .setPlaceholder('🏢 Escolha uma proposta para assinar')
        .addOptions(offers.map((offer, index) => {
            const sponsor = patrocinio.getSponsor(offer.code);
            return {
                label: `${index + 1}. ${sponsor.name}`.slice(0, 100),
                description: sponsor.specialPublic.slice(0, 100),
                value: offer.code
            };
        }));
    const rows = [new ActionRowBuilder().addComponents(select)];
    const slots = [];
    for (let slot = 0; slot < offers.length; slot++) {
        if (pinnedCode && slot === 0 && state.freeCurrentAvailable) {
            slots.push({ slot, free: true });
        } else if (state.rerollsRemaining > 0) {
            slots.push({ slot, free: false });
        }
    }
    if (slots.length) {
        rows.push(new ActionRowBuilder().addComponents(slots.map(({ slot, free }) => new ButtonBuilder()
            .setCustomId(`patrocinio_reroll_v2_${teamId}_${slot}`)
            .setLabel(free ? '🔄 Trocar atual (grátis)' : `🔄 Trocar ${slot + 1} (${state.rerollsRemaining}/2)`)
            .setStyle(ButtonStyle.Secondary))));
    }
    return rows;
}

// Helper puro: deixa as regras de reroll testáveis sem Discord/Supabase.
function rerollOfferForSlot(offers, pinnedCode, state, slot, rng = Math.random) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= offers.length) return null;
    const free = Boolean(pinnedCode && slot === 0 && state.freeCurrentAvailable);
    if (!free && state.rerollsRemaining <= 0) return null;
    const updated = free
        ? patrocinio.rerollCurrentOfferPackage(offers, rng)
        : patrocinio.rerollOfferPackageAt(offers, null, slot, rng);
    if (updated[slot].code === offers[slot].code) return null;
    return {
        offers: updated,
        rerollsRemaining: free ? state.rerollsRemaining : state.rerollsRemaining - 1,
        freeCurrentAvailable: free ? false : state.freeCurrentAvailable
    };
}

function buildActiveContractEmbed(team, contract, sponsor) {
    const progress = Number(contract.matches_completed || 0);
    const goal = Number(contract.match_goal || patrocinio.MIN_CONTRACT_MATCHES);
    const reward = Number(contract.reward_pc || 0);
    const penalty = Math.ceil(reward * 0.60);
    return new EmbedBuilder()
        .setColor(0x16A34A)
        .setTitle('🏢 SEU CONTRATO DE PATROCÍNIO')
        .setDescription(`**${team.name}** é patrocinado por **${sponsor.name}**. Os efeitos estão ativos em /desafiar, /amistoso e /torre.`)
        .addFields(
            { name: '📈 Progresso', value: `**${progress}/${goal}** desafios concluídos`, inline: true },
            { name: '💰 Recompensa prometida', value: `**${money(reward)} PC**`, inline: true },
            { name: '⚠️ Rescisão', value: `Multa de **${money(penalty)} PC** (60% da recompensa prometida)`, inline: true },
            { name: '🎁 Foco do patrocínio', value: sponsor.focus || 'Benefícios em campo', inline: false },
            { name: '✨ Habilidade especial', value: sponsor.specialPublic || 'Efeito especial ativo.', inline: false },
            { name: '🪙 Bônus por partida', value: 'Vitória: **+4 a +9 PC** · Derrota: **+3 a +7 PC**. A IA recebe os efeitos, mas nunca recebe PC nem progride em contratos.', inline: false }
        )
        .setFooter({ text: 'Somente partidas concluídas de /desafiar avançam o contrato.' });
}

function buildActiveComponents(teamId) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`patrocinio_rescind_v2_${teamId}`).setLabel('Rescindir contrato').setStyle(ButtonStyle.Danger)
    )];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('patrocinio')
        .setDescription('🏢 Consulte, contrate, renove ou rescinda seu Patrocínio de Elite.'),

    async execute(interaction) {
        try {
            await interaction.deferReply({ ephemeral: true });
            const team = await getTeamByOwner(interaction.user.id);
            if (!team?.id) {
                return interaction.editReply({ content: '❌ Você ainda não possui um time cadastrado. Use `/registrartime` primeiro.' });
            }

            const active = await patrocinio.getActiveContractForTeam(team.id);
            let message;
            let collector;

            if (active) {
                const sponsor = patrocinio.getSponsor(active.sponsor_code);
                if (!sponsor) throw new Error('O patrocinador do contrato ativo não existe no catálogo V2. Aplique a migração do Supabase.');
                await interaction.editReply({ embeds: [buildActiveContractEmbed(team, active, sponsor)], components: buildActiveComponents(team.id) });
                message = await interaction.fetchReply();
                collector = message.createMessageComponentCollector({ time: 15 * 60 * 1000, filter: component => component.user.id === interaction.user.id });
                collector.on('collect', async component => {
                    try {
                        if (await require('../utils/liveMatchGuard').denyIfPlaying(component)) return;
                        if (component.customId === `patrocinio_rescind_v2_${team.id}`) {
                            const confirmEmbed = new EmbedBuilder()
                                .setColor(0xDC2626)
                                .setTitle('⚠️ CONFIRMAR RESCISÃO')
                                .setDescription(`Você está prestes a encerrar **${sponsor.name}**. A multa será de **${money(Math.ceil(Number(active.reward_pc || 0) * 0.60))} PC**. O progresso do contrato será perdido e os benefícios serão removidos.`);
                            const row = new ActionRowBuilder().addComponents(
                                new ButtonBuilder().setCustomId(`patrocinio_confirm_rescind_v2_${team.id}`).setLabel('Confirmar rescisão').setStyle(ButtonStyle.Danger),
                                new ButtonBuilder().setCustomId(`patrocinio_cancel_rescind_v2_${team.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
                            );
                            await component.update({ embeds: [confirmEmbed], components: [row] });
                            return;
                        }
                        if (component.customId === `patrocinio_cancel_rescind_v2_${team.id}`) {
                            await component.update({ embeds: [buildActiveContractEmbed(team, active, sponsor)], components: buildActiveComponents(team.id) });
                            return;
                        }
                        if (component.customId === `patrocinio_confirm_rescind_v2_${team.id}`) {
                            const result = await patrocinio.rescindSponsorContract({ teamId: team.id, ownerDiscordId: interaction.user.id });
                            await component.update({ content: `✅ Contrato rescindido. Multa paga: **${money(result.penalty)} PC**. Seu time pode receber novas propostas usando \`/patrocinio\`.`, embeds: [], components: [] });
                            collector.stop('rescinded');
                        }
                    } catch (error) {
                        await component.reply({ content: `❌ ${error.message}`, ephemeral: true }).catch(() => {});
                    }
                });
                collector.on('end', async (_collected, reason) => {
                    if (reason === 'time' || reason === 'rescinded') return;
                });
                return;
            }

            let session = await patrocinio.getOrCreateSponsorOfferSession(team);
            let offers = session.offers;
            let pinnedCode = session.pinnedCode;
            const state = () => ({ rerollsRemaining: session.rerollsRemaining, freeCurrentAvailable: session.freeCurrentAvailable });
            await interaction.editReply({
                embeds: [buildOffersEmbed(team, offers, pinnedCode, state())],
                components: buildOfferComponents(team.id, offers, pinnedCode, state())
            });
            message = await interaction.fetchReply();
            collector = message.createMessageComponentCollector({ time: 15 * 60 * 1000, filter: component => component.user.id === interaction.user.id });
            let processing = false;
            collector.on('collect', async component => {
                if (await require('../utils/liveMatchGuard').denyIfPlaying(component)) return;
                if (processing) {
                    await component.reply({ content: '⌛ Uma ação já está sendo processada.', ephemeral: true }).catch(() => {});
                    return;
                }
                processing = true;
                try {
                    const rerollPrefix = `patrocinio_reroll_v2_${team.id}_`;
                    if (component.isButton() && component.customId.startsWith(rerollPrefix)) {
                        const slotText = component.customId.slice(rerollPrefix.length);
                        const slot = /^\d+$/.test(slotText) ? Number(slotText) : -1;
                        // A transação do banco decrementa os rerolls: reabrir o comando
                        // ou clicar em botões antigos nunca repõe as duas trocas.
                        session = await patrocinio.rerollSponsorOfferSession(team.id, interaction.user.id, slot, session);
                        offers = session.offers;
                        pinnedCode = session.pinnedCode;
                        await component.update({
                            embeds: [buildOffersEmbed(team, offers, pinnedCode, state())],
                            components: buildOfferComponents(team.id, offers, pinnedCode, state())
                        });
                        return;
                    }
                    if (component.isStringSelectMenu() && component.customId === `patrocinio_select_v2_${team.id}`) {
                        const sponsorCode = component.values[0];
                        const selectedOffer = offers.find(offer => offer.code === sponsorCode);
                        if (!selectedOffer) {
                            await component.reply({ content: '❌ Essa proposta não está mais disponível. Abra `/patrocinio` novamente.', ephemeral: true });
                            return;
                        }
                        const result = await patrocinio.startSponsorContract({ teamId: team.id, ownerDiscordId: interaction.user.id, sponsorCode, rewardPc: selectedOffer.rewardPc });
                        await component.update({
                            content: `✅ **Contrato assinado: ${result.sponsor.name}**\n\nSeu contrato dura **${result.matchesGoal} partidas concluídas de /desafiar**. Ao concluir, você recebe **${money(result.rewardPc)} PC**. Os efeitos já estão ativos em /desafiar, /amistoso e /torre.\n\nBônus de partida: vitória **+4 a +9 PC** · derrota **+3 a +7 PC**.`,
                            embeds: [], components: []
                        });
                        collector.stop('contract_started');
                    }
                } catch (error) {
                    await component.reply({ content: `❌ ${error.message}`, ephemeral: true }).catch(() => {});
                } finally {
                    processing = false;
                }
            });
            collector.on('end', async (_collected, reason) => {
                if (reason === 'time') {
                    try { await message.edit({ components: [] }); } catch (_) { }
                }
            });
        } catch (error) {
            console.error('[patrocinioV2] Erro no comando:', error);
            const text = `❌ Não foi possível abrir o Patrocínio V2: ${error.message}`;
            if (interaction.deferred || interaction.replied) await interaction.editReply({ content: text, embeds: [], components: [] }).catch(() => {});
            else await interaction.reply({ content: text, ephemeral: true }).catch(() => {});
        }
    }
};

// Helpers puros para verificar a interface de contratação sem Discord/Supabase reais.
module.exports.__test = { buildSponsorField, buildOffersEmbed, buildOfferComponents, rerollOfferForSlot, buildActiveContractEmbed };
