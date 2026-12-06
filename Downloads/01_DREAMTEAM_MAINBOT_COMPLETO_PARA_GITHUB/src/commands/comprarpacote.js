const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getPlayerByDiscordId, updatePlayer } = require('../database/models/player');
const { generateCard, generateUpgradeCard } = require('../utils/cardGenerator');
const { createCard } = require('../database/models/card');
const { RARITY_COLORS } = require('../utils/rarity');
const { createCardsAttachment, isGoodCard } = require('../utils/cardImage');

// Configuração dos pacotes
const PACOTES = {
    normal: {
        nome: 'Pacote Normal',
        preco: 500,
        emoji: '📦',
        probabilidades: {
            bagre: 0.70,   // 70%
            medio: 0.25,   // 25%
            goat: 0.045,   // 4.5%
            prime: 0.005   // 0.5%
        }
    },
    super: {
        nome: 'Pacote Super',
        preco: 1000,
        emoji: '🎁',
        probabilidades: {
            bagre: 0.35,   // 35%
            medio: 0.30,   // 30%
            goat: 0.25,    // 25%
            prime: 0.10    // 10%
        },
        extra: [
            { tipo: 'superpurple', chance: 0.05 },
            { tipo: 'purple', chance: 0.15 },
            { tipo: 'super', chance: 0.40 },
            { tipo: 'normal', chance: 0.25 }
        ]
    },
    purplesupremo: {
        nome: 'PACOTE PURPLE SUPREMO (GOAT/PRIME GARANTIDO)',
        preco: 10000,
        emoji: '🟪',
        probabilidades: {
            goat: 0.465,   // 46.5%
            prime: 0.465, // 46.5%
            purpleprime: 0.07 // 7% Purple Prime
        },
        extra: [
            { tipo: 'purplesupremo', chance: 0.05 }, // 5% outro purple supremo
            { tipo: 'superpurple', chance: 0.25 },   // 25% super purple
            { tipo: 'purple', chance: 0.25 }         // 25% purple
        ]
    },
    purple: {
        nome: 'Pacote Purple',
        preco: 2500,
        emoji: '🟣',
        probabilidades: {
            bagre: 0.15,   // 15%
            medio: 0.30,   // 30%
            goat: 0.40,    // 40%
            prime: 0.13,   // 13%
            purpleprime: 0.02 // 2% Purple Prime
        },
        extra: [
            { tipo: 'purple', chance: 0.15 }, // 15% purple
            { tipo: 'super', chance: 0.45 },  // 45% super
            { tipo: 'normal', chance: 0.40 }  // 40% normal
        ]
    },
    superpurple: {
        nome: 'PACOTE SUPER PURPLE (SEM BAGRE)',
        preco: 5000,
        emoji: '💜',
        probabilidades: {
            medio: 0.10,     // 10% Médio (KEKW)
            goat: 0.4365,   // 43.65%
            prime: 0.4365,  // 43.65%
            purpleprime: 0.03 // 3% Purple Prime
        },
        extra: [
            { tipo: 'superpurple', chance: 0.10 },      // 10% superpurple
            { tipo: 'purple', chance: 0.20 },           // 20% purple
            { tipo: 'super', chance: 0.30 },            // 30% super
            { tipo: 'normal', chance: 0.40 }            // 40% normal
        ]
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('comprarpacote')
        .setDescription('Compra um pacote de cartas com Purple Coins')
        .addStringOption(option =>
            option.setName('tipo')
                .setDescription('Tipo do pacote para comprar')
                .setRequired(true)
                .addChoices(
                    { name: '📦 Pacote Normal - 500 Purple Coins', value: 'normal' },
                    { name: '🎁 Pacote Super - 1000 Purple Coins', value: 'super' },
                    { name: '🟣 Pacote Purple - 2500 Purple Coins', value: 'purple' },
                    { name: '💜 PACOTE SUPER PURPLE (SEM BAGRE) - 5000 Purple Coins', value: 'superpurple' },
                    { name: '🟪 PACOTE PURPLE SUPREMO (GOAT/PRIME GARANTIDO) - 10000 Purple Coins', value: 'purplesupremo' }
                )
        ),
    async execute(interaction) {
        const userId = interaction.user.id;
        const tipoPacote = interaction.options.getString('tipo');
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
                        message = `📦 ${embed.title || 'Pacote'}\n${embed.description || ''}`;
                    }
                    await inter.channel.send(message);
                } catch (channelErr) {
                    console.error('safeReply: canal fallback falhou:', channelErr?.message || channelErr);
                }
            }
        }
        try {
            // Buscar jogador (auto-criar se necessário para compras)
            let player = await getPlayerByDiscordId(userId);
            if (!player) {
                const { createPlayer } = require('../database/models/player');
                player = await createPlayer({
                    discord_id: userId,
                    name: interaction.user.displayName || interaction.user.username,
                    purple_coins: 0
                });
                console.log(`🆕 Jogador criado automaticamente para compra: ${interaction.user.username}`);
            }
            const pacote = PACOTES[tipoPacote];
            if (!pacote) {
                return await safeReply(interaction, { content: '❌ Tipo de pacote inválido.' });
            }
            // Verificar se tem coins suficientes
            if (player.purple_coins < pacote.preco) {
                const embed = new EmbedBuilder()
                    .setColor('#ff0000')
                    .setTitle('💰 Purple Coins Insuficientes')
                    .setDescription(`Você precisa de **${pacote.preco}** Purple Coins para comprar o ${pacote.nome}.`)
                    .addFields(
                        { name: '💜 Seus Purple Coins', value: player.purple_coins.toString(), inline: true },
                        { name: '💸 Preço do Pacote', value: pacote.preco.toString(), inline: true },
                        { name: '❌ Faltam', value: (pacote.preco - player.purple_coins).toString(), inline: true }
                    )
                    .setFooter({ text: 'Use /obter para conseguir mais Purple Coins!' });
                return await safeReply(interaction, { embeds: [embed] });
            }


            // Verificar quantidade de templates disponíveis
            const { getAllTemplates } = require('../database/models/playerTemplate');
            let templatesDisponiveis = [];
            try {
                if (typeof getAllTemplates === 'function') {
                    templatesDisponiveis = await getAllTemplates();
                }
            } catch (tplErr) {
                console.error('Erro ao obter templates disponíveis:', tplErr);
                templatesDisponiveis = [];
            }

            // Gerar carta usando templates dos ADMs
            // Gerar carta respeitando as probabilidades do pacote
            const mapRarityKey = (k) => {
                if (!k) return 'Bagre';
                const m = k.toString().toLowerCase();
                if (m === 'purpleprime') return 'Prime Purple'; // NOVA RARIDADE SHINE!
                if (m === 'prime') return 'Prime';
                if (m === 'goat') return 'GOAT';
                if (m === 'medio' || m === 'médio') return 'Médio';
                return 'Bagre';
            };

            const pickRarityFromProb = (probObj) => {
                // probObj expected keys like { bagre: 0.7, medio: 0.25, goat: 0.045, prime: 0.005 }
                const entries = Object.entries(probObj || {});
                const r = Math.random();
                let acc = 0;
                for (const [key, chance] of entries) {
                    acc += chance;
                    if (r < acc) return mapRarityKey(key);
                }
                // fallback: highest rarity by probability order
                return mapRarityKey(entries[entries.length - 1] ? entries[entries.length - 1][0] : 'bagre');
            };

            let carta;
            if (tipoPacote === 'superpurple') {
                // Gera 1 carta SEM Bagre, usando as probabilidades do pacote especial
                // Prime Purple: 0.5% chance no Super Purple
                const desiredRarity = pickRarityFromProb(pacote.probabilidades);
                carta = await generateCard(desiredRarity, 'super_purple');
            } else if (tipoPacote === 'purplesupremo') {
                // Garante GOAT ou PRIME
                // Prime Purple: 1.5% chance no Supremo
                const desiredRarity = pickRarityFromProb(pacote.probabilidades);
                carta = await generateCard(desiredRarity, 'supremo');
            } else {
                // Pacote normal/grátis
                const desiredRarity = pickRarityFromProb(pacote.probabilidades);
                carta = await generateCard(desiredRarity, 'free');
            }
            if (!carta) {
                return await safeReply(interaction, { content: '❌ Nenhum template disponível! ADMs precisam criar jogadores primeiro usando `/criarjogador`.' });
            }

            // Salvar carta no banco
            const dadosCarta = {
                discord_id: userId,
                template_id: carta.template_id,
                player_name: carta.player_name,
                position: carta.position,
                avatar: carta.avatar,
                rarity: carta.rarity,
                overall_rating: carta.overall,
                source: 'pack',
                stats: carta.stats || {},
                colecao_id: carta.colecao_id || null,
                negociavel: true,
                rolarPrimeEspecial: true
            };
            const cardId = await createCard(dadosCarta);
            carta.especial = Boolean(dadosCarta.primeEspecial);

            // Deduzir coins do jogador
            let novosCoins = player.purple_coins - pacote.preco;
            await updatePlayer(userId, { purple_coins: novosCoins });


            // Função para stats por posição (tolerante a formatos legados e novos)
            function formatStats(card) {
                const raw = card.stats || {};

                // Helper para buscar múltiplas chaves possíveis (camelCase, UPPERCASE, english)
                const get = (...keys) => {
                    for (const k of keys) {
                        if (typeof raw[k] !== 'undefined' && raw[k] !== null) return raw[k];
                        const lower = k.toLowerCase();
                        if (typeof raw[lower] !== 'undefined' && raw[lower] !== null) return raw[lower];
                    }
                    return null;
                };

                const pos = (card.position || '').toUpperCase();

                const defensa = (val => val == null ? '-' : val)(get('defesa', 'DEF', 'defense'));
                const drible = (val => val == null ? '-' : val)(get('drible', 'DRI', 'dribble'));
                const passe = (val => val == null ? '-' : val)(get('passe', 'PAS', 'pass'));
                const finaliz = (val => val == null ? '-' : val)(get('finalizacao', 'FIN', 'finalize'));
                const posicion = (val => val == null ? '-' : val)(get('posicionamento', 'POS', 'positioning'));
                const saida = (val => val == null ? '-' : val)(get('saidaDeBola', 'REF', 'saida', 'ref'));

                if (pos === 'GK') {
                    return `POS: ${posicion} | SAI: ${saida} | DEF: ${defensa} | DRI: ${drible}`;
                } else if (pos === 'VL') {
                    return `DEF: ${defensa} | PAS: ${passe} | FIN: ${finaliz} | DRI: ${drible}`;
                } else if (pos === 'PV') {
                    return `FIN: ${finaliz} | POS: ${posicion} | DRI: ${drible} | PAS: ${passe}`;
                } else {
                    return `DEF: ${defensa} | DRI: ${drible} | PAS: ${passe} | FIN: ${finaliz}`;
                }
            }

            // Lista de cartas a mostrar (principal + extras)
            const cartasEmbed = [
                {
                    carta,
                    cardId,
                    pacoteNome: pacote.nome,
                    pacoteEmoji: pacote.emoji,
                    principal: true,
                    dados: dadosCarta
                }
            ];

            // Extras (aplica para pacotes que definem 'extra' — por exemplo super e purple)
            if (pacote.extra && templatesDisponiveis.length > 1) {
                const sorteio = Math.random();
                let acumulado = 0;
                let extraTipo = null;
                for (const opt of pacote.extra) {
                    acumulado += opt.chance;
                    if (sorteio < acumulado) {
                        extraTipo = opt.tipo;
                        break;
                    }
                }
                if (extraTipo) {
                    let extraPacote = PACOTES[extraTipo];
                    if (extraPacote) {
                        // gerar extra respeitando probabilidades do pacote extra
                        const extraDesiredRarity = pickRarityFromProb(extraPacote.probabilidades || PACOTES.normal.probabilidades);
                        const cartaExtra = await generateUpgradeCard(extraDesiredRarity);
                        if (cartaExtra) {
                            const dadosExtra = {
                                discord_id: userId,
                                template_id: cartaExtra.template_id,
                                player_name: cartaExtra.player_name,
                                position: cartaExtra.position,
                                avatar: cartaExtra.avatar,
                                rarity: cartaExtra.rarity,
                                overall_rating: cartaExtra.overall,
                                source: 'pack-extra',
                                stats: cartaExtra.stats || {},
                                colecao_id: cartaExtra.colecao_id || null,
                                rolarPrimeEspecial: true
                            };
                            const cardIdExtra = await createCard(dadosExtra);
                            cartaExtra.especial = Boolean(dadosExtra.primeEspecial);
                            let nomeExtra = extraTipo === 'purple' ? 'Pacote Extra Purple' : extraTipo === 'super' ? 'Pacote Extra Super' : 'Pacote Extra Normal';
                            let emojiExtra = extraTipo === 'purple' ? '💎' : extraTipo === 'super' ? '🎁' : '📦';
                            cartasEmbed.push({
                                carta: cartaExtra,
                                cardId: cardIdExtra,
                                pacoteNome: nomeExtra,
                                pacoteEmoji: emojiExtra,
                                principal: false,
                                dados: dadosExtra
                            });
                        }
                    }
                }
            }

            // (Removido bloco específico para purple, a lógica de extras foi unificada acima)

            // Safety: limitar número de cartas exibidas para evitar embeds gigantes
            const MAX_CARTAS_EMBED = 4; // principal + até 3 extras
            if (cartasEmbed.length > MAX_CARTAS_EMBED) {
                cartasEmbed.splice(MAX_CARTAS_EMBED);
            }

            // Garantir que a interação receba resposta mesmo se algo falhar
            let replied = false;


            // Sugestão de ideias para uso das Purple Coins (com comandos destacados e link da loja)
            let dicas = `\n\n💡 **Como conseguir e usar Purple Coins:**\n\n` +
                `• Use o comando/obter para ganhar cartas grátis\n` +
                `• Abra pacotes com /pacote\n` +
                `• Venda cartas com </vender:ID>\n` +
                `• Troque cartas por outras de maior raridade com </trocarjogadores:ID>\n` +
                `• Compre Purple Coins em nossa: [Loja](https://jojovendas.vercel.app)\n` +
                `• Participe de eventos e sorteios exclusivos\n` +
                `• Fique atento que sempre mandamos códigos!`;

            // Montar fields para todas as cartas (principal e extras)
            let fields = [];
            cartasEmbed.forEach((item, idx) => {
                fields.push(
                    { name: `${item.pacoteEmoji} ${item.pacoteNome}${item.principal ? ' Aberto!' : ''}`, value: item.principal ? `🎉 ${interaction.user} obteve uma carta!` : '🎉 Pacote extra!', inline: false },
                    { name: '🎴 Nome', value: item.carta.player_name, inline: true },
                    { name: '🎯 Posição', value: item.carta.position.toUpperCase(), inline: true },
                    { name: '⭐ Overall', value: item.carta.overall.toString(), inline: true },
                    { name: '🏆 Raridade', value: getRaridadeEmoji(item.carta.rarity) + ' ' + item.carta.rarity.toUpperCase(), inline: true },
                    { name: '📊 Stats', value: formatStats(item.carta), inline: false },
                    { name: '🆔 ID da Carta', value: item.cardId.toString(), inline: true },
                );
                if (item.carta.especial) {
                    fields.push({ name: '✨ PRIME ESPECIAL!', value: `**${item.carta.player_name}** saiu com **fundo e/ou borda exclusivos**! Troque a borda quando quiser com \`/equiparborda\`.`, inline: false });
                }
                if (item.principal) {
                    fields.push(
                        { name: '💜 Purple Coins Restantes', value: novosCoins.toString(), inline: true },
                        { name: '💸 Gasto', value: `${pacote.preco} Purple Coins`, inline: true }
                    );
                }
            });

            const embed = new EmbedBuilder()
                .setColor(RARITY_COLORS[carta.rarity])
                .setTitle(`${pacote.emoji} ${pacote.nome} Aberto!`)
                .addFields(fields)
                .setFooter({ text: `Pacote: ${pacote.nome} | Template criado por ADM` })
                .setTimestamp();

            const cartasBoas = cartasEmbed.filter(item => isGoodCard({ ...item.carta, ...item.dados }));
            const files = [];
            if (cartasBoas.length > 0) {
                const imageName = `pacote_${cartasBoas[0].cardId}.png`;
                const attachment = await createCardsAttachment(cartasBoas.map(item => ({ ...item.carta, ...item.dados })), imageName);
                if (attachment) {
                    files.push(attachment);
                    embed.setImage(`attachment://${imageName}`);
                }
            }

            // usar safeReply para evitar problemas com estado de interação
            try {
                await safeReply(interaction, { embeds: [embed], content: dicas, files });
                replied = true;
            } catch (replyErr) {
                console.error('Erro ao responder com safeReply:', replyErr);
            }

            if (!replied) {
                try { await interaction.channel.send('⚠️ Ocorreu um problema ao mostrar o pacote, tente novamente.'); } catch (sendErr) { console.error('Erro ao enviar mensagem fallback:', sendErr); }
            }

        } catch (error) {
            console.error('Erro no comando comprarpacote:', error);
            try {
                await safeReply(interaction, { content: '❌ Erro interno. Tente novamente.' });
            } catch (replyError) {
                console.error('Erro ao responder:', replyError);
            }
        }
    } // end execute
};

// Função para emoji por raridade
function getRaridadeEmoji(raridade) {
    const emojis = {
        'Prime Purple': '💎',  // PURPLE PRIME - ULTRA RARO
        'Prime': '👑',
        'Bagre': '🐟',
        'Médio': '🥈',
        'GOAT': '🐐'
    };
    return emojis[raridade] || '❓';
}

// Reutilizado pela Torre para entregar pacotes como recompensa sem acionar o cooldown da loja.
module.exports.PACOTES = PACOTES;
