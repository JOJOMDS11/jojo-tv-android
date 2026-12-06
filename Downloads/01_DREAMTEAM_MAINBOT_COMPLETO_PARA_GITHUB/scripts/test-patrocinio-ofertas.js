'use strict';

// Regressão da interface de contratação: não precisa Discord nem Supabase reais.
const assert = require('node:assert/strict');
const Module = require('node:module');
const originalLoad = Module._load;
// Builder mínimo que permite inspecionar a estrutura serializada sem dependências instaladas.
class Builder {
    constructor() { this.data = { fields: [], components: [], options: [] }; }
    setName(value) { this.data.name = value; return this; }
    setDescription(value) { this.data.description = value; return this; }
    setColor(value) { this.data.color = value; return this; }
    setTitle(value) { this.data.title = value; return this; }
    setFooter(value) { this.data.footer = value; return this; }
    setCustomId(value) { this.data.custom_id = value; return this; }
    setPlaceholder(value) { this.data.placeholder = value; return this; }
    setLabel(value) { this.data.label = value; return this; }
    setStyle(value) { this.data.style = value; return this; }
    addFields(...items) { this.data.fields.push(...items.flat()); return this; }
    addOptions(items) { this.data.options.push(...(Array.isArray(items) ? items : [items])); return this; }
    addComponents(items) { this.data.components.push(...(Array.isArray(items) ? items : [items])); return this; }
    toJSON() {
        return { ...this.data,
            components: this.data.components.map(item => item.toJSON()),
            options: [...this.data.options] };
    }
}
Module._load = function(request, parent, isMain) {
    if (request === 'discord.js') return {
        SlashCommandBuilder: Builder, EmbedBuilder: Builder, ActionRowBuilder: Builder,
        StringSelectMenuBuilder: Builder, ButtonBuilder: Builder, ButtonStyle: { Secondary: 2, Danger: 4 }
    };
    if (request === '../database/models/team') return { getTeamByOwner: async () => null };
    return originalLoad.call(this, request, parent, isMain);
};
const patrocinio = require('../src/utils/patrocinioV2');
const ui = require('../src/commands/patrocinio').__test;
Module._load = originalLoad;

const team = { id: 123, name: 'jojos' };
const offers = patrocinio.createOfferPackages(null, () => 0.13);
assert.equal(offers.length, 3);
assert.equal(new Set(offers.map(o => o.code)).size, 3);
assert(offers.every(o => patrocinio.getSponsor(o.code)), 'Não pode aparecer SEM patrocinador nas ofertas.');

// Cartão de escolha: só habilidade especial + tema e recompensa.
for (const sponsor of patrocinio.SPONSORS) {
    const offer = { code: sponsor.code, rewardPc: 1000 };
    const field = ui.buildSponsorField(offer, 0);
    assert(field.value.includes(sponsor.specialPublic), `${sponsor.code}: habilidade ausente`);
    assert(field.value.includes('1.000 PC'), 'A recompensa precisa permanecer visível.');
    assert(!field.value.includes('p.p.'), `${sponsor.code}: vazou p.p. na proposta`);
    for (const fixedLine of sponsor.publicLines) {
        assert(!field.value.includes(fixedLine), `${sponsor.code}: vazou bônus fixo`);
    }
}

const initial = { rerollsRemaining: 2, freeCurrentAvailable: false };
const embed = ui.buildOffersEmbed(team, offers, null, initial).toJSON();
assert.equal(embed.fields.length, 5, '3 opções, contagem de rerolls e bônus PC.');
assert(!embed.description.includes('As duas linhas fixas são aplicadas'));
const firstRows = ui.buildOfferComponents(team.id, offers, null, initial).map(row => row.toJSON());
assert.equal(firstRows.length, 2, 'Primeiro contrato precisa ter botões de reroll.');
assert.equal(firstRows[1].components.length, 3, 'Sem contrato anterior, pode trocar qualquer um dos 3 slots.');
assert.deepEqual(firstRows[1].components.map(c => c.custom_id), [
    'patrocinio_reroll_v2_123_0', 'patrocinio_reroll_v2_123_1', 'patrocinio_reroll_v2_123_2'
]);
assert(firstRows[0].components[0].options.every(opt => !opt.description.includes('p.p.')),
    'O menu dropdown também não deve mostrar bônus em p.p.');
const once = ui.rerollOfferForSlot(offers, null, initial, 1, () => 0.5);
assert.equal(once.rerollsRemaining, 1);
assert(once.offers[1].code !== offers[1].code);
assert.equal(new Set(once.offers.map(o => o.code)).size, 3);
const twice = ui.rerollOfferForSlot(once.offers, null, once, 2, () => 0.45);
assert.equal(twice.rerollsRemaining, 0);
assert.equal(ui.rerollOfferForSlot(twice.offers, null, twice, 0), null);
assert.equal(ui.buildOfferComponents(team.id, twice.offers, null, twice).length, 1,
    'Depois de 2 rerolls iniciais, o usuário só pode assinar.');
const pinned = patrocinio.createOfferPackages('monstro', () => 0.22);
const renewal = { rerollsRemaining: 2, freeCurrentAvailable: true };
const renewalRows = ui.buildOfferComponents(team.id, pinned, 'monstro', renewal).map(r => r.toJSON());
assert.equal(renewalRows[1].components.length, 3,
    'Renovação: botão gratuito na opção atual e dois slots de reroll pago.');
assert(renewalRows[1].components[0].label.includes('grátis'));
const free = ui.rerollOfferForSlot(pinned, 'monstro', renewal, 0, () => 0.5);
assert.equal(free.rerollsRemaining, 2, 'Reroll do atual não consome os 2 livres.');
assert.equal(free.freeCurrentAvailable, false);
const paid = ui.rerollOfferForSlot(free.offers, 'monstro', free, 1, () => 0.2);
assert.equal(paid.rerollsRemaining, 1);
const last = ui.rerollOfferForSlot(paid.offers, 'monstro', paid, 0, () => 0.7);
assert.equal(last.rerollsRemaining, 0, 'Opção 1 pode gastar reroll comum após o gratuito.');
assert.equal(ui.buildOfferComponents(team.id, last.offers, 'monstro', last).length, 1);

const contract = ui.buildActiveContractEmbed(team, { matches_completed: 0, match_goal: 10, reward_pc: 1196 }, patrocinio.getSponsor('gudam')).toJSON();
const contractText = contract.fields.map(x=>x.value).join('\n');
assert(contractText.includes('Bloqueio da criação rival'));
assert(contractText.includes(patrocinio.getSponsor('gudam').specialPublic));
assert(!contractText.includes('p.p.') && !contractText.includes('+2 pontos'), 'Contrato ativo não revela números dos buffs.');
console.log('PATROCINIO_OFERTAS_UI_OK');
console.log('Primeiro contrato 2 rerolls; renovação 1 grátis + 2 livres; contrato sem buffs numéricos.');
