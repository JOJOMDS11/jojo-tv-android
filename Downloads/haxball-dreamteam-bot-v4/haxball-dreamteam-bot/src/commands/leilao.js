const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { query } = require('../database/connection');
const { getCardById, transferCard } = require('../database/models/card');
const { getPlayerByDiscordId, updatePlayer } = require('../database/models/player');
const { getConfig } = require('../utils/guildConfig');
const { createCardsAttachment } = require('../utils/cardImage');

// Armazenar leilões ativos em memória
const leiloes = new Map();

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leilao')
    .setDescription('Criar leilão de carta')
    .addIntegerOption(option => 
      option.setName('carta')
        .setDescription('ID da carta a leiloar')
        .setRequired(true))
    .addIntegerOption(option => 
      option.setName('valorinicial')
        .setDescription('Valor inicial (mínimo 500 Purple Coins)')
        .setRequired(true))
    .addIntegerOption(option =>
      option.setName('duracao')
        .setDescription('Duração do leilão em horas (padrão: 5)')
        .setRequired(false)),
  
  async execute(interaction) {
    // Defer IMEDIATAMENTE para evitar "Unknown interaction"
    let deferred = false;
    try {
      await interaction.deferReply();
      deferred = true;
    } catch (deferErr) {
      console.error('Erro ao fazer defer do leilão (interação expirou?):', deferErr?.message || deferErr);
      // Tentar responder direto se defer falhou
      try {
        await interaction.reply({ content: '❌ Interação expirou. Tente novamente.', ephemeral: true });
      } catch (replyErr) {
        console.error('Falha ao notificar usuário sobre defer:', replyErr);
      }
      return;
    }

    try {
      const cardId = interaction.options.getInteger('carta');
      const valorInicial = interaction.options.getInteger('valorinicial');
      const duracao = interaction.options.getInteger('duracao') || 5;

      // Validações
      if (valorInicial < 500) {
        return interaction.editReply({ content: '❌ Valor mínimo é 500 Purple Coins!' });
      }

      if (duracao < 1 || duracao > 24) {
        return interaction.editReply({ content: '❌ Duração deve ser entre 1 e 24 horas!' });
      }

      // Verificar se a carta existe e pertence ao usuário
      const carta = await getCardById(cardId, interaction.user.id);
      if (!carta) {
        return interaction.editReply({ content: '❌ Carta não encontrada ou não pertence a você!' });
      }

      // Verificar se a carta é negociável
      if (!carta.negociavel) {
        return interaction.editReply({ content: '❌ Esta carta não pode ser leiloada!' });
      }

      // Verificar se a carta já está em leilão
      const cartaEmLeilao = Array.from(leiloes.values()).find(l => l.cardId === cardId);
      if (cartaEmLeilao) {
        return interaction.editReply({ content: '❌ Esta carta já está em leilão!' });
      }

      // Canal de leilões definido por /canaleilao (se existir e for acessível)
      let canalDestino = null;
      try {
        const canalId = await getConfig(interaction.guildId, 'canal_leilao');
        if (canalId && canalId !== interaction.channelId) {
          const canal = await interaction.client.channels.fetch(canalId).catch(() => null);
          if (canal && canal.isTextBased()) canalDestino = canal;
        }
      } catch (cfgErr) {
        console.warn('Aviso: não foi possível ler o canal de leilões:', cfgErr.message);
      }

      const leilaoId = `${interaction.id}`;
      const encerraEm = Date.now() + (duracao * 60 * 60 * 1000);

      leiloes.set(leilaoId, {
        cardId: cardId,
        carta: carta,
        vendedorId: interaction.user.id,
        vendedorTag: interaction.user.tag,
        valorAtual: valorInicial,
        lanceAtual: null,
        compradorId: null,
        compradorTag: null,
        encerraEm: encerraEm,
        channelId: canalDestino ? canalDestino.id : interaction.channelId,
        messageId: null,
        client: interaction.client
      });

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
      const { convertAvatarCode } = require('../utils/avatarConverter');
      const avatarEmoji = convertAvatarCode(carta.avatar);

      // Informações da carta
      let descricao = [
        `**Jogador:** ${carta.player_name} ${avatarEmoji}`,
        `**Posição:** ${carta.position} | **Overall:** ⭐ ${carta.overall_rating}`,
        `**Raridade:** 💎 ${carta.rarity}`,
        ``,
        `📊 **Stats:**`,
        formatStats(carta),
        ``
      ];

      // Adicionar habilidade se tiver
      if (carta.habilidade_nome) {
        descricao.push(`⚡ **Habilidade:** ${carta.habilidade_nome}`);
        if (carta.habilidade_descricao) {
          descricao.push(`   └ ${carta.habilidade_descricao}`);
        }
        descricao.push(``);
      }

      // Adicionar coleção se tiver
      if (carta.colecao_nome) {
        const colecaoIcon = carta.colecao_icone ? convertAvatarCode(carta.colecao_icone) : '🎁';
        descricao.push(`${colecaoIcon} **Coleção:** ${carta.colecao_nome}`);
        descricao.push(``);
      }

      descricao.push(`💰 **Valor Atual:** ${valorInicial} Purple Coins`);
      descricao.push(`👤 **Vendedor:** <@${interaction.user.id}>`);
      descricao.push(`🏆 **Maior Lance:** Nenhum lance ainda`);
      descricao.push(`⏰ **Encerra em:** <t:${Math.floor(encerraEm / 1000)}:R>`);

      const embed = new EmbedBuilder()
        .setTitle('🔨 Leilão de Carta')
        .setDescription(descricao.join('\n'))
        .setColor('#FFD700')
        .setFooter({ text: `ID da Carta: #${cardId} | ID do Leilão: ${leilaoId}` })
        .setTimestamp(encerraEm);

      const imageName = `carta_leilao_${cardId}.png`;
      const imageFile = await createCardsAttachment(carta, imageName);
      const files = [];
      if (imageFile) {
        files.push(imageFile);
        embed.setImage(`attachment://${imageName}`);
        leiloes.get(leilaoId).imageName = imageName;
      }

      const row = new ActionRowBuilder()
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

      if (canalDestino) {
        try {
          const sentMessage = await canalDestino.send({ embeds: [embed], components: [row], files });
          leiloes.get(leilaoId).messageId = sentMessage.id;
          await interaction.editReply({ content: `✅ Leilão criado em ${canalDestino}!` });
        } catch (sendErr) {
          // sem permissão no canal configurado: posta onde o comando foi usado
          console.warn('Aviso: falha ao postar no canal de leilões, usando o canal atual:', sendErr.message);
          leiloes.get(leilaoId).channelId = interaction.channelId;
          await interaction.editReply({ embeds: [embed], components: [row], files });
          try {
            const sentMessage = await interaction.fetchReply();
            if (sentMessage && sentMessage.id) leiloes.get(leilaoId).messageId = sentMessage.id;
          } catch (e) { /* ignore */ }
        }
      } else {
        await interaction.editReply({ embeds: [embed], components: [row], files });
        try {
          const sentMessage = await interaction.fetchReply();
          if (sentMessage && sentMessage.id) leiloes.get(leilaoId).messageId = sentMessage.id;
        } catch (fetchErr) {
          console.warn('Aviso: não foi possível obter messageId do leilão (fetchReply falhou):', fetchErr && fetchErr.message ? fetchErr.message : fetchErr);
        }
      }

      console.log(`✅ Leilão criado: id=${leilaoId} card=${cardId} vendedor=${interaction.user.tag} valorInicial=${valorInicial} duracao=${duracao}h`);

      // Agendar encerramento do leilão
      setTimeout(() => encerrarLeilao(leilaoId), duracao * 60 * 60 * 1000);

    } catch (error) {
      // Log full context and stack
      try {
        console.error('Erro no comando /leilao', {
          userId: interaction?.user?.id,
          userTag: interaction?.user?.tag,
          deferred: deferred,
          options: {
            carta: interaction?.options?.getInteger && interaction.options.getInteger('carta'),
            valorinicial: interaction?.options?.getInteger && interaction.options.getInteger('valorinicial'),
            duracao: interaction?.options?.getInteger && interaction.options.getInteger('duracao')
          },
          stack: error && error.stack ? error.stack : String(error)
        });
      } catch (logErr) {
        console.error('Erro ao logar erro do comando leilao:', logErr);
      }

      const reply = { content: '❌ Erro ao criar leilão!' };
      try {
        if (deferred) {
          await interaction.editReply(reply);
        } else if (!interaction.replied) {
          await interaction.reply(reply);
        } else {
          await interaction.followUp({ ...reply, ephemeral: true });
        }
      } catch (replyErr) {
        // Final fallback: try to send to channel
        try {
          await interaction.channel.send(reply.content);
        } catch (chanErr) {
          console.error('Falha ao notificar usuário sobre erro do leilão:', chanErr);
        }
      }
    }
  }
};

// Atualiza a mensagem do leilão no canal onde ele foi postado.
// (O token da interação expira em 15 min, então NÃO usamos interaction.editReply aqui.)
async function atualizarMensagemLeilao(leilao, payload) {
  const client = leilao.client;
  if (!client) return false;
  try {
    const canal = await client.channels.fetch(leilao.channelId);
    if (leilao.messageId) {
      const mensagem = await canal.messages.fetch(leilao.messageId);
      await mensagem.edit(payload);
    } else {
      await canal.send(payload);
    }
    return true;
  } catch (err) {
    console.warn('Aviso: não foi possível editar a mensagem do leilão, enviando nova:', err.message);
    try {
      const canal = await client.channels.fetch(leilao.channelId);
      await canal.send({ embeds: (payload.embeds || []).map(e => EmbedBuilder.from(e).setImage(null)) });
      return true;
    } catch (err2) {
      console.error('Erro ao anunciar resultado do leilão:', err2.message);
      return false;
    }
  }
}

async function encerrarLeilao(leilaoId) {
  const leilao = leiloes.get(leilaoId);
  if (!leilao) return;
  // remove já: evita processar o mesmo leilão duas vezes
  leiloes.delete(leilaoId);

  try {
    const embed = new EmbedBuilder()
      .setTitle('🔨 Leilão Encerrado')
      .setColor('#808080');
    if (leilao.imageName) embed.setImage(`attachment://${leilao.imageName}`);
    const finalizar = () => atualizarMensagemLeilao(leilao, { embeds: [embed], components: [] });

    if (!leilao.lanceAtual) {
      embed.setDescription([
        `**Carta:** ${leilao.carta.player_name}`,
        ``,
        `❌ Leilão encerrado sem lances.`,
        `A carta permanece com <@${leilao.vendedorId}>.`
      ].join('\n'));
      await finalizar();
      return;
    }

    const compradorId = leilao.lanceAtual.userId;
    const comprador = await getPlayerByDiscordId(compradorId);
    const vendedor = await getPlayerByDiscordId(leilao.vendedorId);

    if (!comprador || !vendedor) {
      embed.setDescription('❌ Erro ao processar leilão: jogador não encontrado.');
      await finalizar();
      return;
    }

    if (comprador.purple_coins < leilao.valorAtual) {
      embed.setDescription([
        `**Carta:** ${leilao.carta.player_name}`,
        ``,
        `❌ O vencedor <@${compradorId}> não possui Purple Coins suficientes.`,
        `A carta permanece com <@${leilao.vendedorId}>.`
      ].join('\n'));
      await finalizar();
      return;
    }

    // 1) Transfere a carta primeiro: se falhar (vendedor não é mais dono), ninguém perde coins
    const transferiu = await transferCard(leilao.cardId, leilao.vendedorId, compradorId);
    if (!transferiu) {
      embed.setDescription([
        `**Carta:** ${leilao.carta.player_name}`,
        ``,
        `❌ Não foi possível transferir a carta (o vendedor não é mais o dono). Nenhuma Purple Coin foi cobrada.`
      ].join('\n'));
      await finalizar();
      return;
    }

    // 2) Move as coins
    try {
      await updatePlayer(compradorId, { purple_coins: comprador.purple_coins - leilao.valorAtual });
      await updatePlayer(leilao.vendedorId, { purple_coins: vendedor.purple_coins + leilao.valorAtual });
    } catch (coinErr) {
      console.error('Erro ao mover coins do leilão, revertendo carta:', coinErr);
      try { await transferCard(leilao.cardId, compradorId, leilao.vendedorId); } catch (e) { console.error('Falha ao reverter carta do leilão:', e); }
      embed.setDescription('❌ Erro ao processar o pagamento do leilão. A carta voltou ao vendedor.');
      await finalizar();
      return;
    }

    embed.setDescription([
      `**Carta:** ${leilao.carta.player_name}`,
      `**Overall:** ${leilao.carta.overall_rating}`,
      ``,
      `✅ **Vencedor:** <@${compradorId}>`,
      `💰 **Valor Final:** ${leilao.valorAtual} 🅿️`,
      `👤 **Vendedor:** <@${leilao.vendedorId}>`
    ].join('\n'))
      .setColor('#00FF00');
    await finalizar();
  } catch (error) {
    console.error('Erro ao encerrar leilão:', error);
  }
}

// Usado por outros comandos (ex.: /trocarposicao) para saber se a carta está em leilão
function cartaEmLeilao(cardId) {
  return Array.from(leiloes.values()).some(l => l.cardId === cardId);
}

// Função auxiliar para obter leilão ativo por ID
function getLeilaoAtivo(leilaoId) {
  return leiloes.get(leilaoId);
}

// Função para cancelar leilão
async function cancelarLeilao(leilaoId, userId) {
  const leilao = leiloes.get(leilaoId);
  if (!leilao) return { success: false, message: 'Leilão não encontrado.' };

  // Apenas o vendedor pode cancelar
  if (leilao.vendedorId !== userId) {
    return { success: false, message: 'Apenas o vendedor pode cancelar o leilão.' };
  }

  // Não pode cancelar se já houver lances
  if (leilao.lanceAtual) {
    return { success: false, message: 'Não é possível cancelar um leilão com lances.' };
  }

  leiloes.delete(leilaoId);
  return { success: true, message: 'Leilão cancelado com sucesso.' };
}

// Exportar funções auxiliares
module.exports.getLeilaoAtivo = getLeilaoAtivo;
module.exports.cancelarLeilao = cancelarLeilao;
module.exports.encerrarLeilao = encerrarLeilao;
module.exports.cartaEmLeilao = cartaEmLeilao;

