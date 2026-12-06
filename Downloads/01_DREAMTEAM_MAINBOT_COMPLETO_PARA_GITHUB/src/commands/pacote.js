const { generateCard } = require('../utils/cardGenerator');
const { createCard } = require('../database/models/card');
const { checkCooldown, setCooldown } = require('../utils/cooldowns');
const { RARITY_COLORS } = require('../utils/rarity');
const { convertAvatarCode } = require('../utils/avatarConverter');
const { SlashCommandBuilder, AttachmentBuilder, MessageFlags } = require('discord.js');
const { generatePackImage } = require('../utils/simpleImageGenerator');
const { query } = require('../database/connection');
const { getTeamByOwner } = require('../database/models/team');
const { buildReminderRow } = require('./lembrete');


// Cooldowns diferenciados
const PACK_COOLDOWN_DEFAULT = 2.5 * 60 * 60 * 1000; // 2h30
const PACK_COOLDOWN_BOOSTER_SUB = 2 * 60 * 60 * 1000; // 2h
const PACK_COOLDOWN_PURPLE = 1.67 * 60 * 60 * 1000; // 1h40 aprox

// IDs dos cargos oficiais (global)
const PURPLE_ROLE_ID = '1187805077390495855';
const BOOSTER_ROLE_ID = '1134615671112732823';
const TWITCH_SUB_ROLE_IDS = [
    '1353816799463997560',
    '1412879676640334018',
    '1415815771270942770'
];

async function getUserPackCooldown(interaction) {
    const userId = interaction.user.id;
    let hasPurple = false;
    let hasBoosterOrSub = false;
    // Checa os dois servidores oficiais
    const guildIds = ['1053695613335781446', '1151125012879769740'];
    for (const guildId of guildIds) {
        const guild = interaction.client.guilds.cache.get(guildId);
        if (!guild) continue;
        let member;
        try {
            member = await guild.members.fetch(userId);
        } catch (e) { member = null; }
        if (member) {
            if (member.roles.cache.has(PURPLE_ROLE_ID)) hasPurple = true;
            if (member.roles.cache.has(BOOSTER_ROLE_ID)) hasBoosterOrSub = true;
            if (TWITCH_SUB_ROLE_IDS.some(roleId => member.roles.cache.has(roleId))) hasBoosterOrSub = true;
        }
    }
    if (hasPurple) return PACK_COOLDOWN_PURPLE;
    if (hasBoosterOrSub) return PACK_COOLDOWN_BOOSTER_SUB;
    return PACK_COOLDOWN_DEFAULT;
}

function buildPackCooldownContent(timeLeft, userPackCooldown) {
    const totalSeconds = Math.ceil(timeLeft / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    let timeString = '';
    if (hours > 0) timeString += `${hours}h`;
    if (minutes > 0) timeString += `${timeString ? ' ' : ''}${minutes}min`;
    if (seconds > 0 && hours === 0) timeString += `${timeString ? ' ' : ''}${seconds}s`;

    let extraMsg = '';
    if (userPackCooldown === PACK_COOLDOWN_DEFAULT) {
        extraMsg = '\n💡 Você sabia? Se for Sub na [Twitch do JOJOS](<https://www.twitch.tv/jphmdx>), Booster ou Purple (cargos oficiais do servidor oficial), o tempo de espera do /pacote é reduzido! Para Sub, vincule sua conta Twitch com o Discord para receber o cargo automaticamente.\nDiscord oficial: <https://discord.com/invite/aZdM3t86ZW>';
    }
    const ofertaPrime = '\n💎 **OFERTA POR TEMPO LIMITADO [LOJA](<https://jojovendas.vercel.app/>) :** Carta Prime por apenas R$1,99!';
    return `⏰ **Cooldown ativo!**\n` +
        `🎁 Próximo pacote disponível em: **${timeString}**\n` +
        `💡 *Pacotes contêm 3 cartas aleatórias!* A /torre também pode liberar pacotes de chefe e cartas extras.${extraMsg}${ofertaPrime}`;
}

async function replyOnlyToUserAfterDefer(interaction, content, components = []) {
    try {
        await interaction.deleteReply();
    } catch (deleteErr) {
        console.warn('[pacote] Não foi possível apagar a resposta pública:', deleteErr?.message || deleteErr);
    }
    return interaction.followUp({ content, components, flags: MessageFlags.Ephemeral });
}

async function getPackCooldownWithTimeout(interaction, timeoutMs) {
    let timer;
    try {
        return await Promise.race([
            getUserPackCooldown(interaction),
            new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })
        ]);
    } catch (err) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

const pacote = async function (interaction) {
    const earlyCooldown = await getPackCooldownWithTimeout(interaction, 1200);
    if (earlyCooldown) {
        const earlyCheck = checkCooldown(interaction.user.id, 'pack', earlyCooldown);
        if (!earlyCheck.canUse) {
            try {
                return await interaction.reply({
                    content: buildPackCooldownContent(earlyCheck.timeLeft, earlyCooldown),
                    components: [buildReminderRow('pacote', interaction.user.id, Date.now() + earlyCheck.timeLeft)],
                    flags: MessageFlags.Ephemeral
                });
            } catch (earlyErr) {
                console.error('❌ [pacote] Erro ao responder cooldown:', earlyErr?.message || earlyErr);
                return;
            }
        }
    }

    let deferred = false;
    try {
        await interaction.deferReply();
        deferred = true;
    } catch (deferErr) {
        console.error('❌ [pacote] Erro ao fazer defer (interação expirou?):', deferErr?.message || deferErr);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('❌ [pacote] Falha ao notificar sobre defer:', replyErr);
        }
        return; // Early return se defer falhar
    }

    try {
        const userId = interaction.user.id;

        // O pacote grátis só pode ser aberto por quem já registrou um time.
        // A verificação vem antes do cooldown para não consumir a tentativa.
        const registeredTeam = await getTeamByOwner(userId);
        if (!registeredTeam || !registeredTeam.id) {
            return replyOnlyToUserAfterDefer(interaction, '⚽ Você precisa registrar seu time antes de abrir pacotes! Use `/registrartime` e depois volte para `/pacote`, `/obter` ou `/torre`.');
        }

        // Verificar cooldown personalizado
        const userPackCooldown = await getUserPackCooldown(interaction);
        const cooldownCheck = checkCooldown(userId, 'pack', userPackCooldown);
        if (!cooldownCheck.canUse) {
            return replyOnlyToUserAfterDefer(
                interaction,
                buildPackCooldownContent(cooldownCheck.timeLeft, userPackCooldown),
                [buildReminderRow('pacote', userId, Date.now() + cooldownCheck.timeLeft)]
            );
        }

        // Gerar 3 cartas aleatórias usando templates
        const cards = [];
        try {
            const { getCardById } = require('../database/models/card');
            
            for (let i = 0; i < 3; i++) {
                const card = await generateCard();
                if (card) {
                    // Salvar carta no banco e pegar o ID
                    const dadosCarta = {
                        discord_id: userId,
                        template_id: card.template_id,
                        player_name: card.player_name,
                        position: card.position,
                        avatar: card.avatar,
                        rarity: card.rarity,
                        overall_rating: card.overall,
                        source: 'pacote',
                        rolarPrimeEspecial: true,
                        stats: card.stats || {},
                        colecao_id: card.colecao_id || null
                    };
                    const cardId = await createCard(dadosCarta);
                    card.especial = Boolean(dadosCarta.primeEspecial);

                    // Validar se a carta foi criada
                    if (!cardId) {
                        console.warn('Aviso: carta não foi criada, pulando...');
                        continue;
                    }

                    // Buscar carta completa com dados da coleção
                    const fullCard = await getCardById(cardId, userId);
                    if (fullCard) {
                        card.colecao_nome = fullCard.colecao_nome;
                        card.colecao_icone = fullCard.colecao_icone;
                        card.colecao_cor = fullCard.colecao_cor;
                        card.borda_cor1 = fullCard.borda_cor1;
                        card.borda_cor2 = fullCard.borda_cor2;
                        card.fundo_cor1 = fullCard.fundo_cor1;
                        card.fundo_cor2 = fullCard.fundo_cor2;
                    }

                    // Adicionar o ID à carta
                    card.id = cardId;
                    cards.push(card);

                    // Atualizar contador de cartas obtidas (para conquistas)
                    try {
                        await query(
                            'UPDATE players SET cartas_obtidas = COALESCE(cartas_obtidas, 0) + 1 WHERE discord_id = ?',
                            [userId]
                        );
                    } catch (e) { console.error('updateCartasObtidas: failed', e); }
                }
            }
        } catch (cardError) {
            if (cardError.message.includes('NENHUM JOGADOR DISPONÍVEL')) {
                return interaction.editReply({
                    content: '❌ **NENHUM JOGADOR DISPONÍVEL!**\n\n' +
                        '🔧 **ADM:** Use `/criarjogador` para criar jogadores primeiro!\n' +
                        '⚠️ O sistema não cria jogadores automaticamente.'
                });
            }
            throw cardError;
        }

        if (cards.length === 0) {
            return interaction.editReply({
                content: '❌ Erro ao gerar cartas. Tente novamente.',
                ephemeral: true
            });
        }

        // Ordenar cartas por overall (maior primeiro)
        cards.sort((a, b) => b.overall - a.overall);
        const mainCard = cards[0]; // Carta principal (maior overall)
        const secondaryCards = cards.slice(1); // Outras cartas

        // Definir cooldown
        setCooldown(userId, 'pack', userPackCooldown);

        // Dar purple coins como recompensa (5 por carta)
        const { getPlayerByDiscordId, updatePlayerPurpleCoins, createPlayer } = require('../database/models/player');
        let player = await getPlayerByDiscordId(userId);
        if (!player) {
            player = await createPlayer({
                discord_id: userId,
                name: interaction.user.displayName || interaction.user.username,
                purple_coins: 0
            });
        }

        const purpleCoinsReward = cards.length * 5;
        const newBalance = player.purple_coins + purpleCoinsReward;
        await updatePlayerPurpleCoins(userId, newBalance);

        // Criar embed para exibição melhorada
        // Encontrar a melhor carta (maior overall)
        const bestCard = cards.reduce((best, current) =>
            current.overall > best.overall ? current : best
        );

        // Formatar stats da melhor carta
        const formatStats = (card) => {
            const stats = card.stats || {};
            if (card.position === 'GK') {
                return `🥅 **POS:** ${stats.posicionamento || 0} | 🏃 **SAI:** ${stats.saidaDeBola || 0}\n🛡️ **DEF:** ${stats.defesa || 0} | ⚡ **DRI:** ${stats.drible || 0}`;
            } else if (card.position === 'VL') {
                return `🛡️ **DEF:** ${stats.defesa || 0} | 🎯 **PAS:** ${stats.passe || 0}\n⚽ **FIN:** ${stats.finalizacao || 0} | ⚡ **DRI:** ${stats.drible || 0}`;
            } else { // PV
                return `⚽ **FIN:** ${stats.finalizacao || 0} | 🥅 **POS:** ${stats.posicionamento || 0}\n⚡ **DRI:** ${stats.drible || 0} | 🎯 **PAS:** ${stats.passe || 0}`;
            }
        };

        const embed = {
            color: RARITY_COLORS[mainCard.rarity] || 0x808080,
            title: `🎁 PACOTE ABERTO! 🎁`,
            description: `🎉 **<@${userId}> abriu um PACOTE!**`,
            fields: [
                {
                    name: '🏆 Carta Principal:',
                    value: `**${mainCard.player_name}** ${convertAvatarCode(mainCard.avatar)} (${mainCard.position})\n⭐ Overall: **${mainCard.overall}** | 💎 **${mainCard.rarity}**${mainCard.colecao_nome ? `\n ${mainCard.colecao_icone || '📦'} ${mainCard.colecao_nome}` : ''}\n🆔 ID: **${mainCard.id}**`,
                    inline: false
                },
                {
                    name: '🌟 Melhor Carta - Stats Detalhados:',
                    value: `**${bestCard.player_name}** ${convertAvatarCode(bestCard.avatar)} (${bestCard.position}) - Overall **${bestCard.overall}**\n${formatStats(bestCard)}`,
                    inline: false
                },
                {
                    name: '📦 Cartas Adicionais:',
                    value: secondaryCards.map((card, index) =>
                        `**${index + 2}. ${card.player_name}** ${convertAvatarCode(card.avatar)} (${card.position})\n⭐ ${card.overall} | 💎 ${card.rarity}${card.colecao_nome ? ` | 🎁 ${card.colecao_icone || '📦'} ${card.colecao_nome}` : ''} | 🆔 ${card.id}`
                    ).join('\n\n'),
                    inline: false
                },
                {
                    name: '🎁 Recompensa',
                    value: `💜 +${purpleCoinsReward} Purple Coins\n🎲 ${cards.length} cartas adicionadas ao elenco\n💼 Novo saldo: ${newBalance} Purple Coins`,
                    inline: true
                },
                {
                    name: '📊 Raridades obtidas',
                    value: `${cards.map(card => `⭐ ${card.rarity}`).join('\n')}`,
                    inline: true
                }
            ],
            timestamp: new Date(),
            footer: {
                text: `Próximo pacote disponível conforme seu cargo • /torre também pode dar cartas extras • ${cards.length} cartas obtidas`
            }
        };

        const cartasEspeciais = cards.filter(c => c.especial);
        if (cartasEspeciais.length) {
            embed.fields.push({
                name: '✨ PRIME ESPECIAL!',
                value: `${cartasEspeciais.map(c => `**${c.player_name}** (🆔 ${c.id})`).join(', ')} saiu com **fundo e/ou borda exclusivos**! Troque a borda quando quiser com \`/equiparborda\`.`,
                inline: false
            });
        }

        // Log para auditoria
        console.log(`📦 ${interaction.user.tag} abriu pacote: ${cards.map(c => `${c.player_name}(${c.overall})`).join(', ')}`);

        // Atualizar conquistas (verificar se completou alguma nova)
        try {
            const { checkAndMarkConquistas } = require('./conquistas');
            await checkAndMarkConquistas(interaction.user.id);
        } catch (e) {
            console.error('Erro ao atualizar conquistas:', e && e.message ? e.message : e);
        }

        const files = [];
        try {
            const packBuffer = await generatePackImage(cards.map(card => {
                let customBackground = null;
                if (card.fundo_cor1 && card.fundo_cor2) customBackground = `${card.fundo_cor1}|${card.fundo_cor2}`;
                else if (card.fundo_cor1) customBackground = card.fundo_cor1;
                return {
                    player_name: card.player_name,
                    avatar: convertAvatarCode(card.avatar || card.template_avatar),
                    overall: card.overall,
                    rarity: card.rarity,
                    borda_cor1: card.borda_cor1,
                    borda_cor2: card.borda_cor2,
                    custom_background: customBackground
                };
            }));
            if (packBuffer) {
                files.push(new AttachmentBuilder(packBuffer, { name: 'pacote.png' }));
                embed.image = { url: 'attachment://pacote.png' };
            }
        } catch (imageError) {
            console.warn('⚠️ [pacote] Erro ao gerar imagem do pacote:', imageError && imageError.message ? imageError.message : imageError);
        }

        return interaction.editReply({
            content: `🎊 **PACOTE ABERTO!** 🎊`,
            embeds: [embed],
            files
        });

    } catch (error) {
        console.error('❌ [pacote] Erro no comando:', error);
        console.error('Stack trace:', error.stack);

        try {
            if (deferred) {
                await interaction.editReply({ content: `❌ Erro ao abrir pacote: ${error.message}` });
            } else if (!interaction.replied) {
                await interaction.reply({ content: `❌ Erro ao abrir pacote: ${error.message}`, ephemeral: true });
            } else {
                await interaction.followUp({ content: `❌ Erro ao abrir pacote: ${error.message}`, ephemeral: true });
            }
        } catch (replyErr) {
            console.error('❌ [pacote] Falha ao notificar erro:', replyErr);
            try {
                await interaction.channel.send(`❌ <@${interaction.user.id}> Erro ao abrir pacote!`);
            } catch (chanErr) {
                console.error('❌ [pacote] Falha crítica ao enviar erro no canal:', chanErr);
            }
        }
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('pacote')
        .setDescription('Obter 3 cartas aleatórias (requer time registrado; cooldown de 1h40–2h30)'),
    execute: pacote
};
