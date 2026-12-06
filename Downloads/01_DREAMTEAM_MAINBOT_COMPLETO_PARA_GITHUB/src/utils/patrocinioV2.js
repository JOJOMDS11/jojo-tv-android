'use strict';

// Carregamento preguiçoso: o catálogo e o motor de simulação podem ser usados
// em testes locais sem abrir conexão PostgreSQL. As rotinas de produção continuam
// utilizando a mesma camada de banco quando forem chamadas.
function getDatabase() { return require('../database/connection'); }
const query = (...args) => getDatabase().query(...args);
const pool = { getConnection: (...args) => getDatabase().pool.getConnection(...args) };

// Patrocínio V2: duas linhas de bônus fixos visíveis + uma habilidade especial.
// As chances e os bônus condicionais da habilidade ficam apenas no motor.
const SPONSORS = Object.freeze([
    {
        focus: '⚔️ Ataque · 🛡️ Defesa · ⚡ Criação e contra-ataques',
        code: 'monstro', name: '⚡ MONSTRO', group: 'Bebidas', title: 'Velocidade e pressão',
        publicLines: ['+1,5 pontos de ataque e +1 de defesa.', '+2 p.p. na criação de jogadas.'],
        specialPublic: 'Pode ativar um contra-ataque fulminante após recuperar a bola.',
        fixed: { teamAttack: 1.5, teamDefense: 1, create: 0.02 },
        special: { type: 'counter_after_recovery', chance: 0.04, createBoost: 0.035 }
    },
    {
        focus: '🧠 Criação de jogadas · 🎯 Assistências',
        code: 'spraite', name: '🧠 SPRAITE', group: 'Bebidas', title: 'Criação e distribuição',
        publicLines: ['+2,5 p.p. na criação de jogadas.', '+6 p.p. na chance de assistência.'],
        specialPublic: 'Pode gerar uma segunda oportunidade após uma finalização defendida.',
        fixed: { create: 0.025, assist: 0.06 },
        special: { type: 'second_chance_after_save', chance: 0.10, onTargetBoost: 0.03 }
    },
    {
        focus: '🎯 Chutes no alvo · ⚽ Finalização e rebotes',
        code: 'flanta', name: '🍊 FLANTA', group: 'Bebidas', title: 'Finalização e rebote',
        publicLines: ['+5 p.p. na chance de chute no alvo.', '+2 pontos de finalização para o PV.'],
        specialPublic: 'Pode recuperar a bola após uma finalização bloqueada ou defendida e criar outra oportunidade.',
        fixed: { onTarget: 0.05, cardStats: { pv: { finalizacao: 2 } } },
        special: { type: 'rebound_recovery', chance: 0.07, createBoost: 0.06 }
    },
    {
        focus: '🛡️ Defesa · 🧤 Defesa do goleiro',
        code: 'camelo', name: '🐪 CAMELO', group: 'Tabaco', title: 'Proteção defensiva',
        publicLines: ['+2 pontos de defesa.', '+1,5 p.p. na chance de defesa do goleiro.'],
        specialPublic: 'Pode executar um bloqueio antecipado, interrompendo uma construção adversária antes da finalização.',
        fixed: { teamDefense: 2, save: 0.015 },
        special: { type: 'early_block', chance: 0.03, nextCreateBoost: 0.03 }
    },
    {
        focus: '🛡️ Defesa · 🚫 Bloqueio da criação rival · ⚡ Transições',
        code: 'gudam', name: '🚬 GUDAM', group: 'Tabaco', title: 'Recuperação de bola',
        publicLines: ['+1,5 pontos de defesa.', '-1,2 p.p. na criação adversária.'],
        specialPublic: 'Pode interceptar uma construção adversária, recuperar a posse e iniciar uma transição ofensiva.',
        fixed: { teamDefense: 1.5, oppCreate: -0.012 },
        special: { type: 'interception', chance: 0.04, createBoost: 0.05 }
    },
    {
        focus: '🔥 Criação quando está perdendo · 🎯 Chutes quando empata · 🛡️ Defesa quando vence',
        code: 'bemlboro', name: '🔥 BEMLBORO', group: 'Tabaco', title: 'Desempenho sob pressão',
        publicLines: ['+1 p.p. de criação fixa e +7 p.p. quando estiver perdendo.', 'Se estiver empatando: +5 p.p. na chance de chute no alvo.'],
        specialPublic: 'Fortalece o poder defensivo do time enquanto estiver ganhando.',
        fixed: { create: 0.01, trailingCreate: 0.07, drawingOnTarget: 0.05 },
        special: { type: 'leading_defense', multiplier: 1.05 }
    },
    {
        focus: '🧠 Criação e assistências · 🎯 Chutes no alvo',
        code: 'jvidia', name: '🟢 JVIDIA', group: 'Tecnologia', title: 'Inteligência tática',
        publicLines: ['+4 p.p. na criação de jogadas.', '+5 p.p. na chance de assistência.'],
        specialPublic: 'Pode recuperar uma construção que falhou, permitindo uma nova tentativa na mesma posse.',
        fixed: { create: 0.04, assist: 0.05, onTarget: 0.02 },
        special: { type: 'recover_failed_build', chance: 0.05, createBoost: 0.015, onTargetBoost: 0.015 }
    },
    {
        focus: '⚔️ Ataque · 🎯 Chutes e finalização',
        code: 'naik', name: '👟 NAIK', group: 'Tecnologia', title: 'Finalização inteligente',
        publicLines: ['+1 ponto de ataque e +5 p.p. na chance de chute no alvo.', '+3 FIN para PV, +1,5 FIN para VL e +1,5 p.p. de criação quando o GK finaliza.'],
        specialPublic: 'Pode repetir uma finalização bloqueada ou defendida.',
        fixed: { teamAttack: 1, onTarget: 0.05, gkCreate: 0.015, cardStats: { pv: { finalizacao: 3 }, vl: { finalizacao: 1.5 } } },
        special: { type: 'blocked_shot_replay', chance: 0.05 }
    },
    {
        focus: '🤝 Assistências e tabelas · ⚡ Criação · 🎯 Chutes no alvo',
        code: 'macdonalds', name: '🍟 MACDONALDS', group: 'Tecnologia', title: 'Construção coletiva',
        publicLines: ['+5 p.p. na assistência; +3 p.p. na criação e no chute no alvo.', '+3 p.p. na criação de jogadas combinadas.'],
        specialPublic: 'Pode iniciar uma tabela especial que prepara uma finalização.',
        fixed: { assist: 0.05, comboCreate: 0.03, create: 0.03, onTarget: 0.03 },
        special: { type: 'special_table', chance: 0.12, createBoost: 0.05, onTargetBoost: 0.03 }
    },
    {
        focus: '⚔️ Ataque · 🛡️ Defesa · ➡️ Passe progressivo',
        code: 'wock', name: '💜 WOCK', group: 'Linha premium', title: 'Domínio físico',
        publicLines: ['+3 pontos de ataque.', '+1 ponto de defesa.'],
        specialPublic: 'Pode transformar um passe progressivo em uma oportunidade especial de finalização.',
        fixed: { teamAttack: 3, teamDefense: 1 },
        special: { type: 'progressive_pass', chance: 0.05, createBoost: 0.06 }
    },
    {
        focus: '🌀 Dribles · ⚡ Criação · 🎯 Chutes no alvo',
        code: 'zina', name: '💉 ZINA', group: 'Linha premium', title: 'Instinto técnico',
        publicLines: ['+3 pontos de drible para VL e PV; +4 p.p. no drible.', '+2,5 p.p. na criação e +2,5 p.p. no chute no alvo.'],
        specialPublic: 'Pode transformar uma jogada individual bem-sucedida em uma finalização imediata.',
        fixed: { dribbleSuccess: 0.04, create: 0.025, onTarget: 0.025, cardStats: { vl: { drible: 3 }, pv: { drible: 3 } } },
        special: { type: 'individual_play', chance: 0.15, onTargetBoost: 0.05 }
    },
    {
        focus: '🛡️ Defesa · 🧤 Defesa do goleiro · ⚡ Contra-ataque',
        code: 'panax', name: '💊 PANAX', group: 'Linha premium', title: 'Resiliência',
        publicLines: ['+1,5 pontos de defesa.', '+1,5 p.p. na chance de defesa do goleiro.'],
        specialPublic: 'Pode transformar um bloqueio defensivo em recuperação de posse e contra-ataque.',
        fixed: { teamDefense: 1.5, save: 0.015 },
        special: { type: 'block_to_counter', chance: 0.02 }
    }
]);

const SPONSOR_BY_CODE = new Map(SPONSORS.map(item => [item.code, item]));
const MIN_CONTRACT_MATCHES = 10;
const CONTRACT_REWARD_MIN = 850;
const CONTRACT_REWARD_MAX = 1200;
const ANTI_FARM_MAX_MATCHES = 5;
const ANTI_FARM_WINDOW_MINUTES = 180;

function getSponsor(code) {
    return SPONSOR_BY_CODE.get(String(code || '').trim().toLowerCase()) || null;
}

function displayName(sponsor) {
    if (!sponsor) return 'Sem patrocínio';
    return sponsor.name || sponsor.nome || getSponsor(sponsor.code)?.name || 'Patrocínio';
}

function getPublicSponsorLines(sponsorOrCode) {
    const sponsor = typeof sponsorOrCode === 'string' ? getSponsor(sponsorOrCode) : getSponsor(sponsorOrCode?.code) || sponsorOrCode;
    if (!sponsor) return ['Sem patrocínio ativo.'];
    return [sponsor.focus || 'Benefícios em campo', `✨ **Habilidade especial:** ${sponsor.specialPublic || 'Efeito especial ativo.'}`];
}

function buildSponsorCatalogRow(sponsor) {
    return {
        code: sponsor.code,
        name: sponsor.name,
        group: sponsor.group,
        title: sponsor.title,
        focus: sponsor.focus,
        public_lines: [sponsor.focus],
        special_public: sponsor.specialPublic,
        fixed: sponsor.fixed,
        special: sponsor.special
    };
}

function applySponsorToCards(cards, sponsorOrCode) {
    const sponsor = typeof sponsorOrCode === 'string'
        ? getSponsor(sponsorOrCode)
        : getSponsor(sponsorOrCode?.code) || sponsorOrCode;
    if (!cards || !sponsor) return null;

    const fixed = sponsor.fixed || {};
    const teamBonus = {
        attack: Number(fixed.teamAttack || 0),
        defense: Number(fixed.teamDefense || 0)
    };
    Object.defineProperty(cards, 'teamBonus', {
        value: teamBonus, enumerable: false, configurable: true, writable: true
    });
    Object.defineProperty(cards, 'patrocinio', {
        value: sponsor.code, enumerable: false, configurable: true, writable: true
    });
    // Os metadados do objeto de escalação são intencionalmente não enumeráveis:
    // Object.values(cards) deve continuar contendo SOMENTE GK, VL e PV.
    // Uma cópia por spread/structuredClone perderia esses metadados; por isso
    // guardamos uma cópia enumerável nas próprias cartas, que sobrevivem ao clone.
    for (const role of ['gk', 'vl', 'pv']) {
        if (cards[role] && typeof cards[role] === 'object') {
            cards[role].matchSponsorCode = sponsor.code;
            cards[role].matchTeamBonus = { ...teamBonus };
        }
    }

    for (const [role, statMap] of Object.entries(fixed.cardStats || {})) {
        const card = cards[role];
        if (!card) continue;
        for (const [stat, amount] of Object.entries(statMap || {})) {
            card[stat] = Math.min(115, (Number(card[stat]) || 0) + Number(amount || 0));
        }
        if (typeof card.defesa === 'number') card.def = card.defesa;
        if (typeof card.posicionamento === 'number') card.pos = card.posicionamento;
        if (typeof card.saidaDeBola === 'number') card.sai = card.saidaDeBola;
        card.stats = {
            ...(card.stats && typeof card.stats === 'object' ? card.stats : {}),
            posicionamento: Number(card.posicionamento ?? card.pos) || 0,
            saidaDeBola: Number(card.saidaDeBola ?? card.sai) || 0,
            defesa: Number(card.defesa ?? card.def) || 0,
            drible: Number(card.drible) || 0,
            passe: Number(card.passe) || 0,
            finalizacao: Number(card.finalizacao) || 0
        };
    }
    return sponsor;
}

async function getActiveContractForTeam(teamId, executor = query) {
    if (!teamId) return null;
    const rows = await executor(`
        SELECT * FROM patrocinio_contratos
        WHERE team_id = ? AND status = 'active'
        ORDER BY id DESC LIMIT 1
    `, [teamId]);
    return rows?.[0] || null;
}

async function getTeamSponsor(team) {
    if (!team?.id) return null;
    try {
        const contract = await getActiveContractForTeam(team.id);
        if (!contract) return null;
        const definition = getSponsor(contract.sponsor_code);
        if (!definition) return null;
        return {
            ...definition,
            id: team.patrocinio_id || null,
            nome: definition.name,
            contractId: Number(contract.id),
            contractMatches: Number(contract.matches_completed || 0),
            contractGoal: Number(contract.match_goal || MIN_CONTRACT_MATCHES),
            contractReward: Number(contract.reward_pc || 0)
        };
    } catch (error) {
        console.warn('[patrocinioV2] Não foi possível carregar contrato ativo:', error.message);
        return null;
    }
}

/**
 * A renovação é obrigatória APENAS após o último contrato chegar a 10/10.
 * Contas sem contrato anterior (ou contratos rescindidos) não são bloqueadas.
 * Consultar o registro mais recente impede uma conclusão antiga de bloquear
 * um contrato novo. Erros de banco devem impedir o início da partida.
 * executor opcional permite testar a consulta sem PostgreSQL.
 */
async function getSponsorRenewalRequirement(teamId, executor = query) {
    if (!teamId) return null;
    const rows = await executor(`
        SELECT id, sponsor_code, sponsor_name, status, matches_completed, match_goal
        FROM patrocinio_contratos
        WHERE team_id = ? ORDER BY id DESC LIMIT 1
    `, [teamId]);
    const contract = rows?.[0];
    if (!contract) return null;
    const completed = String(contract.status || '').toLowerCase() === 'completed';
    const exhaustedActive = String(contract.status || '').toLowerCase() === 'active'
        && Number(contract.match_goal) > 0
        && Number(contract.matches_completed) >= Number(contract.match_goal);
    if (!completed && !exhaustedActive) return null;
    const goal = Math.max(1, Number(contract.match_goal) || MIN_CONTRACT_MATCHES);
    const sponsor = getSponsor(contract.sponsor_code);
    return {
        contractId: Number(contract.id),
        sponsorName: contract.sponsor_name || sponsor?.name || 'seu patrocinador',
        progress: goal, goal
    };
}

function sponsorRenewalMessage(requirement, context = '') {
    if (!requirement) return '';
    const origin = context ? ` em **${context}**` : '';
    return `🏢 **PATROCÍNIO ENCERRADO — RENOVAÇÃO NECESSÁRIA!**\n`
        + `Seu contrato com **${requirement.sponsorName}** chegou a **${requirement.progress}/${requirement.goal} desafios**.\n`
        + `🔒 Não é possível começar outra partida${origin} até renovar o patrocínio.\n`
        + '👉 Use **/patrocinio** para renovar ou escolher uma nova proposta. Depois volte a jogar!';
}

async function getPreviousSponsorCode(team) {
    if (!team?.id) return null;
    try {
        const rows = await query(`
            SELECT sponsor_code, status FROM patrocinio_contratos
            WHERE team_id = ? ORDER BY id DESC LIMIT 1
        `, [team.id]);
        const latest = rows?.[0];
        // O mais recente PRECISA estar concluído; contrato rescindido não dá renovação.
        return latest?.status === 'completed' ? (getSponsor(latest.sponsor_code)?.code || null) : null;
    } catch (error) {
        console.warn('[patrocinioV2] Falha ao recuperar último contrato:', error.message);
        return null;
    }
}

function normalizeOfferSession(row) {
    const offers = typeof row.offers === 'string' ? JSON.parse(row.offers) : row.offers;
    return {
        offers,
        pinnedCode: getSponsor(row.pinned_code)?.code || null,
        rerollsRemaining: Number(row.rerolls_remaining),
        freeCurrentAvailable: Boolean(row.free_current_available),
        cycleId: Number(row.cycle_id || 0)
    };
}

// Uma janela de propostas por time e ciclo de contrato, GRAVADA no Supabase.
// Reabrir /patrocinio NÃO cria duas novas chances de reroll.
async function getOrCreateSponsorOfferSession(team) {
    if (!team?.id) throw new Error('Time inválido.');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [teams] = await conn.query('SELECT id FROM teams WHERE id = ? FOR UPDATE', [team.id]);
        if (!teams?.length) throw new Error('Time não encontrado.');
        const [recentRows] = await conn.query('SELECT id, sponsor_code, status FROM patrocinio_contratos WHERE team_id = ? ORDER BY id DESC LIMIT 1', [team.id]);
        const recent = recentRows?.[0] || null;
        if (recent?.status === 'active') throw new Error('Já existe contrato ativo. Abra /patrocinio novamente.');
        const cycleId = Number(recent?.id || 0);
        const pinnedCode = recent?.status === 'completed' ? (getSponsor(recent.sponsor_code)?.code || null) : null;
        const [storedRows] = await conn.query('SELECT * FROM patrocinio_ofertas_v2 WHERE team_id = ? FOR UPDATE', [team.id]);
        const stored = storedRows?.[0] || null;
        if (stored && Number(stored.cycle_id) === cycleId) {
            await conn.commit();
            return normalizeOfferSession(stored);
        }
        const offers = createOfferPackages(pinnedCode);
        await conn.query(`
            INSERT INTO patrocinio_ofertas_v2
                (team_id, cycle_id, pinned_code, offers, rerolls_remaining, free_current_available, updated_at)
            VALUES (?, ?, ?, ?::jsonb, 2, ?, NOW())
            ON CONFLICT (team_id) DO UPDATE SET
                cycle_id = EXCLUDED.cycle_id, pinned_code = EXCLUDED.pinned_code,
                offers = EXCLUDED.offers, rerolls_remaining = 2,
                free_current_available = EXCLUDED.free_current_available, updated_at = NOW()
            RETURNING team_id
        `, [team.id, cycleId, pinnedCode, JSON.stringify(offers), Boolean(pinnedCode)]);
        await conn.commit();
        return { offers, pinnedCode, rerollsRemaining: 2, freeCurrentAvailable: Boolean(pinnedCode), cycleId };
    } catch (error) {
        try { await conn.rollback(); } catch (_) {}
        throw error;
    } finally { conn.release(); }
}

async function rerollSponsorOfferSession(teamId, ownerDiscordId, slot, expectedSession) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [teamRows] = await conn.query('SELECT id FROM teams WHERE id = ? AND owner_discord_id = ? FOR UPDATE', [teamId, ownerDiscordId]);
        if (!teamRows?.length) throw new Error('Este time não pertence a você.');
        const [offerRows] = await conn.query('SELECT * FROM patrocinio_ofertas_v2 WHERE team_id = ? FOR UPDATE', [teamId]);
        const row = offerRows?.[0] || null;
        if (!row) throw new Error('As propostas expiraram. Reabra /patrocinio.');
        const current = normalizeOfferSession(row);
        const matches = current.cycleId === expectedSession?.cycleId
            && JSON.stringify(current.offers) === JSON.stringify(expectedSession?.offers)
            && current.rerollsRemaining === expectedSession?.rerollsRemaining
            && current.freeCurrentAvailable === expectedSession?.freeCurrentAvailable;
        if (!matches) throw new Error('As propostas foram alteradas em outra tela. Reabra /patrocinio.');
        if (!Number.isInteger(slot) || slot < 0 || slot >= current.offers.length) throw new Error('Proposta inválida.');
        const free = Boolean(current.pinnedCode && slot === 0 && current.freeCurrentAvailable);
        if (!free && current.rerollsRemaining <= 0) throw new Error('Os 2 rerolls já foram utilizados.');
        const offers = free ? rerollCurrentOfferPackage(current.offers) : rerollOfferPackageAt(current.offers, null, slot);
        if (offers[slot].code === current.offers[slot].code) throw new Error('Não existe outra opção disponível para este slot.');
        const rerollsRemaining = free ? current.rerollsRemaining : current.rerollsRemaining - 1;
        const freeCurrentAvailable = free ? false : current.freeCurrentAvailable;
        await conn.query(`UPDATE patrocinio_ofertas_v2 SET offers = ?::jsonb, rerolls_remaining = ?,
            free_current_available = ?, updated_at = NOW() WHERE team_id = ?`,
            [JSON.stringify(offers), rerollsRemaining, freeCurrentAvailable, teamId]);
        await conn.commit();
        return { offers, rerollsRemaining, freeCurrentAvailable, pinnedCode: current.pinnedCode, cycleId: current.cycleId };
    } catch (error) {
        try { await conn.rollback(); } catch (_) {}
        throw error;
    } finally { conn.release(); }
}

function createOfferSet(currentCode = null, rng = Math.random) {
    const available = SPONSORS.map(s => s.code).filter(code => code !== currentCode);
    const pick = () => {
        const index = Math.floor(rng() * available.length);
        return available.splice(Math.max(0, index), 1)[0];
    };
    if (currentCode && getSponsor(currentCode)) return [currentCode, pick(), pick()];
    const choices = [];
    while (choices.length < 3 && available.length) choices.push(pick());
    return choices;
}

function rerollSingleOffer(offers, pinnedCurrentCode = null, rng = Math.random) {
    const next = [...offers];
    const eligibleIndexes = next.map((_, index) => index).filter(index => !(pinnedCurrentCode && index === 0));
    if (!eligibleIndexes.length) return next;
    const targetIndex = eligibleIndexes[Math.floor(rng() * eligibleIndexes.length)];
    const used = new Set(next);
    const candidates = SPONSORS.map(s => s.code).filter(code => !used.has(code));
    if (!candidates.length) return next;
    next[targetIndex] = candidates[Math.floor(rng() * candidates.length)];
    return next;
}

function randomInt(min, max, rng = Math.random) {
    return Math.floor(rng() * (max - min + 1)) + min;
}

function createOfferPackages(currentCode = null, rng = Math.random) {
    return createOfferSet(currentCode, rng).map(code => ({
        code,
        rewardPc: randomInt(CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX, rng)
    }));
}

function rerollOfferPackageAt(offers = [], pinnedCurrentCode = null, targetIndex, rng = Math.random) {
    const next = offers.map(offer => ({ ...offer }));
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= next.length) return next;
    if (pinnedCurrentCode && targetIndex === 0) return next;
    const used = new Set(next.map(offer => offer.code));
    const candidates = SPONSORS.map(item => item.code).filter(code => !used.has(code));
    if (!candidates.length) return next;
    const code = candidates[Math.floor(rng() * candidates.length)];
    next[targetIndex] = { code, rewardPc: randomInt(CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX, rng) };
    return next;
}

function rerollCurrentOfferPackage(offers = [], rng = Math.random) {
    const next = offers.map(offer => ({ ...offer }));
    if (!next.length) return next;
    const used = new Set(next.map(offer => offer.code));
    const candidates = SPONSORS.map(item => item.code).filter(code => !used.has(code));
    if (!candidates.length) return next;
    const code = candidates[Math.floor(rng() * candidates.length)];
    next[0] = { code, rewardPc: randomInt(CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX, rng) };
    return next;
}

let antiFarmPromise = null;

function ensureAntiFarmTable() {
    if (!antiFarmPromise) {
        antiFarmPromise = query(`
            CREATE TABLE IF NOT EXISTS patrocinio_partidas_log (
                id BIGSERIAL PRIMARY KEY,
                owner_discord_id VARCHAR(32) NOT NULL,
                opponent_discord_id VARCHAR(32) NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `)
            .then(() => query('CREATE INDEX IF NOT EXISTS idx_patrocinio_partidas_log_pair ON patrocinio_partidas_log (owner_discord_id, opponent_discord_id, created_at DESC)'))
            .then(() => true)
            .catch(error => {
                antiFarmPromise = null;
                console.warn('[patrocinioV2] Não foi possível preparar o controle de partidas repetidas:', error.message);
                return false;
            });
    }
    return antiFarmPromise;
}

async function startSponsorContract({ teamId, ownerDiscordId, sponsorCode, rewardPc }) {
    const sponsor = getSponsor(sponsorCode);
    if (!sponsor) throw new Error('Patrocinador inválido.');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [teams] = await conn.query('SELECT id, patrocinio_id FROM teams WHERE id = ? AND owner_discord_id = ? FOR UPDATE', [teamId, ownerDiscordId]);
        if (!teams?.length) throw new Error('Time não encontrado ou não pertence a você.');
        const [active] = await conn.query("SELECT id FROM patrocinio_contratos WHERE team_id = ? AND status = 'active' FOR UPDATE", [teamId]);
        if (active?.length) throw new Error('Seu time já possui um contrato ativo.');
        // Valida o contrato contra as propostas persistidas. Assim não se assina
        // oferta expirada ou alterada em outra mensagem do Discord.
        const [offerRows] = await conn.query('SELECT * FROM patrocinio_ofertas_v2 WHERE team_id = ? FOR UPDATE', [teamId]);
        const offerRow = offerRows?.[0] || null;
        if (!offerRow) throw new Error('Propostas não encontradas. Use /patrocinio para gerar uma nova tela.');
        const offered = normalizeOfferSession(offerRow).offers.find(offer => offer.code === sponsor.code && Number(offer.rewardPc) === Number(rewardPc));
        if (!offered) throw new Error('A proposta mudou ou expirou. Reabra /patrocinio.');
        const [catalog] = await conn.query('SELECT id FROM patrocinios WHERE codigo = ? AND ativo = TRUE', [sponsor.code]);
        if (!catalog?.[0]) throw new Error('Catálogo V2 não encontrado no banco. Aplique a migração Supabase antes de contratar.');
        const requestedReward = rewardPc == null ? randomInt(CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX) : Number(rewardPc);
        if (!Number.isInteger(requestedReward) || requestedReward < CONTRACT_REWARD_MIN || requestedReward > CONTRACT_REWARD_MAX) {
            throw new Error(`A recompensa do contrato deve ficar entre ${CONTRACT_REWARD_MIN} e ${CONTRACT_REWARD_MAX} PC.`);
        }
        const reward = requestedReward;
        await conn.query(`
            INSERT INTO patrocinio_contratos
                (team_id, owner_discord_id, sponsor_code, sponsor_name, match_goal, matches_completed, reward_pc, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, ?, 'active', NOW(), NOW())
        `, [teamId, ownerDiscordId, sponsor.code, sponsor.name, MIN_CONTRACT_MATCHES, reward]);
        await conn.query('UPDATE teams SET patrocinio_id = ?, data_patrocinio = NOW() WHERE id = ?', [catalog[0].id, teamId]);
        await conn.query('DELETE FROM patrocinio_ofertas_v2 WHERE team_id = ?', [teamId]);
        await conn.commit();
        return { sponsor, rewardPc: reward, matchesGoal: MIN_CONTRACT_MATCHES };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

async function rescindSponsorContract({ teamId, ownerDiscordId }) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [teams] = await conn.query('SELECT id FROM teams WHERE id = ? AND owner_discord_id = ? FOR UPDATE', [teamId, ownerDiscordId]);
        if (!teams?.length) throw new Error('Time não encontrado.');
        const [contracts] = await conn.query("SELECT * FROM patrocinio_contratos WHERE team_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1 FOR UPDATE", [teamId]);
        const contract = contracts?.[0];
        if (!contract) throw new Error('Não existe contrato ativo para rescindir.');
        const penalty = Math.ceil(Number(contract.reward_pc || 0) * 0.60);
        const [players] = await conn.query('SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE', [ownerDiscordId]);
        const player = players?.[0];
        if (!player) throw new Error('Jogador não encontrado.');
        const before = Number(player.purple_coins || 0);
        if (before < penalty) throw new Error(`Você precisa de ${penalty.toLocaleString('pt-BR')} PC para rescindir; possui ${before.toLocaleString('pt-BR')} PC.`);
        const after = before - penalty;
        await conn.query('UPDATE players SET purple_coins = ?, updated_at = NOW() WHERE discord_id = ?', [after, ownerDiscordId]);
        await conn.query("UPDATE patrocinio_contratos SET status = 'rescinded', rescinded_at = NOW(), updated_at = NOW() WHERE id = ?", [contract.id]);
        await conn.query('UPDATE teams SET patrocinio_id = NULL, data_patrocinio = NULL WHERE id = ?', [teamId]);
        await conn.query(`
            INSERT INTO player_transactions
                (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
            VALUES (?, ?, 'SPEND', 'patrocinio_rescisao', ?, ?, ?, ?, ?)
        `, [ownerDiscordId, player.username || player.name || null, `Rescisão ${contract.sponsor_name}`, -penalty, before, after,
            JSON.stringify({ source: 'patrocinio_v2_rescision', contractId: contract.id, sponsorCode: contract.sponsor_code, promisedReward: Number(contract.reward_pc || 0) })]);
        await conn.commit();
        return { penalty, balance: after, sponsorCode: contract.sponsor_code };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

async function creditInTransaction(conn, { discordId, player, amount, itemType, itemName, metadata }) {
    const value = Math.max(0, Math.floor(Number(amount) || 0));
    if (!value) return Number(player.purple_coins || 0);
    const before = Number(player.purple_coins || 0);
    const after = before + value;
    await conn.query(`
        UPDATE players SET purple_coins = ?, purple_coins_earned = COALESCE(purple_coins_earned, 0) + ?, updated_at = NOW()
        WHERE discord_id = ?
    `, [after, value, discordId]);
    await conn.query(`
        INSERT INTO player_transactions
            (discord_user_id, discord_username, transaction_type, item_type, item_name, amount, balance_before, balance_after, metadata)
        VALUES (?, ?, 'GAIN', ?, ?, ?, ?, ?, ?)
    `, [discordId, player.username || player.name || null, itemType, itemName, value, before, after, JSON.stringify(metadata || {})]);
    player.purple_coins = after;
    return after;
}

// Chamado apenas após um /desafiar concluído: paga o bônus por resultado e
// avança um contrato em UMA partida. Ao 10º desafio, paga a recompensa fechada.
async function settleChallengeSponsorMatch({ teamId, ownerDiscordId, opponentOwnerId = null, outcome }) {
    const antiFarmReady = opponentOwnerId ? await ensureAntiFarmTable() : false;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [contracts] = await conn.query(`
            SELECT * FROM patrocinio_contratos
            WHERE team_id = ? AND owner_discord_id = ? AND status = 'active'
            ORDER BY id DESC LIMIT 1 FOR UPDATE
        `, [teamId, ownerDiscordId]);
        const contract = contracts?.[0];
        if (!contract) {
            await conn.commit();
            return { sponsorBonus: 0, contractProgress: null, contractCompleted: false, contractReward: 0 };
        }
        if (antiFarmReady) {
            const [recentRows] = await conn.query(
                `SELECT COUNT(*) AS total FROM patrocinio_partidas_log
                 WHERE owner_discord_id = ? AND opponent_discord_id = ?
                   AND created_at > NOW() - INTERVAL '${ANTI_FARM_WINDOW_MINUTES} minutes'`,
                [ownerDiscordId, opponentOwnerId]
            );
            const recentCount = Number(recentRows?.[0]?.total || 0);
            await conn.query('INSERT INTO patrocinio_partidas_log (owner_discord_id, opponent_discord_id) VALUES (?, ?)', [ownerDiscordId, opponentOwnerId]);
            if (recentCount >= ANTI_FARM_MAX_MATCHES) {
                await conn.commit();
                return {
                    sponsorBonus: 0, contractProgress: Number(contract.matches_completed || 0),
                    contractGoal: Number(contract.match_goal || MIN_CONTRACT_MATCHES),
                    contractCompleted: false, contractReward: 0, farmBlocked: true,
                    sponsorCode: contract.sponsor_code, sponsorName: contract.sponsor_name
                };
            }
        }
        const [players] = await conn.query('SELECT purple_coins, username, name FROM players WHERE discord_id = ? FOR UPDATE', [ownerDiscordId]);
        const player = players?.[0];
        if (!player) throw new Error('Jogador do contrato não encontrado.');
        const sponsorBonus = outcome === 'win' ? randomInt(4, 9) : randomInt(3, 7);
        let balance = await creditInTransaction(conn, {
            discordId: ownerDiscordId, player, amount: sponsorBonus,
            itemType: 'patrocinio_partida', itemName: `Bônus de partida · ${contract.sponsor_name}`,
            metadata: { source: 'patrocinio_v2_challenge_match', teamId, contractId: contract.id, outcome }
        });
        const nextMatches = Number(contract.matches_completed || 0) + 1;
        const goal = Number(contract.match_goal || MIN_CONTRACT_MATCHES);
        const complete = nextMatches >= goal;
        await conn.query(`
            UPDATE patrocinio_contratos
            SET matches_completed = ?, status = ?, completed_at = CASE WHEN ? THEN NOW() ELSE completed_at END, updated_at = NOW()
            WHERE id = ? AND status = 'active'
        `, [Math.min(nextMatches, goal), complete ? 'completed' : 'active', complete, contract.id]);
        let contractReward = 0;
        if (complete) {
            contractReward = Number(contract.reward_pc || randomInt(CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX));
            balance = await creditInTransaction(conn, {
                discordId: ownerDiscordId, player, amount: contractReward,
                itemType: 'patrocinio_contrato', itemName: `Contrato concluído · ${contract.sponsor_name}`,
                metadata: { source: 'patrocinio_v2_contract_complete', teamId, contractId: contract.id, matches: goal }
            });
        }
        await conn.commit();
        return {
            sponsorBonus, contractProgress: Math.min(nextMatches, goal), contractGoal: goal,
            contractCompleted: complete, contractReward, balance, sponsorCode: contract.sponsor_code,
            sponsorName: contract.sponsor_name
        };
    } catch (error) {
        try { await conn.rollback(); } catch (_) { }
        throw error;
    } finally {
        conn.release();
    }
}

async function awardSponsorMatchBonus(discordId, sponsorOrCode, outcome, source = 'match') {
    const sponsor = typeof sponsorOrCode === 'string' ? getSponsor(sponsorOrCode) : getSponsor(sponsorOrCode?.code);
    if (!discordId || !sponsor) return 0;
    const { addPurpleCoins } = require('../database/models/player');
    const amount = outcome === 'win' ? randomInt(4, 9) : randomInt(3, 7);
    await addPurpleCoins(discordId, amount, {
        transactionType: 'GAIN', itemType: 'patrocinio_partida',
        itemName: `Bônus de partida · ${sponsor.name}`,
        metadata: { source: `patrocinio_v2_${source}`, sponsorCode: sponsor.code, outcome }
    });
    return amount;
}


// `excludeCode` é mantido apenas para compatibilidade com chamadas antigas.
// NÃO filtrar: confrontos espelhados (WOCK × WOCK etc.) são intencionais.
function chooseRandomAiSponsor(excludeCode = null, rng = Math.random) {
    const selected = SPONSORS[Math.floor(rng() * SPONSORS.length)] || null;
    return selected ? { ...selected, nome: selected.name } : null;
}


function formatSponsorForMatch(sponsor) {
    if (!sponsor) return 'Sem patrocínio';
    return `**${displayName(sponsor)}**\n${getPublicSponsorLines(sponsor).join('\n')}`.slice(0, 900);
}

module.exports = {
    SPONSORS, SPONSOR_BY_CODE, MIN_CONTRACT_MATCHES, CONTRACT_REWARD_MIN, CONTRACT_REWARD_MAX, ANTI_FARM_MAX_MATCHES, ANTI_FARM_WINDOW_MINUTES,
    getSponsor, displayName, getPublicSponsorLines, buildSponsorCatalogRow,
    getSponsorRenewalRequirement, sponsorRenewalMessage,
    applySponsorToCards, getActiveContractForTeam, getTeamSponsor, getPreviousSponsorCode, getOrCreateSponsorOfferSession, rerollSponsorOfferSession,
    createOfferSet, createOfferPackages, rerollSingleOffer, rerollOfferPackageAt, rerollCurrentOfferPackage, startSponsorContract, rescindSponsorContract,
    settleChallengeSponsorMatch, awardSponsorMatchBonus, chooseRandomAiSponsor, formatSponsorForMatch, randomInt
};
