const { generateCard } = require('../utils/cardGenerator');
const { SlashCommandBuilder, AttachmentBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { createCard } = require('../database/models/card');
const { checkCooldown, setCooldown } = require('../utils/cooldowns');
const { RARITY_COLORS } = require('../utils/rarity');
const { getCardSellPrice } = require('../utils/cardPricing');
const { generateCardImage } = require('../utils/imageGenerator');
const { convertAvatarCode } = require('../utils/avatarConverter');
const { generateSimpleCardImage } = require('../utils/simpleImageGenerator');
const { query } = require('../database/connection');
const { getTeamByOwner } = require('../database/models/team');
const { buildReminderRow } = require('./lembrete');


const obter = async (interaction) => {
    try {
        const userId = interaction.user.id;

        // Helper ultra-defensivo para resposta - evita defer se possível
        async function safeReply(inter, options) {
            try {
                // Se já foi respondida, usa followUp
                if (inter.replied) {
                    return await inter.followUp(options);
                }

                // Se foi deferida, usa editReply
                if (inter.deferred) {
                    return await inter.editReply(options);
                }

                // Primeira tentativa: responder diretamente (mais seguro)
                return await inter.reply(options);

            } catch (err) {
                console.warn('safeReply: reply direto falhou:', err?.message || err);

                // Último recurso: enviar no canal (sem tentar defer que pode estar inválido)
                try {
                    let message = '⚠️ Ocorreu um problema, tente novamente.';

                    if (typeof options === 'string') {
                        message = options;
                    } else if (options.content) {
                        message = options.content;
                    } else if (options.embeds && options.embeds[0]) {
                        const embed = options.embeds[0];
                        message = `🎴 ${embed.title || 'Carta'}\n${embed.description || ''}`;
                    }

                    await inter.channel.send(message);
                } catch (channelErr) {
                    console.error('safeReply: canal fallback falhou:', channelErr?.message || channelErr);
                }
            }
        }

        // Obter cartas exige um time registrado. A checagem ocorre antes do cooldown
        // e da geração para não consumir tentativa de quem ainda não criou o time.
        const registeredTeam = await getTeamByOwner(userId);
        if (!registeredTeam || !registeredTeam.id) {
            return await safeReply(interaction, {
                content: '⚽ Você precisa registrar seu time antes de obter cartas! Use `/registrartime` e depois volte para `/obter`, `/pacote` ou `/torre`.',
                ephemeral: true
            });
        }

        // Cooldowns em milissegundos
        const OBTER_COOLDOWN_DEFAULT = 15 * 60 * 1000; // 15 minutos
        const OBTER_COOLDOWN_BOOSTER_SUB = 10 * 60 * 1000; // 10 minutos
        const OBTER_COOLDOWN_PURPLE = 8 * 60 * 1000; // 8 minutos


        // IDs dos cargos oficiais (global)
        const PURPLE_ROLE_ID = '1187805077390495855';
        const BOOSTER_ROLE_ID = '1134615671112732823';
        const TWITCH_SUB_ROLE_IDS = [
            '1353816799463997560',
            '1412879676640334018',
            '1415815771270942770'
        ];

        async function getUserCooldown(interaction) {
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
                    // Checa todos os IDs de Twitch Sub
                    if (TWITCH_SUB_ROLE_IDS.some(roleId => member.roles.cache.has(roleId))) hasBoosterOrSub = true;
                }
            }
            if (hasPurple) return OBTER_COOLDOWN_PURPLE;
            if (hasBoosterOrSub) return OBTER_COOLDOWN_BOOSTER_SUB;
            return OBTER_COOLDOWN_DEFAULT;
        }

        const userCooldown = await getUserCooldown(interaction);
        const cooldownCheck = checkCooldown(userId, 'obter', userCooldown);
        if (!cooldownCheck.canUse) {
            // Formatar tempo para mm:ss
            const totalSeconds = Math.ceil(cooldownCheck.timeLeft / 1000);
            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;
            const timeString = `${minutes} minuto${minutes !== 1 ? 's' : ''}${seconds > 0 ? ` e ${seconds} segundo${seconds !== 1 ? 's' : ''}` : ''}`;
            let extraMsg = '';
            if (userCooldown === OBTER_COOLDOWN_DEFAULT) {
                extraMsg = '\n💡 Você sabia? Se for Sub na [Twitch do JOJOS](<https://www.twitch.tv/jphmdx>), Booster ou Purple (cargos oficiais do servidor oficial), o tempo de espera do /obter é reduzido! Para Sub, vincule sua conta Twitch com o Discord para receber o cargo automaticamente.\nDiscord oficial: <https://discord.com/invite/aZdM3t86ZW>';
            }
            const ofertaPrime = '\n💎 **OFERTA POR TEMPO LIMITADO [LOJA](<https://jojovendas.vercel.app/>) :** Carta Prime por apenas R$ 1,99!';
            return await safeReply(interaction, {
                content: `⏰ Cooldown ativo!\n` +
                    `🎴 Próxima carta disponível em: ${timeString}\n` +
                    `💡 Use /pacote para obter 3 cartas de uma vez ou avance na /torre para disputar recompensas e cartas extras!${extraMsg}${ofertaPrime}`,
                components: [buildReminderRow('obter', userId, Date.now() + cooldownCheck.timeLeft)],
                flags: MessageFlags.Ephemeral
            });
        }

        let card;
        let cardId;
        try {
            // Gerar UMA carta aleatória usando templates
            card = await generateCard();
            if (!card) {
                return await safeReply(interaction, {
                    content: '❌ **NENHUM JOGADOR DISPONÍVEL!**\n\n' +
                        '🔧 **ADM:** Use `/criarjogador` para criar jogadores primeiro!\n' +
                        '⚠️ O sistema não cria jogadores automaticamente.',
                    ephemeral: true
                });
            }

            // Salvar carta no banco
            const dadosCarta = {
                discord_id: userId,
                template_id: card.template_id,
                player_name: card.player_name,
                position: card.position,
                avatar: card.avatar,
                rarity: card.rarity,
                overall_rating: card.overall,
                source: 'obter',
                rolarPrimeEspecial: true,
                stats: card.stats || {},
                colecao_id: card.colecao_id || null
            };
            cardId = await createCard(dadosCarta);
            card.primeEspecial = Boolean(dadosCarta.primeEspecial);

            // Validar se a carta foi criada
            if (!cardId) {
                throw new Error('Falha ao criar carta no banco de dados');
            }

            // Atualizar contador de cartas obtidas (para conquistas)
            try {
                await query(
                    'UPDATE players SET cartas_obtidas = COALESCE(cartas_obtidas, 0) + 1 WHERE discord_id = ?',
                    [userId]
                );
            } catch (e) { console.error('updateCartasObtidas: failed', e); }

            // Buscar carta completa com dados da coleção
            const { getCardById } = require('../database/models/card');
            const fullCard = await getCardById(cardId, userId);
            if (fullCard) {
                card.colecao_nome = fullCard.colecao_nome;
                card.colecao_icone = fullCard.colecao_icone;
                card.colecao_cor = fullCard.colecao_cor;
                card.borda_cor1 = fullCard.borda_cor1;
                card.borda_cor2 = fullCard.borda_cor2;
                card.custom_background = fullCard.custom_background || null;
            }
        } catch (cardError) {
            if (cardError.message.includes('NENHUM JOGADOR DISPONÍVEL')) {
                return await safeReply(interaction, {
                    content: '❌ **NENHUM JOGADOR DISPONÍVEL!**\n\n' +
                        '🔧 **ADM:** Use `/criarjogador` para criar jogadores primeiro!\n' +
                        '⚠️ O sistema não cria jogadores automaticamente.'
                });
            }
            throw cardError;
        }

        // Definir cooldown
        setCooldown(userId, 'obter');

        // Dar purple coins como recompensa
        const { getPlayerByDiscordId, updatePlayerPurpleCoins, createPlayer } = require('../database/models/player');
        let player = await getPlayerByDiscordId(userId);
        if (!player) {
            player = await createPlayer({
                discord_id: userId,
                name: interaction.user.displayName || interaction.user.username,
                purple_coins: 0
            });
        }

        const purpleCoinsReward = 10; // 10 coins por carta obtida
        const newBalance = player.purple_coins + purpleCoinsReward;
        await updatePlayerPurpleCoins(userId, newBalance);

        // 🎨 GERAR IMAGEM DA CARTA (igual mostrarcarta.js, só avatar, nome, overall, raridade)
        let cardImageAttachment = null;
        try {
            const imageBuffer = await generateSimpleCardImage({
                player_name: card.player_name,
                avatar: convertAvatarCode(card.avatar || card.template_avatar),
                overall: card.overall,
                rarity: card.rarity,
                borda_cor1: card.borda_cor1,
                borda_cor2: card.borda_cor2,
                custom_background: card.custom_background
            });
            if (imageBuffer) {
                cardImageAttachment = new AttachmentBuilder(imageBuffer, {
                    name: `carta_${card.player_name.replace(/\s+/g, '_')}_${cardId}.png`
                });
            }
        } catch (imageError) {
            console.warn('Erro ao gerar imagem da carta:', imageError && imageError.message ? imageError.message : imageError);
        }

        // Converter avatar code para emoji real e determinar overall correto
        const playerAvatar = convertAvatarCode(card.avatar || card.template_avatar);
        const overall = typeof card.overall_rating !== 'undefined' ? card.overall_rating : (typeof card.overall !== 'undefined' ? card.overall : 0);



        // Definir cor e emoji por raridade (opcional)
        const cores = {
            'Bagre': '#8B4513',
            'Médio': '#C0C0C0',
            'Prime': '#FFD700',
            'GOAT': '#9D4EDD'
        };
        const cor = cores[card.rarity] || '#FFFFFF';
        const emojis = {
            'Bagre': '🐟',
            'Médio': '🥈',
            'Prime': '⭐',
            'GOAT': '🐐'
        };
        const emoji = emojis[card.rarity] || '🎴';

        // Gerar imagem simples da carta (sem stats)
        if (!cardImageAttachment) {
            try {
                const imageBuffer = await generateSimpleCardImage({
                    player_name: card.player_name,
                    avatar: playerAvatar,
                    overall: overall,
                    rarity: card.rarity,
                    borda_cor1: card.borda_cor1,
                    borda_cor2: card.borda_cor2,
                    custom_background: card.custom_background
                });
                if (imageBuffer) {
                    cardImageAttachment = new AttachmentBuilder(imageBuffer, {
                        name: `carta_${card.player_name.replace(/\s+/g, '_')}_${cardId}.png`
                    });
                }
            } catch (imgErr) {
                console.warn('obter: erro ao gerar imagem simples fallback', imgErr && imgErr.message ? imgErr.message : imgErr);
            }
        }

        // Gerar statsText igual mostrarcarta.js
        let statsText = '';
        if (card.stats) {
            if (card.position === 'GK') {
                statsText = `🥅 **POS:** ${card.stats.posicionamento || 60}\n` +
                    `🧤 **SAI:** ${card.stats.saidaDeBola || 60}\n` +
                    `🛡️ **DEF:** ${card.stats.defesa || 60}\n` +
                    `⚽ **DRI:** ${card.stats.drible || 60}`;
            } else if (card.position === 'VL') {
                statsText = `🛡️ **DEF:** ${card.stats.defesa || 60}\n` +
                    `⚽ **DRI:** ${card.stats.drible || 60}\n` +
                    `🎯 **PAS:** ${card.stats.passe || 60}\n` +
                    `🥅 **FIN:** ${card.stats.finalizacao || 60}`;
            } else if (card.position === 'PV') {
                statsText = `📍 **POS:** ${card.stats.posicionamento || 60}\n` +
                    `⚽ **DRI:** ${card.stats.drible || 60}\n` +
                    `🎯 **PAS:** ${card.stats.passe || 60}\n` +
                    `🥅 **FIN:** ${card.stats.finalizacao || 60}`;
            }
        } else {
            statsText = 'Stats não disponíveis';
        }

        // Preparar informação da coleção
        let colecaoInfo = '';
        if (card.colecao_nome) {
            const colecaoIcone = card.colecao_icone || '📦';
            colecaoInfo = `\n🎁 **Coleção:** ${colecaoIcone} ${card.colecao_nome}`;
        }

        // Embed igual mostrarcarta, sem histórico/performance, só info principal
        const embed = new EmbedBuilder()
            .setColor(cor)
            .setTitle(`${emoji} ${card.player_name} ${playerAvatar}`)
            .setDescription(`🎴 **Carta ID:** \`#${cardId}\`\n📍 **Posição:** ${card.position}\n⭐ **Overall:** ${overall}${colecaoInfo}`)
            .addFields(
                { name: '💎 Raridade', value: `${emoji} ${card.rarity}`, inline: true },
                { name: '💰 Valor de Venda', value: `${getCardSellPrice({ rarity: card.rarity, position: card.position, overall: overall, stats: card.stats })} Purple Coins`, inline: true },
                { name: '\u200b', value: '\u200b', inline: true },
                { name: '📊 Estatísticas Detalhadas', value: statsText, inline: false }
            );

        if (card.primeEspecial) {
            embed.addFields({ name: '✨ PRIME ESPECIAL!', value: 'Esta carta saiu com **fundo e/ou borda exclusivos**! Troque a borda quando quiser com `/equiparborda`.', inline: false });
        }

        if (cardImageAttachment) embed.setImage(`attachment://${cardImageAttachment.name}`);

        embed.setTimestamp().setFooter({ text: 'Dica: /pacote dá 3 cartas; /torre oferece desafios e cartas extras.', iconURL: interaction.user.displayAvatarURL() });

        // Mencionar o usuário no início da resposta
        const mention = `<@${interaction.user.id}> usou obter:`;
        const responseData = { content: mention, embeds: [embed] };
        if (cardImageAttachment) responseData.files = [cardImageAttachment];
        try {
            if (interaction.deferred || interaction.replied) await interaction.editReply(responseData);
            else await interaction.reply(responseData);
        } catch (err) {
            try { await safeReply(interaction, responseData); } catch (e) { console.error('obter: final safeReply failed', e); }
        }

        // Log para auditoria
        console.log(`🎴 ${interaction.user.tag} obteve carta: ${card.player_name} (${overall}) - ${card.rarity}`);

        // Atualiza progresso da missão tipo 'obter' (suporta chaves tiered como obter_epica)
        try {
            const { getPlayerActiveMission, incrementPlayerMission } = require('../database/models/mission');
            const cmdMissao = require('./missao');
            const MISSIONS = cmdMissao.MISSIONS || [];
            const playerMission = await getPlayerActiveMission(userId);
            if (playerMission && playerMission.missao_key && playerMission.missao_key.startsWith('obter') && !playerMission.recompensa_resgatada) {
                const missionDef = (MISSIONS || []).find(m => m.key === playerMission.missao_key);
                const goal = missionDef ? missionDef.goal : null;
                // Incrementa atomicamente 1 (clamp feito no SQL quando goal fornecido)
                await incrementPlayerMission(userId, playerMission.missao_key, 1, goal);
            }
        } catch (e) {
            console.error('Erro ao atualizar missão do tipo obter:', e && e.message ? e.message : e);
        }

        // Atualizar conquistas (verificar se completou alguma nova)
        try {
            const { checkAndMarkConquistas } = require('./conquistas');
            await checkAndMarkConquistas(userId);
        } catch (e) {
            console.error('Erro ao atualizar conquistas:', e && e.message ? e.message : e);
        }

    } catch (error) {
        console.error('Erro no comando obter:', error);

        const errorMessage = {
            content: '❌ **Erro interno!**\n' +
                'Algo deu errado ao processar seu comando. Tente novamente.',
            ephemeral: true
        };

        try {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply(errorMessage);
            } else if (interaction.deferred) {
                await interaction.editReply(errorMessage);
            } else {
                await interaction.followUp(errorMessage);
            }
        } catch (replyError) {
            console.error('Erro ao enviar mensagem de erro:', replyError);
        }
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('obter')
        .setDescription('🎴 Obter uma carta aleatória (requer time registrado; cooldown de 8–15 min)'),
    execute: obter,
};
