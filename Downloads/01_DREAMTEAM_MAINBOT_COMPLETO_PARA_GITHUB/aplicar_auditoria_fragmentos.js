/*
 * PATCH ADITIVO — fragmentos da Torre.
 * Uso: node aplicar_auditoria_fragmentos.js (na RAIZ do Mainbot atual).
 * Não substitui torre.js: modifica apenas os pontos que registram fragmentos.
 * Faz backup. Valida TODOS os alvos antes de escrever. Repetir é seguro.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const target = path.join(process.cwd(), 'src', 'commands', 'torre.js');
if (!fs.existsSync(target)) {
  console.error('❌ Execute na raiz do Mainbot (onde existe src/commands/torre.js).');
  process.exit(1);
}
const original = fs.readFileSync(target, 'utf8');
if (original.includes('async function auditTowerFragments(conn, data)')) {
  const expected = ['andar_comum', 'duplicata_reliquia', 'desafio_ascendente', 'fabricacao_reliquia', 'loja_orbs'];
  const missing = expected.filter(s => !original.includes(`source:'${s}'`));
  if(missing.length) {
    console.error('❌ Auditoria parcial detectada. Não alterei nada. Revise os marcadores:', missing.join(', '));
    process.exit(1);
  }
  console.log('✅ Auditoria de fragmentos já aplicada. Nada foi modificado.');
  process.exit(0);
}
const helper = `// Registro analítico opcional. Não modifica o cálculo de fragmentos.
async function auditTowerFragments(conn, data) {
    const delta = Number(data.delta);
    if (!Number.isSafeInteger(delta) || delta === 0) return;
    await conn.query('SAVEPOINT tower_fragments_audit');
    try {
        await conn.query(\`INSERT INTO tower_fragment_events
            (event_key, discord_id, source, delta, season_key, ascension_level, floor, details)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
            ON CONFLICT (event_key) DO NOTHING RETURNING id\`, [
            String(data.eventKey || crypto.randomUUID()), String(data.discordId),
            String(data.source), delta, data.seasonKey || null,
            data.ascensionLevel ?? null, data.floor ?? null,
            JSON.stringify(data.details || {})
        ]);
        await conn.query('RELEASE SAVEPOINT tower_fragments_audit');
    } catch (err) {
        await conn.query('ROLLBACK TO SAVEPOINT tower_fragments_audit');
        await conn.query('RELEASE SAVEPOINT tower_fragments_audit');
        console.warn('[tower-fragments-audit] Movimento de fragmentos não registrado:', err.message);
    }
}

`;
const steps = [
  ['auxiliar de auditoria', 'const TOTAL_FLOORS = 50;', helper + 'const TOTAL_FLOORS = 50;'],
  ['assinatura da recompensa normal', 'async function rollNormalRelicReward(conn, discordId, floor, ascensionLevel = 0, repeated = false) {', 'async function rollNormalRelicReward(conn, discordId, floor, ascensionLevel = 0, repeated = false, seasonKey = null) {'],
  ['drop de andar', "        await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + 1 WHERE discord_id = ?', [discordId]);\n        return {text:'🧩 Recompensa extra: +1 Fragmento de Relíquia.'};", "        await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + 1 WHERE discord_id = ?', [discordId]);\n        await auditTowerFragments(conn, {discordId, source:'andar_comum', delta:1, seasonKey, ascensionLevel, floor, details:{repeated}});\n        return {text:'🧩 Recompensa extra: +1 Fragmento de Relíquia.'};"],
  ['temporada do andar', 'normalRelicReward = await rollNormalRelicReward(conn,discordId,floor,ascensionLevel,repeatedFloor);', 'normalRelicReward = await rollNormalRelicReward(conn,discordId,floor,ascensionLevel,repeatedFloor,state.season_key);'],
  ['desafio do Ascendente', "                await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + ? WHERE discord_id = ?', [challengePrize.fragments, discordId]);\n                balance = after;", "                await conn.query('UPDATE tower_progress SET relic_fragments = COALESCE(relic_fragments,0) + ? WHERE discord_id = ?', [challengePrize.fragments, discordId]);\n                await auditTowerFragments(conn,{discordId,source:'desafio_ascendente',delta:challengePrize.fragments,seasonKey:state.season_key,ascensionLevel,floor,details:{bossFloor:relicState.ascendantChallenge.bossFloor,stake:ascendantChallengeStake}});\n                balance = after;"],
  ['relíquia duplicada', "                    [duplicateFragments, ownerId]\n                );\n                await conn.query(\`\n                    INSERT INTO player_transactions", "                    [duplicateFragments, ownerId]\n                );\n                await auditTowerFragments(conn,{discordId:ownerId,source:'duplicata_reliquia',delta:duplicateFragments,seasonKey:state.season_key,ascensionLevel:state.ascension_level,floor:event.floor ?? state.current_floor,details:{relic:code,event:event.type}});\n                await conn.query(\`\n                    INSERT INTO player_transactions"],
  ['fabricação de relíquia', "await conn.query('UPDATE tower_progress SET relic_fragments=relic_fragments-?,updated_at=NOW() WHERE discord_id=?',[frags,ownerId]);await conn.query('INSERT INTO tower_relic_inventory", "await conn.query('UPDATE tower_progress SET relic_fragments=relic_fragments-?,updated_at=NOW() WHERE discord_id=?',[frags,ownerId]);await auditTowerFragments(conn,{discordId:ownerId,source:'fabricacao_reliquia',delta:-frags,seasonKey:state.season_key,ascensionLevel:state.ascension_level,floor:state.current_floor,details:{relic:code,randomMode}});await conn.query('INSERT INTO tower_relic_inventory"],
  ['compra de Orb', "      orbCode:code,quantity:1,fragments:orb.fragments});\n    await conn.commit();", "      orbCode:code,quantity:1,fragments:orb.fragments});\n    await auditTowerFragments(conn,{discordId:interaction.user.id,source:'loja_orbs',delta:-orb.fragments,seasonKey:meta.season_key,ascensionLevel:meta.ascension_level,floor:meta.current_floor,details:{orb:code}});\n    await conn.commit();"]
];
let result = original;
for(const [name, oldText, newText] of steps) {
  const num = result.split(oldText).length-1;
  if(num !== 1) {
    console.error(`❌ Não encontrei exatamente um marcador para ${name} (${num} encontrados). Nenhum arquivo foi alterado.`);
    process.exit(1);
  }
  result = result.replace(oldText, newText);
}
const backup = target + `.backup-fragmentos-${new Date().toISOString().replace(/[:.]/g,'-')}`;
fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
fs.writeFileSync(target, result, 'utf8');
console.log(`✅ Auditoria de fragmentos aplicada sem substituir a Torre.\nBackup: ${backup}\nAgora reinicie o Mainbot (depois do SQL).`);
