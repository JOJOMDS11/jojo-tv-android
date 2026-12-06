const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { setConfig, getConfig } = require('../utils/guildConfig');
const { checkPermission } = require('../utils/permissions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('canaleilao')
        .setDescription('🔨 [ADM] Define o canal onde os leilões serão postados')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addChannelOption(option =>
            option.setName('canal')
                .setDescription('Canal dos leilões (deixe vazio para ver o atual)')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                .setRequired(false))
        .addBooleanOption(option =>
            option.setName('remover')
                .setDescription('Remover a configuração (leilões voltam a ser postados onde o comando foi usado)')
                .setRequired(false)),

    async execute(interaction) {
        const permissao = checkPermission(interaction);
        if (!permissao || !permissao.allowed) {
            return interaction.reply({ content: '❌ Apenas administradores podem usar este comando.', ephemeral: true });
        }

        try {
            await interaction.deferReply({ ephemeral: true });
            const guildId = interaction.guildId;
            const canal = interaction.options.getChannel('canal');
            const remover = interaction.options.getBoolean('remover');

            if (remover) {
                await setConfig(guildId, 'canal_leilao', null);
                return interaction.editReply({ content: '✅ Canal de leilões removido. Os leilões voltam a ser postados no canal onde `/leilao anunciar` for usado.' });
            }

            if (!canal) {
                const atual = await getConfig(guildId, 'canal_leilao');
                return interaction.editReply({
                    content: atual ? `🔨 Canal de leilões atual: <#${atual}>` : '🔨 Nenhum canal de leilões definido. Use `/canaleilao canal:#canal`.'
                });
            }

            const me = interaction.guild.members.me;
            const perms = canal.permissionsFor(me);
            if (!perms || !perms.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
                return interaction.editReply({ content: `❌ Eu não tenho permissão para ver/enviar mensagens/embeds em ${canal}. Ajuste as permissões e tente de novo.` });
            }

            await setConfig(guildId, 'canal_leilao', canal.id);
            return interaction.editReply({ content: `✅ Pronto! Todo \`/leilao anunciar\` agora será postado em ${canal}.` });
        } catch (error) {
            console.error('❌ [canaleilao] Erro:', error);
            try { await interaction.editReply({ content: `❌ Erro ao configurar o canal: ${error.message}` }); } catch (e) { }
        }
    }
};
