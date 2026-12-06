/**
 * Proteção de elenco/cartas enquanto uma partida está sendo disputada.
 * Trava local os inícios concorrentes no mesmo processo e consulta os estados
 * persistidos para bloquear cliques antigos e retomadas após restart.
 * Não confundir inscrição no torneio com estar em uma PARTIDA do torneio.
 */
const { query } = require('../database/connection');
const running = new Map();
let dbQuery = query;
const idOf = value => String(value || '');

function localModes(id) { return (running.get(idOf(id)) || []).map(x => x.mode); }
function localMode(id) { return localModes(id)[0] || null; }
async function storedModes(discordId, ignoreTournamentMatchId = null) {
    const id = idOf(discordId);
    if (!id) return [];
    const registry = (await dbQuery(`SELECT to_regclass('public.tower_progress') AS tower,
        to_regclass('public.amistoso_match_history') AS friendly,
        to_regclass('public.dt_tournament_matches') AS tournament_matches,
        to_regclass('public.dt_tournament_entries') AS tournament_entries`))[0] || {};
    const found = [];
    if (registry.tower) {
        const rows = await dbQuery(`SELECT 1 FROM tower_progress WHERE discord_id = ? AND match_active = TRUE
             AND match_started_at > NOW() - INTERVAL '20 minutes' LIMIT 1`, [id]);
        if (rows.length) found.push('Torre');
    }
    if (registry.friendly) {
        const rows = await dbQuery(`SELECT 1 FROM amistoso_match_history
            WHERE discord_id = ? AND status = 'running' AND created_at > NOW() - INTERVAL '30 minutes' LIMIT 1`, [id]);
        if (rows.length) found.push('Amistoso');
    }
    if (registry.tournament_matches && registry.tournament_entries) {
        const args = [id];
        let extra = '';
        if (ignoreTournamentMatchId != null) {extra = ' AND m.id <> ?';args.push(Number(ignoreTournamentMatchId));}
        const rows = await dbQuery(`SELECT 1 FROM dt_tournament_matches m
            JOIN dt_tournament_entries e ON e.tournament_id = m.tournament_id
            WHERE e.owner_discord_id = ? AND e.team_id IN (m.team1_id, m.team2_id)
              AND m.status IN ('running', 'ready_resume') ${extra} LIMIT 1`, args);
        if (rows.length) found.push('Torneio');
    }
    return found;
}
async function storedMode(discordId, ignoreTournamentMatchId = null) {
    return (await storedModes(discordId, ignoreTournamentMatchId))[0] || null;
}
async function activeMode(id) { return localMode(id) || await storedMode(id); }
function lockMessage(mode) {
    return `🔒 **Time bloqueado durante a partida!** Você está em ${mode || 'uma partida'}.
` +
        'Espere o resultado final para vender, escalar, alterar cartas, treinador, estilo ou patrocínio.';
}
async function denyIfPlaying(interaction, options = {}) {
    let mode;
    try {
        if (options.onlyModes) {
            const modes=[...localModes(interaction.user.id),...await storedModes(interaction.user.id)];
            mode=modes.find(item=>options.onlyModes.includes(item))||null;
        } else mode=await activeMode(interaction.user.id);
    }
    catch (err) {
        console.error('[proteção de partida] Não foi possível consultar o banco:', err);
        mode = 'verificação de partida indisponível'; // falha fechada
    }
    if (!mode) return false;
    const content = mode === 'verificação de partida indisponível'
        ? '⏳ Não consegui verificar se seu time está em jogo. Tente novamente em instantes.'
        : lockMessage(mode);
    try {
        if (interaction.deferred || interaction.replied) await interaction.followUp({ content, ephemeral: true });
        else await interaction.reply({ content, ephemeral: true });
    } catch (err) {console.warn('[proteção de partida] Não foi possível avisar:', err.message);}
    return true;
}
/** Reserve todos os participantes ANTES de ler escalações/iniciar a narração. */
// Torre, Amistoso e Desafio podem coexistir. Trava alterações no elenco em
// QUALQUER partida; continua bloqueando partidas simultâneas do mesmo modo.
// Torneios continuam exclusivos por segurança dos confrontos oficiais.
function conflicts(existing, requested) {
    return existing.some(m => m === requested || m === 'Torneio' || requested === 'Torneio');
}
async function acquirePlayers(ids, mode, opts = {}) {
    const players = [...new Set(ids.filter(Boolean).map(idOf))];
    if (!players.length) throw new Error('Partida sem participantes.');
    if (players.some(id => conflicts(localModes(id), mode))) return null;
    const token = Symbol(mode);
    for (const id of players) running.set(id, [...(running.get(id) || []), { token, mode }]);
    const release = () => {
        for (const id of players) {
            const remaining = (running.get(id) || []).filter(entry => entry.token !== token);
            if (remaining.length) running.set(id, remaining);
            else running.delete(id);
        }
    };
    try {
        for (const id of players) {
            const existing = await storedModes(id, opts.ignoreTournamentMatchId);
            if (conflicts(existing, mode)) { release(); return null; }
        }
        return { release, players, mode };
    } catch (err) { release(); throw err; }
}
const READ_ONLY_COMMANDS = new Set([
    'ajuda','dicas','dicasgameplay','novaseason',
    'meutime','mostrartime','minhascartas','mostrarcartas','mostrarcarta',
    'vercartas','jojoscore','statscartas','timestats','ranking','leiloes',
    'campeoes','conquistas','purplecoins'
]);
function blocksCommand(name, subcommand) {
    if (READ_ONLY_COMMANDS.has(name)) return false;
    if (name === 'amistoso' || name === 'desafiar' || name === 'estilos' || (name === 'torre' && subcommand === 'entrar')) return false;
    if (name === 'torre' && ['status','ranking','recompensas','fragmentos'].includes(subcommand)) return false;
    if (name === 'orb' && ['chances','inventario'].includes(subcommand)) return false;
    return true;
}
function blocksComponent(id) {
    // A paginação de cards e os botões de cancelar continuam liberados.
    if (/^(mc_|cards_|cancel_|decline_|orb_cancel\||reroll_cancel\||tower_orb_cancel\||tower_repair_cancel\|)/.test(id)) return false;
    return /^(equip_pick_|confirm_equip_|confirmar_compra_|orb_confirm\||trocapos_|reroll_confirm\||upgrade_|tower_relics\||tower_relic_position\||tower_craft\||tower_orb_buy\||tower_repair_entry\||tower_repair_confirm\||tower_event\||tower_contract\||tower_buff\||tower_reset\||tower_challenge\||missao_next\|)/.test(id);
}
module.exports = { activeMode, storedMode, storedModes, acquirePlayers, denyIfPlaying, blocksCommand, blocksComponent, lockMessage,
    __test: { running, setQuery(fn){dbQuery=fn;}, resetQuery(){dbQuery=query;} } };
