'use strict';

// Testes locais sem Discord e sem banco. Valida a regra do contrato mais recente,
// o texto de bloqueio e a presença dos pontos de entrada protegidos.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sponsor = require('../src/utils/patrocinioV2');

async function run() {
    let calls = 0;
    const db = rows => async (sql, params) => {
        calls++;
        assert.match(sql, /FROM patrocinio_contratos/);
        assert.match(sql, /ORDER BY id DESC LIMIT 1/);
        assert.deepEqual(params, [77]);
        return rows;
    };

    assert.equal(await sponsor.getSponsorRenewalRequirement(77, db([])), null, 'Conta nova pode jogar');
    assert.equal(await sponsor.getSponsorRenewalRequirement(77, db([
        {id: 1, status: 'active', matches_completed: 9, match_goal: 10, sponsor_code: 'wock'}
    ])), null, '9/10 continua ativo');

    const finished = await sponsor.getSponsorRenewalRequirement(77, db([
        {id: 2, status: 'completed', matches_completed: 10, match_goal: 10, sponsor_code: 'wock'}
    ]));
    assert.equal(finished.contractId, 2);
    assert.equal(finished.goal, 10);
    assert.match(finished.sponsorName, /WOCK/i);
    const message = sponsor.sponsorRenewalMessage(finished, '/torre entrar');
    assert.match(message, /10\/10/);
    assert.match(message, /\/patrocinio/);
    assert.match(message, /não é possível começar/i);
    assert.match(message, /\/torre entrar/);

    const exhaustedButActive = await sponsor.getSponsorRenewalRequirement(77, db([
        {id: 3, status: 'active', matches_completed: 10, match_goal: 10, sponsor_code: 'spraite'}
    ]));
    assert.ok(exhaustedButActive, '10/10 ativo por inconsistência também bloqueia');

    assert.equal(await sponsor.getSponsorRenewalRequirement(77, db([
        {id: 4, status: 'active', matches_completed: 0, match_goal: 10, sponsor_code: 'wock'}
    ])), null, 'Novo contrato não é bloqueado por contratos anteriores');
    assert.equal(await sponsor.getSponsorRenewalRequirement(77, db([
        {id: 5, status: 'rescinded', matches_completed: 2, match_goal: 10, sponsor_code: 'wock'}
    ])), null, 'Rescindido não é um contrato concluído');
    assert.equal(await sponsor.getSponsorRenewalRequirement(null, db([])), null, 'Sem ID não faz query');
    await assert.rejects(() => sponsor.getSponsorRenewalRequirement(77, async () => {throw Error('Database offline');}), /Database offline/, 'Falha de banco não permite bypass silencioso');

    const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    const friendly = read('src/commands/amistoso.js');
    assert.ok(friendly.indexOf('getSponsorRenewalRequirement(team.id)') < friendly.indexOf('reserveMatchSlot(' , friendly.indexOf('async execute(interaction)')), 'Amistoso bloqueia antes da reserva');
    const tower = read('src/commands/torre.js');
    const towerEntry = tower.slice(tower.indexOf('async function handleEnter('));
    assert.ok(towerEntry.indexOf('getSponsorRenewalRequirement(team.id)') < towerEntry.indexOf('reserveTowerMatch(discordId)'), 'Torre bloqueia antes de gastar vida');
    const challenge = read('src/commands/desafiar.js');
    assert.equal((challenge.match(/sponsorRenewal\.getSponsorRenewalRequirement\(/g) || []).length, 4, 'Desafio testa duas pessoas no convite e no aceite');
    assert.ok(challenge.indexOf('const requirements = await Promise.all(') < challenge.indexOf('challengeStore.set(challengeId'), 'Nenhum convite para contrato expirado');
    console.log(`✅ Renovação de patrocínio: ${calls} consultas simuladas; 0/10, 9/10, 10/10, renovação, rescisão, erro e 3 modos protegidos.`);
}
run().catch(error => {console.error(error);process.exitCode = 1;});
