const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getPlayerByDiscordId, addPurpleCoins } = require('../database/models/player');
const { getPlayerActiveMission, createPlayerMission, resetPlayerMission, updatePlayerMission, claimAndAdvanceMission } = require('../database/models/mission');
const { query } = require('../database/connection');

// Definições das missões (3 níveis: Épica 🟣, Rara 🔴, Normal 🟡)
// Keys are unique identifiers stored in DB (missao_key). We keep them explicit so legacy DB usage continues.
const MISSIONS = [
    // Obter Cartas
    { key: 'obter_epica', base: 'obter', tier: 'epica', emoji: '🟣', name: 'Obter Cartas (Épica)', description: 'Use /obter 6 vezes', goal: 6, reward: '2000 Purple Coins', rewardAmount: 2000 },
    { key: 'obter_rara', base: 'obter', tier: 'rara', emoji: '🔴', name: 'Obter Cartas (Rara)', description: 'Use /obter 4 vezes', goal: 4, reward: '1300 Purple Coins', rewardAmount: 1300 },
    { key: 'obter_normal', base: 'obter', tier: 'normal', emoji: '🟡', name: 'Obter Cartas (Normal)', description: 'Use /obter 2 vezes', goal: 2, reward: '250 Purple Coins', rewardAmount: 600 },

    // Jogar Partidas
    { key: 'jogar_epica', base: 'jogar', tier: 'epica', emoji: '🟣', name: 'Jogar Partidas (Épica)', description: 'Jogue 20 partidas usando /desafiar ou amistosos remunerados', goal: 20, reward: '1800 Purple Coins', rewardAmount: 1800 },
    { key: 'jogar_rara', base: 'jogar', tier: 'rara', emoji: '🔴', name: 'Jogar Partidas (Rara)', description: 'Jogue 15 partidas usando /desafiar ou amistosos remunerados', goal: 15, reward: '1000 Purple Coins', rewardAmount: 1000 },
    { key: 'jogar_normal', base: 'jogar', tier: 'normal', emoji: '🟡', name: 'Jogar Partidas (Normal)', description: 'Jogue 8 partidas usando /desafiar ou amistosos remunerados', goal: 8, reward: '600 Purple Coins', rewardAmount: 600 },

    // Ganhar Partidas
    { key: 'ganhar_epica', base: 'ganhar', tier: 'epica', emoji: '🟣', name: 'Ganhar Partidas (Épica)', description: 'Ganhe 8 partidas usando /desafiar ou amistosos remunerados', goal: 8, reward: '2000 Purple Coins', rewardAmount: 2000 },
    { key: 'ganhar_rara', base: 'ganhar', tier: 'rara', emoji: '🔴', name: 'Ganhar Partidas (Rara)', description: 'Ganhe 5 partidas usando /desafiar ou amistosos remunerados', goal: 5, reward: '1000 Purple Coins', rewardAmount: 1000 },
    { key: 'ganhar_normal', base: 'ganhar', tier: 'normal', emoji: '🟡', name: 'Ganhar Partidas (Normal)', description: 'Ganhe 3 partidas usando /desafiar ou amistosos remunerados', goal: 3, reward: '350 Purple Coins', rewardAmount: 600 }
    ,
    // Artilharia (gols marcados)
    { key: 'gols_epica', base: 'gols', tier: 'epica', emoji: '🟣', name: 'Artilharia (Épica)', description: 'Marque 30 gols em /desafiar ou amistosos remunerados', goal: 30, reward: '1500 Purple Coins', rewardAmount: 1500 },
    { key: 'gols_rara', base: 'gols', tier: 'rara', emoji: '🔴', name: 'Artilharia (Rara)', description: 'Marque 25 gols em /desafiar ou amistosos remunerados', goal: 25, reward: '900 Purple Coins', rewardAmount: 900 },
    { key: 'gols_normal', base: 'gols', tier: 'normal', emoji: '🟡', name: 'Artilharia (Normal)', description: 'Marque 10 gols em /desafiar ou amistosos remunerados', goal: 10, reward: '400 Purple Coins', rewardAmount: 400 },

    // Vender cartas (marketplace)
    { key: 'vender_epica', base: 'vender', tier: 'epica', emoji: '🟣', name: 'Vender Cartas (Épica)', description: 'Venda 10 cartas', goal: 10, reward: '1000 Purple Coins', rewardAmount: 1000 },
    { key: 'vender_rara', base: 'vender', tier: 'rara', emoji: '🔴', name: 'Vender Cartas (Rara)', description: 'Venda 5 cartas', goal: 5, reward: '500 Purple Coins', rewardAmount: 500 },
    { key: 'vender_normal', base: 'vender', tier: 'normal', emoji: '🟡', name: 'Vender Cartas (Normal)', description: 'Venda 2 cartas', goal: 2, reward: '200 Purple Coins', rewardAmount: 200 }
];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('missao')
        .setDescription('Veja sua missão diária e progresso'),

    async execute(interaction) {
        // Try to defer reply, but protect against Unknown interaction errors
        let _deferred = false;
        try {
            await interaction.deferReply({ ephemeral: true });
            _deferred = true;
        } catch (err) {
            console.warn('missao: deferReply failed:', err && err.message ? err.message : err);
        }

        // helper to safely reply/edit/followUp depending on interaction state
        const safeReply = async (payload) => {
            try {
                // Garante que todas as respostas sejam ephemeral
                const ephemeralPayload = { ...payload, ephemeral: true };
                if (!interaction.deferred && !interaction.replied && !_deferred) {
                    await interaction.reply(ephemeralPayload);
                } else if ((interaction.deferred || _deferred) && !interaction.replied) {
                    await interaction.editReply(ephemeralPayload);
                } else {
                    await interaction.followUp(ephemeralPayload);
                }
            } catch (e) {
                console.error('missao: safeReply failed', e);
            }
        };

        const discordId = interaction.user.id;
        const player = await getPlayerByDiscordId(discordId);

        if (!player) {
            return await interaction.editReply({ content: '❌ Você precisa registrar seu time primeiro com /registrartime!', ephemeral: true });
        }

        let mission = await getPlayerActiveMission(discordId);
        const now = new Date();

        // Se não tem missão ativa, cria uma nova e marca o início
        if (!mission) {
            await createPlayerMission(discordId, MISSIONS);
            mission = await getPlayerActiveMission(discordId);
            // Marca o timestamp de início da missão (pode falhar em DBs antigos sem a coluna)
            try {
                await query('UPDATE missao_player SET created_at = CURRENT_TIMESTAMP WHERE discord_id = ? AND missao_key = ?',
                    [discordId, mission.missao_key]);
            } catch (e) {
                // Se a coluna não existir, apenas logamos e prosseguimos; a data será gerada em memória
                console.warn('missao: failed to set created_at (column may be missing):', e && e.message ? e.message : e);
            }
            mission.created_at = now; // Para cálculo imediato
        }

        let missionDef = MISSIONS.find(m => m.key === mission.missao_key);
        if (!missionDef) {
            // Fallback: suporte a chaves legadas como 'obter', 'jogar', 'ganhar'
            // Tenta encontrar uma missão cujo 'base' corresponda à chave antiga
            const baseMatch = MISSIONS.find(m => m.base === mission.missao_key);
            if (baseMatch) {
                missionDef = baseMatch;
                // Tenta persistir a migração para a nova key (não é crítico)
                try {
                    await query('UPDATE missao_player SET missao_key = ? WHERE discord_id = ? AND missao_key = ?', [missionDef.key, discordId, mission.missao_key]);
                    // Atualiza o objeto mission em memória para refletir a nova chave
                    mission.missao_key = missionDef.key;
                } catch (e) {
                    console.warn('missao: failed to migrate legacy missao_key:', e && e.message ? e.message : e);
                }
            } else {
                // Se não conseguiu casar a key, retorna erro genérico
                return await interaction.editReply({ content: '❌ Erro ao carregar missão. Tente novamente.', ephemeral: true });
            }
        }

        // Garantir created_at válido (corrige registros antigos sem timestamp)
        let missionStart;
        try {
            missionStart = mission.created_at ? new Date(mission.created_at) : null;
            if (!missionStart || isNaN(missionStart.getTime())) throw new Error('invalid');
        } catch (e) {
            // Inicializa agora e persiste no DB para evitar Invalid Date
            missionStart = new Date();
            try {
                await query('UPDATE missao_player SET created_at = CURRENT_TIMESTAMP WHERE discord_id = ? AND missao_key = ?', [discordId, mission.missao_key]);
            } catch (e) {
                console.warn('missao: failed to update created_at during validation:', e && e.message ? e.message : e);
            }
        }

        // Calcula tempo restante (2 horas = 7200000 ms)
        const timeElapsed = now - missionStart;
        const timeLimit = 2 * 60 * 60 * 1000; // 2 horas em ms
        const timeRemaining = Math.max(0, timeLimit - timeElapsed);

        const hoursLeft = Math.floor(timeRemaining / (1000 * 60 * 60));
        const minutesLeft = Math.floor((timeRemaining % (1000 * 60 * 60)) / (1000 * 60));

        const colorByTier = missionDef.tier === 'epica' ? '#9D4EDD' : missionDef.tier === 'rara' ? '#FF4500' : '#FFD700';
        let embed = new EmbedBuilder()
            .setTitle(`${missionDef.emoji || '🎯'} Missão Diária — ${missionDef.name}`)
            .setColor(colorByTier)
            .addFields(
                { name: '📋 Missão', value: missionDef.name, inline: true },
                { name: '📝 Descrição', value: missionDef.description, inline: true },
                { name: '🎁 Recompensa', value: `${missionDef.reward} (${missionDef.rewardAmount || 0} Purple Coins)`, inline: true },
                { name: '📊 Progresso', value: `${mission.progresso}/${missionDef.goal}`, inline: true },
                { name: '⏰ Tempo Restante', value: timeRemaining > 0 ? `${hoursLeft}h ${minutesLeft}m` : 'Expirado - Use novamente para resetar', inline: true }
            )
            .setFooter({ text: `Missão iniciada em ${missionStart.toLocaleString('pt-BR')} (2h para completar)` });

        // Se completou e não resgatou - permite apenas resgatar recompensa
        if (mission.progresso >= missionDef.goal && !mission.recompensa_resgatada) {
            embed.addFields({ name: '✅ Status', value: 'Completada! Clique no botão para resgatar e ativar a próxima missão.', inline: false });
        } else if (mission.recompensa_resgatada) {
            embed.addFields({ name: '✅ Status', value: 'Recompensa resgatada! Clique para ativar outra missão.', inline: false });
        } else if (timeRemaining <= 0) {
            embed.addFields({ name: '⏰ Status', value: 'Tempo expirado! Use /missao novamente para uma nova missão.', inline: false });
        } else {
            embed.addFields({ name: '🔄 Status', value: 'Em andamento...', inline: false });
        }

        const complete=Number(mission.progresso)>=Number(missionDef.goal);
        let components=[];
        if (complete){
           const sentAt=Date.now();
           components=[new ActionRowBuilder().addComponents(new ButtonBuilder()
             .setCustomId(`missao_next|${discordId}|${mission.missao_key}|${sentAt}`)
             .setLabel('Resgatar e ativar outra missão').setStyle(ButtonStyle.Success).setEmoji('🎯'))];
           embed.addFields({name:'🎁 Próxima missão',value:'Clique para resgatar sua recompensa pendente (se houver) e começar outra missão. O botão vale 15 minutos.',inline:false});
        } else if (timeRemaining<=0){
           await resetPlayerMission(discordId,MISSIONS);
           embed.addFields({name:'🔄 Nova missão',value:'Uma nova missão foi sorteada. Use /missao novamente para vê-la.',inline:false});
        }

        await safeReply({ embeds: [embed], components });
    }
};

module.exports.handleNextMissionButton=async function(interaction){
 const [,owner,key,msRaw]=interaction.customId.split('|');
 if(owner!==interaction.user.id)return interaction.reply({content:'❌ Botão de outro jogador.',ephemeral:true});
 await interaction.deferReply({ephemeral:true});
 const ts=Number(msRaw);
 if(!Number.isFinite(ts)||Date.now()-ts>15*60*1000)return interaction.editReply('⏳ O botão expirou. Use `/missao` para continuar.');
 try{
   const result=await claimAndAdvanceMission(owner,key,ts,MISSIONS);
   return interaction.editReply(`✅ **Nova missão ativada:** ${result.next.emoji} **${result.next.name}**!${result.reward?`\n💰 Recompensa anterior: **+${result.reward} PC**.`:''}\nUse \`/missao\` para ver o objetivo.`);
 }catch(e){return interaction.editReply(`❌ ${e.message}`)}
};

// Also export raw MISSIONS defs so other modules can inspect goals/keys if needed
module.exports.MISSIONS = MISSIONS;
