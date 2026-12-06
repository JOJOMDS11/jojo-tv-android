// Run a quick 2-team tournament test using iniciartorneio logic (rapido)
const Tournament = require('../src/database/models/tournament');
const { connectDB } = require('../src/database/connection');

async function main() {
  await connectDB();

  // Create tournament
  const torneioName = 'teste-2-eq';
  await Tournament.createTournament({
    name: torneioName,
    date: new Date(),
    time: '20:00',
    format: 'Mata-mata',
    max_teams: 2,
    prize_1st: '100',
    prize_2nd: '50',
    prize_3rd: '0',
    status: 'upcoming'
  });

  const t = await Tournament.getTournamentByName(torneioName);
  if (!t) {
    console.error('Não foi possível criar torneio de teste');
    process.exit(1);
  }

  // Two team IDs from user
  const teamA = 1322331056900149248;
  const teamB = 366001292251889696;

  // Ensure there are player templates (GK, VL, PV)
  const { query } = require('../src/database/connection');
  const templates = await query('SELECT * FROM player_templates');
  let gkTemplateId, vlTemplateId, pvTemplateId;
  if (!templates || templates.length < 3) {
    await query("INSERT INTO player_templates (name, position, avatar) VALUES ('Default GK','GK','🥅')");
    await query("INSERT INTO player_templates (name, position, avatar) VALUES ('Default VL','VL','⚽')");
    await query("INSERT INTO player_templates (name, position, avatar) VALUES ('Default PV','PV','🎯')");
    const tpls = await query('SELECT * FROM player_templates');
    gkTemplateId = tpls.find(p => p.position === 'GK').id;
    vlTemplateId = tpls.find(p => p.position === 'VL').id;
    pvTemplateId = tpls.find(p => p.position === 'PV').id;
  } else {
    gkTemplateId = templates.find(p => p.position === 'GK')?.id || templates[0].id;
    vlTemplateId = templates.find(p => p.position === 'VL')?.id || templates[0].id;
    pvTemplateId = templates.find(p => p.position === 'PV')?.id || templates[0].id;
  }

  // Helper to create cards and teams for a given owner discord id
  const ensureTeamWithCards = async (ownerDiscordId, shortName) => {
    // Create 3 cards
    const res1 = await query('INSERT INTO user_cards (discord_id, template_id, player_name, position, avatar, rarity, overall_rating) VALUES (?, ?, ?, ?, ?, ?, ?)', [String(ownerDiscordId), gkTemplateId, `${shortName} GK`, 'GK', '🥅', 'Médio', 50]);
    const gkId = res1.insertId;
    const res2 = await query('INSERT INTO user_cards (discord_id, template_id, player_name, position, avatar, rarity, overall_rating) VALUES (?, ?, ?, ?, ?, ?, ?)', [String(ownerDiscordId), vlTemplateId, `${shortName} VL`, 'VL', '⚽', 'Médio', 50]);
    const vlId = res2.insertId;
    const res3 = await query('INSERT INTO user_cards (discord_id, template_id, player_name, position, avatar, rarity, overall_rating) VALUES (?, ?, ?, ?, ?, ?, ?)', [String(ownerDiscordId), pvTemplateId, `${shortName} PV`, 'PV', '🎯', 'Médio', 50]);
    const pvId = res3.insertId;

    // Create team with these cards
    const teamName = `TEST-${shortName}`;
    const exists = await query('SELECT * FROM teams WHERE owner_discord_id=? LIMIT 1', [String(ownerDiscordId)]);
    if (exists && exists.length > 0) {
      return exists[0];
    }
    const teamIns = await query('INSERT INTO teams (name, owner_discord_id, gk_card_id, vl_card_id, pv_card_id) VALUES (?, ?, ?, ?, ?)', [teamName, String(ownerDiscordId), gkId, vlId, pvId]);
    const teamRow = await query('SELECT * FROM teams WHERE id=?', [teamIns.insertId]);
    return teamRow[0];
  };

  // Ensure both teams exist with cards
  const teamRowA = await ensureTeamWithCards(teamA, 'A');
  const teamRowB = await ensureTeamWithCards(teamB, 'B');

  // Register teams in tournament (using actual team IDs)
  try { await Tournament.registerTeam(t.id, teamRowA.id, String(teamA)); } catch (e) { console.warn('register A:', e.message); }
  try { await Tournament.registerTeam(t.id, teamRowB.id, String(teamB)); } catch (e) { console.warn('register B:', e.message); }

  // Mock minimal interaction and call command
  const command = require('../src/commands/iniciartorneio');
  const mockInteraction = {
    options: {
      getString: (name) => {
        if (name === 'nome') return torneioName;
        if (name === 'velocidade') return 'rapido';
        return null;
      },
      getFocused: () => ''
    },
    deferReply: async () => console.log('[interaction] deferReply'),
    editReply: async (obj) => console.log('[interaction] editReply ->', obj.content || JSON.stringify(obj)),
    followUp: async (obj) => {
      console.log('[interaction] followUp ->', obj.content || (obj.embeds ? obj.embeds.map(e => e.title || e.description).join('\n') : ''));
      return { edit: async (params) => console.log('[message] edit ->', params.embeds ? params.embeds[0].title : params.content) };
    }
  };

  try {
    await command.execute(mockInteraction);
    console.log('Two-team rapid test finished.');
  } catch (e) {
    console.error('Error during two-team run:', e);
  }
}

main();
