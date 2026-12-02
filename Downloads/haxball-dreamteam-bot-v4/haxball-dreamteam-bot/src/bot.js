const { Client, GatewayIntentBits, ActivityType } = require('discord.js');
const { connectDB, query } = require('./database/connection');
const { handleTournamentEmbedInteraction } = require('./utils/tournamentEmbedHandler');
const { REST, Routes } = require('discord.js');
const express = require('express');
const path = require('path');
const cors = require('cors');
const adminRoutes = require('./routes/adminRoutes');
const apiRouter = require('./api/routes');
const fs = require('fs');
require('dotenv').config();

// Carregar comandos dinamicamente
const commands = new Map();
const commandsPath = path.join(__dirname, 'commands');
fs.readdirSync(commandsPath).filter(file => file.endsWith('.js')).forEach(file => {
    const command = require(path.join(commandsPath, file));
    if (command.data && command.execute) {
        commands.set(command.data.name, command);
    }
});

// Função para registrar comandos slash (mock simples)

async function registerSlashCommandsAuto(clientId, token) {
    const commandsArray = Array.from(commands.values()).map(cmd => cmd.data.toJSON());
    const rest = new REST({ version: '10' }).setToken(token);
    try {
        console.log('🚀 Registrando comandos slash no Discord...');
        await rest.put(
            Routes.applicationCommands(clientId),
            { body: commandsArray }
        );
        console.log('✅ Comandos slash registrados automaticamente!');
    } catch (error) {
        console.error('❌ Erro ao registrar comandos slash:', error);
    }
}

// Manipulador de comandos slash
async function handleSlashCommand(interaction) {
    const startTime = Date.now();
    const command = commands.get(interaction.commandName);
    if (!command) return;
    
    try {
        await command.execute(interaction);
        const duration = Date.now() - startTime;
        if (duration > 2000) {
            console.warn(`⚠️ Comando /${interaction.commandName} demorou ${duration}ms (risco de timeout)`);
        }
    } catch (error) {
        console.error(`❌ Erro ao executar comando /${interaction.commandName}:`, error);
        try {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({ content: '❌ Erro ao executar o comando.', ephemeral: true });
            } else if (interaction.deferred && !interaction.replied) {
                await interaction.editReply('❌ Erro ao executar o comando.');
            } else {
                await interaction.followUp({ content: '❌ Erro ao executar o comando.', ephemeral: true });
            }
        } catch (err) {
            console.error('Falha ao notificar usuário sobre erro:', err);
        }
    }
}

// Helper para defer seguro (evita "Unknown interaction")
async function safeDeferReply(interaction, options = {}) {
    try {
        await interaction.deferReply(options);
        return { success: true, deferred: true };
    } catch (deferErr) {
        console.error(`Erro ao fazer defer (interação expirou?): ${deferErr?.message || deferErr}`);
        try {
            await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
        } catch (replyErr) {
            console.error('Falha ao notificar sobre defer:', replyErr?.message || replyErr);
        }
        return { success: false, deferred: false };
    }
}

// Funções mock para handlers antigos
let handleChallengeInteraction = async () => { };
const handleTournamentInteraction = async () => { };

// Dispatcher genérico para handlers de upgrade/venda (procura no comando `trocarjogadores`)
const handleUpgradeInteraction = async (interaction) => {
    try {
        const cmd = commands.get('trocarjogadores');
        if (cmd && typeof cmd.handleUpgradeInteraction === 'function') {
            return await cmd.handleUpgradeInteraction(interaction);
        }
        console.warn('⚠️ Handler de upgrade não encontrado em comandos');
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: '❌ Handler de upgrade indisponível no momento.', ephemeral: true });
        } else {
            try { await interaction.followUp({ content: '❌ Handler de upgrade indisponível no momento.', ephemeral: true }); } catch (e) { }
        }
    } catch (err) {
        console.error('Erro ao despachar handleUpgradeInteraction:', err);
        try { await interaction.reply({ content: '❌ Erro interno ao processar interação de upgrade.', ephemeral: true }); } catch (e) { }
    }
};

// Criar servidor HTTP para o Render
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Montar router da API
app.use('/api', apiRouter);
app.use('/admin', adminRoutes);

// Rota básica para health check
app.get('/', (req, res) => {
    res.json({
        status: 'online',
        bot: client.user?.tag || 'Desconectado',
        timestamp: new Date().toISOString(),
        api_endpoints: [
            '/api/players',
            '/api/teams',
            '/api/tournaments',
            '/api/stats'
        ]
    });
});

// Rota para ping frequente (keep-alive do bot no Render)
app.get('/pingbot', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: Date.now() });
});

// Health check robusto para Uptime Robot - MELHORADO
app.get('/health', (req, res) => {
    try {
        const isHealthy = client?.ws?.status === 0 && client?.user; // 0 = READY
        const healthStatus = {
            status: isHealthy ? 'healthy' : 'degraded',
            uptime: process.uptime(),
            timestamp: new Date().toISOString(),
            memoryUsage: process.memoryUsage(),
            botStatus: client?.user ? 'online' : 'offline',
            wsStatus: client?.ws?.status ?? 'unknown',
            ping: client?.ws?.ping ?? -1
        };
        
        // Retornar 200 sempre para evitar alerta no Uptime Robot
        // Mesmo se estiver degraded, o processo está vivo
        res.status(200).json(healthStatus);
    } catch (error) {
        console.error('Erro no health check:', error);
        res.status(200).json({ 
            status: 'error', 
            uptime: process.uptime(),
            error: error.message 
        });
    }
});

// Endpoint alternativo para keep-alive (HEAD request)
app.head('/health', (req, res) => {
    res.status(200).end();
});

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`🌐 Servidor rodando em http://localhost:${PORT}`);
});

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// Handler para fazer lance em leilão
async function handleLeilaoLance(interaction, leilaoId, leilaoCmd) {
    const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
    const { getPlayerByDiscordId } = require('./database/models/player');
    
    const leilao = leilaoCmd.getLeilaoAtivo(leilaoId);
    if (!leilao) {
        return interaction.reply({ content: '❌ Este leilão não está mais ativo.', ephemeral: true });
    }

    // Não pode dar lance na própria carta
    if (leilao.vendedorId === interaction.user.id) {
        return interaction.reply({ content: '❌ Você não pode dar lance na sua própria carta!', ephemeral: true });
    }

    // Verificar se o leilão já expirou
    if (Date.now() > leilao.encerraEm) {
        return interaction.reply({ content: '❌ Este leilão já encerrou.', ephemeral: true });
    }

    // Criar modal para lance personalizado
    const modal = new ModalBuilder()
        .setCustomId(`modal_lance_${leilaoId}`)
        .setTitle('Fazer Lance no Leilão');

    const lanceInput = new TextInputBuilder()
        .setCustomId('valor_lance')
        .setLabel('Valor do Lance (Purple Coins)')
        .setPlaceholder(`Valor mínimo: ${leilao.valorAtual + 100}`)
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

    const row = new ActionRowBuilder().addComponents(lanceInput);
    modal.addComponents(row);

    await interaction.showModal(modal);

    // Aguardar submissão do modal
    try {
        const submitted = await interaction.awaitModalSubmit({
            filter: i => i.customId === `modal_lance_${leilaoId}` && i.user.id === interaction.user.id,
            time: 120000
        });

        const valorLance = parseInt(submitted.fields.getTextInputValue('valor_lance'));

        if (isNaN(valorLance)) {
            return submitted.reply({ content: '❌ Valor inválido!', ephemeral: true });
        }

        if (valorLance <= leilao.valorAtual) {
            return submitted.reply({ 
                content: `❌ Seu lance deve ser maior que ${leilao.valorAtual} 🅿️!`, 
                ephemeral: true 
            });
        }

        // Verificar se o jogador tem Purple Coins suficientes
        const player = await getPlayerByDiscordId(interaction.user.id);
        if (!player || player.purple_coins < valorLance) {
            return submitted.reply({ 
                content: `❌ Você não possui Purple Coins suficientes! Você tem: ${player?.purple_coins || 0} 🅿️`, 
                ephemeral: true 
            });
        }

        // Atualizar leilão
        leilao.valorAtual = valorLance;
        leilao.compradorId = interaction.user.id;
        leilao.compradorTag = interaction.user.tag;
        leilao.lanceAtual = {
            userId: interaction.user.id,
            userTag: interaction.user.tag,
            valor: valorLance
        };

        // Formatar stats por posição
        const formatStats = (card) => {
            const stats = card.stats || {};
            const get = (...keys) => {
                for (const k of keys) {
                    if (typeof stats[k] !== 'undefined' && stats[k] !== null) return stats[k];
                    const lower = k.toLowerCase();
                    if (typeof stats[lower] !== 'undefined' && stats[lower] !== null) return stats[lower];
                }
                return 60;
            };

            const def = get('defesa', 'DEF', 'defense');
            const dri = get('drible', 'DRI', 'dribble');
            const pas = get('passe', 'PAS', 'pass');
            const fin = get('finalizacao', 'FIN', 'finalize');
            const posi = get('posicionamento', 'POS', 'positioning');
            const sai = get('saidaDeBola', 'REF', 'saida', 'ref');

            const pos = (card.position || '').toUpperCase();

            if (pos === 'GK') {
                return `🥅 **POS:** ${posi} | 🏃 **SAI:** ${sai}\n🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri}`;
            } else if (pos === 'VL') {
                return `🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri}\n🎯 **PAS:** ${pas} | ⚽ **FIN:** ${fin}`;
            } else if (pos === 'PV') {
                return `⚽ **FIN:** ${fin} | 🥅 **POS:** ${posi}\n⚡ **DRI:** ${dri} | 🎯 **PAS:** ${pas}`;
            } else {
                return `🛡️ **DEF:** ${def} | ⚡ **DRI:** ${dri}\n🎯 **PAS:** ${pas} | ⚽ **FIN:** ${fin}`;
            }
        };

        // Converter avatar code para emoji
        const { convertAvatarCode } = require('./utils/avatarConverter');
        const avatarEmoji = convertAvatarCode(leilao.carta.avatar);

        // Atualizar embed com informações completas
        let descricao = [
            `**Jogador:** ${leilao.carta.player_name} ${avatarEmoji}`,
            `**Posição:** ${leilao.carta.position} | **Overall:** ⭐ ${leilao.carta.overall_rating}`,
            `**Raridade:** 💎 ${leilao.carta.rarity}`,
            ``,
            `📊 **Stats:**`,
            formatStats(leilao.carta),
            ``
        ];

        // Adicionar habilidade se tiver
        if (leilao.carta.habilidade_nome) {
            descricao.push(`⚡ **Habilidade:** ${leilao.carta.habilidade_nome}`);
            if (leilao.carta.habilidade_descricao) {
                descricao.push(`   └ ${leilao.carta.habilidade_descricao}`);
            }
            descricao.push(``);
        }

        // Adicionar coleção se tiver
        if (leilao.carta.colecao_nome) {
            const colecaoIcon = leilao.carta.colecao_icone ? convertAvatarCode(leilao.carta.colecao_icone) : '🎁';
            descricao.push(`${colecaoIcon} **Coleção:** ${leilao.carta.colecao_nome}`);
            descricao.push(``);
        }

        descricao.push(`💰 **Valor Atual:** ${valorLance} Purple Coins`);
        descricao.push(`👤 **Vendedor:** <@${leilao.vendedorId}>`);
        descricao.push(`🏆 **Maior Lance:** <@${interaction.user.id}> (${valorLance} 🅿️)`);
        descricao.push(`⏰ **Encerra em:** <t:${Math.floor(leilao.encerraEm / 1000)}:R>`);

        const embed = new EmbedBuilder()
            .setTitle('🔨 Leilão de Carta')
            .setDescription(descricao.join('\n'))
            .setColor('#FFD700')
            .setFooter({ text: `ID da Carta: #${leilao.cardId} | ID do Leilão: ${leilaoId}` })
            .setTimestamp(leilao.encerraEm);

        if (leilao.imageName) embed.setImage(`attachment://${leilao.imageName}`);

        const row2 = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(`leilao_lance_${leilaoId}`)
                    .setLabel('Fazer Lance')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('💰'),
                new ButtonBuilder()
                    .setCustomId(`leilao_cancelar_${leilaoId}`)
                    .setLabel('Cancelar Leilão')
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji('❌')
            );

        await submitted.update({ embeds: [embed], components: [row2] });

    } catch (error) {
        if (error.message !== 'Collector received no interactions before ending with reason: time') {
            console.error('Erro ao processar lance:', error);
        }
    }
}

// Handler para cancelar leilão
async function handleLeilaoCancelar(interaction, leilaoId, leilaoCmd) {
    const { EmbedBuilder } = require('discord.js');
    
    const leilaoAtivo = leilaoCmd.getLeilaoAtivo(leilaoId);
    const result = await leilaoCmd.cancelarLeilao(leilaoId, interaction.user.id);
    
    if (!result.success) {
        return interaction.reply({ content: `❌ ${result.message}`, ephemeral: true });
    }

    const embed = new EmbedBuilder()
        .setTitle('🔨 Leilão Cancelado')
        .setDescription('O leilão foi cancelado pelo vendedor.')
        .setColor('#FF0000');

    if (leilaoAtivo && leilaoAtivo.imageName) embed.setImage(`attachment://${leilaoAtivo.imageName}`);

    await interaction.update({ embeds: [embed], components: [] });
}

// Handler para escolher patrocínio
async function handlePatrocinioInteraction(interaction) {
    const { EmbedBuilder } = require('discord.js');
    const { getPlayerByDiscordId, updatePlayerPurpleCoins } = require('./database/models/player');
    const { query } = require('./database/connection');
    const { PATROCINIOS, CUSTO_PATROCINIO } = require('./commands/patrocinio');

    const patrocinioId = interaction.customId.split('_')[1]; // sprite, fanta, monster
    const patrocinio = PATROCINIOS[patrocinioId];

    if (!patrocinio) {
        return interaction.reply({ content: '❌ Patrocínio inválido!', ephemeral: true });
    }

    try {
        const userId = interaction.user.id;

        // Verificar se já tem patrocínio
        const result = await query(
            'SELECT patrocinio_id, purple_coins FROM players WHERE discord_id = ?',
            [userId]
        );

        if (result.length === 0) {
            return interaction.reply({ content: '❌ Jogador não encontrado!', ephemeral: true });
        }

        if (result[0].patrocinio_id) {
            return interaction.reply({ 
                content: '❌ Você já possui um patrocínio ativo!', 
                ephemeral: true 
            });
        }

        if (result[0].purple_coins < CUSTO_PATROCINIO) {
            return interaction.reply({ 
                content: `❌ Você precisa de ${CUSTO_PATROCINIO} Purple Coins!`, 
                ephemeral: true 
            });
        }

        // Deduzir Purple Coins
        const novoSaldo = result[0].purple_coins - CUSTO_PATROCINIO;
        await updatePlayerPurpleCoins(userId, novoSaldo);

        // Atribuir patrocínio
        await query(
            'UPDATE players SET patrocinio_id = ? WHERE discord_id = ?',
            [patrocinioId, userId]
        );

        // Embed de sucesso
        const bonusText = Object.entries(patrocinio.bonus)
            .map(([stat, valor]) => {
                const statNames = {
                    defesa: 'DEF',
                    posicionamento: 'POS',
                    saidaDeBola: 'SAI',
                    passe: 'PAS',
                    finalizacao: 'FIN',
                    drible: 'DRI'
                };
                return `+${valor} ${statNames[stat]}`;
            })
            .join(' | ');

        const embed = new EmbedBuilder()
            .setTitle('🎉 Patrocínio Contratado!')
            .setDescription(
                `Você contratou: **${patrocinio.icone} ${patrocinio.nome}**\n\n` +
                `${patrocinio.descricao}\n\n` +
                `📊 **Bônus em partidas:** ${bonusText}\n\n` +
                `💰 **Custo:** ${CUSTO_PATROCINIO} PC\n` +
                `💼 **Novo saldo:** ${novoSaldo} PC\n\n` +
                `✅ Os bônus serão aplicados automaticamente em todas as suas partidas!`
            )
            .setColor(patrocinio.cor)
            .setTimestamp();

        await interaction.update({ embeds: [embed], components: [] });

        console.log(`🏢 ${interaction.user.tag} contratou patrocínio: ${patrocinio.nome}`);

    } catch (error) {
        console.error('❌ Erro ao processar patrocínio:', error);
        await interaction.reply({ 
            content: '❌ Erro ao contratar patrocínio. Tente novamente.', 
            ephemeral: true 
        });
    }
}

client.once('ready', async () => {
    console.log(`🎮 ${client.user.tag} está online!`);
    console.log(`📊 Conectado a ${client.guilds.cache.size} servidor(es)`);

    // Carregar emojis personalizados do servidor
    try {
        const { autoPopulateEmojis } = require('./utils/customEmojiHandler');
        const emojis = autoPopulateEmojis(client);
        global.CUSTOM_EMOJIS = emojis; // Tornar acessível globalmente
        console.log(`🎨 ${Object.keys(emojis).length} emojis personalizados carregados`);
    } catch (error) {
        console.warn('⚠️ Erro ao carregar emojis personalizados:', error.message);
    }

    // Registrar comandos slash automaticamente ao iniciar
    const token = process.env.DISCORD_TOKEN || 'SEU_TOKEN_AQUI';
    const clientId = client.user.id;
    if (token && token !== 'SEU_TOKEN_AQUI') {
        await registerSlashCommandsAuto(clientId, token);
    } else {
        console.warn('⚠️  Token do Discord não encontrado. Comandos slash não foram registrados.');
    }

    // Conectar ao banco de dados (opcional)
    try {
        await connectDB();
        console.log('✅ Banco de dados conectado e tabelas criadas');
    } catch (error) {
        console.error('❌ Erro ao conectar ao banco:', error);
        console.log('⚠️  Bot continuará funcionando sem banco de dados');
    }

    // Definir status do bot
    client.user.setActivity('🥅 Haxball DreamTeam', { type: ActivityType.Playing });
});

// Manipular interações (comandos slash, botões, etc.)
client.on('interactionCreate', async (interaction) => {
    if (interaction.isChatInputCommand()) {
        await handleSlashCommand(interaction);
    } else if (interaction.isAutocomplete()) {
        const autoCommand = commands.get(interaction.commandName);
        if (autoCommand && typeof autoCommand.autocomplete === 'function') {
            try {
                await autoCommand.autocomplete(interaction);
            } catch (err) {
                console.error(`Erro no autocomplete de /${interaction.commandName}:`, err && err.message ? err.message : err);
            }
        }
    } else if (interaction.isStringSelectMenu()) {
        if (interaction.customId.startsWith('equip_pick_')) {
            try {
                const equipCmd = require('./commands/equiparhabilidade');
                await equipCmd.handleEquipPick(interaction);
            } catch (err) {
                console.error('Erro ao despachar equip_pick:', err);
            }
        }
    } else if (interaction.isButton()) {
        // Verificar se é uma interação de desafio
        if (interaction.customId.startsWith('accept_') || interaction.customId.startsWith('decline_')) {
            // Try to load the desafiar command and use its handler if available
            try {
                const desafiarCmd = require('./commands/desafiar');
                if (desafiarCmd && typeof desafiarCmd.handleChallengeInteraction === 'function') {
                    handleChallengeInteraction = desafiarCmd.handleChallengeInteraction;
                }
            } catch (err) {
                console.warn('⚠️ Não foi possível carregar o handler de desafiar:', err);
            }

            try {
                await handleChallengeInteraction(interaction);
            } catch (err) {
                console.error('Erro ao despachar handleChallengeInteraction:', err);
                try { await interaction.reply({ content: '❌ Erro ao processar este botão.', ephemeral: true }); } catch (e) { }
            }
        }
        // Verificar se é uma interação de paginação de cartas
        else if (interaction.customId.startsWith('cards_')) {
            // Importar as funções de paginação dinamicamente
            try {
                const mostrarcartas = require('./commands/mostrarcartas');
                const minhascartas = require('./commands/minhascartas');

                // Tentar ambas as funções de paginação
                if (mostrarcartas.handleInteraction) {
                    await mostrarcartas.handleInteraction(interaction);
                } else if (minhascartas.handleInteraction) {
                    await minhascartas.handleInteraction(interaction);
                } else {
                    console.warn('⚠️ Função de paginação não encontrada');
                }
            } catch (error) {
                console.error('❌ Erro na paginação de cartas:', error);
                await interaction.reply({
                    content: '❌ Erro ao navegar nas páginas. Tente usar o comando novamente.',
                    ephemeral: true
                });
            }
        }
        // Verificar se é uma interação de torneio
        else if (interaction.customId.startsWith('tournament_') || interaction.customId.startsWith('join_tournament_')) {
            await handleTournamentInteraction(interaction);
        }
        else if (interaction.customId.startsWith('confirmar_compra_')) {
            try {
                const comprarCmd = require('./commands/comprarhabilidade');
                if (comprarCmd && typeof comprarCmd.handleConfirmPurchase === 'function') {
                    await comprarCmd.handleConfirmPurchase(interaction);
                } else {
                    await interaction.reply({ content: 'Handler de confirmação indisponível.', ephemeral: true });
                }
            } catch (err) {
                console.error('Erro ao despachar confirmar_compra:', err);
                try { await interaction.reply({ content: 'Erro ao processar confirmação de compra.', ephemeral: true }); } catch (e) { }
            }
        }
        else if (interaction.customId.startsWith('equip_later_')) {
            try {
                const equipCmd = require('./commands/equiparhabilidade');
                await equipCmd.handleEquipLater(interaction);
            } catch (err) {
                console.error('Erro ao despachar equip_later:', err);
            }
        }
        // Equipar habilidade confirmation/cancel
        else if (interaction.customId.startsWith('confirm_equip_') || interaction.customId.startsWith('cancel_equip_')) {
            try {
                const equipCmd = require('./commands/equiparhabilidade');
                if (equipCmd && typeof equipCmd.handleConfirmEquip === 'function') {
                    await equipCmd.handleConfirmEquip(interaction);
                } else {
                    await interaction.reply({ content: 'Handler de confirmação indisponível.', ephemeral: true });
                }
            } catch (err) {
                console.error('Erro ao despachar confirm_equip/cancel_equip:', err);
                try { await interaction.reply({ content: 'Erro ao processar confirmação de equipar habilidade.', ephemeral: true }); } catch (e) { }
            }
        }
        // Verificar se é uma interação de upgrade/venda
        else if (interaction.customId.startsWith('upgrade_')) {
            await handleUpgradeInteraction(interaction);
        }
        // Verificar se é uma interação do torneioembed
        else if (interaction.customId.includes('_torneio_')) {
            await handleTournamentEmbedInteraction(interaction);
        }
        // Verificar se é uma interação de torneio
        else if (interaction.customId.startsWith('startMatch|')) {
            try {
                const { handleStartMatch } = require('./commands/iniciartorneio');
                await handleStartMatch(interaction);
            } catch (err) {
                console.error('Erro ao processar partida do torneio:', err);
                try { await interaction.reply({ content: '❌ Erro ao processar partida.', ephemeral: true }); } catch (e) { }
            }
        }
        // Verificar se é uma interação de leilão
        else if (interaction.customId.startsWith('leilao_lance_') || interaction.customId.startsWith('leilao_cancelar_')) {
            try {
                const leilaoCmd = require('./commands/leilao');
                const leilaoId = interaction.customId.split('_')[2];
                
                if (interaction.customId.startsWith('leilao_lance_')) {
                    await handleLeilaoLance(interaction, leilaoId, leilaoCmd);
                } else if (interaction.customId.startsWith('leilao_cancelar_')) {
                    await handleLeilaoCancelar(interaction, leilaoId, leilaoCmd);
                }
            } catch (err) {
                console.error('Erro ao processar leilão:', err);
                try { 
                    if (!interaction.replied && !interaction.deferred) {
                        await interaction.reply({ content: '❌ Erro ao processar leilão.', ephemeral: true }); 
                    }
                } catch (e) { }
            }
        }
        // Verificar se é uma interação de patrocínio
        else if (interaction.customId.startsWith('patrocinio_')) {
            await handlePatrocinioInteraction(interaction);
        }
        else if (interaction.customId.startsWith('trocapos_')) {
            try {
                await require('./commands/trocarposicao').handleTrocaPosicaoButton(interaction);
            } catch (err) {
                console.error('Erro ao despachar botão de troca de posição:', err);
            }
        }
        else if (interaction.customId.startsWith('conq_')) {
            try {
                await require('./commands/conquistas').handleConquistaButton(interaction);
            } catch (err) {
                console.error('Erro ao despachar botão de conquistas:', err);
            }
        }
    }
});

// Manipular mensagens (para futuros recursos)
client.on('messageCreate', message => {
    if (message.author.bot) return;

    // Aqui pode adicionar comandos por texto no futuro
    // Por enquanto, só comandos slash
});

// Manipular erros
client.on('error', error => {
    console.error('❌ Erro do Discord.js:', error);
});

// Login do bot
const token = process.env.DISCORD_TOKEN;

if (!token || token === 'SEU_TOKEN_AQUI' || token.trim() === '') {
    console.error('❌ DISCORD_TOKEN não configurado ou inválido!');
    console.error('📝 Configure a variável de ambiente DISCORD_TOKEN no Render com seu token do Discord.');
    console.error('🔗 Obtenha seu token em: https://discord.com/developers/applications');
    process.exit(1);
}

console.log('🔑 Token sendo usado:', token.substring(0, 20) + '...');

client.login(token).catch(error => {
    console.error('❌ Erro ao fazer login no Discord:', error);
    console.error('');
    console.error('💡 Possíveis causas:');
    console.error('   1. Token inválido ou expirado');
    console.error('   2. Token não configurado corretamente no Render');
    console.error('   3. Bot foi deletado no Discord Developer Portal');
    console.error('');
    console.error('🔧 Soluções:');
    console.error('   1. Verifique se o token está correto no Discord Developer Portal');
    console.error('   2. Atualize a variável DISCORD_TOKEN no Render');
    console.error('   3. Certifique-se de que não há espaços antes/depois do token');
    process.exit(1);
});

