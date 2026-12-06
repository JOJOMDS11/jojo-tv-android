const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

function makeBuilder() {
    return new Proxy({}, { get(_target, prop) {
        if (prop === 'toJSON') return () => ({});
        return () => makeBuilder();
    }});
}

function loadWithStubs(relativePath, stubs) {
    const filename = path.resolve(__dirname, '..', relativePath);
    const source = fs.readFileSync(filename, 'utf8');
    const module = { exports: {} };
    const sandbox = {
        module,
        exports: module.exports,
        require: (name) => {
            if (stubs[name]) return stubs[name];
            throw new Error(`Unexpected require: ${name}`);
        },
        console,
        Date,
        Number,
        String,
        JSON,
        Math
    };
    vm.runInNewContext(source, sandbox, { filename });
    return module.exports;
}

(async () => {
    const auctionCommand = loadWithStubs('src/commands/leiloes.js', {
        'discord.js': {
            SlashCommandBuilder: class { setName() { return this; } setDescription() { return this; } },
            EmbedBuilder: class { setColor() { return this; } setTitle() { return this; } setDescription() { return this; } addFields() { return this; } setFooter() { return this; } setTimestamp() { return this; } }
        },
        '../database/connection': { query: async () => [] }
    });

    const field = auctionCommand.__test.formatarLeilao({
        card_id: 4242,
        card_snapshot: {
            player_name: 'Gian Papagaio', position: 'PV', overall_rating: 87,
            stats: { defesa: 50, drible: 90, passe: 80, finalizacao: 91 }
        },
        current_bid: 1200, starting_bid: 500, highest_bidder_id: '222',
        ends_at: new Date(Date.now() + 3600000).toISOString(), seller_discord_id: '111'
    });
    assert(field.name.includes('Gian Papagaio'));
    assert(field.value.includes('PV'));
    assert(field.value.includes('DEF 50 · DRI 90 · PAS 80 · FIN 91'));
    assert(field.value.includes('1.200 PC (lance atual)'));
    assert(field.value.includes('<@111>'));

    const auctionModule = loadWithStubs('src/commands/leilao.js', {
        'discord.js': {
            SlashCommandBuilder: class { setName() { return this; } setDescription() { return this; } addSubcommand(build) { build(makeBuilder()); return this; } },
            EmbedBuilder: class { setTitle() { return this; } setDescription() { return this; } setColor() { return this; } setFooter() { return this; } setTimestamp() { return this; } setImage() { return this; } },
            ActionRowBuilder: class { addComponents() { return this; } },
            ButtonBuilder: class { setCustomId() { return this; } setLabel() { return this; } setStyle() { return this; } setEmoji() { return this; } },
            ButtonStyle: { Primary: 1, Danger: 2 }
        },
        '../database/connection': { query: async () => [], pool: {} },
        '../database/models/card': { getCardById: async () => null },
        '../utils/guildConfig': { getConfig: async () => null },
        '../utils/cardImage': { createCardsAttachment: async () => null }
    });

    let sent = null;
    const client = { channels: { fetch: async () => ({ isTextBased: () => true, send: async payload => { sent = payload; } }) } };
    const ok = await auctionModule.__test.notificarLanceCoberto({
        client, channelId: 'channel1', cardId: 4242, carta: { player_name: 'Gian Papagaio' }
    }, { previousBidderId: '222', previousBid: 900, newBid: 1100 });
    assert.strictEqual(ok, true);
    assert(sent.content.includes('<@222>'));
    assert.strictEqual(Array.from(sent.allowedMentions.users).join(','), '222');
    assert(sent.content.includes('900 PC'));
    assert(sent.content.includes('1.100 PC'));

    console.log('OK: /leiloes formata nome, posição, stats, valor e tempo.');
    console.log('OK: lance coberto envia menção restrita ao antigo maior lance.');
})();
