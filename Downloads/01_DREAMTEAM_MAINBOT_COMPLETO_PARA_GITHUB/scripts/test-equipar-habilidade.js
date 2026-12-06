#!/usr/bin/env node
/**
 * Testes sem Discord/PostgreSQL reais para o fluxo de equipamento de habilidades.
 * Uso: node scripts/test-equipar-habilidade.js
 */
const Module = require('module');
const originalLoad = Module._load;

class Builder {
    setName() { return this; }
    setDescription() { return this; }
    setRequired() { return this; }
    setAutocomplete() { return this; }
    addStringOption(callback) { callback(new Builder()); return this; }
}

let state;
function resetState({ cardUpdateAffected = 1 } = {}) {
    state = {
        player: { discord_id: 'user-1', habilidades: JSON.stringify(['Muralha', 'Muralha']) },
        card: {
            id: 81,
            discord_id: 'user-1',
            player_name: 'Goleiro Teste',
            position: 'GK',
            habilidade_equipada: null,
            posicionamento: 91,
            saidaDeBola: 86,
            defesa: 84,
            drible: 87,
            passe: 70,
            finalizacao: 65,
            stats: JSON.stringify({ posicionamento: 91, saidaDeBola: 86, defesa: 84, drible: 87, passe: 70, finalizacao: 65 })
        },
        cardUpdateAffected,
        queries: [],
        committed: 0,
        rolledBack: 0,
        released: 0
    };
}

const fakeConnection = {
    async beginTransaction() {},
    async commit() { state.committed += 1; },
    async rollback() { state.rolledBack += 1; },
    release() { state.released += 1; },
    async query(sql, params = []) {
        state.queries.push({ sql, params });
        if (/^SELECT \* FROM players/i.test(sql)) return [[state.player], undefined];
        if (/^SELECT \* FROM user_cards/i.test(sql)) return [[state.card], undefined];
        if (/^UPDATE user_cards/i.test(sql)) {
            return [{ affectedRows: state.cardUpdateAffected, rowCount: state.cardUpdateAffected }, undefined];
        }
        if (/^UPDATE players/i.test(sql)) {
            return [{ affectedRows: 1, rowCount: 1 }, undefined];
        }
        throw new Error(`SQL inesperado no teste: ${sql}`);
    }
};

const fakeConnectionModule = {
    query: async () => [],
    getConnection: async () => fakeConnection
};
const fakeInventoryModule = {
    EMOJIS: {},
    contarHabilidades: () => ({}),
    posicaoDaHabilidade: () => null,
    listarCartasEquipaveis: async () => [],
    opcaoAutocompleteCarta: value => value
};

Module._load = function (request, parent, isMain) {
    if (request === 'discord.js') return { SlashCommandBuilder: Builder };
    if (request === '../database/models/player') return { getPlayerByDiscordId: async () => state.player };
    if (request === '../database/connection') return fakeConnectionModule;
    if (request === '../utils/habilidadeInventario') return fakeInventoryModule;
    return originalLoad.call(this, request, parent, isMain);
};

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

(async () => {
    try {
        const habilidades = require('../src/utils/habilidades');
        const equipCommand = require('../src/commands/equiparhabilidade');
        const { aplicarBuffsHabilidade, executarEquipamento } = equipCommand.__test;

        assert(Array.isArray(habilidades.GK.Muralha.defesa), 'Muralha precisa usar a chave `defesa`.');
        assert(Array.isArray(habilidades.VL.Pitbull.defesa), 'Pitbull precisa usar a chave `defesa`.');
        assert(!Object.prototype.hasOwnProperty.call(habilidades.GK.Muralha, 'def'), 'Muralha não pode gravar bônus em `def`.');
        assert(!Object.prototype.hasOwnProperty.call(habilidades.VL.Pitbull, 'def'), 'Pitbull não pode gravar bônus em `def`.');

        // Com aleatoriedade controlada, Muralha deve somar +8 DEF e +3 POS,
        // sem bônus extra aleatório, e manter os nomes canônicos das stats.
        const originalRandom = Math.random;
        const randomValues = [0, 0, 0.99];
        Math.random = () => randomValues.shift() ?? 0.99;
        const buffResult = aplicarBuffsHabilidade({
            stats: { posicionamento: 91, defesa: 84, saidaDeBola: 86, drible: 87 }
        }, 'Muralha');
        Math.random = originalRandom;
        assert(buffResult.stats.defesa === 92, `Muralha deveria elevar DEF 84 → 92; recebeu ${buffResult.stats.defesa}.`);
        assert(buffResult.stats.posicionamento === 94, `Muralha deveria elevar POS 91 → 94; recebeu ${buffResult.stats.posicionamento}.`);
        assert(!Object.prototype.hasOwnProperty.call(buffResult.stats, 'def'), 'O objeto de stats não deve ganhar a chave visualmente incorreta `def`.');

        // Equipamento com duas unidades no inventário: deve consumir apenas uma.
        resetState();
        const randomBeforeEquip = Math.random;
        const equipRandomValues = [0, 0, 0.99];
        Math.random = () => equipRandomValues.shift() ?? 0.99;
        const success = await executarEquipamento({ discordId: 'user-1', idCarta: '81', habilidade: 'Muralha' });
        Math.random = randomBeforeEquip;
        assert(state.committed === 1, 'A transação de sucesso precisa ser confirmada.');
        assert(state.rolledBack === 0, 'A transação de sucesso não deve sofrer rollback.');
        assert(state.released === 1, 'A conexão precisa ser liberada.');
        const playerUpdate = state.queries.find(q => /^UPDATE players/i.test(q.sql));
        assert(playerUpdate, 'O inventário do jogador precisa ser atualizado.');
        assert(JSON.parse(playerUpdate.params[0]).length === 1, 'Somente uma cópia da habilidade deve ser consumida.');
        assert(!state.queries.some(q => /purple_coins/i.test(q.sql)), 'Equipar não pode alterar ou descontar Purple Coins.');
        assert(success.stats.defesa === 92, 'A defesa da carta precisa ser salva com a chave correta.');
        assert(state.queries.some(q => /stats\s*=\s*\?::jsonb/i.test(q.sql)), 'Stats deve ser persistido como JSONB.');

        // Se a gravação da carta falhar, toda a transação deve ser revertida.
        resetState({ cardUpdateAffected: 0 });
        let rejected = false;
        try {
            await executarEquipamento({ discordId: 'user-1', idCarta: '81', habilidade: 'Muralha' });
        } catch (_) {
            rejected = true;
        }
        assert(rejected, 'Uma falha ao atualizar a carta precisa ser reportada.');
        assert(state.rolledBack === 1, 'Falha precisa executar rollback.');
        assert(state.committed === 0, 'Falha não pode confirmar a transação.');
        assert(state.released === 1, 'A conexão precisa ser liberada também em caso de falha.');

        console.log('EQUIPAR_HABILIDADE_TESTS_OK');
        console.log('Bônus DEF/POS corretos, consumo de 1 unidade, custo de 0 PC e rollback verificados.');
    } catch (error) {
        console.error('EQUIPAR_HABILIDADE_TESTS_FAILED');
        console.error(error.stack || error.message || error);
        process.exitCode = 1;
    } finally {
        Module._load = originalLoad;
    }
})();
