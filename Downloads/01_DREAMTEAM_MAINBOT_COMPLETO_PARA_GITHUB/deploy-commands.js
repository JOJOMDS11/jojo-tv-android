const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID || process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
    console.error('❌ Defina DISCORD_TOKEN e CLIENT_ID no ambiente antes de publicar os comandos.');
    process.exit(1);
}

const commandsPath = path.join(__dirname, '..', 'src', 'commands');
const hiddenCommands = new Set(['criarjogador.js']);
const seen = new Set();
const commands = [];

for (const file of fs.readdirSync(commandsPath).filter(name => name.endsWith('.js') && !hiddenCommands.has(name))) {
    try {
        const command = require(path.join(commandsPath, file));
        if (!command?.data || typeof command.execute !== 'function') continue;
        const name = command.data.name;
        if (seen.has(name)) {
            console.warn(`⚠️ Comando duplicado ignorado: /${name} (${file})`);
            continue;
        }
        seen.add(name);
        commands.push(command.data.toJSON());
    } catch (error) {
        console.error(`❌ Falha ao carregar ${file}: ${error.message}`);
        process.exit(1);
    }
}

const rest = new REST({ version: '10' }).setToken(token);
(async () => {
    try {
        const route = guildId
            ? Routes.applicationGuildCommands(clientId, guildId)
            : Routes.applicationCommands(clientId);
        console.log(`🚀 Publicando ${commands.length} comandos ${guildId ? `na guild ${guildId}` : 'globalmente'}...`);
        const deployed = await rest.put(route, { body: commands });
        console.log(`✅ ${deployed.length} comandos publicados.`);
        const tower = deployed.find(command => command.name === 'torre');
        const subcommands = (tower?.options || []).filter(option => option.type === 1).map(option => option.name);
        console.log(`🏰 Subcomandos de /torre publicados: ${subcommands.map(name => `/${'torre'} ${name}`).join(', ')}`);
        if (!subcommands.includes('reliquias') || !subcommands.includes('comprarvida') || !subcommands.includes('stats')) {
            throw new Error('A definição publicada de /torre não contém reliquias, comprarvida e stats. Confira src/commands/torre.js.');
        }
    } catch (error) {
        console.error('❌ Erro ao publicar comandos slash:', error);
        process.exitCode = 1;
    }
})();
