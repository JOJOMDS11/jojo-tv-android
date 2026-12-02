// Map common/legacy rarity names to the project's enum values
function normalizeRarityInput(raw) {
    if (!raw) return 'Bagre';
    const s = String(raw).toLowerCase();
    if (s === 'bagre' || s === 'normal' || s === 'common') return 'Bagre';
    if (s === 'medio' || s === 'médio' || s === 'medio' || s === 'raro' || s === 'rara' || s === 'rara' || s === 'purple') return 'Médio';
    if (s === 'goat' || s === 'goat') return 'GOAT';
    if (s === 'prime' || s === 'prime') return 'Prime';
    // fallback
    return 'Bagre';
}

// Função utilitária para criar carta do usuário
// options: { forceRarity: boolean }
async function createUserCard(discordId, rarity, options = {}) {
    const { generateCard } = require('../utils/cardGenerator');
    const requestedRarity = normalizeRarityInput(rarity);
    const forceRarity = !!options.forceRarity;
    let cardData;
    try {
        // Ask generator for a card of the requested rarity. If forceRarity is true we'll override its rarity on insert.
        cardData = await generateCard({ rarity: requestedRarity });
    } catch (err) {
        console.error('[loginreward] generateCard failed:', err && err.message);
        throw err;
    }

    // If generator didn't provide a template (offline fallback), try to fetch one from DB
    if (!cardData || !cardData.template_id) {
        try {
            const { getRandomTemplate } = require('../database/models/playerTemplate');
            const tpl = await getRandomTemplate();
            if (tpl) {
                cardData = cardData || {};
                cardData.template_id = tpl.id;
                cardData.name = cardData.name || tpl.name;
                cardData.position = cardData.position || tpl.position;
                cardData.avatar = cardData.avatar || tpl.avatar || null;
                console.log('[loginreward] fallback template applied, tpl.id=', tpl.id);
            }
        } catch (err) {
            console.warn('[loginreward] failed to load fallback template from DB:', err && err.message);
        }
    }
    // Debug: log cardData returned by generator/fallbacks
    console.log('[loginreward] generated cardData preview:', {
        template_id: cardData && cardData.template_id,
        player_name: cardData && (cardData.player_name || cardData.name),
        position: cardData && cardData.position
    });

    // Ensure we have a template_id (DB requires it). If missing, throw a clear error to avoid ER_BAD_NULL_ERROR.
    if (!cardData || !cardData.template_id) {
        // Last-ditch: try to load any template list and pick the first one
        try {
            const { getAllTemplates } = require('../database/models/playerTemplate');
            const all = await getAllTemplates();
            if (all && all.length) {
                const first = all[0];
                cardData = cardData || {};
                cardData.template_id = first.id;
                cardData.name = cardData.name || first.name;
                cardData.position = cardData.position || first.position;
                cardData.avatar = cardData.avatar || first.avatar || null;
                console.log('[loginreward] fallback to first template from getAllTemplates, id=', first.id);
            }
        } catch (err) {
            console.warn('[loginreward] getAllTemplates fallback failed:', err && err.message);
        }
    }

    if (!cardData || !cardData.template_id) {
        const err = new Error('Nenhum template disponível para gerar a carta (template_id ausente)');
        console.error('[loginreward] createUserCard aborting:', err.message);
        throw err;
    }

    // If forcing rarity (for guaranteed GOAT/Prime rewards), ignore generator's rarity and use requestedRarity
    const normalizedRarity = forceRarity ? requestedRarity : ((cardData && (cardData.rarity || cardData.raridade)) || requestedRarity);
    // ensure rarity is an object shape the rest of the code expects (e.g. { rarity: 'GOAT' })
    const finalRarity = typeof normalizedRarity === 'string' ? { rarity: normalizedRarity } : (normalizedRarity || { rarity: requestedRarity });

    const safeCard = {
        discord_id: discordId,
        player_name: cardData.player_name || cardData.name || cardData.nome || 'Sem nome',
        name: cardData.player_name || cardData.name || cardData.nome || 'Sem nome',
        // Rarity object to store
        rarity: finalRarity,
        overall_rating: cardData.overall ?? cardData.overall_rating ?? 50,
        avatar: cardData.avatar || null,
        habilidade: cardData.habilidade || null,
        position: cardData.position || null,
        stats: cardData.stats || {},
        template_id: cardData.template_id,
        colecao_id: cardData.colecao_id || null,
    };
    console.log('[loginreward] inserting card', { discordId, template_id: safeCard.template_id, rarity: safeCard.rarity });
    try {
        const insertId = await createCard(safeCard);
        safeCard.id = insertId;
        console.log('[loginreward] card inserted id=', insertId);
        return safeCard;
    } catch (err) {
        console.error('[loginreward] createCard failed. safeCard being inserted:', JSON.stringify(safeCard));
        console.error('[loginreward] createCard error:', err && err.message);
        throw err;
    }
}

// Função utilitária para criar pacote de cartas
async function createUserPack(discordId, rarity, qtd = 3) {
    // Create a free pack using package probabilities when possible. "rarity" here may be a pack-type string
    const { generateUpgradeCard } = require('../utils/cardGenerator');
    // Map incoming pack-type/rarrity to known package keys and probability sets
    const mapPackKey = (k) => {
        if (!k) return 'normal';
        const s = String(k).toLowerCase();
        if (s.includes('normal')) return 'normal';
        if (s.includes('superpurple') || s.includes('super purple')) return 'superpurple';
        if (s.includes('purplesupremo') || s.includes('supremo')) return 'purplesupremo';
        if (s.includes('purple') || s.includes('rara') || s.includes('raro')) return 'purple';
        if (s.includes('super')) return 'super';
        return 'normal';
    };

    // Local copy of PACOTES probabilities (kept minimal — mirrors comprarpacote)
    const PACOTES_LOCAL = {
        normal: { probabilidades: { bagre: 0.70, medio: 0.25, goat: 0.045, prime: 0.005 } },
        super: { probabilidades: { bagre: 0.35, medio: 0.30, goat: 0.25, prime: 0.10 } },
        purple: { probabilidades: { bagre: 0.15, medio: 0.30, goat: 0.40, prime: 0.15 } },
        superpurple: { probabilidades: { medio: 0.30, goat: 0.35, prime: 0.35 } },
        purplesupremo: { probabilidades: { goat: 0.5, prime: 0.5 } }
    };

    const mapRarityKey = (k) => {
        if (!k) return 'Bagre';
        const m = k.toString().toLowerCase();
        if (m === 'prime') return 'Prime';
        if (m === 'goat') return 'GOAT';
        if (m === 'medio' || m === 'médio') return 'Médio';
        return 'Bagre';
    };

    const pickRarityFromProb = (probObj) => {
        const entries = Object.entries(probObj || {});
        const r = Math.random();
        let acc = 0;
        for (const [key, chance] of entries) {
            acc += chance;
            if (r < acc) return mapRarityKey(key);
        }
        return mapRarityKey(entries[entries.length - 1] ? entries[entries.length - 1][0] : 'bagre');
    };

    const cards = [];
    const packKey = mapPackKey(rarity);
    const probObj = (PACOTES_LOCAL[packKey] && PACOTES_LOCAL[packKey].probabilidades) || PACOTES_LOCAL.normal.probabilidades;

    for (let i = 0; i < qtd; i++) {
        const desiredRarity = pickRarityFromProb(probObj);
        let cardData = null;
        try {
            // Use generateUpgradeCard to bias stats/overall for rarities
            if (typeof generateUpgradeCard === 'function') {
                cardData = await generateUpgradeCard(desiredRarity);
            }
        } catch (e) {
            console.warn('[loginreward] generateUpgradeCard failed, falling back to generateCard:', e && e.message);
            cardData = null;
        }
        // If generateUpgradeCard failed, fallback to createUserCard requesting the desired rarity (non-forced)
        if (!cardData) {
            const c = await createUserCard(discordId, desiredRarity);
            cards.push(c);
            continue;
        }
        // Insert the generated upgrade card directly (reuse createCard model)
        const { createCard } = require('../database/models/card');
        const safeCard = {
            discord_id: discordId,
            player_name: cardData.player_name || cardData.name || 'Sem nome',
            name: cardData.player_name || cardData.name || 'Sem nome',
            rarity: typeof cardData.rarity === 'string' ? { rarity: cardData.rarity } : (cardData.rarity || { rarity: desiredRarity }),
            overall_rating: cardData.overall ?? cardData.overall_rating ?? 50,
            avatar: cardData.avatar || null,
            habilidade: cardData.habilidade || null,
            position: cardData.position || null,
            stats: cardData.stats || {},
            template_id: cardData.template_id,
            colecao_id: cardData.colecao_id || null
        };
        try {
            const insertId = await createCard(safeCard);
            safeCard.id = insertId;
            cards.push(safeCard);
        } catch (err) {
            console.error('[loginreward] createUserPack insert failed:', err && err.message);
            // As fallback, call createUserCard which will try to generate and insert
            const fallback = await createUserCard(discordId, desiredRarity);
            cards.push(fallback);
        }
    }
    return cards;
}
const { SlashCommandBuilder } = require('discord.js');
const { getPlayerByDiscordId, updatePlayer } = require('../database/models/player');
const { addPurpleCoins } = require('../database/models/player');
const { createCard } = require('../database/models/card');
const habilidades = require('../utils/habilidades');
const { generateCard } = require('../utils/cardGenerator');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('loginreward')
        .setDescription('Resgate sua recompensa diária de login (7 dias de prêmios).'),
    async execute(interaction) {
        // Try to defer early to reserve the interaction; guard against errors if already acknowledged
        try {
            if (!interaction.deferred && !interaction.replied) {
                await interaction.deferReply({ ephemeral: true });
            }
        } catch (e) {
            console.warn('[loginreward] initial deferReply failed (ignored):', e && e.message);
        }

        // Helper to safely respond in different interaction states
        const safeRespond = async (response) => {
            try {
                if (interaction.deferred || interaction.replied) {
                    await interaction.editReply(response);
                } else {
                    await interaction.reply(response);
                }
            } catch (err) {
                try { await interaction.followUp(response); } catch (err2) { console.warn('[loginreward] safeRespond all attempts failed:', err2 && err2.message); }
            }
        };

        // Simple in-memory guard to avoid accidental spam while processing (prevents duplicate quick calls)
        if (!global.__loginRewardLocks) global.__loginRewardLocks = new Set();
        if (global.__loginRewardLocks.has(interaction.user.id)) {
            await safeRespond({ content: 'Já estamos processando seu resgate, aguarde alguns segundos.', ephemeral: true });
            return;
        }
        global.__loginRewardLocks.add(interaction.user.id);
        // ensure we remove lock after processing (use finally)
        const removeLock = () => { try { global.__loginRewardLocks.delete(interaction.user.id); } catch (e) { } };
        // Wrap main logic in try/finally so lock is always removed even on early returns
        try {
            const discordId = interaction.user.id;
            // Sempre busca o player do banco antes de cada claim para evitar cache/spam
            const player = await getPlayerByDiscordId(discordId);
            if (!player) {
                await safeRespond({ content: 'Você precisa registrar seu time antes!', ephemeral: true });
                return;
            }
            // (deferReply already attempted at function start)
            const now = Date.now();
            const lastLogin = player.last_login_reward ? new Date(player.last_login_reward).getTime() : null;
            // Verifica se está bloqueado
            if (player.login_reward_locked) {
                // Debug log
                console.log(`[LOGINREWARD] Usuário ${discordId} está bloqueado. lastLogin: ${lastLogin}, now: ${now}`);
                // Se bloqueado, só libera se passaram 24h
                if (lastLogin && (now - lastLogin) < 86400000) {
                    const nextClaim = lastLogin + 86400000;
                    const msLeft = nextClaim - now;
                    const hours = Math.floor(msLeft / 3600000);
                    const minutes = Math.floor((msLeft % 3600000) / 60000);
                    const seconds = Math.floor((msLeft % 60000) / 1000);
                    await interaction.editReply(`⏳ Você já resgatou sua recompensa de login!\nPróxima disponível em: **${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}**\nÚltimo login: <t:${Math.floor(lastLogin / 1000)}:F>\nPróximo: <t:${Math.floor(nextClaim / 1000)}:R>`);
                    removeLock();
                    return;
                } else {
                    // Passou 24h, desbloqueia
                    console.log(`[LOGINREWARD] Desbloqueando usuário ${discordId} após 24h.`);
                    await updatePlayer(discordId, { login_reward_locked: false });
                }
            }
            let streak = player.login_streak || 0;
            // Se último login foi há mais de 48h, reseta streak
            if (lastLogin && (now - lastLogin) > 172800000) streak = 0;
            streak++;
            let msg = `🎉 Parabéns <@${discordId}>, Dia ${streak} de login!\n`;
            // Recompensas
            if (streak === 1) {
                await addPurpleCoins(discordId, 200);
                msg += 'Você ganhou **200 Purple Coins**!';
            } else if (streak === 2) {
                msg += 'Você ganhou um **Pacote Normal** (aberto automaticamente)!';
                const cards = await createUserPack(discordId, 'Normal', 3);
                const { EmbedBuilder } = require('discord.js');
                const embed = new EmbedBuilder()
                    .setTitle('🎁 Pacote Normal Aberto!')
                    .setDescription(cards.map((c, idx) => {
                        const name = c.player_name || c.name || 'Sem nome';
                        const rarityText = (c.rarity && c.rarity.rarity) || c.raridade || 'Desconhecida';
                        return `Carta ${idx + 1}: **${name}** | Raridade: ${rarityText}`;
                    }).join('\n'))
                    .setColor('#FFD700');
                // Try to post to the channel (visible to everyone). fall back to followUp/editReply if channel not available
                try {
                    if (interaction.channel && interaction.channel.send) {
                        await interaction.channel.send({ embeds: [embed] });
                    } else {
                        await interaction.followUp({ embeds: [embed], ephemeral: false });
                    }
                } catch (err) {
                    console.warn('[loginreward] failed to send pack embed to channel, falling back to followUp:', err && err.message);
                    try { await interaction.followUp({ embeds: [embed], ephemeral: false }); } catch (e) { console.warn('[loginreward] followUp also failed:', e && e.message); }
                }
            } else if (streak === 3) {
                const traitList = Object.keys(habilidades.GK).concat(Object.keys(habilidades.VL), Object.keys(habilidades.PV));
                const trait = traitList[Math.floor(Math.random() * traitList.length)];
                let habilidadesCompradas = player.habilidades ? JSON.parse(player.habilidades) : [];
                habilidadesCompradas.push(trait);
                await updatePlayer(discordId, { habilidades: JSON.stringify(habilidadesCompradas) });
                msg += `Você ganhou uma **Trait/Habilidade grátis**: ${trait}`;
            } else if (streak === 4) {
                const card = await createUserCard(discordId, 'GOAT');
                msg += 'Você ganhou uma **Carta GOAT**!';
                const { EmbedBuilder } = require('discord.js');
                const embed = new EmbedBuilder()
                    .setTitle('🃏 Carta GOAT Recebida!')
                    .setDescription(`Nome: **${card.player_name || card.name || 'Sem nome'}**\nRaridade: GOAT`)
                    .setColor('#9D4EDD');
                try {
                    if (interaction.channel && interaction.channel.send) {
                        await interaction.channel.send({ embeds: [embed] });
                    } else {
                        await interaction.followUp({ embeds: [embed], ephemeral: false });
                    }
                } catch (err) {
                    console.warn('[loginreward] failed to announce GOAT via channel, falling back:', err && err.message);
                    try { await interaction.followUp({ embeds: [embed], ephemeral: false }); } catch (e) { console.warn('[loginreward] followUp also failed:', e && e.message); }
                }
            } else if (streak === 5) {
                await addPurpleCoins(discordId, 800);
                msg += 'Você ganhou **800 Purple Coins**!';
            } else if (streak === 6) {
                msg += 'Você ganhou um **Pacote Purple** (aberto automaticamente)!';
                const cards = await createUserPack(discordId, 'Rara', 3);
                const { EmbedBuilder } = require('discord.js');
                const embed = new EmbedBuilder()
                    .setTitle('🎁 Pacote Purple Aberto!')
                    .setDescription(cards.map((c, idx) => {
                        const name = c.player_name || c.name || 'Sem nome';
                        const rarityText = (c.rarity && c.rarity.rarity) || c.raridade || 'Desconhecida';
                        return `Carta ${idx + 1}: **${name}** | Raridade: ${rarityText}`;
                    }).join('\n'))
                    .setColor('#9D4EDD');
                try {
                    if (interaction.channel && interaction.channel.send) {
                        await interaction.channel.send({ embeds: [embed] });
                    } else {
                        await interaction.followUp({ embeds: [embed], ephemeral: false });
                    }
                } catch (err) {
                    console.warn('[loginreward] failed to send purple pack embed, falling back:', err && err.message);
                    try { await interaction.followUp({ embeds: [embed], ephemeral: false }); } catch (e) { console.warn('[loginreward] followUp also failed:', e && e.message); }
                }
            } else if (streak === 7) {
                const card = await createUserCard(discordId, 'Prime');
                msg += 'Você ganhou uma **Carta PRIME**!';
                const { EmbedBuilder } = require('discord.js');
                const embed = new EmbedBuilder()
                    .setTitle('🃏 Carta PRIME Recebida!')
                    .setDescription(`Nome: **${card.player_name || card.name || 'Sem nome'}**\nRaridade: PRIME`)
                    .setColor('#FFD700');
                try {
                    if (interaction.channel && interaction.channel.send) {
                        await interaction.channel.send({ embeds: [embed] });
                    } else {
                        await interaction.followUp({ embeds: [embed], ephemeral: false });
                    }
                } catch (err) {
                    console.warn('[loginreward] failed to announce PRIME via channel, falling back:', err && err.message);
                    try { await interaction.followUp({ embeds: [embed], ephemeral: false }); } catch (e) { console.warn('[loginreward] followUp also failed:', e && e.message); }
                }
                streak = 0; // Reseta após 7 dias
            }
            msg += '\nVolte daqui a 24h para a próxima recompensa!';
            // Atualiza o campo last_login_reward e bloqueia o reward
            console.log(`[LOGINREWARD] Bloqueando usuário ${discordId} após claim. Atualizando campos na database.`);
            await updatePlayer(discordId, { login_streak: streak, last_login_reward: new Date(now).toISOString(), login_reward_locked: true });
            // Mensagem pública única após claim bem-sucedido (safe-edit/reply depending on interaction state)
            try {
                if (interaction.deferred || interaction.replied) {
                    await interaction.editReply('Recompensa resgatada!');
                } else {
                    await interaction.reply({ content: 'Recompensa resgatada!', ephemeral: true });
                }
            } catch (e) { console.warn('[loginreward] final acknowledgement failed:', e && e.message); }
            try {
                await interaction.followUp({ content: msg, ephemeral: false });
            } catch (e) {
                try {
                    if (interaction.deferred || interaction.replied) {
                        await interaction.editReply(msg);
                    } else {
                        await interaction.reply({ content: msg, ephemeral: false });
                    }
                } catch (e) { console.warn('[loginreward] fallback reply failed:', e && e.message); }
            }
        } finally {
            removeLock();
        }
    }
};

// Named export for tests and other modules
module.exports.createUserCard = createUserCard;
module.exports.createUserPack = createUserPack;
