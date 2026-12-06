// Script para simular criação de torneio e inscrições de 4 times
const Tournament = require('../src/database/models/tournament');
const { query, connectDB } = require('../src/database/connection');

async function main() {
  // Conectar ao banco de dados
  await connectDB();
  // Cria torneio de teste
  const nome = 'Teste';
  const data = '2025-09-15';
  const horario = '20:00';
  const formato = 'Mata-mata';
  const max_teams = 4;
  const prize_1st = '1000';
  const prize_2nd = '500';
  const prize_3rd = '250';
  const status = 'upcoming';

  await Tournament.ensureTable();
  await Tournament.createTournament({
    name: nome,
    date: data,
    time: horario,
    format: formato,
    max_teams,
    prize_1st,
    prize_2nd,
    prize_3rd,
    status
  });
  const torneio = await Tournament.getTournamentByName(nome);
  console.log('Torneio criado:', torneio);

  // Criar 4 times simulados e inscrever
  const teamNames = ['INTER', 'GRMEIO', 'FLAMENGO', 'CORINTHIANS'];
  for (let i = 0; i < teamNames.length; i++) {
    const teamName = teamNames[i];
    const ownerDiscordId = `simuser${i + 1}`;
    // Insere time na tabela teams se não existir
    let [team] = await query('SELECT * FROM teams WHERE name=?', [teamName]);
    if (!team) {
      await query('INSERT INTO teams (name, owner_discord_id, gk_card_id, vl_card_id, pv_card_id) VALUES (?, ?, 1, 2, 3)', [teamName, ownerDiscordId]);
      [team] = await query('SELECT * FROM teams WHERE name=?', [teamName]);
    }
    // Inscreve time no torneio
    await Tournament.registerTeam(torneio.id, team.id, ownerDiscordId);
    console.log(`Time ${teamName} inscrito!`);
  }

  // Listar inscrições
  const regs = await Tournament.listRegistrations(torneio.id);
  console.log('Inscrições:', regs.map(r => r.team_name));
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });