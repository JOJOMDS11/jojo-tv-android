// Script para iniciar o torneio de teste criado e mostrar os times participantes
const Tournament = require('../src/database/models/tournament');
const { getTeamById } = require('../src/database/models/team');

async function main() {
    // Conectar ao banco de dados
    const { connectDB } = require('../src/database/connection');
    await connectDB();
    // Buscar torneio de teste
    const torneio = await Tournament.getTournamentByName('Teste');
    if (!torneio) {
        console.error('Torneio de teste não encontrado!');
        process.exit(1);
    }
    // Listar inscrições
    const regs = await Tournament.listRegistrations(torneio.id);
    if (!regs || regs.length === 0) {
        console.error('Nenhum time inscrito!');
        process.exit(1);
    }
    // Mostrar times participantes
    console.log('Times inscritos:');
    for (const reg of regs) {
        const team = await getTeamById(reg.team_id);
        console.log('-', team?.name || reg.team_id);
    }
    // Simular início do torneio
    await Tournament.ensureTable();
    await Tournament.createTournament({
        name: torneio.name,
        date: torneio.date,
        time: torneio.time,
        format: torneio.format,
        max_teams: torneio.max_teams,
        prize_1st: torneio.prize_1st,
        prize_2nd: torneio.prize_2nd,
        prize_3rd: torneio.prize_3rd,
        status: 'started'
    });
    console.log('Torneio iniciado!');
    process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
