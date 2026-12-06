const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getTeamByOwner } = require('../database/models/team');
const { listarEstilos, getEstilo, formatarEstilo, getTeamEstiloId, setTeamEstiloId } = require('../utils/estilosJogo');

const estilos = listarEstilos();

const textoEstilo = (e) => `*${e.categoria}* — ${e.inspiracao}\n${e.descricao}`;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('estilo')
        .setDescription('🎭 Escolha o estilo de jogo do seu time (grátis, troque quando quiser)')
        .addStringOption(option => {
            option.setName('escolher')
                .setDescription('Estilo de jogo (deixe vazio para ver todos)')
                .setRequired(false);
            for (const e of estilos) option.addChoices({ name: `${e.emoji} ${e.nome}`, value: e.id });
            option.addChoices({ name: '❌ Sem estilo', value: 'nenhum' });
            return option;
        }),

    async execute(interaction) {
        try {
            const team = await getTeamByOwner(interaction.user.id);
            if (!team || !team.id) {
                return await interaction.reply({ content: '❌ Você ainda não tem um time. Use `/registrartime` primeiro.', flags: MessageFlags.Ephemeral });
            }

            const escolha = interaction.options.getString('escolher');
            const atualId = await getTeamEstiloId(team.id);

            if (!escolha) {
                const embed = new EmbedBuilder()
                    .setColor('#8B5CF6')
                    .setTitle('🎭 Estilos de Jogo')
                    .setDescription(`Time **${team.name}** — estilo atual: **${formatarEstilo(atualId)}**\n\nÉ **grátis**, vale só para o seu time e pode ser trocado quando quiser. Use \`/estilo escolher:<estilo>\`.`)
                    .addFields(estilos.map(e => ({ name: `${e.emoji} ${e.nome}`, value: textoEstilo(e), inline: false })))
                    .setFooter({ text: 'Nenhum estilo é melhor que o outro: cada um tem seus pontos fortes e fracos.' });
                return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
            }

            if (escolha === 'nenhum') {
                await setTeamEstiloId(team.id, null);
                return await interaction.reply({ content: `✅ **${team.name}** voltou a jogar sem estilo.`, flags: MessageFlags.Ephemeral });
            }

            const estilo = getEstilo(escolha);
            if (!estilo) return await interaction.reply({ content: '❌ Estilo inválido.', flags: MessageFlags.Ephemeral });

            await setTeamEstiloId(team.id, estilo.id);
            const embed = new EmbedBuilder()
                .setColor('#8B5CF6')
                .setTitle(`${estilo.emoji} ${estilo.nome} ativado!`)
                .setDescription(`**${team.name}** agora joga no estilo **${estilo.nome}**.\n\n${textoEstilo(estilo)}`)
                .setFooter({ text: 'Vale em /desafiar, /amistoso e /torre. Troque quando quiser, é grátis.' });
            return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        } catch (error) {
            console.error('Erro no /estilo:', error);
            const payload = { content: '❌ Não consegui atualizar o estilo agora. Tente de novo.', flags: MessageFlags.Ephemeral };
            if (interaction.replied || interaction.deferred) return interaction.followUp(payload).catch(() => {});
            return interaction.reply(payload).catch(() => {});
        }
    }
};
