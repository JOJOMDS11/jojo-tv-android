const { query } = require('../connection');

// Função utilitária para gerar slug do nome do torneio
function slugify(str) {
  return str
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // remove acentos
    .replace(/[^\w\s-]/g, '') // remove caracteres especiais
    .trim().toLowerCase().replace(/\s+/g, '_');
}

async function ensureTable() {}

// Cria um novo torneio na tabela tournaments
async function createTournament({ name, date, time, format, max_teams, prize_1st, prize_2nd, prize_3rd, status }) {
  await ensureTable();
  const slugName = slugify(name);
  const sql = `INSERT INTO tournaments (name, date, time, format, max_teams, prize_1st, prize_2nd, prize_3rd, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  await query(sql, [slugName, date, time, format, max_teams, prize_1st, prize_2nd, prize_3rd, status]);
}

async function listTournaments() {
  await ensureTable();
  const rows = await query('SELECT * FROM tournaments ORDER BY created_at DESC');
  return rows;
}

async function getTournamentByName(name) {
  await ensureTable();
  const slugName = slugify(name);
  const rows = await query('SELECT * FROM tournaments WHERE LOWER(name)=LOWER(?) LIMIT 1', [slugName]);
  return rows[0] || null;
}

async function registerTeam(tournamentId, teamId, ownerDiscordId) {
  await ensureTable();
  try {
    // Ao inserir em tournament_registrations, incluir owner_discord_id
    await query('INSERT INTO tournament_registrations (tournament_id, team_id, owner_discord_id) VALUES (?, ?, ?)', [tournamentId, teamId, ownerDiscordId]);
    return true;
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return false; // já inscrito
    throw e;
  }
}

async function countRegistrations(tournamentId) {
  const rows = await query('SELECT COUNT(*) as total FROM tournament_registrations WHERE tournament_id=?', [tournamentId]);
  return rows[0]?.total || 0;
}

async function listRegistrations(tournamentId) {
  // Corrigido para usar a tabela e coluna corretas do banco
  const rows = await query(`SELECT tr.*, t.name as team_name, t.owner_discord_id FROM tournament_registrations tr
    LEFT JOIN teams t ON tr.team_id = t.id
    WHERE tr.tournament_id=? ORDER BY tr.id ASC`, [tournamentId]);
  return rows;
}

module.exports = { listTournaments, getTournamentByName, registerTeam, countRegistrations, listRegistrations, ensureTable, createTournament };
