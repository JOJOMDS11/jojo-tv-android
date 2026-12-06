const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getPlayerByDiscordId, writePlayerTransaction } = require('../database/models/player');
const { query } = require('../database/connection');

// 🎓 SISTEMA DE TREINADORES
const TREINADORES = {
    jojo: {
        id: 'jojo',
        nome: '🅿️ Jojo',
        descricao: 'Arruma a marcação e aumenta a qualidade do passe',
        custo: 2000,
        rescisao: 3000,
        // Buffs secretos (não mostrar para o jogador)
        buffs: {
            defesa: 8,
            passe: 12,
            posicionamento: 5
        }
    },
    silbao: {
        id: 'silbao',
        nome: '🧠 Silbão',
        descricao: 'Aumenta muito a criação de jogadas e finalização',
        custo: 2000,
        rescisao: 3000,
        buffs: {
            drible: 10,
            finalizacao: 15,
            passe: 5
        }
    },
    esquece: {
        id: 'esquece',
        nome: '🧞 Esquece',
        descricao: 'Mental forte: melhora muito o apoio ao GK e mesmo perdendo ele ainda sonha',
        custo: 2000,
        rescisao: 3000,
        buffs: {
            defesa: 10,
            posicionamento: 8,
            saidaDeBola: 6
        }
    },
    rivelindo: {
        id: 'rivelindo',
        nome: '🧤 Rivelindo',
        descricao: 'Inspira o GK para fazer a melhor atuação de sua vida e melhora a saída de bola do time',
        custo: 2000,
        rescisao: 3000,
        buffs: {
            saidaDeBola: 15,
            defesa: 12,
            posicionamento: 5
        }
    },
    steca: {
        id: 'steca',
        nome: '🫃 Steca',
        descricao: 'Consegue criar jogadas para o time e fazer gols inacreditáveis',
        custo: 2000,
        rescisao: 3000,
        buffs: {
            finalizacao: 12,
            drible: 10,
            passe: 8
        }
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('treinador')
        .setDescription('🎓 Gerenciar seu treinador')
        .addSubcommand(subcommand =>
            subcommand
                .setName('contratar')
                .setDescription('Contratar um treinador (2000 Purple Coins)')
                .addStringOption(option =>
                    option.setName('nome')
                        .setDescription('Escolha o treinador')
                        .setRequired(true)
                        .addChoices(
                            { name: '🅿️ Jojo - Marcação e passe', value: 'jojo' },
                            { name: '🧠 Silbão - Criação e finalização', value: 'silbao' },
                            { name: '🧞 Esquece - Mental forte e apoio', value: 'esquece' },
                            { name: '🧤 Rivelindo - GK e saída de bola', value: 'rivelindo' },
                            { name: '🫃 Steca - Jogadas e gols', value: 'steca' }
                        )))
        .addSubcommand(subcommand =>
            subcommand
                .setName('rescindir')
                .setDescription('Rescindir contrato com treinador (3000 Purple Coins)'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('ver')
                .setDescription('Ver seu treinador atual'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('lista')
                .setDescription('Ver todos os treinadores disponíveis')),

    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        try {
            const userId = interaction.user.id;
            const subcommand = interaction.options.getSubcommand();

            // Buscar jogador
            const player = await getPlayerByDiscordId(userId);
            if (!player) {
                return interaction.editReply({ content: '❌ Você precisa criar um jogador primeiro! Use `/criarjogador`' });
            }

            if (subcommand === 'lista') {
                return await handleLista(interaction);
            }

            if (subcommand === 'ver') {
                return await handleVer(interaction, player);
            }

            if (subcommand === 'contratar') {
                return await handleContratar(interaction, player);
            }

            if (subcommand === 'rescindir') {
                return await handleRescindir(interaction, player);
            }

        } catch (error) {
            console.error('❌ [treinador] Erro:', error);
            return interaction.editReply({ content: `❌ Erro: ${error.message}` });
        }
    },

    TREINADORES // Exportar para usar no simulador
};

// 📋 Ver todos os treinadores
async function handleLista(interaction) {
    const embed = new EmbedBuilder()
        .setTitle('🎓 Treinadores Disponíveis')
        .setDescription('Cada treinador traz benefícios únicos para seu time!\n\n💰 **Custo:** 2000 Purple Coins\n⚠️ **Rescisão:** 3000 Purple Coins\n\n')
        .setColor(0x3498DB);

    for (const [key, treinador] of Object.entries(TREINADORES)) {
        embed.addFields({
            name: treinador.nome,
            value: `${treinador.descricao}\n💰 ${treinador.custo} PC | ⚠️ Rescisão: ${treinador.rescisao} PC`,
            inline: false
        });
    }

    embed.setFooter({ text: 'Use /treinador contratar <nome> para contratar!' });

    return interaction.editReply({ embeds: [embed] });
}

// 👀 Ver treinador atual
async function handleVer(interaction, player) {
    if (!player.treinador_id) {
        return interaction.editReply({ 
            content: '❌ Você não tem nenhum treinador contratado!\n\n💡 Use `/treinador lista` para ver os disponíveis.' 
        });
    }

    const treinador = TREINADORES[player.treinador_id];
    if (!treinador) {
        return interaction.editReply({ content: '❌ Treinador não encontrado!' });
    }

    const embed = new EmbedBuilder()
        .setTitle('🎓 Seu Treinador')
        .setDescription(`**${treinador.nome}**\n\n${treinador.descricao}`)
        .addFields(
            { name: '💰 Custo Original', value: `${treinador.custo} Purple Coins`, inline: true },
            { name: '⚠️ Rescisão', value: `${treinador.rescisao} Purple Coins`, inline: true }
        )
        .setColor(0x10B981)
        .setFooter({ text: 'Use /treinador rescindir para trocar de treinador' });

    return interaction.editReply({ embeds: [embed] });
}

// 📝 Contratar treinador
async function handleContratar(interaction, player) {
    const treinadorId = interaction.options.getString('nome');
    const treinador = TREINADORES[treinadorId];

    if (!treinador) {
        return interaction.editReply({ content: '❌ Treinador não encontrado!' });
    }

    // Verificar se já tem treinador
    if (player.treinador_id) {
        const atual = TREINADORES[player.treinador_id];
        return interaction.editReply({ 
            content: `❌ Você já tem **${atual.nome}** contratado!\n\n⚠️ Para trocar, primeiro use \`/treinador rescindir\` (custa ${atual.rescisao} PC)` 
        });
    }

    // Verificar Purple Coins
    if (player.purple_coins < treinador.custo) {
        const faltam = treinador.custo - player.purple_coins;
        return interaction.editReply({ 
            content: `❌ Purple Coins insuficientes!\n\n💰 **Você tem:** ${player.purple_coins} PC\n💵 **Necessário:** ${treinador.custo} PC\n⏳ **Faltam:** ${faltam} PC` 
        });
    }

    // Descontar Purple Coins e contratar
    const novoSaldo = player.purple_coins - treinador.custo;
    await query(
        'UPDATE players SET purple_coins = ?, treinador_id = ? WHERE discord_id = ?',
        [novoSaldo, treinadorId, player.discord_id]
    );
    await writePlayerTransaction({
        discordId: player.discord_id,
        discordUsername: player.username || player.name || null,
        transactionType: 'SPEND',
        itemType: 'treinador',
        itemName: treinador.nome,
        amount: -treinador.custo,
        balanceBefore: Number(player.purple_coins || 0),
        balanceAfter: Number(novoSaldo || 0),
        metadata: { source: 'treinador_contrato' }
    });

    const embed = new EmbedBuilder()
        .setTitle('🎉 Treinador Contratado!')
        .setDescription(`Você contratou **${treinador.nome}**!\n\n${treinador.descricao}`)
        .addFields(
            { name: '💰 Custo', value: `${treinador.custo} Purple Coins`, inline: true },
            { name: '💼 Saldo Atual', value: `${novoSaldo} PC`, inline: true }
        )
        .setColor(0x10B981)
        .setFooter({ text: 'Seu time agora recebe os benefícios do treinador nas partidas!' })
        .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
}

// 🗑️ Rescindir contrato
async function handleRescindir(interaction, player) {
    if (!player.treinador_id) {
        return interaction.editReply({ 
            content: '❌ Você não tem nenhum treinador contratado!' 
        });
    }

    const treinador = TREINADORES[player.treinador_id];
    if (!treinador) {
        return interaction.editReply({ content: '❌ Treinador não encontrado!' });
    }

    // Verificar Purple Coins para rescisão
    if (player.purple_coins < treinador.rescisao) {
        const faltam = treinador.rescisao - player.purple_coins;
        return interaction.editReply({ 
            content: `❌ Purple Coins insuficientes para rescisão!\n\n💰 **Você tem:** ${player.purple_coins} PC\n💵 **Rescisão:** ${treinador.rescisao} PC\n⏳ **Faltam:** ${faltam} PC` 
        });
    }

    // Descontar rescisão e remover treinador
    const novoSaldo = player.purple_coins - treinador.rescisao;
    await query(
        'UPDATE players SET purple_coins = ?, treinador_id = NULL WHERE discord_id = ?',
        [novoSaldo, player.discord_id]
    );
    await writePlayerTransaction({
        discordId: player.discord_id,
        discordUsername: player.username || player.name || null,
        transactionType: 'SPEND',
        itemType: 'treinador',
        itemName: `${treinador.nome} (rescisão)`,
        amount: -treinador.rescisao,
        balanceBefore: Number(player.purple_coins || 0),
        balanceAfter: Number(novoSaldo || 0),
        metadata: { source: 'treinador_rescisao' }
    });

    const embed = new EmbedBuilder()
        .setTitle('👋 Contrato Rescindido')
        .setDescription(`Você rescindiu o contrato com **${treinador.nome}**`)
        .addFields(
            { name: '⚠️ Custo da Rescisão', value: `${treinador.rescisao} Purple Coins`, inline: true },
            { name: '💼 Saldo Atual', value: `${novoSaldo} PC`, inline: true }
        )
        .setColor(0xE74C3C)
        .setFooter({ text: 'Agora você pode contratar outro treinador!' })
        .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
}
