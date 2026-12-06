'use strict';
/** Schedules only; this module has no Discord/DB dependencies. */
const shuffle = (items, rng = Math.random) => {
  const values = [...items];
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(rng() * (i + 1))));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
};
const power2Below = n => 2 ** Math.floor(Math.log2(n));
const overall = team => Number(team?.overall) || 0;
const id = team => Number(team?.team_id || team?.id);

function roundRobin(teamIds, double = false) {
  const ids = [...teamIds];
  if (ids.length % 2) ids.push(null);
  const rounds = [], count = ids.length - 1;
  let order = [...ids];
  for (let r = 0; r < count; r++) {
    const games = [];
    for (let i = 0; i < ids.length / 2; i++) {
      const a = order[i], b = order[ids.length - 1 - i];
      if (a != null && b != null) games.push({ team1_id: r % 2 ? b : a, team2_id: r % 2 ? a : b });
    }
    rounds.push(games);
    order = [order[0], order[order.length - 1], ...order.slice(1, -1)];
  }
  if (double) {
    rounds.push(...rounds.slice(0, count).map(games => games.map(m => ({ team1_id: m.team2_id, team2_id: m.team1_id }))));
  }
  return rounds;
}

function leagueSchedule(teams, { double = false, gamesPerTeam = null } = {}) {
  const n = teams.length;
  const max = (n - 1) * (double ? 2 : 1);
  const requested = gamesPerTeam == null ? max : Number(gamesPerTeam);
  if (!Number.isInteger(requested) || requested < 1 || requested > max) throw new Error(`A liga permite de 1 a ${max} jogos por time.`);
  // Odd-sized league: every matchday has a BYE. Partial cycles would be unequal.
  if (n % 2 === 1 && requested % (n - 1) !== 0) {
    throw new Error(`Com ${n} times, todos precisam jogar igualmente: escolha ${n - 1}${double ? ` ou ${(n - 1) * 2}` : ''} jogos por time.`);
  }
  const roundsNeeded = n % 2 ? requested * n / (n - 1) : requested;
  return roundRobin(teams.map(id), double).slice(0, roundsNeeded).flatMap((games, ri) => games.map(m => ({ ...m, phase: 'league', round_no: ri + 1, group_code: null })));
}

function groupSchedule(teams, rng = Math.random) {
  const entries = shuffle(teams, rng);
  const numGroups = entries.length >= 6 ? Math.max(2, Math.floor(entries.length / 4)) : 1;
  const groups = Array.from({length: numGroups}, () => []);
  entries.forEach((t, i) => groups[i % numGroups].push(t));
  const fixtures = groups.flatMap((group, idx) => roundRobin(group.map(id)).flatMap((games, ridx) => games.map(game => ({...game, phase:'groups', round_no:ridx+1, group_code:String.fromCharCode(65 + idx)}))));
  return {groups: groups.map(g => g.map(id)), fixtures};
}

function knockoutStart(teams, rng = Math.random) {
  const n = teams.length;
  if (n < 2) throw new Error('É necessário pelo menos 2 times.');
  // Three teams cannot play straight single elimination without a free final berth.
  if (n === 3) return { phase:'mini_league', waiting:[], matches:leagueSchedule(teams, {double:false}).map(m=>({...m,phase:'mini_league'})) };
  const target = power2Below(n);
  const playinCount = (n - target) * 2;
  if (!playinCount) return {phase:'knockout', waiting:[], matches:pair(shuffle(teams.map(id), rng), 'knockout', 1)};
  // Lowest OVR teams play preliminary qualifiers; strong ones join the main bracket,
  // never skipping directly to the championship final.
  const ordered = [...teams].sort((a,b) => overall(a)-overall(b) || id(a)-id(b));
  const playin = shuffle(ordered.slice(0, playinCount).map(id), rng);
  const waiting = ordered.slice(playinCount).map(id);
  return { phase:'playin', waiting, matches:pair(playin, 'playin', 1) };
}
function pair(ids, phase, round_no) {
  if (ids.length % 2) throw new Error(`Chave ${phase} não pode ter um participante sem adversário.`);
  return Array.from({length: ids.length/2}, (_,i) => ({team1_id:ids[2*i],team2_id:ids[2*i+1],phase,round_no,group_code:null}));
}
function standings(teamIds, matches) {
  const scores = new Map(teamIds.map(teamId => [Number(teamId), {team_id:Number(teamId),pts:0,j:0,v:0,e:0,d:0,gp:0,gc:0,sg:0}]));
  for (const match of matches) {
    if (match.status !== 'finished') continue;
    const a = scores.get(Number(match.team1_id)), b = scores.get(Number(match.team2_id));
    if (!a || !b) continue;
    const s1=Number(match.score1),s2=Number(match.score2);
    a.j++; b.j++;a.gp+=s1;a.gc+=s2;b.gp+=s2;b.gc+=s1;
    if(s1>s2){a.pts+=3;a.v++;b.d++;} else if(s1<s2){b.pts+=3;b.v++;a.d++;} else {a.pts++;b.pts++;a.e++;b.e++;}
  }
  return [...scores.values()].map(t=>({...t,sg:t.gp-t.gc})).sort((a,b)=>b.pts-a.pts||b.sg-a.sg||b.gp-a.gp||a.team_id-b.team_id);
}
function qualifiers(groups, matches) {
  const codes=Object.keys(groups).sort();
  const qualified = codes.map(code => standings(groups[code], matches.filter(m=>m.phase==='groups' && m.group_code===code)).slice(0,Math.min(2,groups[code].length)).map(t=>t.team_id));
  if (qualified.length === 1) {
    const code=codes[0];return standings(groups[code],matches.filter(m=>m.phase==='groups')).slice(0,Math.min(4,groups[code].length)).map(t=>t.team_id);
  }
  if (qualified.length === 2) return [qualified[0][0],qualified[1][1],qualified[1][0],qualified[0][1]];
  // Cross first and second of different groups.
  return qualified.flatMap((group,i)=>[group[0],qualified[(i+1)%qualified.length][1]]).filter(Number.isInteger);
}
module.exports={shuffle,roundRobin,leagueSchedule,groupSchedule,knockoutStart,pair,standings,qualifiers,power2Below};
