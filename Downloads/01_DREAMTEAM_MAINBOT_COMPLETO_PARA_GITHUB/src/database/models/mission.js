const { query,pool } = require('../connection');

// Busca missão ativa do player
async function getPlayerActiveMission(discordId) {
    const rows = await query('SELECT * FROM missao_player WHERE discord_id = ?', [discordId]);
    return rows[0] || null;
}

// Atualiza progresso de uma missão
async function updatePlayerMission(discordId, missaoKey, progresso, recompensaResgatada = false) {
    await query(
        'UPDATE missao_player SET progresso = ?, recompensa_resgatada = ? WHERE discord_id = ? AND missao_key = ?',
        [progresso, recompensaResgatada, discordId, missaoKey]
    );
}

// Atualiza atomicamente o progresso e avisa UMA vez ao atingir a meta.
async function incrementPlayerMission(discordId, missaoKey, delta=1, goal=null){
    const numericGoal=Number(goal);
    if(!Number.isFinite(numericGoal)||numericGoal<=0){
        const defs=require('../../commands/missao').MISSIONS;
        goal=defs.find(m=>m.key===missaoKey || m.base===missaoKey)?.goal||null;
    }
    if(typeof goal==='number' && goal>0){
       const updated=await query(
         `UPDATE missao_player SET progresso=LEAST(?,COALESCE(progresso,0)+?)
          WHERE discord_id=? AND missao_key=? AND COALESCE(progresso,0)<? AND recompensa_resgatada=FALSE
          RETURNING progresso`,[goal,delta,discordId,missaoKey,goal]);
       if(Number(updated.rows?.[0]?.progresso)>=goal){
         notifyMissionComplete(discordId,missaoKey).catch(e=>console.warn('[missao DM]',e.message));
       }
    }else{
       await query('UPDATE missao_player SET progresso=COALESCE(progresso,0)+? WHERE discord_id=? AND missao_key=?',[delta,discordId,missaoKey]);
    }
}

async function notifyMissionComplete(discordId,key){
 const client=global.__dreamteamClient;
 if(!client?.users?.fetch)return;
 const {ActionRowBuilder,ButtonBuilder,ButtonStyle}=require('discord.js');
 const user=await client.users.fetch(discordId);
 const row=new ActionRowBuilder().addComponents(new ButtonBuilder()
     .setCustomId(`missao_next|${discordId}|${key}|${Date.now()}`)
     .setLabel('Ativar outra missão').setStyle(ButtonStyle.Success).setEmoji('🎯'));
 try{
   await user.send({content:'✅ **MISSÃO CONCLUÍDA!**\nSua recompensa está pronta. Clique para resgatar e ativar outra missão, ou use `/missao` quando quiser. O botão vale por 15 minutos.',components:[row]});
 }catch(e){console.warn(`[missao] DM indisponível para ${discordId}:`,e.message);}
}

// O botão conclui o resgate e ativa uma nova missão numa única transação.
async function claimAndAdvanceMission(discordId,expectedKey,createdBefore,missions){
 const conn=await pool.getConnection();
 try{
   await conn.beginTransaction();
   const [rows]=await conn.query('SELECT * FROM missao_player WHERE discord_id=? FOR UPDATE',[discordId]);
   const mission=rows?.[0];
   if(!mission||mission.missao_key!==expectedKey)throw Error('Esta missão não está mais ativa. Use /missao.');
   if(mission.created_at && new Date(mission.created_at).getTime()>Number(createdBefore))throw Error('Esta mensagem é de uma missão antiga. Use /missao.');
   const def=missions.find(m=>m.key===expectedKey||m.base===expectedKey);
   if(!def||Number(mission.progresso)<def.goal)throw Error('Missão ainda não concluída.');
   let reward=0;
   if(!mission.recompensa_resgatada){
     const [players]=await conn.query('SELECT purple_coins,username,name FROM players WHERE discord_id=? FOR UPDATE',[discordId]);
     const player=players?.[0];if(!player)throw Error('Jogador não encontrado.');
     reward=Number(def.rewardAmount)||0;
     const before=Number(player.purple_coins)||0;
     await conn.query('UPDATE players SET purple_coins=COALESCE(purple_coins,0)+?,purple_coins_earned=COALESCE(purple_coins_earned,0)+?,updated_at=NOW() WHERE discord_id=?',[reward,reward,discordId]);
     await conn.query(`INSERT INTO player_transactions(discord_user_id,discord_username,transaction_type,item_type,item_name,amount,balance_before,balance_after,metadata)
       VALUES (?,?,'GAIN','mission',?,?,?,?,?::jsonb) RETURNING id`,[discordId,player.username||player.name||null,def.name,reward,before,before+reward,JSON.stringify({source:'mission_reward',missionKey:expectedKey})]);
   }
   const next=selectMissionByWeights(missions,{epica:25,rara:40,normal:35});
   await conn.query('DELETE FROM missao_player WHERE discord_id=?',[discordId]);
   await conn.query('INSERT INTO missao_player(discord_id,missao_key,progresso,recompensa_resgatada,created_at) VALUES (?,?,0,FALSE,NOW()) RETURNING discord_id',[discordId,next.key]);
   await conn.commit();return {reward,next};
 }catch(e){await conn.rollback();throw e}finally{conn.release();}
}

// Cria missão única para o player se não existir
async function createPlayerMission(discordId, missions) {
    // Sorteia uma missão (ponderada por tier: epica/rara/normal)
    // Pesos padrão: epica 25%, rara 40%, normal 35%
    const weights = { epica: 25, rara: 40, normal: 35 };
    const mission = selectMissionByWeights(missions, weights);
    try {
        await query(
            'INSERT IGNORE INTO missao_player (discord_id, missao_key, progresso, recompensa_resgatada, created_at) VALUES (?, ?, 0, FALSE, CURRENT_TIMESTAMP)',
            [discordId, mission.key]
        );
    } catch (e) {
        // Se a coluna created_at não existir (DB antigo), tenta sem ela
        console.warn('mission.createPlayerMission: falling back to INSERT without created_at:', e && e.message ? e.message : e);
        await query(
            'INSERT IGNORE INTO missao_player (discord_id, missao_key, progresso, recompensa_resgatada) VALUES (?, ?, 0, FALSE)',
            [discordId, mission.key]
        );
    }
}

// Seleciona um objeto de missão a partir de um array, usando pesos por tier
function selectMissionByWeights(missions, weightsByTier) {
    if (!Array.isArray(missions) || missions.length === 0) return null;
    // Map missions to effective weight
    const items = missions.map(m => ({ mission: m, weight: (weightsByTier && weightsByTier[m.tier]) || 0 }));
    const total = items.reduce((s, it) => s + Math.max(0, Number(it.weight) || 0), 0);
    if (total <= 0) {
        // fallback uniform random
        return missions[Math.floor(Math.random() * missions.length)];
    }
    let r = Math.random() * total;
    for (const it of items) {
        if (r < it.weight) return it.mission;
        r -= it.weight;
    }
    // fallback last
    return items[items.length - 1].mission;
}

// Reseta missão do player: sempre sorteia nova missão ao resetar, mesmo se não completou
async function resetPlayerMission(discordId, missions) {
    await query('DELETE FROM missao_player WHERE discord_id = ?', [discordId]);
    await createPlayerMission(discordId, missions);
    await query('UPDATE missao_player SET last_reset = CURRENT_TIMESTAMP WHERE discord_id = ?', [discordId]);
}

module.exports = {
    getPlayerActiveMission,
    updatePlayerMission,
    incrementPlayerMission,
    createPlayerMission,
    resetPlayerMission,
    selectMissionByWeights,
    claimAndAdvanceMission, notifyMissionComplete
};
