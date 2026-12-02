const { Client, Collection, GatewayIntentBits } = require('discord.js');
const fs = require('fs');
require('dotenv').config();

// ⚡ AUTO-SETUP DO BANCO DE DADOS
const { autoSetupDatabase } = require('./database/auto-setup');

// Criar cliente Discord
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
    ]
});

client.commands = new Collection();

// Carregar comandos
const commandFiles = fs.readdirSync('./src/commands').filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    const command = require(`./commands/${file}`);
    if ('data' in command && 'execute' in command) {
        client.commands.set(command.data.name, command);
        console.log(`✅ Comando carregado: ${command.data.name}`);
    } else {
        console.log(`⚠️ Comando em ${file} está faltando "data" ou "execute"!`);
    }
}

// Event: Bot pronto
client.once('ready', async () => {
    console.log(`🤖 Bot conectado como ${client.user.tag}!`);
    console.log(`🌐 Presente em ${client.guilds.cache.size} servidor(es)`);

    // ⚡ RODAR AUTO-SETUP DO BANCO (MySQL)
    try {
        console.log('🗄️ [SETUP] Iniciando setup MySQL (patrocínios + bordas)...');
        await autoSetupDatabase();
    } catch (error) {
        console.error('❌ Erro no auto-setup (bot continua funcionando):', error);
    }

    // Status do bot
    client.user.setActivity('HaxBall DreamTeam 🎮', { type: 'PLAYING' });
});

// Event: Interação de comando
client.on('interactionCreate', async interaction => {
    // Autocomplete handler
    if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        if (command && typeof command.autocomplete === 'function') {
            try {
                await command.autocomplete(interaction);
            } catch (error) {
                console.error(`❌ Erro no autocomplete de ${interaction.commandName}:`, error);
                try { await interaction.respond([]); } catch (e) { }
            }
        } else {
            // Forçar mostrar todas as opções para comprarhabilidade e equiparhabilidade
            if (interaction.commandName === 'comprarhabilidade') {
                const { habilidades } = require('./utils/habilidades');
                const habilidadeEmojis = {
                    'Muralha': '🧱',
                    'GK Libero': '🦅',
                    'GK Skill': '🕹️',
                    'Maestro': '🎼',
                    'Pitbull': '🐶',
                    'Box to Box': '📦',
                    'Matador': '🎯',
                    'Falso 9': '🕵️',
                    'Ponta': '🏃'
                };
                let allOptions = [];
                for (const [pos, habilidadesPos] of Object.entries(habilidades)) {
                    for (const nome of Object.keys(habilidadesPos)) {
                        allOptions.push({ name: `${habilidadeEmojis[nome] || ''} ${nome} (${pos})`, value: nome });
                    }
                }
                return interaction.respond(allOptions.slice(0, 25));
            }
            if (interaction.commandName === 'equiparhabilidade') {
                // Buscar habilidades compradas do usuário
                const { getPlayerByDiscordId } = require('./database/models/player');
                const habilidadeEmojis = {
                    'Muralha': '🧱',
                    'GK Libero': '🦅',
                    'GK Skill': '🕹️',
                    'Maestro': '🎼',
                    'Pitbull': '🐶',
                    'Box to Box': '📦',
                    'Matador': '🎯',
                    'Falso 9': '🕵️',
                    'Ponta': '🏃'
                };
                const discordId = interaction.user.id;
                getPlayerByDiscordId(discordId).then(player => {
                    let habilidadesCompradas = player && player.habilidades ? JSON.parse(player.habilidades) : [];
                    if (!habilidadesCompradas.length) return interaction.respond([]);
                    const counts = {};
                    habilidadesCompradas.forEach(hab => { counts[hab] = (counts[hab] || 0) + 1; });
                    const options = Object.keys(counts).map(hab => {
                        let pos = Object.keys(require('./utils/habilidades').habilidades).find(p => require('./utils/habilidades').habilidades[p][hab]);
                        return {
                            name: `${habilidadeEmojis[hab] || ''} ${hab} (${pos || 'N/A'}) x${counts[hab]}`,
                            value: hab
                        };
                    }).slice(0, 25);
                    return interaction.respond(options);
                }).catch(() => interaction.respond([]));
                return;
            }
            try { await interaction.respond([]); } catch (e) { }
        }
        return;
    }

    // Component interactions (buttons)
    if (interaction.isButton()) {
        const customId = interaction.customId || '';
        try {
            if (customId.startsWith('confirm_equip_') || customId.startsWith('cancel_equip_')) {
                const cmd = client.commands.get('equiparhabilidade');
                if (cmd && typeof cmd.handleConfirmEquip === 'function') {
                    return await cmd.handleConfirmEquip(interaction);
                }
            }
            if (customId.startsWith('confirmar_compra_')) {
                const cmd = client.commands.get('comprarhabilidade');
                if (cmd && typeof cmd.handleConfirmPurchase === 'function') {
                    return await cmd.handleConfirmPurchase(interaction);
                }
            }
        } catch (err) {
            console.error('Erro ao tratar componente:', err);
            try { if (!interaction.replied) await interaction.reply({ content: 'Erro ao processar interação do botão.', ephemeral: true }); } catch (e) { }
        }
        return;
    }

    // Chat command handler
    if (!interaction.isChatInputCommand()) return;

    const command = client.commands.get(interaction.commandName);
    if (!command) {
        console.error(`❌ Comando não encontrado: ${interaction.commandName}`);
        return;
    }

    try {
        console.log(`📝 Executando comando: ${interaction.commandName} por ${interaction.user.tag}`);
        await command.execute(interaction);
    } catch (error) {
        console.error(`❌ Erro ao executar comando ${interaction.commandName}:`, error);

        const errorMessage = '❌ Houve um erro ao executar este comando!';

        try {
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content: errorMessage, ephemeral: true });
            } else {
                await interaction.reply({ content: errorMessage, ephemeral: true });
            }
        } catch (replyError) {
            console.error('❌ Erro ao responder com mensagem de erro:', replyError);
        }
    }
});

// Event: Erro não tratado
client.on('error', error => {
    console.error('❌ Erro do Discord.js:', error);
});

process.on('unhandledRejection', error => {
    console.error('❌ Promise rejeitada não tratada:', error);
});

// Conectar bot
client.login(process.env.DISCORD_TOKEN);
